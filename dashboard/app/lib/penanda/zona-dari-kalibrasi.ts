/**
 * "Buat penanda dari kalibrasi": poligon zona antrean yang DATAR di bidang jalan, dihitung dari homografi kalibrasi
 * kamera (`meterKePiksel`). Logika murni (tanpa React/Konva), diuji `bun test`.
 *
 * Sistem meter kalibrasi: titik 1 = (0,0), titik 2 = (lebarM,0), titik 3 = (lebarM,panjangM), titik 4 = (0,panjangM).
 * Sisi dekat = sisi 1->2 (y = 0, tempat pemilik mengklik garis berhenti); zona memanjang ke arah y positif (titik 4/3).
 * Zona selebar `lebarZonaM`, di tengah lebar kalibrasi, mulai y = `geserM` sampai y = `geserM + panjangZonaM`.
 *
 * Aturan arah (`server/lalin/konfig.ts` `arahGaris`): garis berhenti `dari` di sisi zona; garis masuk `dari` di sisi
 * luar zona (kendaraan masuk dari ujung jauh). Hasilnya tetap poligon biasa: skema, hitungan antrean, dan penghitung
 * tidak berubah.
 */
import {
  BATAS_KALIBRASI,
  type DataKalibrasi,
  homografiKalibrasi,
  meterKePiksel,
  pikselKeMeter,
  type UkuranBingkai,
} from '@server/lalin/kalibrasi';
import type { GarisNorm, KonfigKamera } from '@server/lalin/konfig';
import { GalatOperasi, jepitTitik, tambahKaki, tambahPenanda } from '@server/lalin/penanda/operasi';
import { BATAS } from '@server/lalin/penanda/validasi';

type P = [number, number];

/** Usulan panjang zona (m): HANYA asumsi awal, bukan hasil ukur. Periksa di lokasi. */
export const PANJANG_ZONA_BAWAAN_M = 40;
/** Batas panjang zona = batas andal kalibrasi (di luarnya meter tidak dapat diandalkan). */
export const PANJANG_ZONA_MAKS_M = BATAS_KALIBRASI.andalM;
export const CATATAN_PANJANG_BAWAAN =
  'Panjang bawaan 40 m hanya usulan (asumsi), bukan hasil pengukuran; sesuaikan dengan jalan di lokasi.';

/** Titik `dari` minimal sejauh ini (kali batas validasi) dari garisnya di gambar, agar tidak ditolak validasi. */
const FAKTOR_JARAK_DARI_PX = 2;

/** Teks konfirmasi saat mengganti kaki yang ada. */
export const CATATAN_KAKI_DIPERTAHANKAN =
  'Skala meter, zona jalan keluar, dan ambang tingkat macet kaki ini TIDAK diubah dan mungkin tidak cocok dengan zona baru; periksa lagi sesudahnya.';

export interface ParamZona {
  /** Lebar zona (m), melintang jalan, di tengah lebar kalibrasi. */
  lebarM: number;
  /** Panjang zona (m), searah jalan. */
  panjangM: number;
  /** Jarak (m) sisi dekat zona dari sisi dekat kalibrasi (sisi 1->2). */
  geserM: number;
}

export interface GarisHasil {
  a: P;
  b: P;
  dari: P;
}

export interface HasilZona {
  /** Empat titik norm: dekat-kiri, dekat-kanan, jauh-kanan, jauh-kiri. */
  zona: P[];
  /** Garis berhenti di sisi dekat zona. */
  garisBerhenti: GarisHasil;
  /** Garis masuk antrean di ujung jauh zona. */
  garisMasuk: GarisHasil;
}

export type HasilBuatZona = { hasil: HasilZona } | { galat: string };

/** Parameter bawaan dari kalibrasi: lebar zona = lebar kalibrasi, panjang 40 m, geser 0. */
export function paramZonaBawaan(kal: Pick<DataKalibrasi, 'lebarM'>): ParamZona {
  return { lebarM: kal.lebarM, panjangM: PANJANG_ZONA_BAWAAN_M, geserM: 0 };
}

/** Baca isian geser (m): angka 0 atau lebih (koma atau titik). Null bila kosong atau bukan angka. */
export function bacaGeser(masukan: string): number | null {
  const t = masukan.trim();
  if (!/^(\d+([.,]\d+)?|[.,]\d+)$/.test(t)) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

const jarakGarisPx = (a: P, b: P, p: P): number => {
  const panjang = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return panjang === 0
    ? 0
    : Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / panjang;
};

/**
 * Hitung zona dan dua garis dari kalibrasi. `ukuran` = ukuran frame acuan (piksel). Menolak (pesan Indonesia):
 * kalibrasi belum sah, parameter tak wajar, panjang di atas batas andal, titik di balik cakrawala / di luar batas
 * andal / di luar gambar, atau hasil terlalu kecil di gambar untuk lolos validasi garis.
 */
export function zonaDariKalibrasi(
  kal: DataKalibrasi | null | undefined,
  ukuran: UkuranBingkai,
  param: ParamZona,
): HasilBuatZona {
  const h = homografiKalibrasi(kal, ukuran);
  if (!kal || !h)
    return { galat: 'Kalibrasi belum sah. Pasang kalibrasi 4 titik yang benar lebih dulu.' };
  const { lebarM, panjangM, geserM } = param;
  if (!Number.isFinite(lebarM) || lebarM <= 0)
    return { galat: 'Lebar zona harus berupa angka lebih dari 0 meter.' };
  if (!Number.isFinite(panjangM) || panjangM <= 0)
    return { galat: 'Panjang zona harus berupa angka lebih dari 0 meter.' };
  if (panjangM > PANJANG_ZONA_MAKS_M)
    return {
      galat: `Panjang zona ${panjangM} m melebihi batas andal ${PANJANG_ZONA_MAKS_M} m. Perpendek zona.`,
    };
  if (!Number.isFinite(geserM) || geserM < 0)
    return { galat: 'Geser dari sisi dekat harus berupa angka 0 meter atau lebih.' };

  const cx = kal.lebarM / 2;
  const x0 = cx - lebarM / 2;
  const x1 = cx + lebarM / 2;
  const y0 = geserM;
  const y1 = geserM + panjangM;
  const keNorm = (m: P): P | null => {
    const px = meterKePiksel(h, m);
    // Bolak-balik: titik tanpa meter andal (cakrawala, > batas andal dari persegi acuan) ditolak.
    if (!px || !pikselKeMeter(h, px)) return null;
    return [px[0] / ukuran.lebar, px[1] / ukuran.tinggi];
  };
  const sudut = [keNorm([x0, y0]), keNorm([x1, y0]), keNorm([x1, y1]), keNorm([x0, y1])];
  if (sudut.some((p) => p === null))
    return {
      galat:
        'Zona sampai di garis cakrawala atau melewati batas andal kalibrasi. Perpendek zona atau kurangi geser.',
    };
  const zona = sudut as P[];
  // Tanpa toleransi dan tanpa penjepit: titik yang dijepit diam-diam membuat zona tidak lagi datar di aspal.
  const maksX = (ukuran.lebar - 1) / ukuran.lebar;
  const maksY = (ukuran.tinggi - 1) / ukuran.tinggi;
  if (zona.some((p) => p[0] < 0 || p[0] > maksX || p[1] < 0 || p[1] > maksY))
    return {
      galat:
        'Sebagian zona keluar dari gambar, jadi tidak dibuat (agar tetap datar di aspal). Perkecil lebar atau panjang, atau ubah geser.',
    };
  const [dk, dr, jr, jk] = zona as [P, P, P, P];

  // Titik `dari` di tengah zona (jauh dari garis di gambar, tidak mendekati cakrawala di ujung jauh).
  const jarakDari = panjangM / 2;
  const dalamBerhenti = keNorm([cx, y0 + jarakDari]);
  const dalamMasuk = keNorm([cx, y1 - jarakDari]);
  if (!dalamBerhenti || !dalamMasuk)
    return { galat: 'Titik penunjuk arah garis tidak punya meter andal. Perpendek zona.' };
  const tengahJauh: P = [(jr[0] + jk[0]) / 2, (jr[1] + jk[1]) / 2];
  // Garis masuk: `dari` di LUAR zona = pencerminan titik dalam terhadap titik tengah garis (aman dari cakrawala).
  // Hanya penunjuk arah ini yang dijepit ke gambar; sudut zona dan garis tidak pernah dijepit.
  const luarMasuk = jepitTitik(
    [2 * tengahJauh[0] - dalamMasuk[0], 2 * tengahJauh[1] - dalamMasuk[1]],
    ukuran,
  ) as P;
  const garisBerhenti: GarisHasil = { a: dk, b: dr, dari: dalamBerhenti };
  const garisMasuk: GarisHasil = { a: jk, b: jr, dari: luarMasuk };

  const px = (p: P): P => [p[0] * ukuran.lebar, p[1] * ukuran.tinggi];
  for (const [nama, g] of [
    ['berhenti', garisBerhenti],
    ['masuk', garisMasuk],
  ] as const) {
    const a = px(g.a);
    const b = px(g.b);
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < BATAS.panjangMinGaris)
      return {
        galat: `Garis ${nama} terlalu pendek di gambar. Perlebar zona atau geser lebih dekat.`,
      };
    if (jarakGarisPx(a, b, px(g.dari)) < BATAS.jarakMinDari * FAKTOR_JARAK_DARI_PX)
      return {
        galat: `Zona terlalu kecil di gambar untuk menaruh arah garis ${nama}. Perpanjang zona atau geser lebih dekat.`,
      };
  }
  return { hasil: { zona, garisBerhenti, garisMasuk } };
}

const salin = (p: P): P => [p[0], p[1]];

/**
 * Terapkan hasil ke konfigurasi. `kakiId` ada: ganti titik zona antrean, garis berhenti, dan garis masuk kaki itu
 * (garis masuk dibuat bila belum ada; id, nama, `skalaMeter`, `zonaKeluar`, `ambangTingkatMeter`, dan lainnya
 * dipertahankan apa adanya: pemilik perlu memeriksanya terhadap zona baru, lihat `CATATAN_KAKI_DIPERTAHANKAN`). `kakiId` null: buat kaki baru
 * lengkap dengan penanda itu. Melempar `GalatOperasi` bila kaki tak ada atau batas kaki tercapai.
 */
export function pasangZonaKalibrasi(
  konfig: KonfigKamera,
  kakiId: string | null,
  h: HasilZona,
): KonfigKamera {
  let k = konfig;
  let id = kakiId;
  if (id === null) {
    k = tambahKaki(k);
    id = (k.kaki[k.kaki.length - 1] as { id: string }).id;
  }
  if (!k.kaki.some((x) => x.id === id)) throw new GalatOperasi('Kaki tidak ditemukan.');
  if (!k.kaki.find((x) => x.id === id)?.garisMasuk) k = tambahPenanda(k, 'garisMasuk', id);
  const garis = (g: GarisNorm, baru: GarisHasil): GarisNorm => ({
    ...g,
    a: salin(baru.a),
    b: salin(baru.b),
    dari: salin(baru.dari),
  });
  const baru: KonfigKamera = {
    ...k,
    kaki: k.kaki.map((x) =>
      x.id !== id
        ? x
        : {
            ...x,
            zonaAntrean: { ...x.zonaAntrean, titik: h.zona.map(salin) },
            garisBerhenti: garis(x.garisBerhenti, h.garisBerhenti),
            garisMasuk: garis(x.garisMasuk as GarisNorm, h.garisMasuk),
          },
    ),
  };
  // Tanpa perubahan nyata: objek yang sama (reducer tanpa entri undo, UI tanpa sukses palsu).
  return JSON.stringify(baru) === JSON.stringify(konfig) ? konfig : baru;
}
