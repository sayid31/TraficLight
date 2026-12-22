/**
 * Logika murni kanvas editor penanda (tanpa React/Konva, diuji `bun test`): konversi koordinat layar <-> 0..1,
 * daftar penanda untuk digambar, hit-test (titik, tengah sisi, tepi, isi), pratinjau seretan, panah arah garis,
 * dan penerapan gambar baru ke konfigurasi.
 *
 * Koordinat: "norm" = 0..1 terhadap frame acuan; "layar" = piksel di kanvas (lebar kanvas = lebar wadah);
 * "acuan" = piksel frame acuan (mis. 1280x574), dipakai di panel properti.
 */
import { type KonfigKamera, PARAMETER_BAWAAN, type ZonaNorm } from '@server/lalin/konfig';
import {
  GalatOperasi,
  geserPenanda,
  geserTitik,
  type JenisPenanda,
  jepitTitik,
  type Rujukan,
  type Titik,
  tambahKaki,
  tambahPenanda,
} from '@server/lalin/penanda/operasi';

// --- konstanta E1 -----------------------------------------------------------------------------------------

/** Warna garis tepi zona antrean (T4: kuning #ffd43b tipis, bukan biru; kontras di editor terang dan video; legenda editor dan video live memakainya). */
export const WARNA_TEPI_ZONA = '#ffd43b';

export const KAMERA_UJI = 'klip-uji';
export const UKURAN_ACUAN_KLIP_UJI = { lebar: 1280, tinggi: 574 } as const;
export const CATATAN_KLIP_UJI =
  'Gambar acuan dari klip uji. Penanda ini tidak berlaku untuk kamera CCTV.';
export const BATAS_CATATAN_SIMPAN = 200;

export type UkuranLayar = { lebar: number; tinggi: number };
export type Titik2 = [number, number];

/** Konfigurasi kosong (belum ada versi tersimpan) untuk sebuah kamera. */
export function konfigKosong(
  kameraId: string,
  ukuran: { lebar: number; tinggi: number } = UKURAN_ACUAN_KLIP_UJI,
): KonfigKamera {
  return {
    versi: 1,
    kameraId,
    ukuranAcuan: { lebar: ukuran.lebar, tinggi: ukuran.tinggi },
    kaki: [],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

// --- koordinat --------------------------------------------------------------------------------------------

/** Ukuran kanvas untuk lebar wadah tertentu (rasio mengikuti frame acuan). */
export function ukuranLayarDari(
  lebarWadah: number,
  acuan: { lebar: number; tinggi: number },
): UkuranLayar {
  const lebar = Math.max(1, lebarWadah);
  return { lebar, tinggi: Math.max(1, (lebar * acuan.tinggi) / acuan.lebar) };
}

export function keLayar(p: Titik, u: UkuranLayar): Titik2 {
  return [p[0] * u.lebar, p[1] * u.tinggi];
}

/** Piksel layar -> norm 0..1 (dijepit ke dalam kanvas). */
export function dariLayar(x: number, y: number, u: UkuranLayar): Titik2 {
  const j = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  return [j(x / u.lebar), j(y / u.tinggi)];
}

/** Norm -> piksel frame acuan, satu desimal (untuk kolom angka X/Y). */
export function keAcuan(p: Titik, acuan: { lebar: number; tinggi: number }): Titik2 {
  const r = (v: number) => Math.round(v * 10) / 10;
  return [r(p[0] * acuan.lebar), r(p[1] * acuan.tinggi)];
}

/** Piksel frame acuan -> norm (tanpa menjepit; reducer yang menjepit). */
export function dariAcuan(x: number, y: number, acuan: { lebar: number; tinggi: number }): Titik2 {
  return [x / acuan.lebar, y / acuan.tinggi];
}

// --- geometri ---------------------------------------------------------------------------------------------

type P = readonly [number, number];

export function jarak(a: P, b: P): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Jarak titik p ke segmen a-b (satuan sama dengan masukan). */
export function jarakKeSegmen(p: P, a: P, b: P): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const kuadrat = dx * dx + dy * dy;
  if (kuadrat === 0) return jarak(p, a);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / kuadrat));
  return jarak(p, [a[0] + t * dx, a[1] + t * dy]);
}

/** Titik di dalam poligon (aturan genap-ganjil). */
export function titikDalamPoligon(p: P, poli: readonly P[]): boolean {
  let dalam = false;
  for (let i = 0, j = poli.length - 1; i < poli.length; j = i++) {
    const a = poli[i] as P;
    const b = poli[j] as P;
    if (
      a[1] > p[1] !== b[1] > p[1] &&
      p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
    )
      dalam = !dalam;
  }
  return dalam;
}

/**
 * Panah arah lintasan sebuah garis: dari tengah garis menjauhi sisi `dari` (arah kendaraan melintas).
 * Dihitung dalam piksel acuan supaya tegak lurus sungguhan, hasil dalam norm.
 */
export function panahArah(
  g: { a: Titik; b: Titik; dari: Titik },
  acuan: { lebar: number; tinggi: number },
  panjangPx = 36,
): { mulai: Titik2; ke: Titik2 } {
  const px = (p: Titik): Titik2 => [p[0] * acuan.lebar, p[1] * acuan.tinggi];
  const a = px(g.a);
  const b = px(g.b);
  const d = px(g.dari);
  const m: Titik2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const panjang = Math.hypot(vx, vy);
  const norm = (q: Titik2): Titik2 => [q[0] / acuan.lebar, q[1] / acuan.tinggi];
  if (panjang === 0) return { mulai: norm(m), ke: norm(m) };
  let nx = -vy / panjang;
  let ny = vx / panjang;
  const sisi = (d[0] - m[0]) * nx + (d[1] - m[1]) * ny;
  if (sisi > 0) {
    nx = -nx;
    ny = -ny;
  }
  return { mulai: norm(m), ke: norm([m[0] + nx * panjangPx, m[1] + ny * panjangPx]) };
}

// --- daftar penanda untuk digambar ------------------------------------------------------------------------

export type JenisItem = JenisPenanda | 'garisLain';

export interface ItemPenanda {
  kunci: string;
  /** null = tidak bisa dipilih (garis lain). */
  rujukan: Rujukan | null;
  jenis: JenisItem;
  label: string;
  nama: string;
  kakiId?: string;
  kakiNama?: string;
  bentuk: 'zona' | 'garis';
  titik: Titik[];
  /** Ditampilkan saja (belum ada UI-nya): garis lain. */
  bacaSaja: boolean;
}

export const LABEL_JENIS: Record<JenisItem, string> = {
  zonaAntrean: 'Zona antrean',
  garisBerhenti: 'Garis berhenti',
  garisMasuk: 'Garis masuk antrean',
  areaLain: 'Area lain',
  zonaKeluar: 'Jalan keluar',
  garisLain: 'Garis lain',
};

export function kunciRujukan(r: Rujukan): string {
  return `${r.jenis}:${r.kakiId ?? ''}:${r.id ?? ''}`;
}

export function samaRujukan(a: Rujukan | null | undefined, b: Rujukan | null | undefined): boolean {
  return !!a && !!b && kunciRujukan(a) === kunciRujukan(b);
}

/** Semua penanda dari bawah ke atas (urutan gambar). */
export function daftarItem(konfig: KonfigKamera): ItemPenanda[] {
  const out: ItemPenanda[] = [];
  for (const z of konfig.zonaLain)
    out.push({
      kunci: `areaLain::${z.id}`,
      rujukan: { jenis: 'areaLain', id: z.id },
      jenis: 'areaLain',
      label: LABEL_JENIS.areaLain,
      nama: z.nama,
      bentuk: 'zona',
      titik: z.titik,
      bacaSaja: false,
    });
  for (const g of konfig.garisLain)
    out.push({
      kunci: `garisLain::${g.id}`,
      rujukan: null,
      jenis: 'garisLain',
      label: LABEL_JENIS.garisLain,
      nama: g.nama,
      bentuk: 'garis',
      titik: [g.a, g.b, g.dari],
      bacaSaja: true,
    });
  for (const k of konfig.kaki) {
    const dasar = { kakiId: k.id, kakiNama: k.nama };
    if (k.zonaKeluar)
      out.push({
        ...dasar,
        kunci: `zonaKeluar:${k.id}:`,
        rujukan: { jenis: 'zonaKeluar', kakiId: k.id },
        jenis: 'zonaKeluar',
        label: LABEL_JENIS.zonaKeluar,
        nama: k.zonaKeluar.nama,
        bentuk: 'zona',
        titik: k.zonaKeluar.titik,
        bacaSaja: false,
      });
    out.push({
      ...dasar,
      kunci: `zonaAntrean:${k.id}:`,
      rujukan: { jenis: 'zonaAntrean', kakiId: k.id },
      jenis: 'zonaAntrean',
      label: LABEL_JENIS.zonaAntrean,
      nama: k.zonaAntrean.nama,
      bentuk: 'zona',
      titik: k.zonaAntrean.titik,
      bacaSaja: false,
    });
    if (k.garisMasuk)
      out.push({
        ...dasar,
        kunci: `garisMasuk:${k.id}:`,
        rujukan: { jenis: 'garisMasuk', kakiId: k.id },
        jenis: 'garisMasuk',
        label: LABEL_JENIS.garisMasuk,
        nama: k.garisMasuk.nama,
        bentuk: 'garis',
        titik: [k.garisMasuk.a, k.garisMasuk.b, k.garisMasuk.dari],
        bacaSaja: false,
      });
    out.push({
      ...dasar,
      kunci: `garisBerhenti:${k.id}:`,
      rujukan: { jenis: 'garisBerhenti', kakiId: k.id },
      jenis: 'garisBerhenti',
      label: LABEL_JENIS.garisBerhenti,
      nama: k.garisBerhenti.nama,
      bentuk: 'garis',
      titik: [k.garisBerhenti.a, k.garisBerhenti.b, k.garisBerhenti.dari],
      bacaSaja: false,
    });
  }
  return out;
}

export function cariItem(items: readonly ItemPenanda[], r: Rujukan | null): ItemPenanda | null {
  if (!r) return null;
  return items.find((i) => samaRujukan(i.rujukan, r)) ?? null;
}

/** Sisi-sisi sebuah penanda sebagai pasangan titik (zona: tertutup; garis: hanya a-b). */
export function sisiItem(item: ItemPenanda): [Titik, Titik][] {
  if (item.bentuk === 'garis') return [[item.titik[0] as Titik, item.titik[1] as Titik]];
  const n = item.titik.length;
  return item.titik.map((t, i) => [t, item.titik[(i + 1) % n] as Titik]);
}

export function deskripsiKanvas(konfig: KonfigKamera): string {
  const n = konfig.kaki.length;
  return n === 0
    ? 'Frame acuan tanpa penanda.'
    : `Frame acuan dengan ${n} kaki: ${konfig.kaki.map((k) => k.nama).join(', ')}.`;
}

// --- hit-test ---------------------------------------------------------------------------------------------

export type Sasaran =
  | { tipe: 'titik'; item: ItemPenanda; indeks: number }
  | { tipe: 'tengahSisi'; item: ItemPenanda; indeksSisi: number }
  | { tipe: 'tepi'; item: ItemPenanda }
  | { tipe: 'isi'; item: ItemPenanda };

export const TOLERANSI_MOUSE = 9;
export const TOLERANSI_SENTUH = 16;

/**
 * Apa yang ada di posisi `p` (piksel layar)? Prioritas: pegangan penanda terpilih (titik, lalu tengah sisi),
 * titik penanda lain, tepi (terdekat), lalu isi zona. Penanda tanpa `rujukan` dilewati. Penanda baca-saja
 * hanya bisa kena lewat tepi/isi (tanpa pegangan).
 */
export function cariSasaran(
  items: readonly ItemPenanda[],
  p: P,
  layar: UkuranLayar,
  opsi: { terpilih: Rujukan | null; bolehEdit: boolean; toleransi?: number },
): Sasaran | null {
  const tol = opsi.toleransi ?? TOLERANSI_MOUSE;
  const bisa = items.filter((i) => i.rujukan !== null);
  const L = (t: Titik) => keLayar(t, layar);
  const terpilih = cariItem(bisa, opsi.terpilih);

  // 1. Pegangan penanda terpilih.
  if (opsi.bolehEdit && terpilih && !terpilih.bacaSaja) {
    let terbaik = -1;
    let jarakTerbaik = tol;
    terpilih.titik.forEach((t, i) => {
      const d = jarak(L(t), p);
      if (d <= jarakTerbaik) {
        jarakTerbaik = d;
        terbaik = i;
      }
    });
    if (terbaik >= 0) return { tipe: 'titik', item: terpilih, indeks: terbaik };
    if (terpilih.bentuk === 'zona') {
      const sisi = sisiItem(terpilih);
      let sisiTerbaik = -1;
      let dTerbaik = tol;
      sisi.forEach(([a, b], i) => {
        const la = L(a);
        const lb = L(b);
        const d = jarak([(la[0] + lb[0]) / 2, (la[1] + lb[1]) / 2], p);
        if (d <= dTerbaik) {
          dTerbaik = d;
          sisiTerbaik = i;
        }
      });
      if (sisiTerbaik >= 0) return { tipe: 'tengahSisi', item: terpilih, indeksSisi: sisiTerbaik };
    }
  }

  // 2. Titik penanda lain yang bisa diedit (dari yang paling atas).
  if (opsi.bolehEdit) {
    let hasil: { item: ItemPenanda; indeks: number } | null = null;
    let dTerbaik = Number.POSITIVE_INFINITY;
    for (let n = bisa.length - 1; n >= 0; n--) {
      const item = bisa[n] as ItemPenanda;
      if (item.bacaSaja) continue;
      for (let i = 0; i < item.titik.length; i++) {
        const d = jarak(L(item.titik[i] as Titik), p);
        if (d <= tol && d < dTerbaik) {
          dTerbaik = d;
          hasil = { item, indeks: i };
        }
      }
    }
    if (hasil) return { tipe: 'titik', ...(hasil as { item: ItemPenanda; indeks: number }) };
  }

  // 3. Tepi terdekat.
  let tepi: ItemPenanda | null = null;
  let dTepi = Number.POSITIVE_INFINITY;
  for (let n = bisa.length - 1; n >= 0; n--) {
    const item = bisa[n] as ItemPenanda;
    for (const [a, b] of sisiItem(item)) {
      const d = jarakKeSegmen(p, L(a), L(b));
      if (d <= tol && d < dTepi) {
        dTepi = d;
        tepi = item;
      }
    }
  }
  if (tepi) return { tipe: 'tepi', item: tepi };

  // 4. Isi zona (hanya memilih; tidak menggeser).
  for (let n = bisa.length - 1; n >= 0; n--) {
    const item = bisa[n] as ItemPenanda;
    if (item.bentuk === 'zona' && titikDalamPoligon(p, item.titik.map(L)))
      return { tipe: 'isi', item };
  }
  return null;
}

// --- seretan ----------------------------------------------------------------------------------------------

export type Seret =
  | { tipe: 'titik'; rujukan: Rujukan; indeks: number; ke: Titik }
  | { tipe: 'tepi'; rujukan: Rujukan; dx: number; dy: number };

/** Konfigurasi sementara selama menyeret (hanya tampilan; aksi ke reducer dikirim sekali saat dilepas). */
export function terapkanSeret(konfig: KonfigKamera, s: Seret | null): KonfigKamera {
  if (!s) return konfig;
  try {
    return s.tipe === 'titik'
      ? geserTitik(konfig, s.rujukan, s.indeks, s.ke)
      : geserPenanda(konfig, s.rujukan, s.dx, s.dy);
  } catch (e) {
    if (e instanceof GalatOperasi) return konfig;
    throw e;
  }
}

// --- menggambar -------------------------------------------------------------------------------------------

export type JenisGambar =
  | 'zonaAntrean'
  | 'garisBerhenti'
  | 'garisMasuk'
  | 'areaLain'
  | 'zonaKeluar';
export type Alat = 'pilih' | JenisGambar;

/** Jenis yang berbentuk zona (poligon). */
export function jenisZona(jenis: JenisGambar): boolean {
  return jenis === 'zonaAntrean' || jenis === 'areaLain' || jenis === 'zonaKeluar';
}

/** Jumlah titik yang diperlukan: zona bebas (minimal 3, selesai manual), garis tepat 3 (a, b, dari). */
export function titikGambarTetap(jenis: JenisGambar): number | null {
  return jenisZona(jenis) ? null : 3;
}

/**
 * Kaki tujuan gambar: kaki penanda terpilih; untuk garis masuk dan jalan keluar bila hanya ada satu kaki, kaki
 * itu. Area lain bersifat global (tanpa kaki).
 */
export function kakiTujuan(
  konfig: KonfigKamera,
  jenis: JenisGambar,
  terpilih: Rujukan | null,
): string | undefined {
  if (jenis === 'areaLain') return undefined;
  if (terpilih?.kakiId && konfig.kaki.some((k) => k.id === terpilih.kakiId)) return terpilih.kakiId;
  if ((jenis === 'garisMasuk' || jenis === 'zonaKeluar') && konfig.kaki.length === 1)
    return konfig.kaki[0]?.id;
  return undefined;
}

/** Apakah menggambar akan menimpa penanda yang sudah ada (perlu confirm)? */
export function akanMengganti(
  konfig: KonfigKamera,
  jenis: JenisGambar,
  kakiId: string | undefined,
): boolean {
  if (jenis === 'areaLain') return false;
  const kaki = konfig.kaki.find((k) => k.id === kakiId);
  if (!kaki) return false;
  if (jenis === 'garisMasuk') return !!kaki.garisMasuk;
  if (jenis === 'zonaKeluar') return !!kaki.zonaKeluar;
  return true;
}

const tup = (p: Titik): Titik2 => [p[0], p[1]];

/**
 * Tempelkan gambar baru. Tanpa `kakiId`: zona antrean/garis berhenti membuat kaki baru (dengan penanda lain
 * awalnya bawaan), garis masuk butuh kaki. Titik dijepit ke dalam frame. Melempar GalatOperasi bila tidak bisa.
 */
export function terapkanGambar(
  konfig: KonfigKamera,
  jenis: JenisGambar,
  titik: readonly Titik[],
  kakiId?: string,
): { konfig: KonfigKamera; rujukan: Rujukan } {
  const pts = titik.map((p) => jepitTitik(p, konfig.ukuranAcuan));
  if (jenisZona(jenis) ? pts.length < 3 : pts.length !== 3)
    throw new GalatOperasi(
      jenisZona(jenis)
        ? 'Zona butuh minimal 3 titik.'
        : 'Garis butuh 3 titik: ujung a, ujung b, lalu titik sisi asal kendaraan.',
    );
  if (jenis === 'areaLain') {
    const k = tambahPenanda(konfig, 'areaLain');
    const baru = k.zonaLain[k.zonaLain.length - 1] as ZonaNorm;
    return {
      konfig: {
        ...k,
        zonaLain: k.zonaLain.map((z) => (z.id === baru.id ? { ...z, titik: pts.map(tup) } : z)),
      },
      rujukan: { jenis: 'areaLain', id: baru.id },
    };
  }
  let k = konfig;
  let id = kakiId;
  if (!id) {
    if (jenis === 'garisMasuk' || jenis === 'zonaKeluar')
      throw new GalatOperasi(
        `Pilih kaki dulu (klik penandanya atau tambah kaki), lalu gambar ${
          jenis === 'garisMasuk' ? 'garis masuk' : 'jalan keluar'
        }.`,
      );
    k = tambahKaki(konfig);
    id = (k.kaki[k.kaki.length - 1] as { id: string }).id;
  }
  if (!k.kaki.some((x) => x.id === id)) throw new GalatOperasi('Kaki tidak ditemukan.');
  if (jenis === 'garisMasuk' && !k.kaki.find((x) => x.id === id)?.garisMasuk)
    k = tambahPenanda(k, 'garisMasuk', id);
  if (jenis === 'zonaKeluar' && !k.kaki.find((x) => x.id === id)?.zonaKeluar)
    k = tambahPenanda(k, 'zonaKeluar', id);
  const baruKaki = k.kaki.map((kk) => {
    if (kk.id !== id) return kk;
    if (jenis === 'zonaAntrean')
      return { ...kk, zonaAntrean: { ...kk.zonaAntrean, titik: pts.map(tup) } };
    if (jenis === 'zonaKeluar')
      return {
        ...kk,
        zonaKeluar: { ...(kk.zonaKeluar as ZonaNorm), titik: pts.map(tup) },
      };
    const garis = (jenis === 'garisBerhenti' ? kk.garisBerhenti : kk.garisMasuk) as NonNullable<
      typeof kk.garisMasuk
    >;
    const baru = {
      ...garis,
      a: tup(pts[0] as Titik),
      b: tup(pts[1] as Titik),
      dari: tup(pts[2] as Titik),
    };
    return jenis === 'garisBerhenti' ? { ...kk, garisBerhenti: baru } : { ...kk, garisMasuk: baru };
  });
  return { konfig: { ...k, kaki: baruKaki }, rujukan: { jenis, kakiId: id } };
}
