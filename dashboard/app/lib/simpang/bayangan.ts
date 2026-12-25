/**
 * Lampu bayangan di Layar pantau (S7): tipe bagian `bayangan` dari `GET /api/app/simpang/:id/pantau` (salinan dari
 * `server/bayangan/kontrak.ts`; klien tidak mengimpor server) + logika murni tampilan (hitung mundur lokal antar poll,
 * teks). Jam bayangan dari server; klien hanya mengurangi detik yang lewat sejak respons diterima.
 */

export type WarnaLampuBayangan = 'hijau' | 'kuning' | 'merah';
export type ModeBayangan = 'max-pressure' | 'timer';

export interface KakiBayangan {
  arah: string;
  kameraId: string;
  nama: string | null;
  lampu: WarnaLampuBayangan;
  lamaS: number;
  sisaMinS: number;
  sisaMaksS: number;
  datangPerMenit: number | null;
  datangTotal: number;
  antreanModel: number;
  sumber: 'kamera' | 'tanpa-data';
  kamera: 'sehat' | 'putus' | 'belum' | 'dilewati';
  alasan: string | null;
}

export interface BayanganPantau {
  aktif: boolean;
  alasan: string | null;
  label: string;
  algoritma: 'max-pressure';
  detik: number;
  mode: ModeBayangan | null;
  modeBerikut: ModeBayangan | null;
  spanduk: string | null;
  sehatBeruntunS: number;
  tahap: 'hijau' | 'kuning' | 'semua_merah' | null;
  faseArah: string | null;
  satuan: 'kendaraan';
  catatan: string[];
  param: {
    hijauMinS: number;
    hijauMaksS: number;
    kuningS: number;
    semuaMerahS: number;
    intervalKeputusanS: number;
    merahMaksS: number;
    ambangMp: number;
    timerHijauS: number;
    arusJenuhKendJam: number;
    hilangAwalS: number;
    putusS: number;
    pulihS: number;
  } | null;
  keputusan: { detik: number; teks: string } | null;
  /** Pilihan fase terakhir + alasan (opsional: server lama tidak mengirim). */
  pilihan?: { detik: number; dari: string; ke: string; mode: ModeBayangan; teks: string } | null;
  riwayat: Array<{
    detik: number;
    arah: string;
    lamaHijauS: number;
    mode: ModeBayangan;
    algoritma: 'max-pressure' | 'waktu-tetap';
    alasan: string;
  }>;
  kaki: KakiBayangan[];
}

export const NAMA_MODE: Record<ModeBayangan, string> = {
  'max-pressure': 'Max Pressure',
  timer: 'Timer (waktu tetap)',
};

export const TEKS_WARNA: Record<WarnaLampuBayangan, string> = {
  hijau: 'Hijau',
  kuning: 'Kuning',
  merah: 'Merah',
};

const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

/** Sisa setelah `lewatS` detik sejak potret diterima (tidak negatif, dibulatkan ke atas ke detik). */
export function sisaLokal(k: Pick<KakiBayangan, 'sisaMinS' | 'sisaMaksS'>, lewatS: number) {
  const l = Math.max(0, lewatS);
  return {
    min: Math.max(0, Math.ceil(k.sisaMinS - l - 1e-9)),
    maks: Math.max(0, Math.ceil(k.sisaMaksS - l - 1e-9)),
  };
}

/**
 * Teks hitung mundur: pasti ("12 dtk lagi"), rentang kaki merah Max Pressure ("8–53 dtk lagi"), hijau Max Pressure =
 * waktu ke titik keputusan berikut ("keputusan berikut 3 dtk, maks 48"), atau "berganti…" bila sisa 0 (menunggu
 * potret berikut dari server).
 */
export function teksHitungMundur(min: number, maks: number, hijau = false): string {
  if (maks <= 0) return 'berganti…';
  if (min === maks) return `${min} dtk lagi`;
  if (hijau)
    return min > 0
      ? `keputusan berikut ${min} dtk, maks ${maks}`
      : `menunggu keputusan, maks ${maks} dtk`;
  return `${min}–${maks} dtk lagi`;
}

/** Teks pendek untuk diagram (tanpa "lagi"). Hijau Max Pressure: waktu ke keputusan berikut. */
export function teksHitungMundurPendek(min: number, maks: number, hijau = false): string {
  if (maks <= 0) return '…';
  if (min === maks) return `${min} dtk`;
  if (hijau) return min > 0 ? `kep. ${min} dtk` : 'kep. …';
  return `${min}–${maks} dtk`;
}

export function teksDatang(v: number | null): string {
  return v === null ? '—' : `${fmt1.format(v)} kend/mnt`;
}

export interface BatangTekanan {
  arah: string;
  nilai: number;
  /** Lebar batang 0-100 (relatif terhadap tekanan terbesar; 0 bila semua kosong). */
  persen: number;
  hijau: boolean;
}

/** Tekanan per kaki (= antrean model, kendaraan) untuk batang di kartu Lampu. */
export function batangTekanan(
  kaki: Array<Pick<KakiBayangan, 'arah' | 'antreanModel' | 'lampu'>>,
): BatangTekanan[] {
  const maks = Math.max(0, ...kaki.map((k) => k.antreanModel));
  return kaki.map((k) => ({
    arah: k.arah,
    nilai: k.antreanModel,
    persen: maks > 0 ? Math.round((Math.max(0, k.antreanModel) / maks) * 100) : 0,
    hijau: k.lampu !== 'merah',
  }));
}

export function teksAntrean(v: number): string {
  return `${fmt1.format(v)} kend`;
}

export function teksSumber(k: Pick<KakiBayangan, 'sumber' | 'kamera'>): {
  teks: string;
  warna: string;
} {
  if (k.kamera === 'putus') return { teks: 'Kamera putus', warna: 'red' };
  if (k.kamera === 'belum') return { teks: 'Menunggu kamera', warna: 'gray' };
  if (k.kamera === 'dilewati') return { teks: 'Tidak dijalankan', warna: 'orange' };
  return k.sumber === 'kamera'
    ? { teks: 'Data kamera', warna: 'teal' }
    : { teks: 'Tanpa data', warna: 'gray' };
}

/** Ringkasan parameter satu baris (untuk keterangan di bawah diagram). */
export function teksParam(p: NonNullable<BayanganPantau['param']>): string {
  return (
    `Hijau ${p.hijauMinS}–${p.hijauMaksS} dtk, kuning ${p.kuningS}, semua merah ${p.semuaMerahS}, ` +
    `keputusan tiap ${p.intervalKeputusanS} dtk, merah terlama ${p.merahMaksS} dtk; ambang Max Pressure ` +
    `${fmt1.format(p.ambangMp)} kend; timer ${p.timerHijauS} dtk per kaki; arus jenuh ` +
    `${fmt1.format(p.arusJenuhKendJam)} kend/jam (asumsi); kamera putus > ${p.putusS} dtk = timer, kembali setelah ` +
    `${p.pulihS} dtk sehat.`
  );
}
