/**
 * Logika murni Layar pantau simpang (S6 plan `plan/2026-12-09-simpang-layar-pantau.md`): klien live simpang
 * (`/api/app/live-simpang`), peta kode galat -> teks Indonesia, tata letak tile menurut arah, format angka/null,
 * warna tingkat kemacetan, penanda tile basi, dan penjadwal poll yang berhenti saat tab tersembunyi.
 * Tanpa React; diuji di `tests/simpang-layar.test.ts`. Tidak pernah memuat alamat CCTV.
 */
import type { StatusKoleksi } from '@server/deteksi/koleksi-live';
import {
  type Arah,
  GalatApp,
  NAMA_ARAH,
  type RingkasanKakiPantau,
  type RingkasanPantau,
  type TingkatMacet,
} from './api';

/** Status `GET/POST /api/app/live-simpang`; `bolehHenti` = peminta super-admin atau pemulai (tanpa identitas). */
export type StatusLiveSimpang = StatusKoleksi & { bolehHenti?: boolean };

// ---------------------------------------------------------------- peta kode galat

const PESAN_LIVE: Record<string, string> = {
  SIMPANG_AKTIF:
    'Live simpang sedang berjalan, jadi live satu kamera tidak bisa dimulai. Hentikan live simpang dulu.',
  SIMPANG_LAIN_AKTIF:
    'Simpang lain sedang dipantau. Hanya satu simpang yang bisa dipantau pada satu waktu.',
  LIVE_KAMERA_AKTIF:
    'Live satu kamera (halaman kamera atau rekam Latih) sedang berjalan. Hentikan sesi itu dulu.',
  LIVE_SIBUK: 'Live simpang sedang sibuk dimulai/dihentikan. Coba lagi beberapa detik lagi.',
  SESI_SIBUK: 'Salah satu kamera sedang dipakai sesi lain. Tunggu sesi itu selesai.',
  KAMERA_SIBUK: 'Salah satu kamera sedang dipakai (mis. membuat gambar latar). Coba lagi nanti.',
  SERVER_SIBUK:
    'Server sedang menjalankan tugas berat (latih, simulasi, atau banding). Coba lagi nanti.',
  HOST_DILARANG: 'Alamat salah satu kamera simpang ini tidak diizinkan server. Hubungi pengelola.',
  SIMPANG_TANPA_KAMERA: 'Simpang ini belum punya kamera berarah (U/T/S/B). Atur kaki simpang dulu.',
  MODEL_TIDAK_ADA: 'Berkas model deteksi belum ada di server. Hubungi pengelola.',
  MODEL_GAGAL: 'Model deteksi tidak bisa dimuat di server.',
  BATAS_KAMERA: 'Jumlah kamera melebihi batas yang sanggup dipantau server ini sekaligus.',
  SIMPANG_TIDAK_ADA: 'Simpang tidak ditemukan.',
  SIMPANG_TIDAK_VALID: 'ID simpang tidak valid.',
  KAMERA_BUKAN_SIMPANG: 'Kamera ini tidak sedang dipantau di simpang ini.',
  SIMPANG_TIDAK_AKTIF: 'Live simpang ini belum dimulai.',
  KAMERA_BERHENTI: 'Sesi kamera ini sudah berhenti.',
  TIDAK_AKTIF: 'Simpang ini tidak sedang dipantau.',
  PRIVASI_TIDAK_VALID: 'Konfigurasi area privasi kamera ini tidak valid; tampilan ditolak.',
  DATA_TIDAK_VALID: 'Permintaan tidak valid.',
  FORBIDDEN: 'Anda tidak berhak melakukan ini (hanya super-admin atau yang memulai).',
  UNAUTHORIZED: 'Sesi berakhir, masuk lagi.',
  KLIEN_PUTUS: 'Koneksi ke server terputus.',
  LIVE_GALAT: 'Live simpang tidak bisa diproses. Coba lagi.',
  TERLALU_SERING: 'Terlalu sering. Tunggu sebentar lalu coba lagi.',
};

/** Teks Indonesia untuk kode galat live simpang. Kode asing = pesan umum (pesan server tidak dipantulkan). */
export function teksGalatLive(kode: string | null | undefined, status?: number): string {
  if (kode && PESAN_LIVE[kode]) return PESAN_LIVE[kode];
  if (status === 401) return PESAN_LIVE.UNAUTHORIZED as string;
  if (status === 403) return PESAN_LIVE.FORBIDDEN as string;
  if (status === 429) return PESAN_LIVE.TERLALU_SERING as string;
  return 'Permintaan gagal. Coba lagi.';
}

/** Teks galat dari objek galat apa pun (GalatApp memakai kodenya). */
export function teksGalatDari(e: unknown): string {
  return e instanceof GalatApp ? teksGalatLive(e.code, e.status) : teksGalatLive(null);
}

// ---------------------------------------------------------------- klien HTTP

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

async function panggil<T>(f: Fetch, method: string, jalur: string, badan?: unknown): Promise<T> {
  const res = await f(jalur, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: badan === undefined ? undefined : { 'content-type': 'application/json' },
    body: badan === undefined ? undefined : JSON.stringify(badan),
  });
  if (!res.ok) {
    let kode = 'GALAT';
    try {
      const b = (await res.json()) as { code?: string };
      if (typeof b.code === 'string') kode = b.code;
    } catch {}
    throw new GalatApp(res.status, kode, 'Permintaan gagal.');
  }
  return (await res.json()) as T;
}

/** Klien `/api/app/live-simpang`. `status()` memperpanjang sewa simpang yang aktif (panggil hanya bila perlu). */
export function buatApiLiveSimpang(f: Fetch = (i, o) => fetch(i, o)) {
  const enc = encodeURIComponent;
  return {
    status: () => panggil<StatusLiveSimpang>(f, 'GET', '/api/app/live-simpang'),
    mulai: (simpangId: string, ganti = false) =>
      panggil<StatusLiveSimpang>(
        f,
        'POST',
        `/api/app/live-simpang/${enc(simpangId)}`,
        ganti ? { ganti: true } : {},
      ),
    henti: (simpangId: string) =>
      panggil<{ ok: true }>(f, 'DELETE', `/api/app/live-simpang/${enc(simpangId)}`),
  };
}

// ---------------------------------------------------------------- tata letak tile

export interface KakiTile {
  arah: Arah;
  kameraId: string;
  nama: string | null;
}

/** Satu tile desktop: posisi grid 1-based (baris, kolom) setelah baris/kolom kosong dirapatkan. */
export type SlotTile = { arah: Arah; kaki: KakiTile; baris: number; kolom: number };

/** Posisi dasar 2x2 searah jarum jam mulai kiri atas: U kiri atas, T kanan atas, S kanan bawah, B kiri bawah. */
const POSISI: Record<Arah, [number, number]> = { U: [1, 1], T: [1, 2], B: [2, 1], S: [2, 2] };

/**
 * Desktop: HANYA kaki yang ada (S7; 4 kaki = 4 tile, 3 = 3, tanpa kotak pengganti arah kosong). Posisi mengikuti arah
 * pada grid 2x2 (U kiri atas, T kanan atas, S kanan bawah, B kiri bawah); baris atau kolom yang seluruhnya kosong
 * dirapatkan (mis. hanya T dan S = satu kolom). Urut baris (U, T, B, S). Kaki tanpa arah tidak ditampilkan (live
 * simpang hanya memantau kaki berarah). Arah ganda: yang pertama dipakai.
 */
export function susunTileDesktop(
  kaki: Array<{ arah: string | null; kameraId: string; nama?: string | null }>,
): SlotTile[] {
  const per = new Map<Arah, KakiTile>();
  for (const k of kaki) {
    if (k.arah !== 'U' && k.arah !== 'T' && k.arah !== 'S' && k.arah !== 'B') continue;
    if (!per.has(k.arah))
      per.set(k.arah, { arah: k.arah, kameraId: k.kameraId, nama: k.nama ?? null });
  }
  const ada = (['U', 'T', 'B', 'S'] as Arah[]).filter((a) => per.has(a));
  const baris = [...new Set(ada.map((a) => POSISI[a][0]))].sort((x, y) => x - y);
  const kolom = [...new Set(ada.map((a) => POSISI[a][1]))].sort((x, y) => x - y);
  return ada.map((arah) => ({
    arah,
    kaki: per.get(arah) as KakiTile,
    baris: baris.indexOf(POSISI[arah][0]) + 1,
    kolom: kolom.indexOf(POSISI[arah][1]) + 1,
  }));
}

/** Jumlah kolom grid desktop (1 atau 2; 0 bila tanpa kaki). */
export function jumlahKolom(slot: SlotTile[]): number {
  return Math.max(0, ...slot.map((s) => s.kolom));
}

/** Ponsel: satu kolom, urut U, T, S, B, hanya arah yang punya kamera. */
export function susunTileSeluler(
  kaki: Array<{ arah: string | null; kameraId: string; nama?: string | null }>,
): KakiTile[] {
  const slot = susunTileDesktop(kaki);
  return (['U', 'T', 'S', 'B'] as Arah[]).flatMap((a) => {
    const s = slot.find((x) => x.arah === a)?.kaki;
    return s ? [s] : [];
  });
}

type KakiLive = {
  arah: string | null;
  kameraId: string;
  nama?: string | null;
  live?: { disesi: boolean };
};

/**
 * Kamera yang BOLEH membuka WebSocket tile: hanya yang benar-benar digambar dan sedang bersesi di live simpang.
 * Desktop = kamera di slot 2x2 (arah ganda/tanpa arah tidak digambar, jadi tidak dialirkan). Ponsel = hanya kamera
 * terpilih (bawaan: kaki pertama urut U, T, S, B).
 */
export function idTileDialirkan(
  kaki: KakiLive[],
  opsi: { seluler: boolean; terpilih: string | null },
): string[] {
  const disesi = new Set(kaki.filter((k) => k.live?.disesi).map((k) => k.kameraId));
  if (opsi.seluler) {
    const urut = susunTileSeluler(kaki);
    const pilih = urut.find((k) => k.kameraId === opsi.terpilih) ?? urut[0];
    return pilih && disesi.has(pilih.kameraId) ? [pilih.kameraId] : [];
  }
  return susunTileDesktop(kaki).flatMap((s) =>
    disesi.has(s.kaki.kameraId) ? [s.kaki.kameraId] : [],
  );
}

export function labelTile(k: KakiTile): string {
  return `${NAMA_ARAH[k.arah]}${k.nama ? ` · ${k.nama}` : ''}`;
}

// ---------------------------------------------------------------- format angka

const fmt0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });
const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

export const STRIP = '—';

/** Nilai tampil + alasan (tooltip) bila kosong. `null`/NaN = "—". */
export interface NilaiTampil {
  teks: string;
  kosong: boolean;
  alasan: string | null;
}

export function nilai(
  n: number | null | undefined,
  opsi: { satuan?: string; desimal?: 0 | 1; alasan?: string | null } = {},
): NilaiTampil {
  if (n === null || n === undefined || !Number.isFinite(n))
    return { teks: STRIP, kosong: true, alasan: opsi.alasan ?? 'Belum ada data.' };
  const f = opsi.desimal === 1 ? fmt1 : fmt0;
  return {
    teks: `${f.format(n)}${opsi.satuan ? ` ${opsi.satuan}` : ''}`,
    kosong: false,
    alasan: null,
  };
}

/** Persen (0-100) dibulatkan, "—" bila null. */
export function persen(n: number | null | undefined, alasan?: string | null): NilaiTampil {
  if (n === null || n === undefined || !Number.isFinite(n))
    return { teks: STRIP, kosong: true, alasan: alasan ?? 'Belum ada data.' };
  return { teks: `${Math.round(n)}%`, kosong: false, alasan: null };
}

/** Lama macet dalam menit: "0 mnt", "12 mnt", "1 j 5 mnt". */
export function lamaMacet(menit: number | null | undefined, alasan?: string | null): NilaiTampil {
  if (menit === null || menit === undefined || !Number.isFinite(menit))
    return { teks: STRIP, kosong: true, alasan: alasan ?? 'Belum ada data.' };
  const m = Math.max(0, Math.round(menit));
  const teks = m >= 60 ? `${Math.floor(m / 60)} j ${m % 60} mnt` : `${m} mnt`;
  return { teks, kosong: false, alasan: null };
}

/** Komposisi `bagian` (0..1 per kelas) -> daftar urut menurun "mobil 60%". */
export function teksKomposisi(bagian: Record<string, number> | null | undefined): string[] {
  if (!bagian) return [];
  return Object.entries(bagian)
    .filter(([, v]) => Number.isFinite(v) && v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${Math.round(v * 100)}%`);
}

export const WARNA_TINGKAT: Record<TingkatMacet, string> = {
  lancar: 'green',
  padat: 'yellow',
  macet: 'orange',
  'macet-parah': 'red',
};

export function warnaTingkat(t: TingkatMacet | null | undefined): string {
  return t ? WARNA_TINGKAT[t] : 'gray';
}

/** Tile dianggap basi bila tidak ada gambar baru selama `ambangMs` (bawaan 10 detik, tile ±2 FPS). */
export const AMBANG_TILE_BASI_MS = 10_000;
export function tileBasi(
  terakhirMs: number | null,
  sekarangMs: number,
  ambangMs = AMBANG_TILE_BASI_MS,
): boolean {
  return terakhirMs === null || sekarangMs - terakhirMs > ambangMs;
}

// ---------------------------------------------------------------- penjadwal poll

/** Jeda poll ringkasan `/pantau` (ms) dan jeda penjaga sewa `GET /live-simpang` (<= 60 dtk). */
export const JEDA_RINGKASAN_MS = 3_000;
export const JEDA_SEWA_MS = 30_000;

export interface DokumenMini {
  readonly hidden: boolean;
  addEventListener(t: 'visibilitychange', f: () => void): void;
  removeEventListener(t: 'visibilitychange', f: () => void): void;
}

export interface OpsiPenjadwal {
  jedaMs: number;
  tugas: () => Promise<unknown> | unknown;
  /** Diperiksa tiap putaran: false = lewati putaran ini (mis. penjaga sewa hanya saat simpang ini aktif). */
  boleh?: () => boolean;
  dokumen?: DokumenMini;
  setTimeout?: (f: () => void, ms: number) => unknown;
  clearTimeout?: (t: unknown) => void;
}

/**
 * Poll berkala hanya selama halaman TERLIHAT: putaran pertama langsung, lalu tiap `jedaMs` setelah putaran selesai
 * (tidak menumpuk). Tab tersembunyi = timer berhenti (tidak ada permintaan; sewa live dibiarkan habis); terlihat
 * lagi = langsung satu putaran lalu lanjut. `henti()` saat keluar halaman.
 */
export class PenjadwalPoll {
  private timer: unknown = null;
  private jalan = false;
  private sedang = false;
  private readonly st: (f: () => void, ms: number) => unknown;
  private readonly ct: (t: unknown) => void;
  private readonly saatVisibilitas = () => this.cekVisibilitas();

  constructor(private readonly o: OpsiPenjadwal) {
    this.st = o.setTimeout ?? ((f, ms) => setTimeout(f, ms));
    this.ct = o.clearTimeout ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  }

  get aktif(): boolean {
    return this.jalan;
  }

  private get tersembunyi(): boolean {
    return this.o.dokumen?.hidden ?? false;
  }

  mulai(): void {
    if (this.jalan) return;
    this.jalan = true;
    this.o.dokumen?.addEventListener('visibilitychange', this.saatVisibilitas);
    if (!this.tersembunyi) void this.putaran();
  }

  henti(): void {
    this.jalan = false;
    this.o.dokumen?.removeEventListener('visibilitychange', this.saatVisibilitas);
    this.bersihTimer();
  }

  /** Jalankan satu putaran sekarang (mis. setelah tombol Mulai), lalu jadwal ulang. */
  segera(): void {
    if (!this.jalan || this.tersembunyi) return;
    this.bersihTimer();
    void this.putaran();
  }

  private bersihTimer(): void {
    if (this.timer !== null) this.ct(this.timer);
    this.timer = null;
  }

  private cekVisibilitas(): void {
    if (!this.jalan) return;
    if (this.tersembunyi) this.bersihTimer();
    else this.segera();
  }

  private async putaran(): Promise<void> {
    if (this.sedang) return;
    this.sedang = true;
    try {
      if (this.o.boleh?.() ?? true) await this.o.tugas();
    } catch {
      /* galat ditangani pemanggil di dalam tugas */
    } finally {
      this.sedang = false;
    }
    if (this.jalan && !this.tersembunyi) {
      this.bersihTimer();
      this.timer = this.st(() => {
        this.timer = null;
        void this.putaran();
      }, this.o.jedaMs);
    }
  }
}

// ---------------------------------------------------------------- tabel kaki dan ringkasan (rapikan layar)

export type StatusKaki = 'gagal' | 'basi' | 'celah' | 'ok';

/** Satu baris tabel kaki (desktop) / kartu mini (ponsel). Sel kosong "—" tanpa tooltip per metrik. */
export interface BarisKakiTabel {
  kameraId: string;
  arah: string | null;
  /** "Utara", ... atau "Tanpa arah". */
  labelArah: string;
  nama: string | null;
  /** "Utara · ATCS Cacaban" atau "Tanpa arah · nama". */
  judul: string;
  tingkat: TingkatMacet | null;
  alasanTingkat: string | null;
  kendPerJam: string;
  antrean: string;
  indeks: string;
  lamaMacet: string;
  /** Satu status: gagal (galat live) > basi > celah (rekaman putus) > ok. */
  status: StatusKaki;
  teksStatus: string;
  alasanStatus: string | null;
  detail: {
    pcuPerJam: string;
    totalJamIni: string;
    cakupanMenit: number | null;
    komposisi: string[];
    alasanKomposisi: string | null;
    /** Komposisi arus MASUK per jenis (A1, jendela arus); kosong bila belum ada data jenis. */
    komposisiArus: string[];
    /** 'sebagian' = hanya sebagian jendela berdata per jenis (data lama ikut); PCU memakai perkiraan zona. */
    cakupanArus: 'penuh' | 'sebagian' | null;
    /** Masuk lewat sisi zona di jendela arus; null bila tidak direkam. */
    masukSisi: string | null;
    /** 'per-jenis' = PCU dari arus nyata per jenis; 'perkiraan-zona' = dari kendaraan di zona. */
    sumberPcu: 'per-jenis' | 'perkiraan-zona' | null;
    celahDetik: number;
    antreanCatatan: string;
  };
}

const URUT_ARAH: Record<string, number> = { U: 0, T: 1, S: 2, B: 3 };
const TEKS_STATUS: Record<StatusKaki, string> = {
  gagal: 'Gagal',
  basi: 'Basi',
  celah: 'Ada celah',
  ok: 'Normal',
};

function namaArahKaki(a: string | null): string {
  return a && a in NAMA_ARAH ? NAMA_ARAH[a as Arah] : 'Tanpa arah';
}

/**
 * Baris tabel kaki: urut U, T, S, B (kaki tanpa arah di akhir; urutan asal dipertahankan untuk arah sama),
 * satu status tunggal per kaki, dan angka sudah diformat ("—" bila kosong). Tidak mengubah `kaki`.
 */
export function barisKaki(kaki: readonly RingkasanKakiPantau[]): BarisKakiTabel[] {
  const urut = kaki
    .map((k, i) => ({ k, i }))
    .sort((a, b) => {
      const x = URUT_ARAH[a.k.arah ?? ''] ?? 99;
      const y = URUT_ARAH[b.k.arah ?? ''] ?? 99;
      return x - y || a.i - b.i;
    });
  return urut.map(({ k }) => {
    const labelArah = namaArahKaki(k.arah);
    let status: StatusKaki = 'ok';
    let alasanStatus: string | null = null;
    if (k.live.galatKode) {
      status = 'gagal';
      alasanStatus = teksGalatLive(k.live.galatKode);
    } else if (k.basi) {
      status = 'basi';
      alasanStatus = k.arus.alasan ?? 'Data kaki ini tidak terbaru.';
    } else if (k.arus.adaCelah) {
      status = 'celah';
      alasanStatus = `Rekaman sempat putus ±${Math.round(k.arus.celahDetik)} detik; arus perkiraan kasar.`;
    }
    return {
      kameraId: k.kameraId,
      arah: k.arah,
      labelArah,
      nama: k.nama,
      judul: `${labelArah}${k.nama ? ` · ${k.nama}` : ''}`,
      tingkat: k.indeks.tingkat,
      alasanTingkat: k.indeks.alasan,
      kendPerJam: nilai(k.arus.kendaraanPerJam).teks,
      antrean: persen(k.antrean.persen).teks,
      indeks: nilai(k.indeks.nilai).teks,
      lamaMacet: lamaMacet(k.indeks.lamaMacetMenit).teks,
      status,
      teksStatus: TEKS_STATUS[status],
      alasanStatus,
      detail: {
        pcuPerJam: nilai(k.arus.pcuPerJam).teks,
        totalJamIni: nilai(k.arus.totalJamIni).teks,
        cakupanMenit:
          k.arus.cakupanJamIniMenit === null ? null : Math.round(k.arus.cakupanJamIniMenit),
        komposisi: teksKomposisi(k.komposisi.data?.bagian),
        alasanKomposisi: k.komposisi.alasan,
        komposisiArus: teksKomposisi(k.komposisi.masukPerJenis?.bagian),
        cakupanArus: k.komposisi.masukPerJenis?.cakupan ?? null,
        masukSisi:
          k.komposisi.masukPerJenis?.masukSisi == null
            ? null
            : nilai(k.komposisi.masukPerJenis.masukSisi).teks,
        sumberPcu: k.arus.sumberPcu ?? null,
        celahDetik: k.arus.adaCelah ? Math.round(k.arus.celahDetik) : 0,
        antreanCatatan:
          k.antrean.sumber === 'latar'
            ? 'Persen pita (latar), bukan meter'
            : 'Persen pita, bukan meter',
      },
    };
  });
}

/**
 * Satu baris ringkas bila simpang belum punya angka berarti (tanpa kaki, belum ada kaki berdata, atau semua
 * basi); `null` bila angka layak ditampilkan biasa.
 */
export function ringkasKosong(
  data: Pick<RingkasanPantau, 'jumlahKaki' | 'kakiBerdata' | 'basi'>,
): string | null {
  if (data.jumlahKaki === 0) return 'Simpang ini belum punya kaki.';
  if (data.kakiBerdata === 0)
    return `0 dari ${data.jumlahKaki} kaki berdata: belum ada angka untuk diringkas.`;
  if (data.basi) return 'Semua kaki basi: angka bukan keadaan sekarang.';
  return null;
}

/** Filter daerah hanya berguna bila ada dua daerah atau lebih. */
export function tampilkanFilterDaerah(daerah: readonly string[] | undefined): boolean {
  return (daerah?.length ?? 0) >= 2;
}

/** Ambang eksperimental dalam satu kalimat (footer, Popover). */
export function teksAmbang(a: RingkasanPantau['ambang']): string {
  return `Ambang eksperimental: padat ≥ ${a.padat}, macet ≥ ${a.macet} selama ≥ ${a.menitMacet} mnt, macet parah ≥ ${a.parah} atau macet ≥ ${a.menitParah} mnt.`;
}
