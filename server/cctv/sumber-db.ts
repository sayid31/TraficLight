/**
 * Sumber kamera CCTV dari database (tabel `cctv`): satu-satunya jalan `DaftarCctv` membaca kamera. Daftar publik
 * memilih kolom eksplisit TANPA `url`; alamat hanya lewat `bacaUrlDb`. Header (Referer/Origin/User-Agent) ikut daftar
 * tetapi tidak pernah keluar dari modul server. Galat DB tidak membawa isi baris.
 */
import { and, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { cctv } from '../db/schema';
import type { BarisSumberDb, SumberDb } from './daftar';
import type { HeaderSumber } from './header-sumber';

function keHeader(r: {
  referer: string | null;
  origin: string | null;
  userAgent: string | null;
}): HeaderSumber | null {
  const h: HeaderSumber = {};
  if (r.referer) h.referer = r.referer;
  if (r.origin) h.origin = r.origin;
  if (r.userAgent) h.userAgent = r.userAgent;
  return h.referer || h.origin || h.userAgent ? h : null;
}

/** Kamera aktif tanpa alamat; urutan: berkas dulu (menurut impor), lalu kamera dari UI. */
export function bacaKameraDb(): BarisSumberDb[] {
  return db
    .select({
      id: cctv.id,
      nama: cctv.nama,
      lokasi: cctv.lokasi,
      asalImpor: cctv.asalImpor,
      dijaga: cctv.dijaga,
      referer: cctv.referer,
      origin: cctv.origin,
      userAgent: cctv.userAgent,
    })
    .from(cctv)
    .where(eq(cctv.aktif, true))
    .orderBy(sql`(${cctv.asalImpor} = 'ui')`, cctv.dibuatPada, sql`rowid`)
    .all()
    .map((r) => ({
      id: r.id,
      nama: r.nama,
      lokasi: r.lokasi,
      asal: r.asalImpor === 'ui' ? ('ui' as const) : ('berkas' as const),
      dijaga: r.dijaga,
      header: keHeader(r),
    }));
}

/** RAHASIA. Satu-satunya jalan membaca alamat: kamera ada, aktif, dan beralamat; selain itu null. */
export function bacaUrlDb(id: string): string | null {
  const r = db.select({ url: cctv.url, aktif: cctv.aktif }).from(cctv).where(eq(cctv.id, id)).get();
  return r?.aktif && r.url ? r.url : null;
}

/**
 * Isi Referer/Origin otomatis (setelah 403 lalu berhasil dengan origin alamat sendiri). Hanya bila kamera belum
 * punya Referer, supaya isian pemilik tidak tertimpa. `urlProbe` (alamat yang diprobe): bila diberikan dan alamat
 * kamera kini beda (diubah selama probe), hasil dibuang. Mengembalikan true bila baris berubah.
 */
export function isiRefererOtomatis(id: string, origin: string, urlProbe?: string): boolean {
  const r = db
    .update(cctv)
    .set({ referer: origin, origin, refererOtomatis: true, diubahPada: new Date() })
    .where(
      and(
        eq(cctv.id, id),
        isNull(cctv.referer),
        ...(urlProbe === undefined ? [] : [eq(cctv.url, urlProbe)]),
      ),
    )
    .returning({ id: cctv.id })
    .all();
  return r.length > 0;
}

export const sumberCctvDb: SumberDb = {
  kamera: bacaKameraDb,
  url: bacaUrlDb,
};
