/**
 * Skala meter untuk panjang antrean (T2 plan tingkat macet). Modul murni (tanpa Node/Bun, tanpa impor konfig).
 *
 * `skalaMeter` = tangga jarak per kaki: daftar `{ pita, meter }` urut naik. `pita` = posisi RELATIF sepanjang zona
 * antrean (0 = garis berhenti, 1 = tepi jauh zona; sumbu yang sama dengan pita `PengukurAntreanKotak`), `meter` = jarak
 * jalan sebenarnya dari garis berhenti. Wajib berawal (0, 0) dan berakhir di pita 1 (meter = panjang zona); titik tengah
 * opsional (memperbaiki perspektif: pita jauh mewakili jalan lebih panjang). Interpolasi linear per segmen.
 *
 * Angka meter diisi PEMILIK (tidak ada nilai bawaan). Skala terikat gambar acuan dan versi penanda: kamera yang
 * bergeser membuat meter salah tanpa pemberitahuan.
 */

export interface TitikSkala {
  pita: number;
  meter: number;
}

export const BATAS_SKALA = {
  /** Jumlah titik maksimum (termasuk (0,0) dan ujung). */
  maksTitik: 6,
  minTitik: 2,
  /** Panjang zona wajar (m). */
  minPanjangM: 1,
  maksPanjangM: 500,
} as const;

export interface GalatSkala {
  kode: string;
  pesan: string;
  /** Jalur relatif terhadap `skalaMeter`, mis. `[2].meter` atau ''. */
  jalur: string;
}

/** Galat skala (kosong bila sah). Tidak melempar. */
export function galatSkala(skala: readonly TitikSkala[]): GalatSkala[] {
  const g: GalatSkala[] = [];
  const tambah = (kode: string, pesan: string, jalur = '') => g.push({ kode, pesan, jalur });
  if (skala.length < BATAS_SKALA.minTitik) {
    tambah(
      'skala-kurang-titik',
      'Skala meter butuh minimal dua titik: garis berhenti dan tepi jauh zona.',
    );
    return g;
  }
  if (skala.length > BATAS_SKALA.maksTitik) {
    tambah('skala-kelebihan-titik', `Skala meter maksimal ${BATAS_SKALA.maksTitik} titik.`);
    return g;
  }
  let angkaOk = true;
  skala.forEach((t, i) => {
    if (!Number.isFinite(t.pita) || t.pita < 0 || t.pita > 1) {
      angkaOk = false;
      tambah(
        'skala-pita-di-luar',
        'Posisi titik skala harus di antara 0% dan 100%.',
        `[${i}].pita`,
      );
    }
    if (!Number.isFinite(t.meter) || t.meter < 0) {
      angkaOk = false;
      tambah('skala-meter-negatif', 'Jarak meter tidak boleh negatif.', `[${i}].meter`);
    }
  });
  if (!angkaOk) return g;
  const awal = skala[0] as TitikSkala;
  const akhir = skala[skala.length - 1] as TitikSkala;
  if (awal.pita !== 0 || awal.meter !== 0)
    tambah('skala-awal', 'Titik pertama skala harus di garis berhenti (0%, 0 m).', '[0]');
  if (akhir.pita !== 1)
    tambah(
      'skala-akhir',
      'Titik terakhir skala harus di tepi jauh zona (100%).',
      `[${skala.length - 1}].pita`,
    );
  for (let i = 1; i < skala.length; i++) {
    const a = skala[i - 1] as TitikSkala;
    const b = skala[i] as TitikSkala;
    if (b.pita <= a.pita)
      tambah(
        'skala-pita-tidak-naik',
        'Posisi titik skala harus naik tegas (makin jauh dari garis berhenti).',
        `[${i}].pita`,
      );
    if (b.meter <= a.meter)
      tambah(
        'skala-meter-tidak-naik',
        'Jarak meter harus naik tegas searah posisi titik.',
        `[${i}].meter`,
      );
  }
  if (akhir.meter < BATAS_SKALA.minPanjangM || akhir.meter > BATAS_SKALA.maksPanjangM)
    tambah(
      'skala-panjang-tak-wajar',
      `Panjang zona antrean harus antara ${BATAS_SKALA.minPanjangM} dan ${BATAS_SKALA.maksPanjangM} meter.`,
      `[${skala.length - 1}].meter`,
    );
  return g;
}

export function skalaSah(skala: readonly TitikSkala[]): boolean {
  return galatSkala(skala).length === 0;
}

/** Panjang zona antrean (m) = meter titik terakhir. */
export function panjangZonaMeter(skala: readonly TitikSkala[]): number {
  return skala[skala.length - 1]?.meter ?? 0;
}

function konversi(
  skala: readonly TitikSkala[],
  nilai: number,
  dari: 'pita' | 'meter',
  ke: 'pita' | 'meter',
): number {
  const n = skala.length;
  const pertama = skala[0] as TitikSkala;
  const terakhir = skala[n - 1] as TitikSkala;
  if (!(nilai > pertama[dari])) return pertama[ke];
  if (nilai >= terakhir[dari]) return terakhir[ke];
  for (let i = 1; i < n; i++) {
    const a = skala[i - 1] as TitikSkala;
    const b = skala[i] as TitikSkala;
    if (nilai <= b[dari]) {
      const t = (nilai - a[dari]) / (b[dari] - a[dari]);
      return a[ke] + t * (b[ke] - a[ke]);
    }
  }
  return terakhir[ke];
}

/** Pita relatif (0..1, boleh pecahan) menjadi meter; di luar rentang dijepit ke ujung. Skala harus sah. */
export function pitaKeMeter(skala: readonly TitikSkala[], pita: number): number {
  return konversi(skala, pita, 'pita', 'meter');
}

/** Kebalikan `pitaKeMeter`: meter menjadi pita relatif 0..1 (dijepit). Skala harus sah. */
export function meterKePita(skala: readonly TitikSkala[], meter: number): number {
  return konversi(skala, meter, 'meter', 'pita');
}

/**
 * Ujung antrean dalam meter. `pitaTerisi` = jumlah pita antrean dari garis berhenti (`HasilAntreanKotak.pita`,
 * hasil `pitaAntrean`: pita terisi berturut-turut, celah <= `celah` pita kosong ikut), `nPita` = jumlah pita zona.
 * Ujung = tepi jauh pita terakhir yang terisi (pita/nPita). Skala ada dan sah tetapi tidak ada pita terisi = 0 m (tidak
 * ada antrean); null hanya bila skala tidak ada/tak sah atau `nPita` tak sah.
 */
export function ujungAntreanMeter(
  skala: readonly TitikSkala[] | undefined,
  pitaTerisi: number,
  nPita: number,
): number | null {
  if (!skala || !skalaSah(skala) || !(nPita > 0)) return null;
  if (!(pitaTerisi > 0)) return 0;
  return pitaKeMeter(skala, pitaTerisi / nPita);
}

/** Skala dari panjang zona (m) dan titik tengah opsional (urut naik). Sah-tidaknya dicek `galatSkala`. */
export function skalaDariPanjang(
  panjang: number,
  tengah: readonly TitikSkala[] = [],
): TitikSkala[] {
  return [{ pita: 0, meter: 0 }, ...tengah.map((t) => ({ ...t })), { pita: 1, meter: panjang }];
}

/**
 * Baca isian "panjang zona (m)" (angka atau teks, koma desimal boleh), jepit ke rentang wajar, bulatkan 1 desimal.
 * `null` bila kosong/bukan angka. `dijepit` true bila nilai asal di luar rentang (UI memberi tahu pengguna).
 */
export function bacaPanjangZona(
  masukan: number | string,
): { nilai: number; dijepit: boolean } | null {
  const n = typeof masukan === 'number' ? masukan : Number(masukan.trim().replace(',', '.'));
  if (masukan === '' || !Number.isFinite(n)) return null;
  const j = Math.min(BATAS_SKALA.maksPanjangM, Math.max(BATAS_SKALA.minPanjangM, n));
  return { nilai: Math.round(j * 10) / 10, dijepit: j !== n };
}
