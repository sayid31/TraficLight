/**
 * Skala meter untuk panjang antrean (T2 plan tingkat macet). Modul murni (tanpa Node/Bun, tanpa impor konfig).
 *
 * `skalaMeter` = tangga jarak per kaki: daftar `{ pita, meter }` urut naik. `pita` = posisi RELATIF sepanjang zona
 * antrean (0 = garis berhenti, 1 = tepi jauh zona; sumbu yang sama dengan pita `PengukurAntreanKotak`: jarak tegak lurus
 * dari garis berhenti ke arah sisi datang dibagi jarak terjauh sudut zona), `meter` = jarak jalan sebenarnya dari garis
 * berhenti. Wajib berawal (0, 0). Titik terakhir boleh di pita < 1 (titik acuan terjauh dari alat mistar; sisanya sampai
 * ujung zona = PERKIRAAN) atau tepat di pita 1 (meter = panjang zona, bentuk T2).
 *
 * Pemetaan (T2b): dua titik = linear. Tiga titik atau lebih (termasuk (0,0)) = pemetaan proyektif satu dimensi
 * `m(p) = a*p / (1 + c*p)` (b = 0 karena m(0) = 0; kamera perspektif memetakan jarak jalan ke layar secara proyektif,
 * jadi bagian jauh mewakili jalan lebih panjang dan ekstrapolasi ke ujung zona masuk akal). Pasangan titik acuan
 * dipilih yang paling kecil galat maksimumnya terhadap SEMUA titik (3 titik: tepat; lebih banyak: pilih tiga titik
 * terbaik, tanpa kuadrat terkecil supaya titik pilihan tetap tepat). Wajib valid: penyebut > 0 dan monoton naik di [0,1]
 * (a > 0, c > -0.9) dan panjang zona perkiraan wajar. Bila tidak valid atau tak cocok dengan titik lain di luar
 * toleransi, jatuh ke interpolasi linear per segmen (ekstrapolasi linear dengan kemiringan segmen terakhir).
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
  /** Pemetaan proyektif: penyebut 1 + c*p minimal 0,1 (c > -0.9), kemiringan paling jauh 100x awal. */
  minCProyektif: -0.9,
  /** Galat boleh titik acuan terhadap model proyektif: maksimum dari ini (m) atau 5% dari meter titik. */
  toleransiM: 0.5,
  toleransiRel: 0.05,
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
  if (awal.pita !== 0 || awal.meter !== 0)
    tambah('skala-awal', 'Titik pertama skala harus di garis berhenti (0%, 0 m).', '[0]');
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
  if (g.length > 0) return g;
  const panjang = panjangZonaMeter(skala);
  if (panjang < BATAS_SKALA.minPanjangM || panjang > BATAS_SKALA.maksPanjangM)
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

/**
 * Panjang zona antrean (m) = meter di ujung zona menurut PEMETAAN (`pitaKeMeter(1)`, satu sumber kebenaran dengan
 * `antreanMeter`). Bila titik terakhir ada di pita 1 tetapi model proyektif tidak memakainya, angka ini bisa sedikit
 * berbeda dari meter titik itu: lihat `selisihUjung`.
 */
export function panjangZonaMeter(skala: readonly TitikSkala[]): number {
  return skala.length === 0 ? 0 : buatPemeta(skala).pitaKeMeter(1);
}

/** |model(1) - meter titik di pita 1| (0 bila titik terakhir belum di pita 1): peringatan "galat pas". */
export function selisihUjung(skala: readonly TitikSkala[]): number {
  const t = skala[skala.length - 1];
  return t && t.pita >= 1 ? Math.abs(panjangZonaMeter(skala) - t.meter) : 0;
}

export interface Pemeta {
  mode: 'linear' | 'proyektif';
  /**
   * 'kasar' = titik acuan terjauh terlalu dekat garis berhenti atau ujung zona peka terhadap derau 5%: proyektif
   * tidak dipakai dan perkiraan di luar titik terjauh tidak bisa diandalkan.
   */
  kualitas: 'baik' | 'kasar';
  /** Pita relatif -> meter; dijepit ke 0..1. */
  pitaKeMeter(pita: number): number;
  /** Meter -> pita relatif; dijepit ke 0..1. */
  meterKePita(meter: number): number;
}

const jepit01 = (v: number) => (v > 0 ? (v < 1 ? v : 1) : 0);

/** Pemeta linear per segmen saja (perilaku T2), untuk pembanding dan cadangan. */
export function pemetaLinear(skala: readonly TitikSkala[], kasar = false): Pemeta {
  const n = skala.length;
  const terakhir = skala[n - 1] as TitikSkala;
  const sebelum = skala[n - 2] ?? { pita: 0, meter: 0 };
  // Kemiringan segmen terakhir dipakai ke ujung zona bila titik terakhir belum di pita 1 (perkiraan).
  const lerengAkhir = (terakhir.meter - sebelum.meter) / (terakhir.pita - sebelum.pita || 1);
  const meterUjung =
    terakhir.pita >= 1 ? terakhir.meter : terakhir.meter + lerengAkhir * (1 - terakhir.pita);
  const dalam = (nilai: number, dari: 'pita' | 'meter', tujuan: 'pita' | 'meter'): number => {
    for (let i = 1; i < n; i++) {
      const a = skala[i - 1] as TitikSkala;
      const b = skala[i] as TitikSkala;
      if (nilai <= b[dari]) {
        const t = (nilai - a[dari]) / (b[dari] - a[dari]);
        return a[tujuan] + t * (b[tujuan] - a[tujuan]);
      }
    }
    return terakhir[tujuan];
  };
  return {
    mode: 'linear',
    kualitas: kasar ? 'kasar' : 'baik',
    pitaKeMeter(pita) {
      if (!(pita > 0)) return 0;
      if (pita <= terakhir.pita) return dalam(pita, 'pita', 'meter');
      return terakhir.meter + lerengAkhir * (jepit01(pita) - terakhir.pita);
    },
    meterKePita(meter) {
      if (!(meter > 0)) return 0;
      if (meter <= terakhir.meter) return dalam(meter, 'meter', 'pita');
      if (terakhir.pita >= 1 || !(lerengAkhir > 0)) return terakhir.pita;
      return jepit01(terakhir.pita + (Math.min(meter, meterUjung) - terakhir.meter) / lerengAkhir);
    },
  };
}

export interface ParamProyektif {
  a: number;
  c: number;
}

/** m(p) = a*p / (1 + c*p). */
export function meterProyektif(m: ParamProyektif, pita: number): number {
  return (m.a * pita) / (1 + m.c * pita);
}

/** Ambang kualitas (P2-2): derau 5% pada meter acuan, perubahan ujung zona maksimum, dan batas titik terjauh. */
const DERAU_ACUAN = 0.05;
const UBAH_UJUNG_MAKS = 0.5;
const PITA_TERJAUH_MIN = 0.35;
const RASIO_EKSTRAPOLASI_MAKS = 3;

/**
 * Cocokkan pemetaan proyektif ke titik skala (titik (0,0) tidak dihitung). Null bila < 3 titik, tak ada pasangan
 * titik yang valid (a > 0, c > -0.9, panjang zona wajar), atau galat maksimum terhadap titik acuan melebihi toleransi.
 * Tanpa uji kualitas (lihat `cocokkanProyektif`).
 */
function cocokkanMentah(skala: readonly TitikSkala[]): ParamProyektif | null {
  if (skala.length < 3) return null;
  const titik = skala.filter((t) => t.pita > 0 && t.meter > 0);
  let terbaik: { m: ParamProyektif; galat: number } | null = null;
  for (let i = 0; i < titik.length; i++) {
    for (let j = i + 1; j < titik.length; j++) {
      const t1 = titik[i] as TitikSkala;
      const t2 = titik[j] as TitikSkala;
      if (!(t2.pita > t1.pita) || !(t2.meter > t1.meter)) continue;
      // a - c*meter = meter/pita di kedua titik.
      const s1 = t1.meter / t1.pita;
      const s2 = t2.meter / t2.pita;
      const c = (s1 - s2) / (t2.meter - t1.meter);
      const a = s1 + c * t1.meter;
      const m = { a, c };
      if (!Number.isFinite(a) || !Number.isFinite(c) || !(a > 0) || c <= BATAS_SKALA.minCProyektif)
        continue;
      const ujung = meterProyektif(m, 1);
      if (!(ujung >= BATAS_SKALA.minPanjangM) || ujung > BATAS_SKALA.maksPanjangM) continue;
      let galat = 0;
      let cocok = true;
      for (const t of titik) {
        const g = Math.abs(meterProyektif(m, t.pita) - t.meter);
        if (g > Math.max(BATAS_SKALA.toleransiM, BATAS_SKALA.toleransiRel * t.meter)) cocok = false;
        galat = Math.max(galat, g);
      }
      if (cocok && (!terbaik || galat < terbaik.galat - 1e-9)) terbaik = { m, galat };
    }
  }
  return terbaik ? terbaik.m : null;
}

/** Hasil uji kualitas: model proyektif (null bila ditolak) dan penanda "kasar". */
function analisisProyektif(skala: readonly TitikSkala[]): {
  m: ParamProyektif | null;
  kasar: boolean;
} {
  const m = cocokkanMentah(skala);
  const terjauh = skala[skala.length - 1];
  if (!m || !terjauh) return { m: null, kasar: false };
  if (terjauh.pita < 1) {
    // Ekstrapolasi jauh dari titik terjauh yang dekat garis berhenti tidak bisa diandalkan.
    if (
      terjauh.pita < PITA_TERJAUH_MIN &&
      meterProyektif(m, 1) > RASIO_EKSTRAPOLASI_MAKS * terjauh.meter
    )
      return { m: null, kasar: true };
  }
  // Sensitivitas: gangguan +-5% pada tiap meter acuan tidak boleh mengubah ujung zona lebih dari 50%.
  const ujung = meterProyektif(m, 1);
  if (terjauh.pita < 1) {
    for (let i = 1; i < skala.length; i++) {
      for (const f of [1 - DERAU_ACUAN, 1 + DERAU_ACUAN]) {
        const ganggu = skala.map((t, j) => (j === i ? { pita: t.pita, meter: t.meter * f } : t));
        const m2 = cocokkanMentah(ganggu);
        if (m2 && Math.abs(meterProyektif(m2, 1) - ujung) > UBAH_UJUNG_MAKS * ujung)
          return { m: null, kasar: true };
      }
    }
  }
  return { m, kasar: false };
}

/** Titik acuan terjauh terlalu dekat garis berhenti: perkiraan sampai ujung zona (> ~3x) kasar, mode apa pun. */
function kasarLinear(skala: readonly TitikSkala[]): boolean {
  const t = skala[skala.length - 1];
  return !!t && t.pita < PITA_TERJAUH_MIN;
}

/** Model proyektif bila lolos uji bentuk dan kualitas, selain itu null (pakai linear). */
export function cocokkanProyektif(skala: readonly TitikSkala[]): ParamProyektif | null {
  return analisisProyektif(skala).m;
}

/**
 * Pemeta pita <-> meter untuk skala SAH (dipakai `antreanMeter`, editor, dan video langsung): proyektif bila
 * mungkin, valid, dan lolos uji kualitas; selain itu linear per segmen (`kualitas: 'kasar'` bila ditolak karena
 * titik terjauh terlalu dekat garis berhenti atau terlalu peka derau).
 */
export function buatPemeta(skala: readonly TitikSkala[]): Pemeta {
  // Skala dari konfigurasi tidak berubah selama sesi (objek baru tiap ubahan): cache per larik, dipakai tiap deteksi.
  let p = cachePemeta.get(skala);
  if (!p) {
    p = hitungPemeta(skala);
    cachePemeta.set(skala, p);
  }
  return p;
}

const cachePemeta = new WeakMap<readonly TitikSkala[], Pemeta>();

function hitungPemeta(skala: readonly TitikSkala[]): Pemeta {
  const { m, kasar } = analisisProyektif(skala);
  if (!m) return pemetaLinear(skala, kasar || kasarLinear(skala));
  const ujung = meterProyektif(m, 1);
  return {
    mode: 'proyektif',
    kualitas: 'baik',
    pitaKeMeter: (pita) => (Number.isFinite(pita) ? meterProyektif(m, jepit01(pita)) : 0),
    meterKePita(meter) {
      if (!(meter > 0)) return 0;
      if (meter >= ujung) return 1;
      return meter / (m.a - m.c * meter);
    },
  };
}

/** Pita relatif (0..1, boleh pecahan) menjadi meter; di luar 0..1 dijepit. Skala harus sah. */
export function pitaKeMeter(skala: readonly TitikSkala[], pita: number): number {
  return buatPemeta(skala).pitaKeMeter(pita);
}

/** Kebalikan `pitaKeMeter`: meter menjadi pita relatif 0..1 (dijepit). Skala harus sah. */
export function meterKePita(skala: readonly TitikSkala[], meter: number): number {
  return buatPemeta(skala).meterKePita(meter);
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
