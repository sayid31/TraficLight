/**
 * Pembantu murni video MSE di tile simpang (tahap 2 plan video MSE): memilih kamera MSE, skala `object-fit: contain`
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
 * Kamera yang memegang video MSE: kamera yang ditetapkan server (`video === 'mse'`). Ponsel: hanya bila kamera itu
 * juga yang sedang terpilih (satu video sekaligus); kamera lain tetap JPEG. null = tidak ada.
 */
export function pilihKameraMse(
  kaki: ReadonlyArray<{ kameraId: string; video?: 'mse' | 'jpeg' }>,
  o: { seluler: boolean; terpilih: string | null; dialirkan: readonly string[] },
): string | null {
  const dialirkan = new Set(o.dialirkan);
  const kandidat = kaki.find((k) => k.video === 'mse' && dialirkan.has(k.kameraId));
  if (!kandidat) return null;
  if (o.seluler && o.terpilih !== null && o.terpilih !== kandidat.kameraId) return null;
  return kandidat.kameraId;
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
