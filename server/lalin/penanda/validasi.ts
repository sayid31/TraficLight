/**
 * Validasi geometri dan kelengkapan penanda (`KonfigKamera`). Murni, dipakai klien dan server.
 * Jarak dihitung dalam PIKSEL ACUAN (normalisasi x `ukuranAcuan`).
 */

import { galatKalibrasi } from '../kalibrasi';
import type { GarisNorm, KonfigKamera, ZonaNorm } from '../konfig';
import { galatSkala } from '../skala';
import { galatAmbang } from '../tingkat-meter';

export type GalatPenanda = { kode: string; pesan: string; jalur: string };

export const BATAS = {
  maksKaki: 8,
  maksTitikZona: 64,
  minTitikZona: 3,
  maksNama: 60,
  /** Luas minimum zona (piksel kuadrat acuan). */
  luasMinZona: 400,
  /** Panjang minimum garis (piksel acuan). */
  panjangMinGaris: 10,
  /** Jarak minimum titik `dari` ke garis (piksel acuan). */
  jarakMinDari: 5,
} as const;

type P = readonly [number, number];

function orientasi(a: P, b: P, c: P): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function dalamKotak(a: P, b: P, p: P): boolean {
  return (
    p[0] >= Math.min(a[0], b[0]) &&
    p[0] <= Math.max(a[0], b[0]) &&
    p[1] >= Math.min(a[1], b[1]) &&
    p[1] <= Math.max(a[1], b[1])
  );
}

/** Dua segmen berpotongan, termasuk bersentuhan dan saling menimpa. */
export function segmenBerpotongan(a: P, b: P, c: P, d: P): boolean {
  const o1 = orientasi(a, b, c);
  const o2 = orientasi(a, b, d);
  const o3 = orientasi(c, d, a);
  const o4 = orientasi(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0)))
    return true;
  if (o1 === 0 && dalamKotak(a, b, c)) return true;
  if (o2 === 0 && dalamKotak(a, b, d)) return true;
  if (o3 === 0 && dalamKotak(c, d, a)) return true;
  if (o4 === 0 && dalamKotak(c, d, b)) return true;
  return false;
}

/** Poligon (piksel) bersilangan sendiri, atau punya sisi berimpit/menimpa. */
export function poligonBersilang(poli: readonly P[]): boolean {
  const n = poli.length;
  if (n < 3) return false;
  for (let i = 0; i < n; i++) {
    const v = poli[i] as P;
    const a = poli[(i + n - 1) % n] as P;
    const c = poli[(i + 1) % n] as P;
    // Sisi bersebelahan: tidak boleh berbalik menimpa (lancip nol) atau berimpit.
    const ax = a[0] - v[0];
    const ay = a[1] - v[1];
    const cx = c[0] - v[0];
    const cy = c[1] - v[1];
    if ((ax === 0 && ay === 0) || (cx === 0 && cy === 0)) return true;
    if (ax * cy - ay * cx === 0 && ax * cx + ay * cy > 0) return true;
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (
        segmenBerpotongan(
          poli[i] as P,
          poli[(i + 1) % n] as P,
          poli[j] as P,
          poli[(j + 1) % n] as P,
        )
      )
        return true;
    }
  }
  return false;
}

/** Luas mutlak poligon (rumus tali sepatu). */
export function luasPoligon(poli: readonly P[]): number {
  let s = 0;
  for (let i = 0; i < poli.length; i++) {
    const p = poli[i] as P;
    const q = poli[(i + 1) % poli.length] as P;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return Math.abs(s) / 2;
}

export function validasiKonfig(
  konfig: KonfigKamera,
  opsi?: { jarakMinPiksel?: number },
): { ok: true } | { ok: false; galat: GalatPenanda[] } {
  const galat: GalatPenanda[] = [];
  const tambah = (kode: string, pesan: string, jalur: string) => galat.push({ kode, pesan, jalur });
  const { lebar, tinggi } = konfig.ukuranAcuan;
  const px = (p: P): P => [p[0] * lebar, p[1] * tinggi];
  const jarakMinDari = opsi?.jarakMinPiksel ?? BATAS.jarakMinDari;

  const cekTitik = (p: P, jalur: string): boolean => {
    const ok = p.length === 2 && p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1);
    if (!ok)
      tambah(
        'titik-di-luar-frame',
        'Titik berada di luar gambar. Geser titik ke dalam bingkai gambar.',
        jalur,
      );
    return ok;
  };

  const cekNama = (nama: unknown, jalur: string) => {
    const t = typeof nama === 'string' ? nama.trim() : '';
    if (t.length === 0)
      tambah('nama-kosong', 'Nama tidak boleh kosong. Isi nama penanda.', `${jalur}.nama`);
    else if (t.length > BATAS.maksNama)
      tambah(
        'nama-terlalu-panjang',
        `Nama maksimal ${BATAS.maksNama} karakter. Persingkat nama penanda.`,
        `${jalur}.nama`,
      );
  };

  const cekZona = (z: ZonaNorm, jalur: string) => {
    cekNama(z.nama, jalur);
    const n = z.titik.length;
    if (n < BATAS.minTitikZona) {
      tambah(
        'zona-kurang-titik',
        `Zona minimal ${BATAS.minTitikZona} titik. Tambahkan titik.`,
        jalur,
      );
      return;
    }
    if (n > BATAS.maksTitikZona) {
      tambah(
        'zona-kelebihan-titik',
        `Zona maksimal ${BATAS.maksTitikZona} titik. Hapus titik.`,
        jalur,
      );
      return;
    }
    let semuaOk = true;
    z.titik.forEach((p, i) => {
      if (!cekTitik(p, `${jalur}.titik[${i}]`)) semuaOk = false;
    });
    if (!semuaOk) return;
    const poli = z.titik.map(px);
    if (poligonBersilang(poli)) {
      tambah(
        'zona-bersilang',
        'Sisi zona saling bersilang atau ada titik berimpit. Geser titik supaya bentuk zona tidak menyilang.',
        jalur,
      );
      return;
    }
    if (luasPoligon(poli) < BATAS.luasMinZona)
      tambah('zona-terlalu-kecil', 'Zona terlalu kecil. Perbesar zona.', jalur);
  };

  const cekGaris = (g: GarisNorm, jalur: string) => {
    cekNama(g.nama, jalur);
    const ok = [
      cekTitik(g.a, `${jalur}.a`),
      cekTitik(g.b, `${jalur}.b`),
      cekTitik(g.dari, `${jalur}.dari`),
    ];
    if (ok.includes(false)) return;
    const a = px(g.a);
    const b = px(g.b);
    const d = px(g.dari);
    const panjang = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (panjang < BATAS.panjangMinGaris) {
      tambah(
        'garis-terlalu-pendek',
        'Kedua ujung garis terlalu dekat atau berimpit. Pisahkan kedua titik garis.',
        jalur,
      );
      return;
    }
    const jarakDari = Math.abs(orientasi(a, b, d)) / panjang;
    if (jarakDari === 0)
      tambah(
        'dari-di-garis',
        'Titik sisi asal tepat di garis. Geser titik sisi asal ke salah satu sisi garis.',
        `${jalur}.dari`,
      );
    else if (jarakDari < jarakMinDari)
      tambah(
        'dari-terlalu-dekat',
        `Titik sisi asal terlalu dekat dengan garisnya (minimal ${jarakMinDari} piksel). Jauhkan dari garis.`,
        `${jalur}.dari`,
      );
  };

  if (konfig.kaki.length > BATAS.maksKaki)
    tambah(
      'kaki-terlalu-banyak',
      `Maksimal ${BATAS.maksKaki} kaki. Hapus kaki yang tidak perlu.`,
      'kaki',
    );

  const idKaki = new Set<string>();
  const namaGaris = new Map<string, string>();
  const namaZona = new Map<string, string>();
  const catatNama = (peta: Map<string, string>, nama: string, jalur: string, jenis: string) => {
    const k = nama.trim();
    if (!k) return;
    if (peta.has(k))
      tambah(
        'nama-ganda',
        `Nama ${jenis} '${k}' dipakai dua kali. Beri nama berbeda.`,
        `${jalur}.nama`,
      );
    else peta.set(k, jalur);
  };

  if (konfig.kalibrasi)
    for (const g of galatKalibrasi(konfig.kalibrasi, konfig.ukuranAcuan))
      tambah(g.kode, g.pesan, g.jalur ? `kalibrasi.${g.jalur}` : 'kalibrasi');

  konfig.kaki.forEach((k, i) => {
    const jk = `kaki[${i}]`;
    cekNama(k.nama, jk);
    if (idKaki.has(k.id)) tambah('id-ganda', `ID kaki '${k.id}' ganda.`, `${jk}.id`);
    idKaki.add(k.id);
    if (!k.zonaAntrean)
      tambah('kaki-tidak-lengkap', 'Kaki belum punya zona antrean. Gambar zona antrean.', jk);
    else {
      cekZona(k.zonaAntrean, `${jk}.zonaAntrean`);
      catatNama(namaZona, k.zonaAntrean.nama, `${jk}.zonaAntrean`, 'zona');
    }
    if (!k.garisBerhenti)
      tambah('kaki-tidak-lengkap', 'Kaki belum punya garis berhenti. Gambar garis berhenti.', jk);
    else {
      cekGaris(k.garisBerhenti, `${jk}.garisBerhenti`);
      catatNama(namaGaris, k.garisBerhenti.nama, `${jk}.garisBerhenti`, 'garis');
    }
    if (k.garisMasuk) {
      cekGaris(k.garisMasuk, `${jk}.garisMasuk`);
      catatNama(namaGaris, k.garisMasuk.nama, `${jk}.garisMasuk`, 'garis');
    }
    if (k.zonaKeluar) {
      cekZona(k.zonaKeluar, `${jk}.zonaKeluar`);
      catatNama(namaZona, k.zonaKeluar.nama, `${jk}.zonaKeluar`, 'zona');
    }
    if (k.skalaMeter)
      for (const g of galatSkala(k.skalaMeter))
        tambah(g.kode, g.pesan, `${jk}.skalaMeter${g.jalur}`);
    if (k.ambangTingkatMeter)
      for (const g of galatAmbang(k.ambangTingkatMeter))
        tambah(g.kode, g.pesan, `${jk}.ambangTingkatMeter`);
  });
  konfig.garisLain.forEach((g, i) => {
    cekGaris(g, `garisLain[${i}]`);
    catatNama(namaGaris, g.nama, `garisLain[${i}]`, 'garis');
  });
  konfig.zonaLain.forEach((z, i) => {
    cekZona(z, `zonaLain[${i}]`);
    catatNama(namaZona, z.nama, `zonaLain[${i}]`, 'zona');
  });

  return galat.length === 0 ? { ok: true } : { ok: false, galat };
}
