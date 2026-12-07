/**
 * Logika murni simulasi (tanpa React/fetch): bagi komposisi, validasi belok, perkiraan durasi, format metrik dan
 * selang, pesan galat. Diuji di tests/simulasi/klien-format.test.ts.
 */
import type {
  KakiPeta,
  KakiSkenario,
  KodeKaki,
  KunciJenis,
  KunciMetrik,
  Metrik,
  StatusTugasSimulasi,
  SumberKaki,
} from './api';

export const NAMA_KAKI: Record<KodeKaki, string> = {
  U: 'Utara',
  T: 'Timur',
  S: 'Selatan',
  B: 'Barat',
};

export const JENIS: { kunci: KunciJenis; label: string }[] = [
  { kunci: 'motor', label: 'Motor' },
  { kunci: 'mobil', label: 'Mobil' },
  { kunci: 'bus', label: 'Bus' },
  { kunci: 'truk', label: 'Truk' },
];

export const ALGORITMA: { nilai: string; label: string; info: string }[] = [
  {
    nilai: 'waktu_tetap',
    label: 'Waktu tetap',
    info: 'Lama hijau tetap menurut rencana Webster; pembanding dasar.',
  },
  {
    nilai: 'teraktuasi',
    label: 'Teraktuasi',
    info: 'Hijau diperpanjang selama sensor melihat kendaraan, sampai batas maksimum.',
  },
  {
    nilai: 'max_pressure',
    label: 'Max Pressure',
    info: 'Memilih fase dengan selisih antrean masuk dan keluar terbesar.',
  },
  {
    nilai: 'hibrida',
    label: 'Hibrida',
    info: 'Gabungan aturan teraktuasi dan tekanan antrean.',
  },
];

export const NAMA_ALGORITMA: Record<string, string> = Object.fromEntries(
  ALGORITMA.map((a) => [a.nilai, a.label]),
);
export const namaAlgoritma = (n: string) => NAMA_ALGORITMA[n] ?? n;

export const SUMBER: { value: SumberKaki; label: string; disabled?: boolean }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'hipotesis', label: 'Hipotesis' },
  { value: 'kamera', label: 'Kamera (menyusul)', disabled: true },
];

export const MAKS_RUN = 20;
export const MAKS_SEED = 5;
export const PEMANASAN_S = 600;
export const DURASI_UKUR = [
  { value: '1800', label: '30 menit simulasi' },
  { value: '3600', label: '60 menit simulasi' },
];

export const PERINGATAN_HASIL =
  'Ini ilustrasi hasil simulasi SUMO, bukan bukti kinerja nyata. Hanya kaki kamera yang berdasar data nyata; kaki hipotesis hanyalah tebakan. Asumsi kendaraan dan arus jenuh; bobot PCU placeholder. Grafik antrean dan diagram lampu hanya dari satu seed (seed pertama), jadi bisa berbeda dari tabel rata-rata antarseed.';

/** Komposisi bawaan (persen): motor 84, mobil 12, truk 3,6, bus 0,5. */
export const KOMPOSISI_BAWAAN: Record<KunciJenis, number> = {
  motor: 84,
  mobil: 12,
  truk: 3.6,
  bus: 0.5,
};

/** Bagi total kend/jam menurut komposisi bawaan (dinormalisasi, dibulatkan; jumlah = total dibulatkan). */
export function bagiKomposisi(total: number): Record<KunciJenis, number> {
  const t = Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
  const kunci = Object.keys(KOMPOSISI_BAWAAN) as KunciJenis[];
  const jumlah = kunci.reduce((a, k) => a + KOMPOSISI_BAWAAN[k], 0);
  const mentah = kunci.map((k) => ({ k, v: (t * KOMPOSISI_BAWAAN[k]) / jumlah }));
  const hasil = Object.fromEntries(mentah.map((m) => [m.k, Math.floor(m.v)])) as Record<
    KunciJenis,
    number
  >;
  let sisa = t - kunci.reduce((a, k) => a + hasil[k], 0);
  // Metode sisa terbesar: sisa pembulatan ke bawah dibagikan ke pecahan terbesar.
  for (const m of [...mentah].sort((a, b) => b.v - Math.floor(b.v) - (a.v - Math.floor(a.v)))) {
    if (sisa <= 0) break;
    hasil[m.k] += 1;
    sisa -= 1;
  }
  return hasil;
}

export const totalArus = (k: KakiSkenario) =>
  k.arus.motor + k.arus.mobil + k.arus.bus + k.arus.truk;
export const jumlahBelok = (k: KakiSkenario) => k.belok.kiri + k.belok.lurus + k.belok.kanan;

/** Bilangan bulat tak negatif dari isian NumberInput (string/number/kosong). */
export function keBilangan(v: string | number | null | undefined): number {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function kakiBawaan(sumber: SumberKaki, total: number): KakiSkenario {
  return {
    arus: bagiKomposisi(total),
    belok: { kiri: 20, lurus: 60, kanan: 20 },
    sumber,
  };
}

/** Bawaan: satu kaki "manual" (kaki kamera), tiga lain "hipotesis". */
export function skenarioBawaan(kakiKamera: KodeKaki = 'T'): KakiPeta {
  const buat = (k: KodeKaki) =>
    kakiBawaan(k === kakiKamera ? 'manual' : 'hipotesis', k === kakiKamera ? 600 : 400);
  return { U: buat('U'), T: buat('T'), S: buat('S'), B: buat('B') };
}

/** Jadikan satu kaki sebagai kaki kamera ("manual"); kaki lain yang tadinya manual menjadi hipotesis. */
export function aturKakiKamera(kaki: KakiPeta, pilihan: KodeKaki): KakiPeta {
  const hasil = { ...kaki };
  for (const k of Object.keys(hasil) as KodeKaki[]) {
    if (k === pilihan) hasil[k] = { ...hasil[k], sumber: 'manual' };
    else if (hasil[k].sumber === 'manual') hasil[k] = { ...hasil[k], sumber: 'hipotesis' };
  }
  return hasil;
}

/** Kaki "manual" pertama (kaki kamera), atau null. */
export function kakiKameraDari(kaki: KakiPeta): KodeKaki | null {
  return (Object.keys(kaki) as KodeKaki[]).find((k) => kaki[k].sumber === 'manual') ?? null;
}

/** Daftar masalah masukan kaki (kosong = sah): belok tiap kaki berjumlah 100; arus 0 boleh asal minimal satu kaki > 0. */
export function masalahKaki(kaki: KakiPeta): string[] {
  const m: string[] = [];
  for (const k of Object.keys(kaki) as KodeKaki[]) {
    const j = jumlahBelok(kaki[k]);
    if (j !== 100) m.push(`Kaki ${NAMA_KAKI[k]}: belok berjumlah ${j}%, harus 100%.`);
  }
  if ((Object.keys(kaki) as KodeKaki[]).every((k) => totalArus(kaki[k]) <= 0))
    m.push('Isi arus minimal satu kaki (kaki dengan arus 0 dianggap tidak ada, mis. simpang T).');
  return m;
}

export function jumlahRun(nAlgoritma: number, jumlahSeed: number): number {
  return Math.max(0, nAlgoritma) * Math.max(0, jumlahSeed);
}

/**
 * Perkiraan kasar waktu nyata (menit). Kalibrasi uji nyata: satu run ukur 30 menit makan 10 sampai 90 dtk (waktu_tetap
 * paling cepat; algoritma adaptif lebih lambat karena traci, dan arus besar memperlambat). Ukur 60 menit kira-kira 2x.
 */
export function perkiraanMenit(
  nAlgoritma: number,
  jumlahSeed: number,
  ukurS: number,
): { min: number; maks: number } {
  const run = jumlahRun(nAlgoritma, jumlahSeed);
  const skala = ukurS / 1800;
  return { min: (run * 10 * skala) / 60, maks: (run * 90 * skala) / 60 };
}

export function teksPerkiraan(p: { min: number; maks: number }): string {
  if (p.maks <= 0) return '-';
  const f = (x: number) =>
    formatAngka(x < 10 ? Math.round(x * 2) / 2 : Math.round(x), x < 10 ? 1 : 0);
  return `perkiraan kasar ${f(Math.max(p.min, 0.5))} sampai ${f(p.maks)} menit`;
}

export function formatAngka(x: number, desimal = 1): string {
  if (!Number.isFinite(x)) return '-';
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  }).format(x);
}

/** Setengah lebar selang (rata ± ini), atau null bila selang tidak ada. */
export function setengahSelang(m: Metrik): number | null {
  if (m.bawah == null || m.atas == null) return null;
  return Math.max(0, (m.atas - m.bawah) / 2);
}

/** "61,2 ± 3,1 dtk"; tanpa selang hanya rata-rata. */
export function formatMetrik(m: Metrik | undefined | null, satuan: string, desimal = 1): string {
  if (!m || !Number.isFinite(m.rata)) return '-';
  const s = setengahSelang(m);
  const dasar = formatAngka(m.rata, desimal);
  const sel = s == null ? '' : ` ± ${formatAngka(s, desimal)}`;
  return `${dasar}${sel}${satuan ? ` ${satuan}` : ''}`;
}

export const METRIK: { kunci: KunciMetrik; label: string; satuan: string; desimal: number }[] = [
  { kunci: 'tundaanRataS', label: 'Tundaan rata-rata', satuan: 'dtk', desimal: 1 },
  { kunci: 'tungguP95S', label: 'Tunggu p95', satuan: 'dtk', desimal: 1 },
  { kunci: 'antreanRataM', label: 'Antrean rata-rata', satuan: 'm', desimal: 1 },
  { kunci: 'antreanTerpanjangM', label: 'Antrean terpanjang', satuan: 'm', desimal: 1 },
  { kunci: 'lolosPerJam', label: 'Lolos per jam', satuan: 'kend/jam', desimal: 0 },
  { kunci: 'berhentiRata', label: 'Berhenti rata-rata', satuan: 'kali', desimal: 2 },
];

/** Angka mutu (teleport/tabrakan/selisih), yang bisa berupa angka atau metrik. */
export function angkaMutu(v: number | Metrik | undefined | null): number {
  if (v == null) return 0;
  return typeof v === 'number' ? v : v.rata;
}

export function teksDurasiUkur(ukurS: number): string {
  return `${Math.round(ukurS / 60)} menit`;
}

const PESAN: Record<string, string> = {
  NAMA_TIDAK_VALID: 'Nama tidak valid. Pakai 1 sampai 80 karakter.',
  MASUKAN_TIDAK_SAH: 'Masukan tidak sah. Periksa arus dan persen belok.',
  SKENARIO_TIDAK_ADA: 'Skenario tidak ditemukan (mungkin sudah dihapus).',
  HASIL_TIDAK_ADA: 'Hasil tidak ditemukan (mungkin sudah dihapus).',
  TUGAS_BERJALAN: 'Sudah ada simulasi yang berjalan. Tunggu selesai atau batalkan dulu.',
  LIVE_AKTIF: 'Live deteksi sedang aktif. Hentikan live dulu, lalu jalankan simulasi.',
  SERVER_SIBUK: 'Server sedang menjalankan tugas berat lain. Coba lagi nanti.',
  LEWAT_JENUH: 'Arus melewati kapasitas (Y mencapai 1 atau lebih). Kurangi arus.',
  ALGORITMA_TIDAK_DIKENAL: 'Algoritma tidak dikenal.',
  SUMO_TIDAK_ADA: 'SUMO tidak ditemukan di server.',
  TRACI_TIDAK_ADA: 'Pustaka traci tidak ditemukan di server.',
  PYTHON_TIDAK_ADA: 'Python server tidak ditemukan.',
  SUMO_GALAT: 'SUMO berhenti dengan galat. Lihat log server.',
  PYTHON_GALAT: 'Skrip simulasi berhenti dengan galat. Lihat log server.',
  BATAS_WAKTU: 'Simulasi melewati batas waktu dan dihentikan.',
  SERVER_BERHENTI: 'Server berhenti saat simulasi berjalan; jalankan ulang.',
  BATAS_SKENARIO: 'Skenario sudah 50; hapus yang lama dulu.',
  VALIDATION: 'Isian tidak valid.',
  UNAUTHORIZED: 'Sesi berakhir. Muat ulang halaman dan masuk lagi.',
  FORBIDDEN: 'Hanya super-admin yang boleh memakai simulasi.',
};

/** Pesan tetap untuk kode galat (rincian dari server ditambahkan bila ada); kode tak dikenal mendapat pesan umum. */
export function pesanGalat(code: string, rincian?: string | null): string {
  const dasar = PESAN[code] ?? 'Permintaan gagal. Coba lagi.';
  return rincian && code in PESAN ? `${dasar} ${rincian}` : dasar;
}

/** Hasil polling GET /tugas: null saat tugas berjalan berarti tugas sudah berakhir (jangan polling terus). */
export function setelahPolling(
  lama: StatusTugasSimulasi | null,
  baru: StatusTugasSimulasi | null,
): { tugas: StatusTugasSimulasi | null; berakhir: boolean } {
  const berjalanLama = lama?.keadaan === 'berjalan';
  if (baru === null) return { tugas: null, berakhir: berjalanLama };
  return { tugas: baru, berakhir: berjalanLama && baru.keadaan !== 'berjalan' };
}

/** Nomor run yang ditampilkan: `run` dari server sudah mulai 1. */
export const nomorRun = (run: number, totalRun: number) =>
  Math.min(Math.max(1, run), Math.max(1, totalRun));

/** Y per kaki dari badan galat LEWAT_JENUH (`rincian: {y, yTotal}`); rincian string/kosong memberi null. */
export function yDariGalat(badan: unknown): Record<string, number> | null {
  const r = (badan as { rincian?: unknown } | null)?.rincian;
  const y = r && typeof r === 'object' ? (r as { y?: unknown }).y : null;
  if (!y || typeof y !== 'object') return null;
  const hasil: Record<string, number> = {};
  for (const [k, v] of Object.entries(y))
    if (typeof v === 'number' && Number.isFinite(v)) hasil[k] = v;
  return Object.keys(hasil).length ? hasil : null;
}

/** Kode kaki dengan Y >= 1 (jenuh); bila tak ada yang >= 1, kaki dengan Y tertinggi. */
export function kakiJenuh(y: Record<string, number>): string[] {
  const urut = Object.entries(y).sort((a, b) => b[1] - a[1]);
  const jenuh = urut.filter(([, v]) => v >= 1).map(([k]) => k);
  return jenuh.length ? jenuh : urut.slice(0, 1).map(([k]) => k);
}
