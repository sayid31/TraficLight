/**
 * Mesin lampu bayangan (S7 plan simpang, plan `plan/2026-12-09-mode-bayangan-lampu.md`): logika MURNI tanpa I/O,
 * tanpa jam dinding (tick bilangan bulat 1 detik). Tidak mengendalikan lampu nyata.
 *
 * Isi:
 *  - Pengendali tahap (port `PengendaliLampu` di `riset/sumo/pembungkus.py`): hijau -> kuning -> semua merah -> hijau kaki
 *    berikutnya, urutan tetap, n kaki (fase = jumlah kaki, tiap kaki hijau sendiri). Hijau min/maks, kuning, semua
 *    merah, keputusan tiap `intervalKeputusan` setelah hijau min, dan pindah paksa "merah terlama" dengan pandangan
 *    ke depan d = 1..n-1 sama persis dengan Python (termasuk eps 1e-9 dan `(g - hijauMin) % interval`).
 *  - Max Pressure (port `riset/sumo/algoritma/max_pressure.py`, bawaan Python: `pindah_bila_kosong=True`,
 *    `tahan_bila_mengalir=False`): tekanan kaki = antrean MODEL kaki itu; seri pada kaki lain terbesar = indeks
 *    terkecil (`max(key=(p[j], -j))`).
 *  - Waktu tetap (port `riset/sumo/algoritma/waktu_tetap.py` `putuskan`): pindah begitu lama hijau >= rencana.
 *  - Model antrean (ASUMSI, plan bayangan "Keputusan hasil diskusi"): kedatangan kamera menambah antrean, kaki hijau
 *    dikuras dengan arus jenuh setelah waktu hilang awal (dan selama kuning bila `kurasSaatKuning`). Satuan
 *    kendaraan (bukan PCU; PCU menyusul setelah masuk per jenis direkam).
 *  - Mode: Max Pressure <-> timer (waktu tetap). Satu kamera tidak sehat -> target timer, dan waktu tetap LANGSUNG
 *    dipakai pada titik keputusan berikutnya (hijau berjalan berakhir di max(hijau min, rencana timer) atau titik
 *    keputusan berikut; hijau min, kuning, semua merah tidak pernah dipotong). Kembali ke Max Pressure setelah semua
 *    kamera sehat `pulihS` detik berturut-turut, HANYA di batas fase (awal hijau).
 */

export type Tahap = 'hijau' | 'kuning' | 'semua_merah';
export type ModeBayangan = 'max-pressure' | 'timer';
export type WarnaLampu = 'hijau' | 'kuning' | 'merah';
/** `dilewati` = kamera kaki tidak dijalankan koleksi live (mis. batas kamera server); tetap memblokir Max Pressure. */
export type StatusKamera = 'sehat' | 'putus' | 'belum' | 'dilewati';

export interface ParamLampu {
  hijauMin: number;
  hijauMaks: number;
  kuning: number;
  semuaMerah: number;
  intervalKeputusan: number;
  merahMaks: number;
}

export interface ParamBayangan {
  lampu: ParamLampu;
  /** Max Pressure: ambang histeresis (kendaraan) dan aturan K20 "pindah bila hijau kosong". */
  mp: { ambang: number; pindahBilaKosong: boolean };
  /** Hijau rencana mode timer per kaki (detik). */
  timerHijauS: number;
  antrean: { arusJenuhKendJam: number; hilangAwalS: number; kurasSaatKuning: boolean };
  /** Kamera dianggap putus bila frame terakhir lebih tua dari ini (detik). */
  putusS: number;
  /** Kembali ke Max Pressure setelah semua kamera sehat selama ini (detik berturut-turut). */
  pulihS: number;
  /**
   * Cara Max Pressure memilih fase: 'tekanan' = fase bertekanan terbesar (bawaan produksi, 25 Des 2026),
   * 'tetap' = urutan tetap (perilaku lama, dipakai paritas Python).
   */
  urutan: UrutanFase;
  /** Pengaman tunggu (mode 'tekanan'): kaki merah lebih lama dari ini (detik) dipilih apa pun tekanannya. */
  tungguMaksS: number;
}

export type UrutanFase = 'tetap' | 'tekanan';

/** Sumber nilai: `riset/sumo/pembungkus.py` `ParamLampu` (K9). */
export const PARAM_LAMPU_BAWAAN: ParamLampu = {
  hijauMin: 10,
  hijauMaks: 60,
  kuning: 3,
  semuaMerah: 2,
  intervalKeputusan: 5,
  merahMaks: 150,
};

export const EPS = 1e-9;

// ================================================================= pengendali tahap

export interface KeadaanLampu {
  n: number;
  fase: number;
  tahap: Tahap;
  lamaTahap: number;
  lamaMerah: number[];
  /** Fase hijau berikutnya yang dipilih saat hijau berakhir; kosong = urutan tetap (fase + 1). */
  berikut?: number;
}

export function lampuAwal(n: number): KeadaanLampu {
  if (!Number.isInteger(n) || n < 1) throw new Error('jumlah kaki harus >= 1');
  return { n, fase: 0, tahap: 'hijau', lamaTahap: 0, lamaMerah: Array(n).fill(0) };
}

export function merah(k: KeadaanLampu, i: number): boolean {
  return !(i === k.fase && (k.tahap === 'hijau' || k.tahap === 'kuning'));
}

export function warnaKaki(k: KeadaanLampu, i: number): WarnaLampu {
  if (i !== k.fase || k.tahap === 'semua_merah') return 'merah';
  return k.tahap === 'hijau' ? 'hijau' : 'kuning';
}

/** Tambahkan dt ke lama tahap dan lama merah (sinyal yang tampil selama langkah yang baru lewat). */
export function maju(k: KeadaanLampu, dt: number): void {
  k.lamaTahap += dt;
  for (let i = 0; i < k.n; i++) if (merah(k, i)) k.lamaMerah[i] += dt;
}

export interface KeputusanMp {
  algoritma: 'max-pressure';
  pindah: boolean;
  fase: number;
  tekanan: number[];
  /** Kaki lain bertekanan terbesar (null bila hanya satu kaki). */
  jMaks: number | null;
  selisih: number;
  ambang: number;
  aturan:
    | 'hijau-kosong'
    | 'selisih'
    | 'pertahankan'
    | 'satu-kaki'
    | 'tekanan'
    | 'pengaman-tunggu'
    | 'hijau-maks';
  /** Fase yang dipilih (hanya mode 'tekanan'). */
  ke?: number;
  /** Lama (detik) yang relevan: tunggu kaki `ke` ('pengaman-tunggu') atau hijau berjalan ('hijau-maks'). */
  lamaS?: number;
}

export interface KeputusanWaktuTetap {
  algoritma: 'waktu-tetap';
  pindah: boolean;
  fase: number;
  lamaHijau: number;
  rencana: number;
}

export type Keputusan = KeputusanMp | KeputusanWaktuTetap;

export type AlasanPindah =
  | { jenis: 'hijau_maks' }
  | { jenis: 'merah_maks'; kaki: number }
  | { jenis: 'algoritma'; keputusan: Keputusan };

export interface HasilLangkah {
  /** Tahap atau fase berubah pada langkah ini. */
  berubah: boolean;
  /** Hijau diakhiri (masuk kuning) beserta alasannya. */
  pindah: { fase: number; ke: number; lamaHijau: number; alasan: AlasanPindah } | null;
  /** Algoritma dipanggil pada langkah ini. */
  keputusan: Keputusan | null;
}

/** Terapkan aturan (port `PengendaliLampu.langkah`). `putuskan` dipanggil hanya pada titik keputusan. */
export function langkahLampu(
  k: KeadaanLampu,
  p: ParamLampu,
  putuskan: (k: KeadaanLampu) => Keputusan,
  /** Fase dipilih algoritma (mode 'tekanan'): tanpa pindah paksa hijau maks/merah terlama; keduanya masuk keputusan. */
  pilihFase = false,
): HasilLangkah {
  const tanpa: HasilLangkah = { berubah: false, pindah: null, keputusan: null };
  if (k.tahap === 'kuning') {
    if (k.lamaTahap >= p.kuning - EPS) {
      k.tahap = 'semua_merah';
      k.lamaTahap = 0;
      k.lamaMerah[k.fase] = 0;
      return { ...tanpa, berubah: true };
    }
    return tanpa;
  }
  if (k.tahap === 'semua_merah') {
    if (k.lamaTahap >= p.semuaMerah - EPS) {
      k.fase = k.berikut ?? (k.fase + 1) % k.n;
      k.berikut = undefined;
      k.tahap = 'hijau';
      k.lamaTahap = 0;
      k.lamaMerah[k.fase] = 0;
      return { ...tanpa, berubah: true };
    }
    return tanpa;
  }
  const g = k.lamaTahap;
  const pindah = (
    alasan: AlasanPindah,
    keputusan: Keputusan | null = null,
    ke = (k.fase + 1) % k.n,
  ): HasilLangkah => {
    const fase = k.fase;
    k.tahap = 'kuning';
    k.lamaTahap = 0;
    k.berikut = ke;
    return { berubah: true, pindah: { fase, ke, lamaHijau: g, alasan }, keputusan };
  };
  if (!pilihFase) {
    if (g >= p.hijauMaks - EPS) return pindah({ jenis: 'hijau_maks' });
    if (g < p.hijauMin - EPS) return tanpa;
    const jeda = p.kuning + p.semuaMerah;
    for (let d = 1; d < k.n; d++) {
      const i = (k.fase + d) % k.n;
      if (k.lamaMerah[i] + jeda + (d - 1) * (p.hijauMin + jeda) >= p.merahMaks - EPS)
        return pindah({ jenis: 'merah_maks', kaki: i });
    }
  } else if (g < p.hijauMin - EPS) return tanpa;
  // Python: (g - hijau_min) % interval; operator % JS untuk bilangan positif sama dengan Python.
  const sisa = (g - p.hijauMin) % p.intervalKeputusan;
  // Mode 'tekanan': lewat hijau maks tanpa kaki yang perlu dilayani, hijau bertahan dan dicek tiap tick.
  const lewatMaks = pilihFase && g >= p.hijauMaks - EPS;
  if (lewatMaks || sisa < EPS || p.intervalKeputusan - sisa < EPS) {
    const kep = putuskan(k);
    if (kep.pindah) {
      const ke = kep.algoritma === 'max-pressure' ? kep.ke : undefined;
      return pindah({ jenis: 'algoritma', keputusan: kep }, kep, ke);
    }
    return { ...tanpa, keputusan: kep };
  }
  return tanpa;
}

// ================================================================= algoritma

/** K20: tekanan dianggap kosong bila <= 0 (toleransi 1e-9). */
export const kosong = (v: number) => v <= EPS;

/** Max Pressure urutan tetap (port `max_pressure.putuskan`, isi hilir = 0, tanpa `tahan_bila_mengalir`). */
export function putuskanMaxPressure(
  fase: number,
  tekanan: number[],
  mp: { ambang: number; pindahBilaKosong: boolean },
): KeputusanMp {
  const p = tekanan;
  let jMaks: number | null = null;
  for (let j = 0; j < p.length; j++) {
    if (j === fase) continue;
    // max(key=(p[j], -j)): nilai terbesar; seri -> indeks terkecil (yang pertama ditemukan).
    if (jMaks === null || p[j] > p[jMaks]) jMaks = j;
  }
  const dasar = { algoritma: 'max-pressure' as const, fase, tekanan: [...p], ambang: mp.ambang };
  if (jMaks === null) return { ...dasar, pindah: false, jMaks, selisih: 0, aturan: 'satu-kaki' };
  const selisih = p[jMaks] - p[fase];
  if (mp.pindahBilaKosong && kosong(p[fase]) && !kosong(p[jMaks]))
    return { ...dasar, pindah: true, jMaks, selisih, aturan: 'hijau-kosong' };
  if (selisih > mp.ambang + EPS)
    return { ...dasar, pindah: true, jMaks, selisih, aturan: 'selisih' };
  return { ...dasar, pindah: false, jMaks, selisih, aturan: 'pertahankan' };
}

/**
 * Max Pressure memilih fase (mode 'tekanan'). Urutan aturan:
 *  1. Pengaman tunggu: kaki merah > `tungguMaksS` dipilih (terlama dulu), apa pun tekanannya.
 *  2. Hijau maks tercapai dan ada kaki lain bertekanan > 0: pindah ke yang terbesar.
 *  3. Hijau kosong (tekanan fase sekarang 0) dan ada kaki lain > 0: pindah.
 *  4. Selisih (terbesar lain - fase sekarang) >= ambang: pindah.
 * Seri: fase sekarang dipertahankan; antar kaki lain, indeks terkecil (urutan tetap U,T,S,B). Hanya dipanggil pada
 * titik keputusan, jadi hijau min sudah terpenuhi.
 */
export function putuskanTekanan(k: KeadaanLampu, tekanan: number[], p: ParamBayangan): KeputusanMp {
  const fase = k.fase;
  const dasar = {
    algoritma: 'max-pressure' as const,
    fase,
    tekanan: [...tekanan],
    ambang: p.mp.ambang,
  };
  let jMaks: number | null = null;
  let terlama: number | null = null;
  for (let j = 0; j < tekanan.length; j++) {
    if (j === fase) continue;
    if (jMaks === null || tekanan[j] > tekanan[jMaks]) jMaks = j;
    if (
      k.lamaMerah[j] > p.tungguMaksS + EPS &&
      (terlama === null || k.lamaMerah[j] > k.lamaMerah[terlama])
    )
      terlama = j;
  }
  if (jMaks === null)
    return { ...dasar, pindah: false, jMaks, selisih: 0, aturan: 'satu-kaki', ke: fase };
  const selisih = tekanan[jMaks] - tekanan[fase];
  const hasil = (pindah: boolean, aturan: KeputusanMp['aturan'], ke: number): KeputusanMp => ({
    ...dasar,
    pindah,
    jMaks,
    selisih,
    aturan,
    ke,
    ...(aturan === 'pengaman-tunggu' ? { lamaS: k.lamaMerah[ke] } : {}),
    ...(aturan === 'hijau-maks' ? { lamaS: k.lamaTahap } : {}),
  });
  if (terlama !== null) return hasil(true, 'pengaman-tunggu', terlama);
  const adaIsi = !kosong(tekanan[jMaks]);
  if (adaIsi && k.lamaTahap >= p.lampu.hijauMaks - EPS) return hasil(true, 'hijau-maks', jMaks);
  if (adaIsi && p.mp.pindahBilaKosong && kosong(tekanan[fase]))
    return hasil(true, 'hijau-kosong', jMaks);
  if (selisih > EPS && selisih >= p.mp.ambang - EPS) return hasil(true, 'tekanan', jMaks);
  return hasil(false, 'pertahankan', fase);
}

/** Hijau rencana timer dibatasi ke [hijauMin, hijauMaks]. */
export function rencanaTimer(p: ParamBayangan): number {
  return Math.min(p.lampu.hijauMaks, Math.max(p.lampu.hijauMin, p.timerHijauS));
}

export function putuskanWaktuTetap(
  fase: number,
  lamaHijau: number,
  rencana: number,
): KeputusanWaktuTetap {
  return {
    algoritma: 'waktu-tetap',
    pindah: lamaHijau >= rencana - EPS,
    fase,
    lamaHijau,
    rencana,
  };
}

// ================================================================= model antrean

/** Kaki i sedang melepas kendaraan selama detik yang dimulai pada keadaan `k` (SEBELUM `maju`). */
export function sedangMengalir(k: KeadaanLampu, i: number, a: ParamBayangan['antrean']): boolean {
  if (i !== k.fase) return false;
  if (k.tahap === 'hijau') return k.lamaTahap >= a.hilangAwalS - EPS;
  return k.tahap === 'kuning' && a.kurasSaatKuning;
}

/**
 * Satu detik model antrean: tambah kedatangan, lalu kuras kaki yang mengalir dengan arus jenuh (kend/detik).
 * Mengubah `antrean` dan `keluar` di tempat.
 */
export function majuAntrean(
  antrean: number[],
  keluar: number[],
  datang: number[],
  k: KeadaanLampu,
  a: ParamBayangan['antrean'],
  dt = 1,
): void {
  const laju = a.arusJenuhKendJam / 3600;
  for (let i = 0; i < antrean.length; i++) {
    const d = datang[i];
    antrean[i] += Number.isFinite(d) && d > 0 ? d : 0;
    if (sedangMengalir(k, i, a)) {
      const lepas = Math.min(antrean[i], laju * dt);
      antrean[i] -= lepas;
      keluar[i] += lepas;
    }
    if (antrean[i] < EPS) antrean[i] = 0;
  }
}

// ================================================================= mode (histeresis timer <-> Max Pressure)

export interface KeadaanMode {
  mode: ModeBayangan;
  target: ModeBayangan;
  /** Detik berturut-turut semua kamera sehat. */
  sehatBeruntun: number;
  /** Indeks kaki yang kameranya tidak sehat pada detik terakhir. */
  tidakSehat: number[];
}

/** Mulai di mode timer: kamera belum terbukti sehat. */
export function modeAwal(): KeadaanMode {
  return { mode: 'timer', target: 'timer', sehatBeruntun: 0, tidakSehat: [] };
}

/** Status kamera dari umur frame terakhir (ms; null = belum pernah ada frame). Tepat di ambang = masih sehat. */
export function statusKamera(umurFrameMs: number | null, putusS: number): StatusKamera {
  if (umurFrameMs === null) return 'belum';
  return umurFrameMs > putusS * 1000 ? 'putus' : 'sehat';
}

export function perbaruiMode(m: KeadaanMode, status: StatusKamera[], pulihS: number): void {
  m.tidakSehat = status.flatMap((s, i) => (s === 'sehat' ? [] : [i]));
  if (m.tidakSehat.length > 0) {
    m.target = 'timer';
    m.sehatBeruntun = 0;
    return;
  }
  m.sehatBeruntun += 1;
  if (m.sehatBeruntun >= pulihS) m.target = 'max-pressure';
}

// ================================================================= perkiraan sisa waktu

export interface SisaKaki {
  warna: WarnaLampu;
  /** Lama warna sekarang (detik). */
  lamaS: number;
  /** Perkiraan sisa sampai warna kaki ini berganti (detik). min = maks bila pasti (timer, kuning). */
  sisaMinS: number;
  sisaMaksS: number;
}

/** Rentang lama satu hijau penuh di mode tertentu. */
function rentangHijau(mode: ModeBayangan, p: ParamBayangan): [number, number] {
  if (mode === 'timer') {
    const r = hijauTimerNyata(p);
    return [r, r];
  }
  return [p.lampu.hijauMin, p.lampu.hijauMaks];
}

/** Titik keputusan berikut SETELAH lama hijau g (keputusan di g sudah diambil pada tick itu); dibatasi hijau maks. */
export function titikKeputusanBerikut(g: number, L: ParamLampu): number {
  if (g < L.hijauMin - EPS) return Math.min(L.hijauMin, L.hijauMaks);
  const k = Math.floor((g - L.hijauMin) / L.intervalKeputusan + EPS) + 1;
  return Math.min(L.hijauMin + k * L.intervalKeputusan, L.hijauMaks);
}

/** Lama hijau timer yang sebenarnya: titik keputusan pertama >= max(hijau min, rencana), dibatasi hijau maks. */
export function hijauTimerNyata(p: ParamBayangan): number {
  const L = p.lampu;
  const r = Math.max(L.hijauMin, rencanaTimer(p));
  const k = Math.ceil((r - L.hijauMin) / L.intervalKeputusan - EPS);
  return Math.min(L.hijauMin + Math.max(0, k) * L.intervalKeputusan, L.hijauMaks);
}

/** Algoritma yang memutuskan hijau berjalan: waktu tetap bila target timer (langsung) atau mode masih timer. */
export function algoritmaAktif(m: KeadaanMode): 'max-pressure' | 'waktu-tetap' {
  return m.mode === 'max-pressure' && m.target === 'max-pressure' ? 'max-pressure' : 'waktu-tetap';
}

/**
 * Perkiraan sisa per kaki. Hijau berjalan memakai `algoritmaAktif`, hijau berikutnya memakai `mode.target`. Max
 * Pressure: hijau berjalan [titik keputusan berikut, hijau maks]; kaki merah dibatasi juga oleh merah terlama. Bukan
 * janji: pindah paksa merah terlama bisa memotong hijau lebih awal.
 */
export function perkiraanSisa(k: KeadaanLampu, mode: KeadaanMode, p: ParamBayangan): SisaKaki[] {
  const L = p.lampu;
  const jeda = L.kuning + L.semuaMerah;
  const g = k.lamaTahap;
  let dasarMin: number;
  let dasarMaks: number;
  let hijauMin = 0;
  let hijauMaks = 0;
  if (k.tahap === 'hijau') {
    const berikut = titikKeputusanBerikut(g, L);
    if (algoritmaAktif(mode) === 'waktu-tetap') {
      // Berakhir di titik keputusan pertama >= rencana; bila rencana sudah lewat (baru beralih), di titik berikut.
      const akhir = g < hijauTimerNyata(p) - EPS ? hijauTimerNyata(p) : berikut;
      hijauMin = hijauMaks = Math.max(0, akhir - g);
    } else {
      // Max Pressure: paling cepat di titik keputusan berikut, paling lambat hijau maks.
      hijauMin = Math.max(0, berikut - g);
      hijauMaks = Math.max(hijauMin, L.hijauMaks - g);
    }
    dasarMin = hijauMin + jeda;
    dasarMaks = hijauMaks + jeda;
  } else if (k.tahap === 'kuning') {
    dasarMin = dasarMaks = Math.max(0, L.kuning - g) + L.semuaMerah;
  } else {
    dasarMin = dasarMaks = Math.max(0, L.semuaMerah - g);
  }
  const [tMin, tMaks] = rentangHijau(mode.target, p);
  const pilihFase = p.urutan === 'tekanan' && algoritmaAktif(mode) === 'max-pressure';
  const hasil: SisaKaki[] = [];
  for (let i = 0; i < k.n; i++) {
    const warna = warnaKaki(k, i);
    if (warna === 'hijau') {
      hasil.push({ warna, lamaS: g, sisaMinS: hijauMin, sisaMaksS: hijauMaks });
      continue;
    }
    if (warna === 'kuning') {
      const s = Math.max(0, L.kuning - g);
      hasil.push({ warna, lamaS: g, sisaMinS: s, sisaMaksS: s });
      continue;
    }
    if (pilihFase) {
      // Mode 'tekanan': giliran tidak berurutan. Kaki pilihan (`berikut`, hanya diketahui sejak kuning) pasti
      // setelah sisa fase sekarang; kaki lain paling cepat satu hijau min lebih lama (">="), paling lambat
      // dibatasi pengaman tunggu (`tungguMaksS`, bukan `merahMaks`) ditambah sisa fase sekarang.
      const pilihan = k.berikut === i;
      const sMin = pilihan || k.berikut === undefined ? dasarMin : dasarMin + L.hijauMin + jeda;
      const sMaks = pilihan ? dasarMin : dasarMaks + Math.max(0, p.tungguMaksS - k.lamaMerah[i]);
      hasil.push({
        warna,
        lamaS: k.lamaMerah[i],
        sisaMinS: sMin,
        sisaMaksS: Math.max(sMin, sMaks),
      });
      continue;
    }
    // Kaki merah: berapa hijau lain sebelum gilirannya.
    let d = (i - k.fase + k.n) % k.n; // 1..n-1 saat hijau/kuning; 0 = fase berjalan (semua merah)
    if (k.tahap === 'semua_merah') d = d === 0 ? k.n : d;
    const antara = Math.max(0, d - 1);
    const sMin = dasarMin + antara * (tMin + jeda);
    let sMaks = dasarMaks + antara * (tMaks + jeda);
    if (mode.mode === 'max-pressure' || mode.target === 'max-pressure')
      sMaks = Math.max(sMin, Math.min(sMaks, L.merahMaks - k.lamaMerah[i]));
    hasil.push({ warna, lamaS: k.lamaMerah[i], sisaMinS: sMin, sisaMaksS: Math.max(sMin, sMaks) });
  }
  return hasil;
}

// ================================================================= mesin lengkap (1 Hz)

export interface Perpindahan {
  detik: number;
  fase: number;
  /** Fase hijau berikutnya yang dipilih. */
  ke: number;
  lamaHijau: number;
  mode: ModeBayangan;
  /** Algoritma yang benar-benar memutuskan hijau ini (waktu tetap bila target timer walau mode masih MP). */
  algoritma: 'max-pressure' | 'waktu-tetap';
  alasan: AlasanPindah;
}

export interface PergantianMode {
  detik: number;
  dari: ModeBayangan;
  ke: ModeBayangan;
}

export interface MasukanDetik {
  /** Kendaraan datang per kaki selama detik ini (dari kamera; 0 bila tanpa data). */
  datang: number[];
  /** Status kamera per kaki pada akhir detik ini. */
  status: StatusKamera[];
}

export const JENDELA_DATANG_S = 60;
const RIWAYAT_MAKS = 20;

export class MesinBayangan {
  readonly n: number;
  detik = 0;
  readonly lampu: KeadaanLampu;
  readonly mode: KeadaanMode = modeAwal();
  readonly antrean: number[];
  readonly keluar: number[];
  readonly datangTotal: number[];
  /** Kedatangan per detik, jendela geser `JENDELA_DATANG_S` (per kaki). */
  private readonly jendela: number[][];
  riwayat: Perpindahan[] = [];
  pergantianMode: PergantianMode[] = [];
  keputusanTerakhir: { detik: number; keputusan: Keputusan } | null = null;

  constructor(
    n: number,
    readonly p: ParamBayangan,
  ) {
    this.lampu = lampuAwal(n);
    this.n = n;
    this.antrean = Array(n).fill(0);
    this.keluar = Array(n).fill(0);
    this.datangTotal = Array(n).fill(0);
    this.jendela = Array.from({ length: n }, () => []);
  }

  /** Target timer = waktu tetap LANGSUNG di titik keputusan berikut (hijau min tetap ditegakkan pengendali). */
  private putuskan = (k: KeadaanLampu): Keputusan =>
    algoritmaAktif(this.mode) === 'max-pressure'
      ? this.p.urutan === 'tekanan'
        ? putuskanTekanan(k, this.antrean, this.p)
        : putuskanMaxPressure(k.fase, this.antrean, this.p.mp)
      : putuskanWaktuTetap(k.fase, k.lamaTahap, rencanaTimer(this.p));

  /** Satu tick 1 detik. Urutan sama dengan loop Python: arus selama detik itu, `maju`, lalu `langkah`. */
  langkah(m: MasukanDetik): HasilLangkah {
    if (m.datang.length !== this.n || m.status.length !== this.n)
      throw new Error('panjang masukan tidak sama dengan jumlah kaki');
    majuAntrean(this.antrean, this.keluar, m.datang, this.lampu, this.p.antrean);
    for (let i = 0; i < this.n; i++) {
      const d = Number.isFinite(m.datang[i]) && m.datang[i] > 0 ? m.datang[i] : 0;
      this.datangTotal[i] += d;
      const w = this.jendela[i];
      w.push(d);
      if (w.length > JENDELA_DATANG_S) w.shift();
    }
    maju(this.lampu, 1);
    this.detik += 1;
    perbaruiMode(this.mode, m.status, this.p.pulihS);
    const algoritma = algoritmaAktif(this.mode);
    const h = langkahLampu(
      this.lampu,
      this.p.lampu,
      this.putuskan,
      this.p.urutan === 'tekanan' && algoritma === 'max-pressure',
    );
    if (h.keputusan) this.keputusanTerakhir = { detik: this.detik, keputusan: h.keputusan };
    if (h.pindah) {
      this.riwayat.push({ detik: this.detik, ...h.pindah, mode: this.mode.mode, algoritma });
      if (this.riwayat.length > RIWAYAT_MAKS) this.riwayat.shift();
    }
    // Batas fase: hijau kaki berikutnya baru dimulai (mode resmi berganti; timer sudah dipakai sejak keputusan).
    if (h.berubah && this.lampu.tahap === 'hijau' && this.mode.mode !== this.mode.target) {
      this.pergantianMode.push({ detik: this.detik, dari: this.mode.mode, ke: this.mode.target });
      if (this.pergantianMode.length > RIWAYAT_MAKS) this.pergantianMode.shift();
      this.mode.mode = this.mode.target;
    }
    return h;
  }

  /** Kedatangan dalam jendela terakhir (kendaraan) dan panjang jendela terisi (detik). */
  datangJendela(i: number): { jumlah: number; detik: number } {
    const w = this.jendela[i];
    return { jumlah: w.reduce((a, b) => a + b, 0), detik: w.length };
  }

  sisa(): SisaKaki[] {
    return perkiraanSisa(this.lampu, this.mode, this.p);
  }
}
