/**
 * Logika murni pengukuran klip (diangkat dari `tools/ukur-masuk-sisi-logika.ts`, plan 2026-12-01 bagian D/E): parser
 * `ground_truth.csv`, ringkasan per menit per jenis dari daftar kejadian, pencocokan dengan hitungan manual, dan
 * ringkasan selisih. Tanpa ffmpeg/ONNX, diuji dengan data sintetis (`tests/tools/ukur-masuk-sisi.test.ts`).
 *
 * Format GT (`latih/PANDUAN.md` bagian B): `klip, menit, jenis, masuk, masuk_sisi, keluar, antre, catatan`.
 * Kolom `masuk_sisi` boleh tidak ada (format lama). `antre` = jumlah di zona pada detik ke-30 menit itu.
 */

export const JENIS_GT = ['motor', 'mobil', 'bus', 'truk', 'sepeda', 'becak', 'bentor'] as const;
export type JenisGt = (typeof JENIS_GT)[number];

export const CATATAN_PEMBANDING = 'Angka pembanding, bukan akurasi (tanpa hitungan manual).';
/** Detik dalam menit tempat antrean disampel (sama dengan definisi `antre` di PANDUAN B). */
export const DETIK_SAMPEL_ANTRE = 30;

/** Nama jenis (dashboard atau GT) -> jenis GT; pikap = mobil; tak dikenal (mis. `lainnya`) = null. */
export function jenisGt(nama: string): JenisGt | null {
  const n = nama.trim().toLowerCase();
  if (n === 'pikap' || n === 'pickup') return 'mobil';
  return (JENIS_GT as readonly string[]).includes(n) ? (n as JenisGt) : null;
}

// ---------------------------------------------------------------------------------------------------------------
// Parser GT
// ---------------------------------------------------------------------------------------------------------------

export interface BarisGt {
  klip: string;
  menit: number;
  jenis: JenisGt;
  masuk: number | null;
  /** null = kolom `masuk_sisi` tidak ada atau kosong. */
  masukSisi: number | null;
  keluar: number | null;
  antre: number | null;
  catatan: string;
}

export interface HasilGt {
  baris: BarisGt[];
  /** Kolom `masuk_sisi` ada di berkas (format baru). */
  adaMasukSisi: boolean;
}

/** CSV sederhana: koma, tanda kutip ganda (`""` = satu kutip), CRLF/LF; baris kosong dibuang. */
export function uraiCsv(teks: string): string[][] {
  const hasil: string[][] = [];
  let baris: string[] = [];
  let sel = '';
  let kutip = false;
  const s = teks.replace(/^﻿/, '');
  const tutupBaris = () => {
    baris.push(sel);
    sel = '';
    if (baris.some((x) => x.trim() !== '')) hasil.push(baris);
    baris = [];
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (kutip) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          sel += '"';
          i++;
        } else kutip = false;
      } else sel += c;
    } else if (c === '"') kutip = true;
    else if (c === ',') {
      baris.push(sel);
      sel = '';
    } else if (c === '\n') tutupBaris();
    else if (c !== '\r') sel += c;
  }
  if (sel !== '' || baris.length) tutupBaris();
  return hasil;
}

function angka(nilai: string | undefined, kolom: string, no: number): number | null {
  const v = (nilai ?? '').trim();
  if (v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0)
    throw new Error(
      `GT baris ${no}: kolom ${kolom} bukan bilangan bulat >= 0 ("${v.slice(0, 20)}")`,
    );
  return n;
}

/** Teks CSV GT -> baris terstruktur. Melempar Error (Indonesia) dengan nomor baris bila tidak sah. */
export function parseGt(teks: string): HasilGt {
  const baris = uraiCsv(teks);
  const kepala = baris[0]?.map((k) => k.trim().toLowerCase());
  if (!kepala) throw new Error('GT kosong');
  const wajib = ['klip', 'menit', 'jenis', 'masuk', 'keluar', 'antre'];
  const hilang = wajib.filter((k) => !kepala.includes(k));
  if (hilang.length) throw new Error(`GT: kolom wajib tidak ada: ${hilang.join(', ')}`);
  const idx = (k: string) => kepala.indexOf(k);
  const adaMasukSisi = kepala.includes('masuk_sisi');
  const lihat = new Set<string>();
  const hasil: BarisGt[] = [];
  for (let r = 1; r < baris.length; r++) {
    const b = baris[r] as string[];
    const no = r + 1;
    const ambil = (k: string) => (idx(k) >= 0 ? b[idx(k)] : undefined);
    const klip = (ambil('klip') ?? '').trim();
    if (!klip) throw new Error(`GT baris ${no}: klip kosong`);
    const menit = angka(ambil('menit'), 'menit', no);
    if (menit === null) throw new Error(`GT baris ${no}: menit kosong`);
    const jenis = jenisGt(ambil('jenis') ?? '');
    if (!jenis)
      throw new Error(
        `GT baris ${no}: jenis tidak dikenal ("${(ambil('jenis') ?? '').slice(0, 20)}")`,
      );
    const kunci = `${klip}|${menit}|${jenis}`;
    if (lihat.has(kunci))
      throw new Error(`GT baris ${no}: ganda untuk ${klip} menit ${menit} ${jenis}`);
    lihat.add(kunci);
    hasil.push({
      klip,
      menit,
      jenis,
      masuk: angka(ambil('masuk'), 'masuk', no),
      masukSisi: adaMasukSisi ? angka(ambil('masuk_sisi'), 'masuk_sisi', no) : null,
      keluar: angka(ambil('keluar'), 'keluar', no),
      antre: angka(ambil('antre'), 'antre', no),
      catatan: (ambil('catatan') ?? '').trim(),
    });
  }
  return { baris: hasil, adaMasukSisi };
}

// ---------------------------------------------------------------------------------------------------------------
// Ringkasan per menit per jenis dari kejadian
// ---------------------------------------------------------------------------------------------------------------

export type Via = 'garis' | 'sisi' | 'tepi';

export interface Kejadian {
  /** Detik waktu video (indeks frame x stride / fps). */
  detik: number;
  menit: number;
  arah: 'masuk' | 'keluar';
  /** Asal masuk; keluar selalu `garis` (garis berhenti). */
  via: Via;
  /** Jenis dashboard apa adanya (bisa `lainnya`). */
  jenis: string;
  id: number;
  zona: string;
}

export interface BarisUkur {
  menit: number;
  /** Jenis GT, atau nama dashboard di luar GT (mis. `lainnya`). */
  jenis: string;
  masukGaris: number;
  masukSisi: number;
  masukTepi: number;
  keluar: number;
  /** Jumlah di zona pada detik ke-30 menit itu (null = menit tidak sempat disampel). */
  antre: number | null;
}

export interface TabelUkur {
  baris: BarisUkur[];
  /** Menit yang disampel antreannya. */
  menitAntre: number[];
  /** Menit yang tercakup klip penuh (60 detik) tanpa terpotong. */
  menitPenuh: number[];
  /** Menit yang tercakup sebagian (klip berakhir di tengah menit). */
  menitParsial: number[];
}

const kunciJenis = (j: string) => jenisGt(j) ?? j.trim().toLowerCase();

/** Kejadian + sampel antre (menit -> jenis -> jumlah) + durasi klip -> tabel per menit per jenis. */
export function ringkasMenit(
  kejadian: readonly Kejadian[],
  sampelAntre: ReadonlyMap<number, Readonly<Record<string, number>>>,
  durasiDetik: number,
): TabelUkur {
  const peta = new Map<string, BarisUkur>();
  const ambil = (menit: number, jenis: string): BarisUkur => {
    const k = `${menit}|${jenis}`;
    let b = peta.get(k);
    if (!b) {
      b = { menit, jenis, masukGaris: 0, masukSisi: 0, masukTepi: 0, keluar: 0, antre: null };
      peta.set(k, b);
    }
    return b;
  };
  for (const e of kejadian) {
    const b = ambil(e.menit, kunciJenis(e.jenis));
    if (e.arah === 'keluar') b.keluar++;
    else if (e.via === 'sisi') b.masukSisi++;
    else if (e.via === 'tepi') b.masukTepi++;
    else b.masukGaris++;
  }
  const menitAntre = [...sampelAntre.keys()].sort((a, b) => a - b);
  for (const m of menitAntre) {
    for (const [j, n] of Object.entries(sampelAntre.get(m) ?? {})) {
      const b = ambil(m, kunciJenis(j));
      b.antre = (b.antre ?? 0) + n;
    }
  }
  // Menit yang disampel: jenis tanpa baris dianggap 0 (null hanya untuk menit yang tidak disampel).
  for (const b of peta.values()) if (b.antre === null && menitAntre.includes(b.menit)) b.antre = 0;
  const jumlahMenit = Math.ceil(durasiDetik / 60);
  const menitPenuh: number[] = [];
  const menitParsial: number[] = [];
  for (let m = 0; m < jumlahMenit; m++)
    (durasiDetik >= (m + 1) * 60 - 1 ? menitPenuh : menitParsial).push(m);
  const baris = [...peta.values()].sort(
    (a, b) => a.menit - b.menit || (a.jenis < b.jenis ? -1 : a.jenis > b.jenis ? 1 : 0),
  );
  return { baris, menitAntre, menitPenuh, menitParsial };
}

// ---------------------------------------------------------------------------------------------------------------
// Pencocokan dengan GT
// ---------------------------------------------------------------------------------------------------------------

export type Metrik = 'masuk' | 'masukSisi' | 'masukTotal' | 'keluar' | 'antre';
export const METRIK: readonly Metrik[] = ['masuk', 'masukSisi', 'masukTotal', 'keluar', 'antre'];

export interface BarisBanding {
  klip: string;
  menit: number;
  jenis: JenisGt;
  metrik: Metrik;
  gt: number;
  ukur: number;
  /** ukur - gt (positif = mesin kelebihan). */
  selisih: number;
}

export interface RingkasMetrik {
  /** Jumlah baris (menit x jenis) yang dibandingkan. */
  n: number;
  totalGt: number;
  totalUkur: number;
  selisihTotal: number;
  galatAbsolut: number;
  /** galatAbsolut / n. */
  mae: number;
  /** totalUkur / totalGt; null bila totalGt = 0. */
  rasioTerdeteksi: number | null;
}

export interface HasilBanding {
  klip: string;
  adaMasukSisi: boolean;
  baris: BarisBanding[];
  ringkas: Partial<Record<Metrik, RingkasMetrik>>;
  /** Baris GT yang dilewati karena menitnya di luar rekaman yang diputar. */
  barisGtDiluarKlip: number;
  /** Menit GT yang hanya tercakup sebagian oleh klip (bandingkan dengan hati-hati). */
  menitParsial: number[];
  /** Jumlah (jenis di luar GT, mis. `lainnya`) yang terdeteksi dan tidak dibandingkan. */
  diluarGt: { masuk: number; keluar: number };
}

/**
 * Cocokkan tabel ukur dengan GT satu klip, per menit per jenis. Definisi metrik:
 *  - `masuk`      : GT `masuk` vs masuk lewat garis masuk;
 *  - `masukSisi`  : GT `masuk_sisi` vs masuk lewat sisi zona + lahir dekat tepi (hanya bila kolom ada);
 *  - `masukTotal` : GT `masuk` (+ `masuk_sisi` bila ada) vs semua masuk;
 *  - `keluar`, `antre` (detik ke-30; menit yang tidak disampel dilewati).
 * Jenis/menit yang tidak ada di tabel ukur dianggap 0.
 */
export function bandingkan(gt: HasilGt, tabel: TabelUkur, klip: string): HasilBanding {
  const lihat = new Map(tabel.baris.map((b) => [`${b.menit}|${b.jenis}`, b] as const));
  const dicakup = new Set([...tabel.menitPenuh, ...tabel.menitParsial]);
  const baris: BarisBanding[] = [];
  let diluar = 0;
  const tambah = (g: BarisGt, metrik: Metrik, nilaiGt: number | null, ukur: number) => {
    if (nilaiGt === null) return;
    baris.push({
      klip,
      menit: g.menit,
      jenis: g.jenis,
      metrik,
      gt: nilaiGt,
      ukur,
      selisih: ukur - nilaiGt,
    });
  };
  const menitParsial = new Set<number>();
  for (const g of gt.baris) {
    if (g.klip !== klip) continue;
    if (!dicakup.has(g.menit)) {
      diluar++;
      continue;
    }
    if (tabel.menitParsial.includes(g.menit)) menitParsial.add(g.menit);
    const u = lihat.get(`${g.menit}|${g.jenis}`);
    const garis = u?.masukGaris ?? 0;
    const sisi = (u?.masukSisi ?? 0) + (u?.masukTepi ?? 0);
    tambah(g, 'masuk', g.masuk, garis);
    if (gt.adaMasukSisi) tambah(g, 'masukSisi', g.masukSisi, sisi);
    if (g.masuk !== null || g.masukSisi !== null)
      tambah(g, 'masukTotal', (g.masuk ?? 0) + (g.masukSisi ?? 0), garis + sisi);
    tambah(g, 'keluar', g.keluar, u?.keluar ?? 0);
    if (tabel.menitAntre.includes(g.menit)) tambah(g, 'antre', g.antre, u?.antre ?? 0);
  }
  const ringkas: Partial<Record<Metrik, RingkasMetrik>> = {};
  for (const m of METRIK) {
    const b = baris.filter((x) => x.metrik === m);
    if (!b.length) continue;
    const totalGt = b.reduce((a, x) => a + x.gt, 0);
    const totalUkur = b.reduce((a, x) => a + x.ukur, 0);
    const galatAbsolut = b.reduce((a, x) => a + Math.abs(x.selisih), 0);
    ringkas[m] = {
      n: b.length,
      totalGt,
      totalUkur,
      selisihTotal: totalUkur - totalGt,
      galatAbsolut,
      mae: Math.round((galatAbsolut / b.length) * 100) / 100,
      rasioTerdeteksi: totalGt > 0 ? Math.round((totalUkur / totalGt) * 1000) / 1000 : null,
    };
  }
  const luar = { masuk: 0, keluar: 0 };
  for (const b of tabel.baris)
    if (!jenisGt(b.jenis)) {
      luar.masuk += b.masukGaris + b.masukSisi + b.masukTepi;
      luar.keluar += b.keluar;
    }
  return {
    klip,
    adaMasukSisi: gt.adaMasukSisi,
    baris,
    ringkas,
    barisGtDiluarKlip: diluar,
    menitParsial: [...menitParsial].sort((a, b) => a - b),
    diluarGt: luar,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Keluaran
// ---------------------------------------------------------------------------------------------------------------

export const HEADER_CSV_UKUR = 'varian,menit,jenis,masuk_garis,masuk_sisi,masuk_tepi,keluar,antre';

function selCsv(v: string | number | null): string {
  if (v === null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV per menit per jenis untuk beberapa varian (kolom `antre` kosong bila menit tidak disampel). */
export function csvUkur(varian: ReadonlyArray<{ nama: string; tabel: TabelUkur }>): string {
  const baris = [HEADER_CSV_UKUR];
  for (const v of varian)
    for (const b of v.tabel.baris)
      baris.push(
        [v.nama, b.menit, b.jenis, b.masukGaris, b.masukSisi, b.masukTepi, b.keluar, b.antre]
          .map(selCsv)
          .join(','),
      );
  return `${baris.join('\n')}\n`;
}

export const HEADER_CSV_KEJADIAN = 'varian,waktu,detik,menit,arah,via,jenis,id_track,zona';

export const formatWaktu = (detik: number): string => {
  const d = Math.max(0, detik);
  const m = Math.floor(d / 60);
  return `${m}:${(d - m * 60).toFixed(1).padStart(4, '0')}`;
};

export function csvKejadian(
  varian: ReadonlyArray<{ nama: string; kejadian: readonly Kejadian[] }>,
): string {
  const baris = [HEADER_CSV_KEJADIAN];
  for (const v of varian)
    for (const e of v.kejadian)
      baris.push(
        [
          v.nama,
          formatWaktu(e.detik),
          Math.round(e.detik * 10) / 10,
          e.menit,
          e.arah,
          e.via,
          e.jenis,
          e.id,
          e.zona,
        ]
          .map(selCsv)
          .join(','),
      );
  return `${baris.join('\n')}\n`;
}

/** Ringkasan satu baris per metrik untuk konsol. */
export function barisRingkas(nama: string, h: HasilBanding): string[] {
  const hasil: string[] = [];
  for (const m of METRIK) {
    const r = h.ringkas[m];
    if (!r) continue;
    hasil.push(
      `${nama} | ${m}: GT ${r.totalGt}, ukur ${r.totalUkur}, selisih ${r.selisihTotal >= 0 ? '+' : ''}${r.selisihTotal}, galat abs ${r.galatAbsolut} (rata ${r.mae}/baris, n=${r.n}), rasio ${r.rasioTerdeteksi ?? '-'}`,
    );
  }
  return hasil;
}
