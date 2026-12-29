/**
 * Operasi murni pada penanda (`KonfigKamera`): tidak mengubah masukan, selalu mengembalikan objek baru.
 * Prakondisi yang gagal (mis. hapus titik poligon 3 titik) melempar `GalatOperasi` berpesan Indonesia.
 * Operasi tidak memvalidasi geometri (persilangan dll.); itu tugas `validasiKonfig` (dipanggil reducer).
 *
 * Titik sebuah penanda diindeks: zona = urutan `titik`; garis = 0: a, 1: b, 2: dari.
 */
import type { GarisNorm, Kaki, KonfigKamera, ZonaNorm } from '../konfig';
import { BATAS } from './validasi';

export type Titik = readonly [number, number];
export type JenisPenanda =
  | 'zonaAntrean'
  | 'garisBerhenti'
  | 'garisMasuk'
  | 'areaLain'
  | 'zonaKeluar';

/**
 * Alamat sebuah penanda. `kakiId` wajib untuk semua jenis kecuali `areaLain`; `areaLain` memakai `id` zona
 * di `zonaLain`.
 */
export type Rujukan = { jenis: JenisPenanda; kakiId?: string; id?: string };

export const PERINGATAN_SALIN = 'Periksa dan sesuaikan penanda ini untuk kamera baru';
export const PERINGATAN_SKALA_SALIN =
  'Skala meter dan ambang tingkat tidak disalin, begitu juga kalibrasi kamera; isi ulang untuk kamera baru';
/**
 * Tanda tangan geometri kaki yang menentukan arti skala: titik zona antrean dan garis berhenti (4 desimal).
 * Disimpan sebagai `geometriSkala` saat skala dipasang; beda = zona/garis digeser setelah skala diisi.
 */
export function tandaTanganGeometri(k: Kaki): string {
  const b = (n: number) => Math.round(n * 1e4) / 1e4;
  const g = k.garisBerhenti;
  return JSON.stringify([
    k.zonaAntrean.titik.map((p) => [b(p[0]), b(p[1])]),
    [g.a, g.b, g.dari].map((p) => [b(p[0]), b(p[1])]),
  ]);
}

/** Skala kaki mungkin basi: zona antrean atau garis berhenti berubah sejak skala dipasang. */
export function skalaMungkinBasi(k: Kaki): boolean {
  return !!k.skalaMeter && !!k.geometriSkala && k.geometriSkala !== tandaTanganGeometri(k);
}

export class GalatOperasi extends Error {
  constructor(pesan: string) {
    super(pesan);
    this.name = 'GalatOperasi';
  }
}

/** Jepit ke dalam frame. Dengan `ukuran`, batas atas = (lebar-1)/lebar (piksel terakhir), sesuai `fillPoly`. */
export function jepitTitik(p: Titik, ukuran?: { lebar: number; tinggi: number }): Titik {
  const mx = ukuran ? (ukuran.lebar - 1) / ukuran.lebar : 1;
  const my = ukuran ? (ukuran.tinggi - 1) / ukuran.tinggi : 1;
  const j = (v: number, m: number) => (Number.isFinite(v) ? Math.min(m, Math.max(0, v)) : 0);
  return [j(p[0], mx), j(p[1], my)];
}

function kaki(konfig: KonfigKamera, r: Rujukan): number {
  const i = konfig.kaki.findIndex((k) => k.id === r.kakiId);
  if (i < 0) throw new GalatOperasi('Kaki tidak ditemukan.');
  return i;
}

function indeksLain(konfig: KonfigKamera, r: Rujukan): number {
  const i = konfig.zonaLain.findIndex((z) => z.id === r.id);
  if (i < 0) throw new GalatOperasi('Zona area lain tidak ditemukan.');
  return i;
}

/** Ambil penanda (objek zona atau garis) menurut rujukan. */
export function ambilPenanda(konfig: KonfigKamera, r: Rujukan): ZonaNorm | GarisNorm {
  if (r.jenis === 'areaLain') return konfig.zonaLain[indeksLain(konfig, r)] as ZonaNorm;
  const k = konfig.kaki[kaki(konfig, r)] as Kaki;
  const p = k[r.jenis];
  if (!p) throw new GalatOperasi('Penanda tidak ditemukan.');
  return p;
}

function taruh(konfig: KonfigKamera, r: Rujukan, baru: ZonaNorm | GarisNorm): KonfigKamera {
  if (r.jenis === 'areaLain') {
    const i = indeksLain(konfig, r);
    return {
      ...konfig,
      zonaLain: konfig.zonaLain.map((z, n) => (n === i ? (baru as ZonaNorm) : z)),
    };
  }
  const i = kaki(konfig, r);
  return {
    ...konfig,
    kaki: konfig.kaki.map((k, n) => (n === i ? { ...k, [r.jenis]: baru } : k)),
  };
}

/** Daftar titik penanda (garis: [a, b, dari]). */
export function titikPenanda(p: ZonaNorm | GarisNorm): Titik[] {
  return 'titik' in p ? [...p.titik] : [p.a, p.b, p.dari];
}

function dariTitik(p: ZonaNorm | GarisNorm, t: readonly Titik[]): ZonaNorm | GarisNorm {
  if ('titik' in p) return { ...p, titik: t.map((q) => [q[0], q[1]] as [number, number]) };
  const s = (q: Titik) => [q[0], q[1]] as [number, number];
  return { ...p, a: s(t[0] as Titik), b: s(t[1] as Titik), dari: s(t[2] as Titik) };
}

export function geserTitik(
  konfig: KonfigKamera,
  r: Rujukan,
  indeks: number,
  ke: Titik,
): KonfigKamera {
  const p = ambilPenanda(konfig, r);
  const t = titikPenanda(p);
  if (!Number.isInteger(indeks) || indeks < 0 || indeks >= t.length)
    throw new GalatOperasi('Titik tidak ditemukan.');
  t[indeks] = jepitTitik(ke, konfig.ukuranAcuan);
  return taruh(konfig, r, dariTitik(p, t));
}

/** Pindahkan seluruh penanda sebesar (dx, dy) ternormalisasi; selisih dijepit supaya seluruh bentuk tetap di frame. */
export function geserPenanda(
  konfig: KonfigKamera,
  r: Rujukan,
  dx: number,
  dy: number,
): KonfigKamera {
  const p = ambilPenanda(konfig, r);
  const t = titikPenanda(p);
  const { lebar, tinggi } = konfig.ukuranAcuan;
  const mx = (lebar - 1) / lebar;
  const my = (tinggi - 1) / tinggi;
  const minX = Math.min(...t.map((q) => q[0]));
  const maxX = Math.max(...t.map((q) => q[0]));
  const minY = Math.min(...t.map((q) => q[1]));
  const maxY = Math.max(...t.map((q) => q[1]));
  const ddx = Math.min(mx - maxX, Math.max(-minX, Number.isFinite(dx) ? dx : 0));
  const ddy = Math.min(my - maxY, Math.max(-minY, Number.isFinite(dy) ? dy : 0));
  return taruh(
    konfig,
    r,
    dariTitik(
      p,
      t.map((q) => [q[0] + ddx, q[1] + ddy] as Titik),
    ),
  );
}

/** Sisipkan titik di tengah sisi `indeksSisi` (antara titik i dan i+1, melingkar). Hanya zona. */
export function tambahTitikTengahSisi(
  konfig: KonfigKamera,
  r: Rujukan,
  indeksSisi: number,
): KonfigKamera {
  const p = ambilPenanda(konfig, r);
  if (!('titik' in p)) throw new GalatOperasi('Titik hanya bisa ditambah pada zona.');
  const n = p.titik.length;
  if (!Number.isInteger(indeksSisi) || indeksSisi < 0 || indeksSisi >= n)
    throw new GalatOperasi('Sisi tidak ditemukan.');
  if (n >= BATAS.maksTitikZona)
    throw new GalatOperasi(`Zona maksimal ${BATAS.maksTitikZona} titik.`);
  const a = p.titik[indeksSisi] as Titik;
  const b = p.titik[(indeksSisi + 1) % n] as Titik;
  const tengah: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const titik = [...p.titik.slice(0, indeksSisi + 1), tengah, ...p.titik.slice(indeksSisi + 1)];
  return taruh(konfig, r, { ...p, titik });
}

export function hapusTitik(konfig: KonfigKamera, r: Rujukan, indeks: number): KonfigKamera {
  const p = ambilPenanda(konfig, r);
  if (!('titik' in p))
    throw new GalatOperasi('Titik garis tidak bisa dihapus. Hapus garisnya saja.');
  if (p.titik.length <= BATAS.minTitikZona)
    throw new GalatOperasi(`Zona minimal ${BATAS.minTitikZona} titik, tidak bisa dihapus lagi.`);
  if (!Number.isInteger(indeks) || indeks < 0 || indeks >= p.titik.length)
    throw new GalatOperasi('Titik tidak ditemukan.');
  return taruh(konfig, r, { ...p, titik: p.titik.filter((_, i) => i !== indeks) });
}

export function ubahNama(konfig: KonfigKamera, r: Rujukan, nama: string): KonfigKamera {
  return taruh(konfig, r, { ...ambilPenanda(konfig, r), nama });
}

export function ubahNamaKaki(konfig: KonfigKamera, kakiId: string, nama: string): KonfigKamera {
  const i = kaki(konfig, { jenis: 'zonaAntrean', kakiId });
  return { ...konfig, kaki: konfig.kaki.map((k, n) => (n === i ? { ...k, nama } : k)) };
}

/** Pasang skala meter kaki (`null` = hapus). Kebenaran skala dicek `validasiKonfig` di reducer. */
export function aturSkalaMeter(
  konfig: KonfigKamera,
  kakiId: string,
  skala: Kaki['skalaMeter'] | null,
): KonfigKamera {
  const i = kaki(konfig, { jenis: 'zonaAntrean', kakiId });
  const lama = konfig.kaki[i] as Kaki;
  const { skalaMeter: _lama, geometriSkala: _geo, ...sisa } = lama;
  const baru: Kaki = skala
    ? {
        ...sisa,
        skalaMeter: skala.map((t) => ({ ...t })),
        geometriSkala: tandaTanganGeometri(lama),
      }
    : sisa;
  // Tanpa perubahan: kembalikan objek yang sama (reducer tidak membuat entri undo).
  if (JSON.stringify(baru) === JSON.stringify(lama)) return konfig;
  return { ...konfig, kaki: konfig.kaki.map((k, n) => (n === i ? baru : k)) };
}

/**
 * Pasang kalibrasi kamera (`null` = hapus). Titik disalin; `ukuranAcuan` diisi dari konfigurasi bila belum ada.
 * Kebenaran angka dicek `validasiKonfig` di reducer.
 */
export function aturKalibrasi(
  konfig: KonfigKamera,
  kalibrasi: KonfigKamera['kalibrasi'] | null,
): KonfigKamera {
  const { kalibrasi: lama, ...sisa } = konfig;
  const baru: KonfigKamera = kalibrasi
    ? {
        ...sisa,
        kalibrasi: {
          titik: kalibrasi.titik.map((p) => [p[0], p[1]] as [number, number]),
          lebarM: kalibrasi.lebarM,
          panjangM: kalibrasi.panjangM,
          ukuranAcuan: kalibrasi.ukuranAcuan ?? { ...konfig.ukuranAcuan },
        },
      }
    : sisa;
  // Tanpa perubahan: kembalikan objek yang sama (reducer tidak membuat entri undo).
  if (JSON.stringify(baru.kalibrasi) === JSON.stringify(lama)) return konfig;
  return baru;
}

/** Pasang ambang tingkat macet kaki (`null` = kembali ke bawaan). Kebenaran angka dicek `validasiKonfig` di reducer. */
export function aturAmbangTingkat(
  konfig: KonfigKamera,
  kakiId: string,
  ambang: readonly number[] | null,
): KonfigKamera {
  const i = kaki(konfig, { jenis: 'zonaAntrean', kakiId });
  const lama = konfig.kaki[i] as Kaki;
  const { ambangTingkatMeter: _lama, ...sisa } = lama;
  const baru: Kaki = ambang ? { ...sisa, ambangTingkatMeter: [...ambang] } : sisa;
  if (JSON.stringify(baru) === JSON.stringify(lama)) return konfig;
  return { ...konfig, kaki: konfig.kaki.map((k, n) => (n === i ? baru : k)) };
}

// --- membuat penanda baru ---------------------------------------------------------------------------------

function semuaId(konfig: KonfigKamera): Set<string> {
  const s = new Set<string>();
  for (const k of konfig.kaki) {
    s.add(k.id);
    s.add(k.zonaAntrean.id);
    s.add(k.garisBerhenti.id);
    if (k.garisMasuk) s.add(k.garisMasuk.id);
    if (k.zonaKeluar) s.add(k.zonaKeluar.id);
  }
  for (const g of konfig.garisLain) s.add(g.id);
  for (const z of konfig.zonaLain) s.add(z.id);
  return s;
}

function idBaru(awalan: string, ada: Set<string>): string {
  let n = 1;
  while (ada.has(`${awalan}-${n}`)) n++;
  const id = `${awalan}-${n}`;
  ada.add(id);
  return id;
}

function namaBaru(dasar: string, ada: Set<string>): string {
  let n = 1;
  while (ada.has(`${dasar} ${n}`)) n++;
  const nama = `${dasar} ${n}`;
  ada.add(nama);
  return nama;
}

function semuaNama(konfig: KonfigKamera): Set<string> {
  const s = new Set<string>();
  for (const k of konfig.kaki) {
    s.add(k.nama);
    s.add(k.zonaAntrean.nama);
    s.add(k.garisBerhenti.nama);
    if (k.garisMasuk) s.add(k.garisMasuk.nama);
    if (k.zonaKeluar) s.add(k.zonaKeluar.nama);
  }
  for (const g of konfig.garisLain) s.add(g.nama);
  for (const z of konfig.zonaLain) s.add(z.nama);
  return s;
}

/** Persegi awal 20% x 20% di sekitar (cx, cy), dijepit ke frame. */
function zonaAwal(id: string, nama: string, cx: number, cy: number): ZonaNorm {
  const h = 0.1;
  const c = (v: number) => Math.min(1 - h, Math.max(h, v));
  const x = c(cx);
  const y = c(cy);
  return {
    id,
    nama,
    titik: [
      [x - h, y - h],
      [x + h, y - h],
      [x + h, y + h],
      [x - h, y + h],
    ],
  };
}

/** Garis mendatar pendek, `dari` di atas garis. */
function garisAwal(id: string, nama: string, cx: number, cy: number): GarisNorm {
  const c = (v: number, m: number) => Math.min(1 - m, Math.max(m, v));
  const x = c(cx, 0.1);
  const y = c(cy, 0.1);
  return { id, nama, a: [x - 0.1, y], b: [x + 0.1, y], dari: [x, y - 0.08] };
}

/** Tambah kaki baru dengan zona antrean dan garis berhenti awal (selalu lengkap). */
export function tambahKaki(konfig: KonfigKamera, nama?: string): KonfigKamera {
  if (konfig.kaki.length >= BATAS.maksKaki)
    throw new GalatOperasi(`Maksimal ${BATAS.maksKaki} kaki.`);
  const id = semuaId(konfig);
  const nm = semuaNama(konfig);
  const nKaki = nama?.trim() || namaBaru('Kaki', nm);
  const baru: Kaki = {
    id: idBaru('k', id),
    nama: nKaki,
    zonaAntrean: zonaAwal(idBaru('z', id), namaBaru('Antrean', nm), 0.5, 0.6),
    garisBerhenti: garisAwal(idBaru('g', id), namaBaru('Garis berhenti', nm), 0.5, 0.85),
  };
  return { ...konfig, kaki: [...konfig.kaki, baru] };
}

export function hapusKaki(konfig: KonfigKamera, kakiId: string): KonfigKamera {
  kaki(konfig, { jenis: 'zonaAntrean', kakiId });
  return { ...konfig, kaki: konfig.kaki.filter((k) => k.id !== kakiId) };
}

/**
 * Tambah penanda opsional. `zonaAntrean`/`garisBerhenti` selalu ada pada kaki (tidak bisa ditambah);
 * `garisMasuk`/`zonaKeluar` maksimal satu per kaki; `areaLain` boleh banyak (tanpa `kakiId`).
 */
export function tambahPenanda(
  konfig: KonfigKamera,
  jenis: JenisPenanda,
  kakiId?: string,
): KonfigKamera {
  const id = semuaId(konfig);
  const nm = semuaNama(konfig);
  if (jenis === 'areaLain') {
    const z = zonaAwal(idBaru('z', id), namaBaru('Area lain', nm), 0.3, 0.3);
    return { ...konfig, zonaLain: [...konfig.zonaLain, z] };
  }
  const i = kaki(konfig, { jenis, kakiId });
  const k = konfig.kaki[i] as Kaki;
  if (jenis === 'zonaAntrean' || jenis === 'garisBerhenti')
    throw new GalatOperasi('Zona antrean dan garis berhenti sudah ada pada kaki ini.');
  if (k[jenis])
    throw new GalatOperasi('Penanda ini sudah ada pada kaki. Hapus dulu bila ingin mengganti.');
  const baru =
    jenis === 'garisMasuk'
      ? { garisMasuk: garisAwal(idBaru('g', id), namaBaru('Garis masuk', nm), 0.5, 0.45) }
      : { zonaKeluar: zonaAwal(idBaru('z', id), namaBaru('Jalan keluar', nm), 0.7, 0.3) };
  return { ...konfig, kaki: konfig.kaki.map((x, n) => (n === i ? { ...x, ...baru } : x)) };
}

export function hapusPenanda(konfig: KonfigKamera, r: Rujukan): KonfigKamera {
  if (r.jenis === 'areaLain') {
    const i = indeksLain(konfig, r);
    return { ...konfig, zonaLain: konfig.zonaLain.filter((_, n) => n !== i) };
  }
  if (r.jenis === 'zonaAntrean' || r.jenis === 'garisBerhenti')
    throw new GalatOperasi(
      'Zona antrean dan garis berhenti wajib ada. Hapus kakinya bila tidak dipakai.',
    );
  const i = kaki(konfig, r);
  const { [r.jenis]: _dibuang, ...sisa } = konfig.kaki[i] as Kaki;
  return { ...konfig, kaki: konfig.kaki.map((k, n) => (n === i ? (sisa as Kaki) : k)) };
}

/**
 * Salinan dalam (untuk titik awal kamera lain) beserta peringatan yang harus ditampilkan. `kameraId` dan
 * `versi` tidak diubah di sini; pemanggil menggantinya.
 */
export function salinPenanda(konfig: KonfigKamera): { konfig: KonfigKamera; peringatan: string } {
  const salinan = structuredClone(konfig);
  // Skala meter dan kalibrasi khusus gambar acuan kamera asal: tidak ikut disalin (meter salah di kamera lain).
  const adaKalibrasi = !!salinan.kalibrasi;
  delete salinan.kalibrasi;
  const adaSkala = adaKalibrasi || salinan.kaki.some((k) => k.skalaMeter || k.ambangTingkatMeter);
  salinan.kaki = salinan.kaki.map((k) => {
    const { skalaMeter: _s, geometriSkala: _g, ambangTingkatMeter: _a, ...sisa } = k;
    return sisa;
  });
  return {
    konfig: salinan,
    peringatan: adaSkala ? `${PERINGATAN_SALIN}. ${PERINGATAN_SKALA_SALIN}` : PERINGATAN_SALIN,
  };
}
