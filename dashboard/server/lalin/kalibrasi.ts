/**
 * Kalibrasi kamera (T2c plan tingkat macet): homografi bidang jalan dari 4 titik. Modul murni (tanpa Node/Bun, tanpa
 * impor konfig), aman diimpor klien dan server.
 *
 * DEFINISI. Pemilik mengklik 4 sudut sebuah persegi panjang di jalan (datar) pada gambar acuan, urut melingkar:
 *   1 = kiri-dekat, 2 = kanan-dekat, 3 = kanan-jauh, 4 = kiri-jauh (dekat = bagian bawah gambar).
 * Sisi 1->2 sepanjang `lebarM` (melintang jalan), sisi 2->3 sepanjang `panjangM` (searah jalan). Di bidang jalan titik
 * dipetakan ke (0,0), (lebarM,0), (lebarM,panjangM), (0,panjangM) meter. Urutan searah/berlawanan jarum jam sama-sama
 * diterima (cermin tidak mengubah jarak), tetapi sudut awal yang salah menukar arti lebar dan panjang.
 *
 * Homografi H (3x3) memetakan piksel -> meter (solusi tertutup 8x8, normalisasi Hartley, tanpa dependensi). SATU
 * kalibrasi per KAMERA dipakai semua zona kamera itu.
 *
 * BATASAN: jalan harus datar dan keempat titik tepat; kamera bergeser/zoom membuat meter salah tanpa pemberitahuan
 * (`kalibrasiMungkinBasi` hanya menangkap perubahan ukuran frame acuan). Titik di atas garis cakrawala tidak punya
 * meter (`pikselKeMeter` -> null). Meter jauh dari persegi acuan makin peka terhadap galat klik (lihat tes derau).
 * Koordinat: fungsi homografi bekerja pada satuan titik yang diberikan (di sini piksel pada `ukuran`); data kalibrasi
 * dan geometri kaki disimpan norm 0..1 dan diubah ke piksel lewat `ukuran`.
 */

type P = readonly [number, number];
export type UkuranBingkai = { lebar: number; tinggi: number };

/** Data kalibrasi kamera (bentuk yang disimpan di `KonfigKamera.kalibrasi`; titik norm 0..1 terhadap frame acuan). */
export interface DataKalibrasi {
  /** Empat titik norm urut melingkar: 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh. */
  titik: readonly (readonly [number, number])[];
  /** Panjang sisi 1->2 (m). */
  lebarM: number;
  /** Panjang sisi 2->3 (m). */
  panjangM: number;
  /** Ukuran frame acuan saat dikalibrasi; beda dengan ukuran acuan konfigurasi = mungkin basi. */
  ukuranAcuan?: UkuranBingkai;
}

export const BATAS_KALIBRASI = {
  minM: 0.3,
  maksM: 300,
  /** Toleransi titik di luar frame (norm); klik di tepi boleh sedikit keluar. */
  toleransiFrame: 0.02,
  /** Luas segiempat minimum (norm, 1 = seluruh frame). */
  luasMinNorm: 0.0005,
  /** |silang| terkecil tiap sudut (norm^2): menolak titik hampir segaris. */
  silangMinNorm: 1e-5,
  /**
   * Batas "dapat diandalkan": titik yang jaraknya > ini dari pusat persegi acuan (atau di balik cakrawala) dianggap
   * tidak punya meter (`pikselKeMeter` null). Dekat cakrawala homografi meledak (meter -> tak hingga) dan tak bisa
   * diandalkan; juga membatasi pita jarak dan jumlah garisnya.
   */
  andalM: 150,
  /** Batas selisih rasio aspek frame stream terhadap frame acuan kalibrasi (2%). */
  toleransiAspek: 0.02,
} as const;

export const PETUNJUK_URUTAN_SUDUT =
  'Urutan sudut: 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh. Sisi 1-2 = lebar (m), sisi 2-3 = panjang (m).';

export interface GalatKalibrasi {
  kode: string;
  pesan: string;
  /** Jalur relatif terhadap `kalibrasi`, mis. `titik[2]`, `lebarM`, atau ''. */
  jalur: string;
}

// ---------------------------------------------------------------------------------------------------------
// Aljabar kecil 3x3 / 8x8
// ---------------------------------------------------------------------------------------------------------

type M3 = readonly [number, number, number, number, number, number, number, number, number];

function kali3(a: M3, b: M3): M3 {
  const r: number[] = [];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += (a[i * 3 + k] as number) * (b[k * 3 + j] as number);
      r.push(s);
    }
  return r as unknown as M3;
}

function det3(m: M3): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

function invers3(m: M3): M3 | null {
  const d = det3(m);
  if (!Number.isFinite(d) || d === 0) return null;
  const c = (a: number, b: number, c2: number, d2: number) => (a * d2 - b * c2) / d;
  return [
    c(m[4], m[5], m[7], m[8]),
    -c(m[1], m[2], m[7], m[8]),
    c(m[1], m[2], m[4], m[5]),
    -c(m[3], m[5], m[6], m[8]),
    c(m[0], m[2], m[6], m[8]),
    -c(m[0], m[2], m[3], m[5]),
    c(m[3], m[4], m[6], m[7]),
    -c(m[0], m[1], m[6], m[7]),
    c(m[0], m[1], m[3], m[4]),
  ] as unknown as M3;
}

/** Selesaikan A x = b (n x n) dengan eliminasi Gauss + pivot sebagian; null bila singular. */
function selesaikan(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((baris, i) => [...baris, b[i] as number]);
  for (let k = 0; k < n; k++) {
    let p = k;
    for (let i = k + 1; i < n; i++)
      if (Math.abs((m[i] as number[])[k] as number) > Math.abs((m[p] as number[])[k] as number))
        p = i;
    const pk = m[p] as number[];
    if (!(Math.abs(pk[k] as number) > 1e-12)) return null;
    m[p] = m[k] as number[];
    m[k] = pk;
    for (let i = k + 1; i < n; i++) {
      const bi = m[i] as number[];
      const f = (bi[k] as number) / (pk[k] as number);
      for (let j = k; j <= n; j++) bi[j] = (bi[j] as number) - f * (pk[j] as number);
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    const bi = m[i] as number[];
    let s = bi[n] as number;
    for (let j = i + 1; j < n; j++) s -= (bi[j] as number) * (x[j] as number);
    x[i] = s / (bi[i] as number);
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Normalisasi Hartley: pusat ke nol, jarak rata-rata ke pusat = akar 2. Mengembalikan matriks T (titik' = T titik). */
function normalisasi(p: readonly P[]): M3 | null {
  const cx = p.reduce((s, q) => s + q[0], 0) / p.length;
  const cy = p.reduce((s, q) => s + q[1], 0) / p.length;
  const jarak = p.reduce((s, q) => s + Math.hypot(q[0] - cx, q[1] - cy), 0) / p.length;
  if (!(jarak > 1e-12)) return null;
  const s = Math.SQRT2 / jarak;
  return [s, 0, -s * cx, 0, s, -s * cy, 0, 0, 1];
}

// ---------------------------------------------------------------------------------------------------------
// Homografi
// ---------------------------------------------------------------------------------------------------------

export interface Homografi {
  /** Piksel -> meter, baris demi baris, h33 dinormalkan. */
  h: M3;
  /** Meter -> piksel. */
  inv: M3;
  /** Tanda penyebut H di pusat segiempat acuan (titik berpenyebut berlawanan tanda ada di balik cakrawala). */
  tandaW: number;
  tandaWInv: number;
  lebarM: number;
  panjangM: number;
}

function tanda(n: number): number {
  return n > 0 ? 1 : n < 0 ? -1 : 0;
}

/**
 * Homografi dari 4 titik sumber (satuan bebas, mis. piksel) ke persegi panjang meter (0,0), (lebarM,0),
 * (lebarM,panjangM), (0,panjangM). Null bila singular, lebar/panjang tidak positif, atau penyebut berganti tanda di
 * dalam segiempat (cakrawala memotong segiempat: titik tak sah).
 */
export function buatHomografi(
  sumber: readonly P[],
  lebarM: number,
  panjangM: number,
): Homografi | null {
  if (sumber.length !== 4 || !(lebarM > 0) || !(panjangM > 0)) return null;
  if (!sumber.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))) return null;
  const tujuan: P[] = [
    [0, 0],
    [lebarM, 0],
    [lebarM, panjangM],
    [0, panjangM],
  ];
  const ts = normalisasi(sumber);
  const td = normalisasi(tujuan);
  if (!ts || !td) return null;
  const sn = sumber.map((p) => [ts[0] * p[0] + ts[2], ts[4] * p[1] + ts[5]] as const);
  const dn = tujuan.map((p) => [td[0] * p[0] + td[2], td[4] * p[1] + td[5]] as const);
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = sn[i] as P;
    const [u, v] = dn[i] as P;
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const x = selesaikan(a, b);
  if (!x) return null;
  const hn: M3 = [
    x[0] as number,
    x[1] as number,
    x[2] as number,
    x[3] as number,
    x[4] as number,
    x[5] as number,
    x[6] as number,
    x[7] as number,
    1,
  ];
  const tdInv = invers3(td);
  if (!tdInv) return null;
  const mentah = kali3(kali3(tdInv, hn), ts);
  const skala = mentah[8];
  if (!(Math.abs(skala) > 1e-15)) return null;
  const h = mentah.map((v) => v / skala) as unknown as M3;
  const inv = invers3(h);
  if (!inv || !(Math.abs(det3(h)) > 1e-18)) return null;
  const pusat: P = [
    sumber.reduce((s, p) => s + p[0], 0) / 4,
    sumber.reduce((s, p) => s + p[1], 0) / 4,
  ];
  const wDi = (p: P) => (h[6] as number) * p[0] + (h[7] as number) * p[1] + (h[8] as number);
  const tandaW = tanda(wDi(pusat));
  if (tandaW === 0) return null;
  for (const p of sumber) if (tanda(wDi(p)) !== tandaW) return null;
  const pusatM: P = [lebarM / 2, panjangM / 2];
  const tandaWInv = tanda(
    (inv[6] as number) * pusatM[0] + (inv[7] as number) * pusatM[1] + (inv[8] as number),
  );
  if (tandaWInv === 0) return null;
  return { h, inv, tandaW, tandaWInv, lebarM, panjangM };
}

function terapkan(m: M3, p: P, tandaW: number): [number, number] | null {
  const w = m[6] * p[0] + m[7] * p[1] + m[8];
  if (!(Math.abs(w) > 1e-12) || tanda(w) !== tandaW) return null;
  const x = (m[0] * p[0] + m[1] * p[1] + m[2]) / w;
  const y = (m[3] * p[0] + m[4] * p[1] + m[5]) / w;
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

/**
 * Piksel -> meter di bidang jalan; null bila titik di balik garis cakrawala, menuju tak hingga, atau lebih dari
 * `BATAS_KALIBRASI.andalM` dari pusat persegi acuan (tidak dapat diandalkan).
 */
export function pikselKeMeter(h: Homografi, p: P): [number, number] | null {
  const m = terapkan(h.h, p, h.tandaW);
  if (!m) return null;
  return Math.hypot(m[0] - h.lebarM / 2, m[1] - h.panjangM / 2) > BATAS_KALIBRASI.andalM ? null : m;
}

/** Meter di bidang jalan -> piksel; null bila titik di balik bidang gambar. */
export function meterKePiksel(h: Homografi, m: P): [number, number] | null {
  return terapkan(h.inv, m, h.tandaWInv);
}

/** Jarak tanah (m) antara dua titik piksel; null bila salah satunya tak punya meter. */
export function jarakMeter(h: Homografi, p: P, q: P): number | null {
  const a = pikselKeMeter(h, p);
  const b = pikselKeMeter(h, q);
  return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null;
}

/**
 * Garis cakrawala (titik berpenyebut nol) memotong bingkai? Bukan galat: bagian gambar di atasnya (langit) saja yang
 * tidak punya meter. Dipakai sebagai catatan di UI.
 */
export function cakrawalaDiBingkai(h: Homografi, ukuran: UkuranBingkai): boolean {
  const sudut: P[] = [
    [0, 0],
    [ukuran.lebar, 0],
    [ukuran.lebar, ukuran.tinggi],
    [0, ukuran.tinggi],
  ];
  return sudut.some((p) => pikselKeMeter(h, p) === null);
}

// ---------------------------------------------------------------------------------------------------------
// Validasi data kalibrasi
// ---------------------------------------------------------------------------------------------------------

function ke(piksel: P, u: UkuranBingkai): [number, number] {
  return [piksel[0] * u.lebar, piksel[1] * u.tinggi];
}

/** Galat kalibrasi (kosong bila sah), pesan Indonesia. Tidak melempar. */
export function galatKalibrasi(
  kal: DataKalibrasi,
  ukuran: UkuranBingkai = { lebar: 1, tinggi: 1 },
): GalatKalibrasi[] {
  const g: GalatKalibrasi[] = [];
  const tambah = (kode: string, pesan: string, jalur = '') => g.push({ kode, pesan, jalur });
  const { minM, maksM } = BATAS_KALIBRASI;
  for (const [nama, nilai, label] of [
    ['lebarM', kal.lebarM, 'Lebar'],
    ['panjangM', kal.panjangM, 'Panjang'],
  ] as const) {
    if (!Number.isFinite(nilai) || nilai < minM || nilai > maksM)
      tambah(
        'kalibrasi-ukuran-tak-wajar',
        `${label} kalibrasi harus antara ${minM} dan ${maksM} meter.`,
        nama,
      );
  }
  if (!Array.isArray(kal.titik) || kal.titik.length !== 4) {
    tambah('kalibrasi-jumlah-titik', 'Kalibrasi butuh tepat empat titik sudut.', 'titik');
    return g;
  }
  const tol = BATAS_KALIBRASI.toleransiFrame;
  let titikOk = true;
  kal.titik.forEach((p, i) => {
    const ok =
      Array.isArray(p) &&
      p.length === 2 &&
      p.every((v) => Number.isFinite(v) && v >= -tol && v <= 1 + tol);
    if (!ok) {
      titikOk = false;
      tambah(
        'kalibrasi-titik-di-luar-frame',
        `Titik kalibrasi ${i + 1} berada di luar gambar. Geser titik ke dalam bingkai.`,
        `titik[${i}]`,
      );
    }
  });
  if (!titikOk) return g;
  const t = kal.titik.map((p) => ke(p as P, ukuran));
  // Segiempat konveks tidak degenerat: keempat silang berurutan sama tanda dan cukup besar.
  const silang: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = t[i] as P;
    const b = t[(i + 1) % 4] as P;
    const c = t[(i + 2) % 4] as P;
    silang.push((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
  }
  const skalaNorm = ukuran.lebar * ukuran.tinggi;
  const minSilang = BATAS_KALIBRASI.silangMinNorm * skalaNorm;
  const positif = silang.every((s) => s > 0);
  const negatif = silang.every((s) => s < 0);
  if (!positif && !negatif) {
    const hampirLurus = silang.some((s) => Math.abs(s) < minSilang);
    tambah(
      hampirLurus ? 'kalibrasi-segaris' : 'kalibrasi-tidak-konveks',
      hampirLurus
        ? 'Empat titik kalibrasi hampir segaris. Pilih empat sudut persegi panjang di jalan.'
        : 'Titik kalibrasi menyilang atau tidak membentuk segiempat cembung. Klik urut melingkar: 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh.',
      'titik',
    );
    return g;
  }
  if (silang.some((s) => Math.abs(s) < minSilang)) {
    tambah(
      'kalibrasi-segaris',
      'Tiga titik kalibrasi hampir segaris. Pilih empat sudut persegi panjang di jalan.',
      'titik',
    );
    return g;
  }
  let luas = 0;
  for (let i = 0; i < 4; i++) {
    const a = t[i] as P;
    const b = t[(i + 1) % 4] as P;
    luas += a[0] * b[1] - b[0] * a[1];
  }
  luas = Math.abs(luas) / 2;
  if (luas < BATAS_KALIBRASI.luasMinNorm * skalaNorm) {
    tambah(
      'kalibrasi-terlalu-kecil',
      'Segiempat kalibrasi terlalu kecil. Pakai sudut yang lebih berjauhan agar hasilnya stabil.',
      'titik',
    );
    return g;
  }
  if (g.length === 0 && !buatHomografi(t, kal.lebarM, kal.panjangM))
    tambah(
      'kalibrasi-homografi',
      'Kalibrasi tidak bisa dihitung dari empat titik ini (garis cakrawala memotong segiempat atau titik tak stabil). Pindahkan titik ke bagian jalan yang lebih dekat.',
      'titik',
    );
  return g;
}

export function kalibrasiSah(kal: DataKalibrasi | null | undefined): kal is DataKalibrasi {
  return !!kal && galatKalibrasi(kal).length === 0;
}

/** Homografi untuk kalibrasi sah pada ukuran bingkai `ukuran` (piksel); null bila kalibrasi tak sah. */
export function homografiKalibrasi(
  kal: DataKalibrasi | null | undefined,
  ukuran: UkuranBingkai,
): Homografi | null {
  if (!kalibrasiSah(kal)) return null;
  return buatHomografi(
    kal.titik.map((p) => ke(p as P, ukuran)),
    kal.lebarM,
    kal.panjangM,
  );
}

/** Kalibrasi mungkin basi: ukuran frame acuan saat dikalibrasi beda dengan ukuran acuan konfigurasi sekarang. */
export function kalibrasiMungkinBasi(kal: DataKalibrasi, ukuranKonfig: UkuranBingkai): boolean {
  const u = kal.ukuranAcuan;
  return !!u && (u.lebar !== ukuranKonfig.lebar || u.tinggi !== ukuranKonfig.tinggi);
}

/**
 * Rasio aspek frame stream (`ukuran`) berbeda > 2% dari frame acuan kalibrasi: titik norm tidak lagi menunjuk benda
 * yang sama (kamera/stream diganti resolusi atau dipotong), jadi kalibrasi dianggap basi. Tanpa `ukuranAcuan` = tidak.
 */
export function kalibrasiAspekBasi(
  kal: { ukuranAcuan?: UkuranBingkai } | null | undefined,
  ukuran: UkuranBingkai,
): boolean {
  const u = kal?.ukuranAcuan;
  if (!u || !(u.lebar > 0) || !(u.tinggi > 0) || !(ukuran.lebar > 0) || !(ukuran.tinggi > 0))
    return false;
  const a = u.lebar / u.tinggi;
  const b = ukuran.lebar / ukuran.tinggi;
  return Math.abs(a - b) / a > BATAS_KALIBRASI.toleransiAspek;
}

// ---------------------------------------------------------------------------------------------------------
// Sumbu zona di bidang jalan
// ---------------------------------------------------------------------------------------------------------

/** Geometri sebuah kaki (norm), bentuk sama dengan `GeometriKaki` di `app/lib/penanda/mistar.ts`. */
export interface GeometriKakiKal {
  zona: readonly P[];
  garis: { a: P; b: P; dari: P };
}

interface SumbuPiksel {
  /** Titik tengah garis berhenti (piksel). */
  mx: number;
  my: number;
  /** Normal satuan ke sisi `dari` (piksel). */
  nx: number;
  ny: number;
  /** Jarak tegak lurus terjauh sudut zona dari garis berhenti (piksel). */
  span: number;
  zona: readonly (readonly [number, number])[];
}

/**
 * Sumbu zona seperti `PengukurAntreanKotak` (`antrean-kotak.ts`): normal tegak lurus garis berhenti (dalam piksel)
 * ke sisi `dari`; `span` = jarak tegak lurus terjauh sudut zona (jarak dijepit >= 0). Titik ujung pita ke-k dari n =
 * titik tengah garis berhenti + normal x (k/n) x span.
 */
function sumbuPiksel(g: GeometriKakiKal, ukuran: UkuranBingkai): SumbuPiksel | null {
  const a = ke(g.garis.a, ukuran);
  const b = ke(g.garis.b, ukuran);
  const d = ke(g.garis.dari, ukuran);
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const panjang = Math.hypot(vx, vy);
  if (!(panjang > 1e-9)) return null;
  let nx = -vy / panjang;
  let ny = vx / panjang;
  const sisiDari = (d[0] - a[0]) * nx + (d[1] - a[1]) * ny;
  if (!(Math.abs(sisiDari) > 1e-9)) return null;
  if (sisiDari < 0) {
    nx = -nx;
    ny = -ny;
  }
  const zona = g.zona.map((p) => ke(p, ukuran));
  let span = 0;
  for (const p of zona) span = Math.max(span, (p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
  if (!(span > 1e-9)) return null;
  return { mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, nx, ny, span, zona };
}

/**
 * Penghitung ujung antrean dalam meter untuk satu kaki. `(pita, nPita) => meter`: `pita` = jumlah pita antrean dari
 * garis berhenti (`HasilAntreanKotak.pita`), `nPita` = jumlah pita zona. Ujung = tepi jauh pita terakhir yang terisi,
 * yaitu titik sumbu `tengah garis berhenti + normal x (pita/nPita) x span` (definisi `PengukurAntreanKotak`); hasil =
 * jarak tanah (m) dari titik tengah garis berhenti ke titik itu. 0 bila pita 0; null bila geometri atau titik tak
 * punya meter (di balik cakrawala).
 */
export function penghitungUjungKal(
  h: Homografi,
  kaki: GeometriKakiKal,
  ukuran: UkuranBingkai,
): ((pita: number, nPita: number) => number | null) | null {
  const s = sumbuPiksel(kaki, ukuran);
  if (!s) return null;
  const awal = pikselKeMeter(h, [s.mx, s.my]);
  if (!awal) return null;
  return (pita, nPita) => {
    if (!(nPita > 0)) return null;
    if (!(pita > 0)) return 0;
    const f = Math.min(1, pita / nPita);
    const m = pikselKeMeter(h, [s.mx + s.nx * s.span * f, s.my + s.ny * s.span * f]);
    return m ? Math.hypot(m[0] - awal[0], m[1] - awal[1]) : null;
  };
}

/** `ujungAntreanMeterKal(kalibrasi, kaki, pitaAntrean)` satu panggilan (membangun ulang homografi tiap kali). */
export function ujungAntreanMeterKal(
  kal: DataKalibrasi | null | undefined,
  kaki: GeometriKakiKal,
  ukuran: UkuranBingkai,
  pita: number,
  nPita = 20,
): number | null {
  const h = homografiKalibrasi(kal, ukuran);
  if (!h) return null;
  const f = penghitungUjungKal(h, kaki, ukuran);
  return f ? f(pita, nPita) : null;
}

// ---------------------------------------------------------------------------------------------------------
// Garis jarak di bidang jalan (pita berperspektif)
// ---------------------------------------------------------------------------------------------------------

export interface BidangKaki {
  /** Jarak tanah (m) terdekat dan terjauh sudut zona dari titik tengah garis berhenti sepanjang sumbu jalan. */
  jarakMin: number;
  jarakMaks: number;
  /**
   * Garis tegak lurus sumbu zona DI BIDANG JALAN pada jarak `d` meter dari titik tengah garis berhenti, diproyeksikan
   * balik ke gambar (garis lurus) dan dipotong poligon zona: dua ujung norm (kiri, kanan), atau null bila tidak
   * memotong zona atau di balik cakrawala.
   */
  garisPada(d: number): [P, P] | null;
  /**
   * Sama dengan `garisPada` tetapi untuk jarak DI ATAS tepi jauh zona (T4: pita digambar sampai batas ambang/andal,
   * bukan berhenti di zona): lebar jalan = lebar potongan zona di tepi jauhnya, diteruskan lurus. Hanya untuk gambar;
   * tidak dipakai menghitung antrean. Null bila tak bisa diukur atau di balik cakrawala.
   */
  garisLuar(d: number): [P, P] | null;
}

/** Potong garis tak hingga (titik `p0`, arah `q`, piksel) dengan poligon; dua ujung terjauh sepanjang `q`. */
function potongPoligon(
  poli: readonly (readonly [number, number])[],
  p0: P,
  q: P,
): [[number, number], [number, number]] | null {
  const hit: { u: number; x: number; y: number }[] = [];
  const sisi = (v: P) => q[0] * (v[1] - p0[1]) - q[1] * (v[0] - p0[0]);
  const u = (x: number, y: number) => (x - p0[0]) * q[0] + (y - p0[1]) * q[1];
  const n = poli.length;
  for (let i = 0; i < n; i++) {
    const a = poli[i] as P;
    const b = poli[(i + 1) % n] as P;
    const sa = sisi(a);
    const sb = sisi(b);
    if (sa === 0) hit.push({ u: u(a[0], a[1]), x: a[0], y: a[1] });
    if (sa * sb < 0) {
      const t = sa / (sa - sb);
      const x = a[0] + t * (b[0] - a[0]);
      const y = a[1] + t * (b[1] - a[1]);
      hit.push({ u: u(x, y), x, y });
    }
  }
  if (hit.length === 0) return null;
  let kecil = hit[0] as (typeof hit)[number];
  let besar = kecil;
  for (const t of hit) {
    if (t.u < kecil.u) kecil = t;
    if (t.u > besar.u) besar = t;
  }
  return [
    [kecil.x, kecil.y],
    [besar.x, besar.y],
  ];
}

/**
 * Titik terjauh sumbu zona yang masih punya meter andal: ujung zona (f = 1) bila bisa, selain itu dicari dengan
 * bagi-dua batas f (zona yang menyentuh atau melewati cakrawala, atau > `andalM`). Selesai dalam waktu tetap.
 */
function ujungSumbuAndal(h: Homografi, s: SumbuPiksel): { f: number; m: [number, number] } | null {
  const di = (f: number) => pikselKeMeter(h, [s.mx + s.nx * s.span * f, s.my + s.ny * s.span * f]);
  const penuh = di(1);
  if (penuh) return { f: 1, m: penuh };
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const tengah = (lo + hi) / 2;
    if (di(tengah)) lo = tengah;
    else hi = tengah;
  }
  const m = lo > 0 ? di(lo) : null;
  return m ? { f: lo, m } : null;
}

/**
 * Lebar jalan di luar zona (`garisLuar`) diambil dari potongan zona pada pecahan ini dari `jarakMaks`, bukan di ujung
 * persisnya: zona bertepi miring atau segitiga menyempit jadi sliver di ujung, sedangkan 0,9 masih mewakili lebar jalan.
 */
const FRAKSI_LEBAR_TEPI = 0.9;

/** Bidang jalan sebuah kaki untuk garis jarak; null bila geometri atau titik tengah garis berhenti tak punya meter. */
export function bidangKaki(
  h: Homografi,
  kaki: GeometriKakiKal,
  ukuran: UkuranBingkai,
): BidangKaki | null {
  const s = sumbuPiksel(kaki, ukuran);
  if (!s) return null;
  const mw = pikselKeMeter(h, [s.mx, s.my]);
  const ujung = ujungSumbuAndal(h, s);
  if (!mw || !ujung) return null;
  // Arah sumbu jalan di bidang tanah: garis normal di gambar adalah garis lurus, jadi arahnya sama di titik mana pun.
  const ux0 = ujung.m[0] - mw[0];
  const uy0 = ujung.m[1] - mw[1];
  const pj = Math.hypot(ux0, uy0);
  if (!(pj > 1e-12)) return null;
  const ux = ux0 / pj;
  const uy = uy0 / pj;
  const vx = -uy;
  const vy = ux;
  // Definisi SAMA dengan `penghitungUjungKal` (antreanMeter): jarak sepanjang normal garis berhenti dari titik
  // tengahnya, sampai ujung zona (pita 20 dari 20) atau batas andal bila ujung zona di dekat cakrawala. Sudut zona
  // yang miring dari sumbu tidak memperpanjang jarak ini; hanya batas bawah yang dihitung dari sudut (proyeksi).
  const jarakMaks = pj;
  let jarakMin = Number.POSITIVE_INFINITY;
  for (const p of s.zona) {
    const m = pikselKeMeter(h, p);
    if (!m) continue;
    jarakMin = Math.min(jarakMin, (m[0] - mw[0]) * ux + (m[1] - mw[1]) * uy);
  }
  const norm = (p: readonly [number, number]): P => [p[0] / ukuran.lebar, p[1] / ukuran.tinggi];
  const garisPada = (d: number): [P, P] | null => {
    const pusat = meterKePiksel(h, [mw[0] + ux * d, mw[1] + uy * d]);
    const samping = meterKePiksel(h, [mw[0] + ux * d + vx * 2, mw[1] + uy * d + vy * 2]);
    if (!pusat || !samping) return null;
    const q: P = [samping[0] - pusat[0], samping[1] - pusat[1]];
    if (!(Math.hypot(q[0], q[1]) > 1e-9)) return null;
    const c = potongPoligon(s.zona, pusat, q);
    return c ? [norm(c[0]), norm(c[1])] : null;
  };
  // Offset samping (m, relatif sumbu) kedua ujung potongan di tepi jauh zona; dihitung sekali, malas.
  let sampingTepi: [number, number] | null | undefined;
  const hitungSampingTepi = (): [number, number] | null => {
    const c = garisPada(jarakMaks * FRAKSI_LEBAR_TEPI);
    if (!c) return null;
    const a = pikselKeMeter(h, [c[0][0] * ukuran.lebar, c[0][1] * ukuran.tinggi]);
    const b = pikselKeMeter(h, [c[1][0] * ukuran.lebar, c[1][1] * ukuran.tinggi]);
    if (!a || !b) return null;
    const l1 = (a[0] - mw[0]) * vx + (a[1] - mw[1]) * vy;
    const l2 = (b[0] - mw[0]) * vx + (b[1] - mw[1]) * vy;
    return l1 === l2 ? null : [l1, l2];
  };
  return {
    jarakMin: Math.min(Math.max(0, jarakMin), jarakMaks),
    jarakMaks,
    garisPada,
    garisLuar(d) {
      if (sampingTepi === undefined) sampingTepi = hitungSampingTepi();
      if (!sampingTepi) return null;
      const titik = (l: number) =>
        meterKePiksel(h, [mw[0] + ux * d + vx * l, mw[1] + uy * d + vy * l]);
      const a = titik(sampingTepi[0]);
      const b = titik(sampingTepi[1]);
      return a && b ? [norm(a), norm(b)] : null;
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// Kisi di bidang jalan (alat periksa)
// ---------------------------------------------------------------------------------------------------------

export const KISI_MAKS_GARIS = 60;

/**
 * Kisi di bidang jalan dengan sel `langkahM` meter, membentang di sekitar persegi kalibrasi (satu persegi ke tiap
 * arah, dibatasi `KISI_MAKS_GARIS` garis per arah). Hasil: potongan garis (norm) yang punya meter dan di dalam
 * bingkai (dipotong per titik cuplikan); tiap potongan dua titik.
 */
export function kisiBidang(
  h: Homografi,
  ukuran: UkuranBingkai,
  langkahM: number,
  jangkauanM = 0,
): { a: P; b: P; tebal: boolean }[] {
  if (!(langkahM > 0)) return [];
  // `jangkauanM` (mis. dari `jangkauanZonaM`) melebarkan kisi sampai zona terjauh, dibatasi `andalM` dan
  // `KISI_MAKS_GARIS` garis per arah.
  const J = Math.min(Math.max(0, jangkauanM), BATAS_KALIBRASI.andalM);
  const cx = h.lebarM / 2;
  const cy = h.panjangM / 2;
  const x0 = Math.min(-h.lebarM, cx - J);
  const x1 = Math.max(2 * h.lebarM, cx + J);
  const y0 = Math.min(-h.panjangM, cy - J);
  const y1 = Math.max(2 * h.panjangM, cy + J);
  const bagi = (a: number, b: number) => {
    const nMaks = Math.min(KISI_MAKS_GARIS, Math.floor((b - a) / langkahM));
    const pusat = Math.round((a + b) / 2 / langkahM) * langkahM;
    const dari = pusat - Math.floor(nMaks / 2) * langkahM;
    return Array.from({ length: nMaks + 1 }, (_, i) => dari + i * langkahM);
  };
  const dalam = (p: readonly [number, number]) =>
    p[0] >= 0 && p[0] <= ukuran.lebar && p[1] >= 0 && p[1] <= ukuran.tinggi;
  const hasil: { a: P; b: P; tebal: boolean }[] = [];
  const garis = (titik: (t: number) => P, tebal: boolean) => {
    const cuplik = 24;
    let sebelum: [number, number] | null = null;
    for (let i = 0; i <= cuplik; i++) {
      const p = meterKePiksel(h, titik(i / cuplik));
      if (p && dalam(p) && sebelum)
        hasil.push({
          a: [sebelum[0] / ukuran.lebar, sebelum[1] / ukuran.tinggi],
          b: [p[0] / ukuran.lebar, p[1] / ukuran.tinggi],
          tebal,
        });
      sebelum = p && dalam(p) ? p : null;
    }
  };
  // Garis tebal = kelipatan 10 m pada kisi 1 m (membantu menghitung); kisi 10 m semuanya tipis.
  const kelipatan10 = (n: number) => langkahM < 10 && Math.abs(n / 10 - Math.round(n / 10)) < 1e-9;
  for (const x of bagi(x0, x1)) garis((t) => [x, y0 + t * (y1 - y0)], kelipatan10(x));
  for (const y of bagi(y0, y1)) garis((t) => [x0 + t * (x1 - x0), y], kelipatan10(y));
  return hasil;
}

/**
 * Jarak (m) terjauh titik-titik `titik` (piksel) dari pusat persegi acuan, hanya titik yang punya meter andal; 0 bila
 * tak ada. Dipakai untuk melebarkan kisi sampai zona terjauh.
 */
export function jangkauanTitikM(h: Homografi, titik: readonly P[]): number {
  let maks = 0;
  for (const p of titik) {
    const m = pikselKeMeter(h, p);
    if (m) maks = Math.max(maks, Math.hypot(m[0] - h.lebarM / 2, m[1] - h.panjangM / 2));
  }
  return maks;
}
