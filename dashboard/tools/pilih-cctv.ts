// Pemilih CCTV persimpangan dari daftar CSV lokal (BUKAN untuk dikomit/dipublikasikan).
//   bun tools/pilih-cctv.ts [--csv <jalur>] [--n 5] [--seed 1] [--jeda 500] [--out storage/cctv-pilihan.json]
//                           [--tambah id1,id2] [--gabung]
// --tambah (boleh diulang): paksa menyertakan kamera dengan id itu dari CSV, melewati filter nama (tetap wajib HLS,
//   URL http(s), id valid). Id yang tidak ada di CSV = galat. Tidak digandakan bila sudah terpilih; tetap diperiksa
//   hidup/mati dan tidak dihitung ke --n.
// --gabung: baca berkas --out yang sudah ada dan pertahankan semua entri lamanya (tidak diperiksa ulang). Hanya id yang
//   diminta lewat --tambah yang diperiksa dan menggantikan entri lama berid sama (di tempatnya); id baru ditambahkan di
//   akhir; tanpa duplikat. Tanpa --n, n = 0 (tidak mengacak/menambah kamera lain). Berkas --out harus ada dan valid,
//   bila tidak: galat dan berkas TIDAK ditimpa. Penulisan atomik (tulis berkas sementara, lalu rename).
//   Tanpa --gabung, tool menimpa seluruh berkas --out (perilaku bawaan).
// Jalur CSV bawaan: env DETEKSI_DAFTAR_CCTV, lalu ../urlcctv.csv (root proyek).
// Hanya mengunduh berkas TEKS daftar putar .m3u8 (1 GET per kamera, batas waktu dan ukuran). Tidak membuka segmen video.
// URL tidak pernah ditulis ke hasil, log, atau galat: yang dicatat hanya `id`.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { type HeaderSumber, headerFetch, headerKeFetch } from '../server/cctv/header-sumber';

export interface BarisCctv {
  kelompok: string;
  lokasi: string;
  no: string;
  id: string;
  nama: string;
  format: string;
  keterangan: string;
  url: string;
}

export const KATA_PERSIMPANGAN = [
  'simpang',
  'perempatan',
  'pertigaan',
  'persimpangan',
  'bundaran',
  'lampu',
] as const;

/** Urai CSV (kutip ganda, koma/baris baru dalam kutip, "" = kutip, CRLF, BOM). Baris pertama = header. */
export function parseCsv(teks: string): Record<string, string>[] {
  const t = teks.charCodeAt(0) === 0xfeff ? teks.slice(1) : teks;
  const baris: string[][] = [];
  let sel = '';
  let rec: string[] = [];
  let dalamKutip = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (dalamKutip) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          sel += '"';
          i++;
        } else dalamKutip = false;
      } else sel += c;
    } else if (c === '"') dalamKutip = true;
    else if (c === ',') {
      rec.push(sel);
      sel = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      rec.push(sel);
      sel = '';
      baris.push(rec);
      rec = [];
    } else sel += c;
  }
  if (sel !== '' || rec.length) {
    rec.push(sel);
    baris.push(rec);
  }
  const [header, ...isi] = baris.filter((r) => r.length > 1 || (r[0] ?? '').trim() !== '');
  if (!header) return [];
  const kunci = header.map((h) => h.trim());
  return isi.map((r) => Object.fromEntries(kunci.map((k, i) => [k, (r[i] ?? '').trim()])));
}

export function keBaris(r: Record<string, string>): BarisCctv {
  return {
    kelompok: r.kelompok ?? '',
    lokasi: r.lokasi ?? '',
    no: r.no ?? '',
    id: r.id ?? '',
    nama: r.nama ?? '',
    format: r.format ?? '',
    keterangan: r.keterangan ?? '',
    url: r.url ?? '',
  };
}

/** Format HLS, URL http(s), id ada, dan nama memuat kata persimpangan (tanpa membedakan huruf besar/kecil). */
export function saringPersimpangan(baris: BarisCctv[]): BarisCctv[] {
  // awal kata harus batas kata; "lampu" juga harus utuh (hindari "Lampung")
  const kata = KATA_PERSIMPANGAN.map(
    (k) => new RegExp(`(^|[^a-z])${k}${k === 'lampu' ? '(?![a-z])' : ''}`, 'i'),
  );
  return baris.filter(
    (b) =>
      b.format.trim().toUpperCase() === 'HLS' &&
      /^https?:\/\//i.test(b.url) &&
      b.id !== '' &&
      kata.some((re) => re.test(b.nama)),
  );
}

const ID_WAJIB_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/; // sama dengan ID_CCTV_RE (server/cctv/daftar.ts)

/** Urai nilai `--tambah` (koma, boleh berulang): pangkas spasi, buang kosong dan duplikat. */
export function uraiId(nilai: string[]): string[] {
  return [
    ...new Set(
      nilai
        .flatMap((v) => v.split(','))
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}

/** Baris CSV untuk id yang dipaksa masuk (urutan sesuai `ids`). Melempar galat jelas bila tidak memenuhi syarat. */
export function pilihWajib(baris: BarisCctv[], ids: string[]): BarisCctv[] {
  return ids.map((id) => {
    if (!ID_WAJIB_RE.test(id)) throw new Error(`id tidak valid: ${id.slice(0, 60)}`);
    const b = baris.find((x) => x.id === id);
    if (!b) throw new Error(`id tidak ditemukan di CSV: ${id}`);
    if (b.format.trim().toUpperCase() !== 'HLS') throw new Error(`id bukan HLS: ${id}`);
    if (!/^https?:\/\//i.test(b.url)) throw new Error(`id tanpa URL http(s): ${id}`);
    return b;
  });
}

/** PRNG kecil berbiji tetap (mulberry32). */
export function acak(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function kocok<T>(a: readonly T[], rnd: () => number): T[] {
  const h = [...a];
  for (let i = h.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [h[i], h[j]] = [h[j], h[i]];
  }
  return h;
}

/** Urutan kandidat round-robin per lokasi (lokasi dan isinya dikocok dengan seed tetap); ambil `n` pertama. */
export function sampelBedaLokasi(baris: BarisCctv[], n: number, seed: number): BarisCctv[] {
  const rnd = acak(seed);
  const peta = new Map<string, BarisCctv[]>();
  for (const b of baris) peta.set(b.lokasi, [...(peta.get(b.lokasi) ?? []), b]);
  const lokasi = kocok([...peta.keys()].sort(), rnd);
  const antrean = new Map(lokasi.map((l) => [l, kocok(peta.get(l) ?? [], rnd)]));
  const hasil: BarisCctv[] = [];
  while (hasil.length < n) {
    let ada = false;
    for (const l of lokasi) {
      const q = antrean.get(l);
      const x = q?.shift();
      if (x) {
        hasil.push(x);
        ada = true;
        if (hasil.length >= n) break;
      }
    }
    if (!ada) break;
  }
  return hasil;
}

export interface FaktaDaftarPutar {
  jenis: 'master' | 'media' | 'rusak';
  targetDurasiDetik: number | null;
  jumlahSegmen: number;
  adaProgramDateTime: boolean;
  resolusi: string | null;
}

export function parseDaftarPutar(teks: string): FaktaDaftarPutar {
  const baris = teks
    .replace(/^﻿/, '')
    .split(/\r?\n/)
    .map((b) => b.trim());
  const rusak: FaktaDaftarPutar = {
    jenis: 'rusak',
    targetDurasiDetik: null,
    jumlahSegmen: 0,
    adaProgramDateTime: false,
    resolusi: null,
  };
  if (baris[0] !== '#EXTM3U') return rusak;
  let master = false;
  let target: number | null = null;
  let segmen = 0;
  let pdt = false;
  let resolusi: string | null = null;
  for (const b of baris) {
    if (b.startsWith('#EXT-X-STREAM-INF')) {
      master = true;
      resolusi ??= /RESOLUTION=(\d+x\d+)/.exec(b)?.[1] ?? null;
    } else if (b.startsWith('#EXT-X-TARGETDURATION:')) {
      const v = Number(b.split(':')[1]);
      if (Number.isFinite(v)) target = v;
    } else if (b.startsWith('#EXTINF:')) segmen++;
    else if (b.startsWith('#EXT-X-PROGRAM-DATE-TIME')) pdt = true;
  }
  if (!master && target === null && segmen === 0) return rusak;
  return {
    jenis: master ? 'master' : 'media',
    targetDurasiDetik: target,
    jumlahSegmen: segmen,
    adaProgramDateTime: pdt,
    resolusi,
  };
}

export type AlasanMati =
  | 'batas-waktu'
  | 'dns'
  | 'http-403'
  | 'http-429'
  | 'http-4xx'
  | 'http-5xx'
  | 'jaringan'
  | 'bukan-daftar-putar';
export interface HasilPeriksa {
  hidup: boolean;
  alasan: AlasanMati | null;
  kodeHttp: number | null;
  fakta: FaktaDaftarPutar | null;
  /** Dijawab 403 tanpa Referer lalu dicoba sekali lagi dengan Referer/Origin = origin alamat itu. */
  cobaReferer?: boolean;
  /** Origin yang membuat percobaan ulang berhasil (RAHASIA: jangan dicatat atau dikirim ke klien). */
  refererOtomatis?: string;
}

export interface OpsiPeriksa {
  /** Id kamera: header Referer/Origin per sumber. */
  kameraId?: string;
  /** Header eksplisit (mis. dari form yang belum tersimpan); menggantikan header menurut `kameraId`. */
  header?: HeaderSumber;
  /** Bawaan true: 403 tanpa Referer diulang sekali dengan Referer/Origin = origin alamat itu. */
  cobaReferer?: boolean;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maksByte?: number;
}

async function bacaTeksTerbatas(res: Response, maksByte: number): Promise<string> {
  if (!res.body) return '';
  const dec = new TextDecoder();
  let teks = '';
  let total = 0;
  const reader = res.body.getReader();
  try {
    while (total < maksByte) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      teks += dec.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return teks.slice(0, maksByte);
}

/** Alasan mati dari kode status HTTP >= 400. */
export function alasanDariKodeHttp(k: number): AlasanMati {
  if (k === 403) return 'http-403';
  if (k === 429) return 'http-429';
  return k >= 500 ? 'http-5xx' : 'http-4xx';
}

/**
 * Sebab galat fetch yang bisa dibedakan: DNS (kode `ENOTFOUND`/`EAI_AGAIN` atau pesan getaddrinfo) dan batas waktu.
 * Bentuk `code` galat fetch Bun untuk DNS belum terverifikasi di mesin nyata; yang diuji hanya objek galat sintetis.
 */
export function sebabGalatFetch(e: unknown): 'dns' | 'batas-waktu' | null {
  const code = (e as { code?: unknown } | null)?.code;
  const teks = e instanceof Error ? e.message : '';
  if (
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    /ENOTFOUND|EAI_AGAIN|getaddrinfo|resolve host/i.test(teks)
  )
    return 'dns';
  if (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError'))
    return 'batas-waktu';
  return null;
}

/** Satu GET teks daftar putar. Galat HANYA berupa kategori (tidak membawa URL/pesan asli). */
export async function periksaDaftarPutar(url: string, o: OpsiPeriksa = {}): Promise<HasilPeriksa> {
  const f = o.fetchFn ?? fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 8000);
  try {
    const ambil = (h: Record<string, string>) =>
      f(url, {
        signal: ctl.signal,
        headers: {
          'user-agent': 'pemeriksa-cctv/1.0',
          accept: 'application/vnd.apple.mpegurl,*/*',
          ...h,
        },
      });
    let header = o.header ? headerKeFetch(o.header) : headerFetch(o.kameraId);
    let res = await ambil(header);
    let cobaReferer = false;
    let refererOtomatis: string | undefined;
    if (res.status === 403 && o.cobaReferer !== false && !header.referer && !header.origin) {
      await res.body?.cancel().catch(() => {});
      const asal = new URL(url).origin;
      header = { ...header, referer: asal, origin: asal };
      cobaReferer = true;
      res = await ambil(header);
      if (res.status < 400) refererOtomatis = asal;
    }
    const tambahan = cobaReferer
      ? { cobaReferer, ...(refererOtomatis ? { refererOtomatis } : {}) }
      : {};
    if (res.status >= 400) {
      return {
        hidup: false,
        alasan: alasanDariKodeHttp(res.status),
        kodeHttp: res.status,
        fakta: null,
        ...tambahan,
      };
    }
    const fakta = parseDaftarPutar(await bacaTeksTerbatas(res, o.maksByte ?? 256 * 1024));
    if (fakta.jenis === 'rusak')
      return {
        hidup: false,
        alasan: 'bukan-daftar-putar',
        kodeHttp: res.status,
        fakta: null,
        ...(cobaReferer ? { cobaReferer } : {}),
      };
    return { hidup: true, alasan: null, kodeHttp: res.status, fakta, ...tambahan };
  } catch (e) {
    const abort = ctl.signal.aborted || (e instanceof Error && e.name === 'AbortError');
    return {
      hidup: false,
      alasan: abort ? 'batas-waktu' : (sebabGalatFetch(e) ?? 'jaringan'),
      kodeHttp: null,
      fakta: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export interface EntriPilihan {
  id: string;
  lokasi: string;
  nama: string;
  status: 'hidup' | 'mati';
  alasan: AlasanMati | null;
  kodeHttp: number | null;
  fakta: FaktaDaftarPutar | null;
}

export interface OpsiPilih {
  n: number;
  seed: number;
  /** Total percobaan maksimum = n * faktorCadangan (kamera mati diganti kandidat berikutnya). */
  faktorCadangan?: number;
  /** Kamera yang dipaksa masuk: diperiksa lebih dulu, tidak dihitung ke `n`, dan dibuang dari kandidat acak. */
  wajib?: BarisCctv[];
  jedaMs?: number;
  periksa?: (url: string) => Promise<HasilPeriksa>;
  tidur?: (ms: number) => Promise<void>;
  log?: (teks: string) => void;
}

/** Periksa kandidat berurutan (1 GET per kamera) sampai `n` hidup atau batas percobaan. Hanya `id` di log. */
export async function pilihKamera(kandidat: BarisCctv[], o: OpsiPilih): Promise<EntriPilihan[]> {
  const periksa = o.periksa ?? ((u: string) => periksaDaftarPutar(u));
  const tidur = o.tidur ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const batas = o.n * (o.faktorCadangan ?? 3);
  const wajib = o.wajib ?? [];
  const idWajib = new Set(wajib.map((w) => w.id));
  const urut = [
    ...wajib,
    ...sampelBedaLokasi(
      kandidat.filter((k) => !idWajib.has(k.id)),
      batas,
      o.seed,
    ),
  ];
  const hasil: EntriPilihan[] = [];
  let hidup = 0;
  for (const k of urut) {
    if (hidup >= o.n && !idWajib.has(k.id)) break;
    if (hasil.length > 0) await tidur(o.jedaMs ?? 500);
    const r = await periksa(k.url);
    if (r.hidup && !idWajib.has(k.id)) hidup++;
    hasil.push({
      id: k.id,
      lokasi: k.lokasi,
      nama: k.nama,
      status: r.hidup ? 'hidup' : 'mati',
      alasan: r.alasan,
      kodeHttp: r.kodeHttp,
      fakta: r.fakta,
    });
    o.log?.(`kamera ${k.id}: ${r.hidup ? 'hidup' : `mati (${r.alasan})`}`);
  }
  return hasil;
}

export interface RingkasPilihan {
  dibuat: string;
  seed: number;
  jumlahCsv: number;
  jumlahKandidat: number;
  diperiksa: number;
  hidup: number;
  kamera: EntriPilihan[];
  [lain: string]: unknown;
}

/** Urai teks berkas pilihan lama untuk `--gabung`. Melempar galat jelas bila bukan JSON dengan larik `kamera`. */
export function uraiPilihanLama(teks: string): RingkasPilihan {
  let m: unknown;
  try {
    m = JSON.parse(teks);
  } catch {
    throw new Error('berkas --out bukan JSON valid; --gabung dibatalkan (berkas tidak diubah)');
  }
  const o = m as Record<string, unknown> | null;
  if (typeof o !== 'object' || o === null || !Array.isArray(o.kamera))
    throw new Error(
      'berkas --out tidak memuat larik "kamera"; --gabung dibatalkan (berkas tidak diubah)',
    );
  for (const e of o.kamera) {
    if (typeof e !== 'object' || e === null || typeof (e as { id?: unknown }).id !== 'string')
      throw new Error(
        'berkas --out punya entri kamera tanpa id; --gabung dibatalkan (berkas tidak diubah)',
      );
  }
  return o as RingkasPilihan;
}

/**
 * Gabungkan hasil periksa baru ke ringkasan lama: entri lama dipertahankan apa adanya (urutan tetap), entri berid sama
 * diganti di tempatnya, id baru ditambahkan di akhir. Id ganda di lama/baru dikurangi menjadi satu (yang pertama/terakhir
 * untuk baru). Metadata lama dipertahankan; `dibuat`, `diperiksa`, dan `hidup` dihitung ulang.
 */
export function gabungkanPilihan(
  lama: RingkasPilihan,
  baru: EntriPilihan[],
  meta: { dibuat: string; jumlahCsv: number; jumlahKandidat: number },
): RingkasPilihan {
  const peta = new Map(baru.map((b) => [b.id, b]));
  const dipakai = new Set<string>();
  const kamera: EntriPilihan[] = [];
  for (const e of lama.kamera) {
    if (dipakai.has(e.id)) continue;
    dipakai.add(e.id);
    kamera.push(peta.get(e.id) ?? e);
  }
  for (const [id, b] of peta) if (!dipakai.has(id)) kamera.push(b);
  return {
    ...lama,
    dibuat: meta.dibuat,
    jumlahCsv: meta.jumlahCsv,
    jumlahKandidat: meta.jumlahKandidat,
    diperiksa: kamera.length,
    hidup: kamera.filter((k) => k.status === 'hidup').length,
    kamera,
  };
}

/** Tulis atomik: berkas sementara di folder yang sama, lalu rename. */
export function tulisAtomik(jalur: string, isi: string): void {
  const tmp = `${jalur}.tmp-${process.pid}`;
  writeFileSync(tmp, isi);
  renameSync(tmp, jalur);
}

function argumenSemua(nama: string): string[] {
  const hasil: string[] = [];
  process.argv.forEach((a, i) => {
    if (a === `--${nama}` && process.argv[i + 1]) hasil.push(process.argv[i + 1]);
  });
  return hasil;
}

function argumen(nama: string, bawaan: string): string {
  const i = process.argv.indexOf(`--${nama}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : bawaan;
}

if (import.meta.main) {
  const akar = resolve(import.meta.dir, '../..');
  const jalurCsv = resolve(
    argumen('csv', process.env.DETEKSI_DAFTAR_CCTV?.trim() || resolve(akar, 'urlcctv.csv')),
  );
  const gabung = process.argv.includes('--gabung');
  const n = Number(argumen('n', gabung ? '0' : '5'));
  const seed = Number(argumen('seed', '1'));
  const keluar = resolve(argumen('out', resolve(import.meta.dir, '../storage/cctv-pilihan.json')));
  // Baca berkas lama SEBELUM memeriksa kamera: galat jelas dan tidak menimpa apa pun.
  let lama: RingkasPilihan | null = null;
  if (gabung) {
    let teks: string;
    try {
      teks = readFileSync(keluar, 'utf8');
    } catch {
      throw new Error('berkas --out tidak ada/tak terbaca; --gabung butuh berkas yang sudah ada');
    }
    lama = uraiPilihanLama(teks);
  }
  const baris = parseCsv(await Bun.file(jalurCsv).text()).map(keBaris);
  const kandidat = saringPersimpangan(baris);
  console.log(`CSV: ${baris.length} kamera; persimpangan HLS: ${kandidat.length}`);
  const wajib = pilihWajib(baris, uraiId(argumenSemua('tambah')));
  const terpilih = await pilihKamera(kandidat, {
    n,
    wajib,
    seed,
    jedaMs: Number(argumen('jeda', '500')),
    log: (t) => console.log(t),
  });
  mkdirSync(dirname(keluar), { recursive: true });
  const ringkas: RingkasPilihan = lama
    ? gabungkanPilihan(lama, terpilih, {
        dibuat: new Date().toISOString(),
        jumlahCsv: baris.length,
        jumlahKandidat: kandidat.length,
      })
    : {
        dibuat: new Date().toISOString(),
        seed,
        jumlahCsv: baris.length,
        jumlahKandidat: kandidat.length,
        diperiksa: terpilih.length,
        hidup: terpilih.filter((t) => t.status === 'hidup').length,
        kamera: terpilih,
      };
  tulisAtomik(keluar, `${JSON.stringify(ringkas, null, 2)}\n`);
  console.log(
    `${gabung ? `gabung: ${lama?.kamera.length ?? 0} lama, ${terpilih.length} diperiksa; ` : ''}diperiksa ${ringkas.diperiksa}, hidup ${ringkas.hidup}; ditulis ke ${keluar}`,
  );
}
