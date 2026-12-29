/**
 * Ringkasan Layar pantau: angka TERAKHIR per kamera dari `sampel_detik` (cadangan: `sampel_menit` bila per detik
 * sudah terhapus retensi) + usia data. Hanya angka; tanpa video, kotak, atau alamat kamera. Tidak membuka sesi live.
 */
import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { db } from '../db';
import { sampelDetik, sampelMenit } from '../db/schema';

/** Data lebih tua dari ini ditandai "tidak terkini". */
export const AMBANG_TERKINI_MS = 2 * 60_000;
/** Jendela jumlah masuk/keluar, berakhir pada sampel terakhir. */
export const JENDELA_ARUS_MS = 5 * 60_000;

export interface AngkaTerakhir {
  /** epoch ms sampel terakhir. */
  waktu: number;
  resolusi: 'detik' | 'menit';
  sumber: 'cctv' | 'rekaman';
  /** Persen pita (bukan meter); null bila tidak ada zona antrean. */
  antreanPersen: number | null;
  /** Antrean % dari kotak (utama sejak 1 Des 2026; null = data lama). `antreanPersen` = dari latar (pembanding). */
  antreanKotakPersen: number | null;
  /** Jumlah kotak di zona (bukan jumlah sebenarnya). */
  totalDiZona: number;
  /** Jumlah dalam 5 menit yang berakhir pada sampel terakhir. */
  masuk5Menit: number;
  keluar5Menit: number;
  menunggu: number;
  /** Antrean input-output (masuk - keluar) terakhir; null = tidak ada garis masuk / data lama. */
  antreanIo: number | null;
}

export function angkaTerakhir(kameraId: string): AngkaTerakhir | null {
  const d = db
    .select()
    .from(sampelDetik)
    .where(eq(sampelDetik.kameraId, kameraId))
    .orderBy(desc(sampelDetik.waktu))
    .limit(1)
    .get();
  if (d) {
    const arus = db
      .select({
        masuk: sql<number>`COALESCE(SUM(${sampelDetik.masuk}), 0)`,
        keluar: sql<number>`COALESCE(SUM(${sampelDetik.keluar}), 0)`,
      })
      .from(sampelDetik)
      .where(
        and(
          eq(sampelDetik.kameraId, kameraId),
          gt(sampelDetik.waktu, d.waktu - JENDELA_ARUS_MS),
          lte(sampelDetik.waktu, d.waktu),
        ),
      )
      .get();
    return {
      waktu: d.waktu,
      resolusi: 'detik',
      sumber: d.sumber as 'cctv' | 'rekaman',
      antreanPersen: d.antreanPersen,
      antreanKotakPersen: d.antreanKotak ?? null,
      totalDiZona: d.totalDiZona,
      masuk5Menit: Number(arus?.masuk ?? 0),
      keluar5Menit: Number(arus?.keluar ?? 0),
      menunggu: d.menunggu,
      antreanIo: d.antreanIo ?? null,
    };
  }
  const m = db
    .select()
    .from(sampelMenit)
    .where(eq(sampelMenit.kameraId, kameraId))
    .orderBy(desc(sampelMenit.waktu))
    .limit(1)
    .get();
  if (!m) return null;
  const arus = db
    .select({
      masuk: sql<number>`COALESCE(SUM(${sampelMenit.masuk}), 0)`,
      keluar: sql<number>`COALESCE(SUM(${sampelMenit.keluar}), 0)`,
    })
    .from(sampelMenit)
    .where(
      and(
        eq(sampelMenit.kameraId, kameraId),
        gt(sampelMenit.waktu, m.waktu - JENDELA_ARUS_MS),
        lte(sampelMenit.waktu, m.waktu),
      ),
    )
    .get();
  return {
    waktu: m.waktu,
    resolusi: 'menit',
    sumber: m.sumber as 'cctv' | 'rekaman',
    antreanPersen: m.antreanRata,
    antreanKotakPersen: m.antreanKotakRata ?? null,
    totalDiZona: m.totalRata,
    masuk5Menit: Number(arus?.masuk ?? 0),
    keluar5Menit: Number(arus?.keluar ?? 0),
    menunggu: m.menungguRata,
    antreanIo: m.antreanIoRata ?? null,
  };
}

export interface KameraPantau {
  id: string;
  nama: string;
  lokasi: string;
  jenis: 'cctv' | 'rekaman';
  /** Status CCTV (hidup/mati/belum diperiksa); null untuk klip rekaman. */
  status: 'hidup' | 'mati' | 'belum' | null;
  /** Sesi live sedang berjalan untuk kamera ini (hanya satu kamera aktif per server). */
  sesiAktif: boolean;
  adaPenanda: boolean;
  terakhir: AngkaTerakhir | null;
  /** Detik sejak sampel terakhir; null bila belum ada data. */
  usiaDetik: number | null;
  /** true bila data ada dan usianya <= ambang. */
  terkini: boolean;
}

export interface MasukanKamera {
  id: string;
  nama: string;
  lokasi: string;
  jenis: 'cctv' | 'rekaman';
  status: KameraPantau['status'];
}

export function susunRingkasan(
  kamera: readonly MasukanKamera[],
  o: {
    /** Kamera yang sedang live: satu id (lama), daftar id (live simpang), atau null. */
    sesiAktif: string | readonly string[] | null;
    adaPenanda: (id: string) => boolean;
    sekarang?: number;
  },
): KameraPantau[] {
  const sekarang = o.sekarang ?? Date.now();
  return kamera.map((k) => {
    const terakhir = angkaTerakhir(k.id);
    const usiaMs = terakhir ? Math.max(0, sekarang - terakhir.waktu) : null;
    return {
      ...k,
      sesiAktif: Array.isArray(o.sesiAktif) ? o.sesiAktif.includes(k.id) : o.sesiAktif === k.id,
      adaPenanda: o.adaPenanda(k.id),
      terakhir,
      usiaDetik: usiaMs === null ? null : Math.floor(usiaMs / 1000),
      terkini: usiaMs !== null && usiaMs <= AMBANG_TERKINI_MS,
    };
  });
}
