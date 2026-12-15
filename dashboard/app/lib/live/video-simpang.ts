/**
 * Pembantu murni video MSE di tile simpang (plan video MSE): memilih kamera MSE, skala `object-fit: contain`
 * untuk overlay kotak, deteksi buffer macet, dan alasan fallback ke tile JPEG. Tanpa React/DOM; diuji di
 * `tests/video-simpang.test.ts`. Tidak pernah memuat alamat CCTV.
 */

/** Warna kotak overlay (sama dengan tile JPEG). */
export const WARNA_KOTAK_TILE: Record<string, string> = {
  luar: '#fab005',
  antrean: '#228be6',
  keluar: '#40c057',
};

/** Buffer/video tidak maju selama ini (ms) saat tab terlihat = fallback ke JPEG. */
export const BATAS_MACET_MS = 8000;

/** Setelah pesan `video` mse, video harus mulai bermain dalam batas ini (ms) atau fallback ke JPEG. */
export const BATAS_TUNGGU_INIT_MS = 10_000;

export type AlasanFallback = 'tak-didukung' | 'server-jpeg' | 'pemutar-galat' | 'buffer-macet';

/** Jeda dasar sebelum tile yang jatuh ke JPEG (alasan sementara) mencoba MSE lagi; berlipat tiap percobaan. */
export const JEDA_COBA_ULANG_MS = 45_000;

/** Setelah sekian kali gagal, tile menetap JPEG sampai live dimulai ulang. */
export const MAKS_COBA_ULANG = 3;

/** Alasan sementara boleh dicoba lagi; browser tak dukung dan server jawab jpeg bersifat permanen. */
export function alasanSementara(a: AlasanFallback): boolean {
  return a === 'buffer-macet' || a === 'pemutar-galat';
}

/** Keadaan gagal MSE satu kamera. `ulangMs` = waktu coba lagi (null = menetap JPEG); `mencoba` = sedang mencoba lagi. */
export interface GagalMse {
  alasan: AlasanFallback;
  /** Jumlah kegagalan sejauh ini. */
  gagalKali: number;
  ulangMs: number | null;
  mencoba: boolean;
}

export type PetaGagalMse = Readonly<Record<string, GagalMse>>;

/** Jeda coba ulang ke-n (n mulai 1): 45 dtk, 90 dtk, 180 dtk, ... */
export function jedaCobaUlangMs(n: number): number {
  return JEDA_COBA_ULANG_MS * 2 ** Math.max(0, n - 1);
}

/** Tile ini sedang memakai JPEG karena MSE gagal (bukan sedang mencoba lagi). */
export function gagalMse(m: PetaGagalMse, kameraId: string): GagalMse | null {
  const g = m[kameraId];
  return g && !g.mencoba ? g : null;
}

/**
 * Catat kegagalan satu kamera (tidak memengaruhi kamera lain). Panggilan ganda saat sudah gagal diabaikan.
 * Alasan sementara dijadwalkan ulang sampai `MAKS_COBA_ULANG` kegagalan; selebihnya menetap JPEG.
 */
export function catatGagalMse(
  m: PetaGagalMse,
  kameraId: string,
  alasan: AlasanFallback,
  nowMs: number,
): PetaGagalMse {
  const lama = m[kameraId];
  if (lama && !lama.mencoba) return m;
  const gagalKali = (lama?.gagalKali ?? 0) + 1;
  const ulang = alasanSementara(alasan) && gagalKali <= MAKS_COBA_ULANG;
  return {
    ...m,
    [kameraId]: {
      alasan,
      gagalKali,
      ulangMs: ulang ? nowMs + jedaCobaUlangMs(gagalKali) : null,
      mencoba: false,
    },
  };
}

/** Waktunya mencoba MSE lagi: tile kembali ke video, hitungan kegagalan dipertahankan. */
export function mulaiCobaLagiMse(m: PetaGagalMse, kameraId: string): PetaGagalMse {
  const g = m[kameraId];
  if (!g || g.mencoba || g.ulangMs === null) return m;
  return { ...m, [kameraId]: { ...g, ulangMs: null, mencoba: true } };
}

/** Sisa ms sampai coba ulang tiap kamera yang terjadwal (untuk timer). */
export function jadwalCobaLagiMse(m: PetaGagalMse, nowMs: number): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const [id, g] of Object.entries(m))
    if (!g.mencoba && g.ulangMs !== null) out.push([id, Math.max(0, g.ulangMs - nowMs)]);
  return out;
}

/** Teks tooltip lencana "JPEG" (tanpa detail teknis berlebih, tanpa alamat). */
export function teksAlasanFallback(a: AlasanFallback): string {
  switch (a) {
    case 'tak-didukung':
      return 'Browser ini belum mendukung video langsung; memakai gambar JPEG.';
    case 'server-jpeg':
      return 'Server memakai gambar JPEG untuk kamera ini (video langsung tidak tersedia atau penuh).';
    case 'pemutar-galat':
      return 'Video langsung gagal diputar; memakai gambar JPEG.';
    case 'buffer-macet':
      return 'Video langsung macet lebih dari 8 detik; memakai gambar JPEG.';
  }
}

/**
 * Kamera yang memakai video MSE: semua kamera yang ditetapkan server (`video === 'mse'`) dan sedang digambar
 * (`dialirkan`). Di ponsel hanya tile terpilih yang digambar, jadi tile lain otomatis tidak memutar video.
 */
export function pilihKameraMse(
  kaki: ReadonlyArray<{ kameraId: string; video?: 'mse' | 'jpeg' }>,
  o: { dialirkan: readonly string[] },
): string[] {
  const dialirkan = new Set(o.dialirkan);
  return kaki.filter((k) => k.video === 'mse' && dialirkan.has(k.kameraId)).map((k) => k.kameraId);
}

export interface SkalaContain {
  skala: number;
  /** Pergeseran (px elemen) awal gambar di dalam elemen. */
  dx: number;
  dy: number;
  /** Ukuran gambar tampil (px elemen). */
  lebar: number;
  tinggi: number;
}

/** Skala `object-fit: contain` video (vw x vh) di elemen (ew x eh). Ukuran tak sah = null. */
export function skalaContain(ew: number, eh: number, vw: number, vh: number): SkalaContain | null {
  if (![ew, eh, vw, vh].every((x) => Number.isFinite(x) && x > 0)) return null;
  const skala = Math.min(ew / vw, eh / vh);
  const lebar = vw * skala;
  const tinggi = vh * skala;
  return { skala, dx: (ew - lebar) / 2, dy: (eh - tinggi) / 2, lebar, tinggi };
}

/** Kotak koordinat video -> koordinat kanvas overlay (px elemen). */
export function kotakKeLayar(
  k: { x1: number; y1: number; x2: number; y2: number },
  s: SkalaContain,
): { x: number; y: number; w: number; h: number } {
  return {
    x: s.dx + Math.min(k.x1, k.x2) * s.skala,
    y: s.dy + Math.min(k.y1, k.y2) * s.skala,
    w: Math.abs(k.x2 - k.x1) * s.skala,
    h: Math.abs(k.y2 - k.y1) * s.skala,
  };
}

/**
 * Pelacak macet: video dianggap macet bila `currentTime` tidak maju selama `batasMs` padahal sambungan hidup
 * dan tab terlihat. Panggil `perbarui` berkala; mengembalikan true saat macet melewati batas.
 */
export class LacakMacet {
  private terakhirWaktu = -1;
  private sejakMs: number | null = null;
  constructor(private readonly batasMs = BATAS_MACET_MS) {}

  perbarui(nowMs: number, waktuVideo: number): boolean {
    if (waktuVideo !== this.terakhirWaktu) {
      this.terakhirWaktu = waktuVideo;
      this.sejakMs = nowMs;
      return false;
    }
    if (this.sejakMs === null) this.sejakMs = nowMs;
    return nowMs - this.sejakMs > this.batasMs;
  }

  setelEulang(): void {
    this.terakhirWaktu = -1;
    this.sejakMs = null;
  }
}
