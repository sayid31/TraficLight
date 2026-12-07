/**
 * DATA CONTOH (palsu) untuk kerangka tampilan dashboard lalu lintas.
 * Semua angka di sini dikarang dan TIDAK berasal dari deteksi nyata. Modul ini sengaja
 * dipisah supaya mudah diganti dengan data sungguhan (endpoint /api/app/kamera) pada
 * tahap berikutnya. Modul murni: tanpa Bun/process/env, aman dipakai di browser dan server.
 */

export const CATATAN_DATA_CONTOH =
  'Data contoh: angka di halaman ini dikarang untuk memperlihatkan tampilan, bukan hasil deteksi nyata.';

export type StatusKamera = 'tersambung' | 'tertinggal' | 'terputus';

export type KelasKendaraan = 'mobil' | 'motor' | 'bus' | 'truk';

export type KamKartu = {
  id: string;
  nama: string;
  lokasi: string;
  status: StatusKamera;
  /** Kecepatan deteksi (frame per detik) yang sedang tercapai. */
  fps: number;
  /** Antrean dalam persen pita (BUKAN meter; tidak membedakan kendaraan diam dan bergerak). */
  antreanPersen: number;
  /** Jumlah kendaraan terdeteksi di zona (jumlah kotak, bukan akurasi). */
  terdeteksiDiZona: number;
};

export type KamDetail = KamKartu & {
  sumber: string;
  hitungan: Record<KelasKendaraan, number>;
  masukAntrean: number;
  keluarAntrean: number;
  menunggu: number;
  /** Contoh deret antrean % (satu titik per menit, terlama dulu). */
  deretAntrean: number[];
};

export type Penanda = {
  id: string;
  nama: string;
  jenis: 'zona antrean' | 'garis berhenti' | 'garis masuk antrean' | 'zona pembanding';
  jumlahTitik: number;
};

export const DAFTAR_KAMERA: KamDetail[] = [
  {
    id: 'cam-timur',
    nama: 'Simpang Contoh - Kaki Timur',
    lokasi: 'Contoh lokasi A',
    status: 'tersambung',
    fps: 4.1,
    antreanPersen: 35,
    terdeteksiDiZona: 7,
    sumber: 'HLS (contoh, belum tersambung)',
    hitungan: { mobil: 3, motor: 3, bus: 0, truk: 1 },
    masukAntrean: 42,
    keluarAntrean: 38,
    menunggu: 5,
    deretAntrean: [10, 15, 20, 35, 45, 40, 30, 25, 35, 50, 55, 35],
  },
  {
    id: 'cam-barat',
    nama: 'Simpang Contoh - Kaki Barat',
    lokasi: 'Contoh lokasi A',
    status: 'tertinggal',
    fps: 2.3,
    antreanPersen: 60,
    terdeteksiDiZona: 12,
    sumber: 'HLS (contoh, belum tersambung)',
    hitungan: { mobil: 5, motor: 6, bus: 1, truk: 0 },
    masukAntrean: 61,
    keluarAntrean: 50,
    menunggu: 9,
    deretAntrean: [30, 35, 40, 55, 65, 70, 60, 55, 50, 65, 70, 60],
  },
  {
    id: 'cam-utara',
    nama: 'Simpang Contoh - Kaki Utara',
    lokasi: 'Contoh lokasi B',
    status: 'terputus',
    fps: 0,
    antreanPersen: 0,
    terdeteksiDiZona: 0,
    sumber: 'HLS (contoh, belum tersambung)',
    hitungan: { mobil: 0, motor: 0, bus: 0, truk: 0 },
    masukAntrean: 0,
    keluarAntrean: 0,
    menunggu: 0,
    deretAntrean: [20, 25, 20, 15, 10, 0, 0, 0, 0, 0, 0, 0],
  },
];

export const PENANDA_CONTOH: Record<string, Penanda[]> = {
  'cam-timur': [
    { id: 'p1', nama: 'antrean timur', jenis: 'zona antrean', jumlahTitik: 4 },
    { id: 'p2', nama: 'timur', jenis: 'garis berhenti', jumlahTitik: 2 },
    { id: 'p3', nama: 'masuk timur', jenis: 'garis masuk antrean', jumlahTitik: 2 },
    { id: 'p4', nama: 'area lain', jenis: 'zona pembanding', jumlahTitik: 22 },
  ],
  'cam-barat': [
    { id: 'p5', nama: 'antrean barat', jenis: 'zona antrean', jumlahTitik: 4 },
    { id: 'p6', nama: 'barat', jenis: 'garis berhenti', jumlahTitik: 2 },
  ],
  'cam-utara': [],
};

export const LABEL_STATUS: Record<StatusKamera, { label: string; color: string }> = {
  tersambung: { label: 'Tersambung', color: 'green' },
  tertinggal: { label: 'Tertinggal', color: 'yellow' },
  terputus: { label: 'Terputus', color: 'red' },
};

export function kartuDari(k: KamDetail): KamKartu {
  return {
    id: k.id,
    nama: k.nama,
    lokasi: k.lokasi,
    status: k.status,
    fps: k.fps,
    antreanPersen: k.antreanPersen,
    terdeteksiDiZona: k.terdeteksiDiZona,
  };
}

export function daftarKartu(): KamKartu[] {
  return DAFTAR_KAMERA.map(kartuDari);
}

export function cariKamera(id: string): KamDetail | undefined {
  return DAFTAR_KAMERA.find((k) => k.id === id);
}
