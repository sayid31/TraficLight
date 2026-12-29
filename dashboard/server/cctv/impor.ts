/**
 * Impor SATU KALI kamera dari berkas lama ke tabel `cctv`: `cctv-pilihan.json` (daftar, urutan, lokasi, nama) dan
 * `urlcctv.csv` (alamat, kelompok, format, keterangan). Berkas tidak diubah atau dihapus. Kamera lama dari tabel
 * `cctv_tambahan` sudah disalin oleh migrasi 0009 (asal 'ui'); bila id-nya sama dengan kamera berkas, berkas menang
 * (perilaku lama: kamera tambahan yang bentrok tersembunyi). Penanda `impor_selesai` di `cctv_meta` menutup impor,
 * jadi pemanggilan berikutnya tidak menambah, menghapus, atau mengubah kamera pilihan. Tanpa CSV: kamera masuk dengan
 * `url=''` dan penanda tetap ditulis (kamera yang dihapus pengguna tidak kembali, kamera 'ui' tidak dihapus lagi);
 * tiap pemanggilan mengisi alamat yang masih kosong sampai CSV ada. Log hanya jumlah, tanpa alamat.
 */
import { readFileSync } from 'node:fs';
import { and, eq, ne } from 'drizzle-orm';
import { keBaris, parseCsv } from '../../tools/pilih-cctv';
import { db } from '../db';
import { cctv, cctvMeta } from '../db/schema';
import { DaftarCctv } from './daftar';
import { AWALAN_AWAL } from './header-sumber';

export const KUNCI_IMPOR_SELESAI = 'impor_selesai';

export interface OpsiImpor {
  jalurCsv: () => string;
  jalurPilihan: () => string;
  log?: (pesan: string) => void;
}

export interface HasilImpor {
  /** Penanda `impor_selesai` sudah ada sebelum pemanggilan ini (tidak ada yang diimpor). */
  sudahSelesai: boolean;
  diimpor: number;
  /** Id berkas yang sudah ada di tabel dan dilewati. */
  bentrokDilewati: number;
  /** Kamera 'ui' (hasil migrasi) yang id-nya sama dengan kamera berkas dan digantikan olehnya. */
  tambahanDigantikan: number;
  /** Baris berkas dengan alamat kosong yang diisi dari CSV. */
  urlDiisi: number;
}

interface BarisCsv {
  kelompok: string;
  format: string;
  keterangan: string;
  nama: string;
  lokasi: string;
  url: string;
}

const urlHttp = (u: string) => /^https?:\/\//i.test(u);

/** Peta id -> baris CSV (id pertama menang); null bila berkas tidak ada atau tidak terbaca. */
function bacaCsv(jalur: string): Map<string, BarisCsv> | null {
  let teks: string;
  try {
    teks = readFileSync(jalur, 'utf8');
  } catch {
    return null;
  }
  const peta = new Map<string, BarisCsv>();
  for (const b of parseCsv(teks).map(keBaris)) {
    if (!b.id || peta.has(b.id)) continue;
    peta.set(b.id, {
      kelompok: b.kelompok,
      format: b.format,
      keterangan: b.keterangan,
      nama: b.nama,
      lokasi: b.lokasi,
      url: urlHttp(b.url) ? b.url : '',
    });
  }
  return peta;
}

function headerAwal(id: string): { referer: string; origin: string } | null {
  for (const [awalan, h] of Object.entries(AWALAN_AWAL))
    if (id.startsWith(awalan) && h.referer && h.origin)
      return { referer: h.referer, origin: h.origin };
  return null;
}

export function imporKameraSekali(o: OpsiImpor): HasilImpor {
  const hasil: HasilImpor = {
    sudahSelesai: false,
    diimpor: 0,
    bentrokDilewati: 0,
    tambahanDigantikan: 0,
    urlDiisi: 0,
  };
  const csv = bacaCsv(o.jalurCsv());
  hasil.sudahSelesai =
    db.select().from(cctvMeta).where(eq(cctvMeta.kunci, KUNCI_IMPOR_SELESAI)).get() !== undefined;

  if (!hasil.sudahSelesai) {
    // Pilihan dibaca lewat DaftarCctv tanpa DB/tambahan: pembacaan dan batas panjang sama dengan perilaku lama.
    const isi = new DaftarCctv({ jalurCsv: o.jalurCsv, jalurPilihan: o.jalurPilihan }).muat();
    if (isi.pilihanAda) {
      const sekarang = new Date();
      db.transaction((tx) => {
        for (const k of isi.kamera) {
          const gantiTambahan = tx
            .delete(cctv)
            .where(and(eq(cctv.id, k.id), eq(cctv.asalImpor, 'ui')))
            .returning({ id: cctv.id })
            .all().length;
          hasil.tambahanDigantikan += gantiTambahan;
          const baris = csv?.get(k.id);
          const header = headerAwal(k.id);
          const masuk = tx
            .insert(cctv)
            .values({
              id: k.id,
              nama: k.nama || baris?.nama || k.id,
              lokasi: k.lokasi || baris?.lokasi || '',
              kelompok: baris?.kelompok ?? '',
              format: baris?.format ?? '',
              keterangan: baris?.keterangan ?? '',
              url: baris?.url ?? '',
              referer: header?.referer ?? null,
              origin: header?.origin ?? null,
              asalImpor: baris ? 'csv' : 'pilihan',
              dijaga: false,
              dibuatPada: sekarang,
              diubahPada: sekarang,
            })
            .onConflictDoNothing()
            .returning({ id: cctv.id })
            .all().length;
          if (masuk > 0) hasil.diimpor++;
          else hasil.bentrokDilewati++;
        }
        tx.insert(cctvMeta)
          .values({ kunci: KUNCI_IMPOR_SELESAI, nilai: sekarang.toISOString() })
          .onConflictDoNothing()
          .run();
      });
    }
  }

  if (csv) {
    const kosong = db
      .select({ id: cctv.id })
      .from(cctv)
      .where(and(eq(cctv.url, ''), ne(cctv.asalImpor, 'ui')))
      .all();
    for (const { id } of kosong) {
      const baris = csv.get(id);
      if (!baris?.url) continue;
      db.update(cctv)
        .set({
          url: baris.url,
          kelompok: baris.kelompok,
          format: baris.format,
          keterangan: baris.keterangan,
          asalImpor: 'csv',
          diubahPada: new Date(),
        })
        .where(eq(cctv.id, id))
        .run();
      hasil.urlDiisi++;
    }
  }

  if (hasil.diimpor || hasil.bentrokDilewati || hasil.tambahanDigantikan || hasil.urlDiisi)
    o.log?.(
      `impor kamera: ${hasil.diimpor} diimpor, ${hasil.bentrokDilewati} bentrok dilewati, ` +
        `${hasil.tambahanDigantikan} tambahan digantikan berkas, ${hasil.urlDiisi} alamat diisi`,
    );
  return hasil;
}
