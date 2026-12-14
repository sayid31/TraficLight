/**
 * Penyimpanan sampel ke SQLite: tulis batch per detik + hitung ulang agregat per menit yang tersentuh, baca deret
 * untuk grafik, dan pembersihan retensi (per detik 7 hari, per menit 1 tahun; usulan P6 (a), belum dijawab
 * pengguna). Hanya angka: tidak ada video, kotak, atau alamat kamera.
 */
import { and, asc, eq, gte, lt, sql } from 'drizzle-orm';
import { db } from '../db';
import { sampelDetik, sampelMenit } from '../db/schema';
import { gabungJenis } from './jenis';
import type { BarisSampel } from './penulis';

export const RETENSI_DETIK_MS = 7 * 24 * 3600_000;
export const RETENSI_MENIT_MS = 365 * 24 * 3600_000;
const MENIT = 60_000;

/** Tulis satu batch (satu transaksi) lalu hitung ulang agregat menit yang tersentuh dari tabel per detik. */
export function simpanBatch(baris: BarisSampel[]): void {
  if (!baris.length) return;
  const rentang = new Map<string, { dari: number; sampai: number }>();
  for (const b of baris) {
    const m = Math.floor(b.waktu / MENIT) * MENIT;
    const r = rentang.get(b.kameraId);
    if (!r) rentang.set(b.kameraId, { dari: m, sampai: m + MENIT });
    else {
      r.dari = Math.min(r.dari, m);
      r.sampai = Math.max(r.sampai, m + MENIT);
    }
  }
  db.transaction((tx) => {
    tx.insert(sampelDetik).values(baris).run();
    for (const [kameraId, r] of rentang) {
      tx.run(sql`
        INSERT INTO sampel_menit (kamera_id, waktu, sumber, antrean_rata, antrean_maks, total_rata, masuk, keluar,
          menunggu_rata, jumlah_sampel, antrean_io_rata, antrean_io_maks, antrean_kotak_rata, antrean_kotak_maks,
          masuk_sisi)
        SELECT kamera_id, (waktu / 60000) * 60000 AS menit, MAX(sumber), ROUND(AVG(antrean_persen), 1),
          MAX(antrean_persen), ROUND(AVG(total_di_zona), 2), SUM(masuk), SUM(keluar), ROUND(AVG(menunggu), 2), COUNT(*),
          ROUND(AVG(antrean_io), 2), MAX(antrean_io), ROUND(AVG(antrean_kotak), 1), MAX(antrean_kotak),
          SUM(masuk_sisi)
        FROM sampel_detik
        WHERE kamera_id = ${kameraId} AND waktu >= ${r.dari} AND waktu < ${r.sampai}
        GROUP BY kamera_id, menit
        ON CONFLICT (kamera_id, waktu) DO UPDATE SET
          sumber = excluded.sumber, antrean_rata = excluded.antrean_rata, antrean_maks = excluded.antrean_maks,
          total_rata = excluded.total_rata, masuk = excluded.masuk, keluar = excluded.keluar,
          menunggu_rata = excluded.menunggu_rata, jumlah_sampel = excluded.jumlah_sampel,
          antrean_io_rata = excluded.antrean_io_rata, antrean_io_maks = excluded.antrean_io_maks,
          antrean_kotak_rata = excluded.antrean_kotak_rata, antrean_kotak_maks = excluded.antrean_kotak_maks,
          masuk_sisi = excluded.masuk_sisi`);
      gabungJenisMenit(tx, kameraId, r.dari, r.sampai);
    }
  });
}

/**
 * Agregat per jenis per menit: JSON dari baris detik digabung (dijumlah per jenis) di JS, lalu ditulis ke baris menit
 * yang sudah ada. Menit tanpa baris detik berdata jenis = null (bukan `{}`).
 */
function gabungJenisMenit(
  tx: Pick<typeof db, 'select' | 'update'>,
  kameraId: string,
  dari: number,
  sampai: number,
): void {
  const rows = tx
    .select({
      waktu: sampelDetik.waktu,
      masukJenis: sampelDetik.masukJenis,
      keluarJenis: sampelDetik.keluarJenis,
    })
    .from(sampelDetik)
    .where(
      and(
        eq(sampelDetik.kameraId, kameraId),
        gte(sampelDetik.waktu, dari),
        lt(sampelDetik.waktu, sampai),
      ),
    )
    .all();
  const perMenit = new Map<number, { masuk: unknown[]; keluar: unknown[] }>();
  for (const x of rows) {
    const m = Math.floor(x.waktu / MENIT) * MENIT;
    const g = perMenit.get(m) ?? { masuk: [], keluar: [] };
    g.masuk.push(x.masukJenis);
    g.keluar.push(x.keluarJenis);
    perMenit.set(m, g);
  }
  for (const [m, g] of perMenit) {
    tx.update(sampelMenit)
      .set({ masukJenis: gabungJenis(g.masuk), keluarJenis: gabungJenis(g.keluar) })
      .where(and(eq(sampelMenit.kameraId, kameraId), eq(sampelMenit.waktu, m)))
      .run();
  }
}

/** Hapus sampel per detik > 7 hari dan agregat per menit > 1 tahun. */
export function bersihkanRetensi(sekarang = Date.now()): { detik: number; menit: number } {
  const c = db.$client;
  const d = c.prepare('DELETE FROM sampel_detik WHERE waktu < ?').run(sekarang - RETENSI_DETIK_MS);
  const m = c.prepare('DELETE FROM sampel_menit WHERE waktu < ?').run(sekarang - RETENSI_MENIT_MS);
  return { detik: d.changes, menit: m.changes };
}

export type Rentang = '10m' | '1h' | '24h';
export const RENTANG_MS: Record<Rentang, number> = {
  '10m': 10 * MENIT,
  '1h': 60 * MENIT,
  '24h': 24 * 60 * MENIT,
};

export interface TitikSampel {
  /** Awal detik/menit (epoch ms). */
  t: number;
  antrean: number | null;
  antreanMaks: number | null;
  total: number;
  masuk: number;
  keluar: number;
  menunggu: number;
  /** Antrean input-output (rata-rata; per menit juga maksimum); null = tidak ada garis masuk / data lama. */
  antreanIo: number | null;
  antreanIoMaks: number | null;
  /** Antrean % dari kotak (utama sejak 1 Des 2026; per menit juga maksimum); null = data lama. `antrean` = latar. */
  antreanKotak: number | null;
  antreanKotakMaks: number | null;
}

export interface DeretSampel {
  kameraId: string;
  rentang: Rentang;
  resolusi: 'detik' | 'menit';
  sumber: Array<'cctv' | 'rekaman'>;
  adaPenanda: boolean | null;
  titik: TitikSampel[];
}

/** Deret ringkas: per detik untuk 10 m, per menit untuk 1 j / 24 j. */
export function bacaDeret(kameraId: string, rentang: Rentang, sekarang = Date.now()): DeretSampel {
  const dari = sekarang - RENTANG_MS[rentang];
  const sumber = new Set<'cctv' | 'rekaman'>();
  if (rentang === '10m') {
    const rows = db
      .select({
        t: sampelDetik.waktu,
        antrean: sampelDetik.antreanPersen,
        total: sampelDetik.totalDiZona,
        masuk: sampelDetik.masuk,
        keluar: sampelDetik.keluar,
        menunggu: sampelDetik.menunggu,
        antreanIo: sampelDetik.antreanIo,
        antreanKotak: sampelDetik.antreanKotak,
        sumber: sampelDetik.sumber,
        adaPenanda: sampelDetik.adaPenanda,
      })
      .from(sampelDetik)
      .where(and(eq(sampelDetik.kameraId, kameraId), gte(sampelDetik.waktu, dari)))
      .orderBy(asc(sampelDetik.waktu))
      .all();
    for (const r of rows) sumber.add(r.sumber as 'cctv' | 'rekaman');
    return {
      kameraId,
      rentang,
      resolusi: 'detik',
      sumber: [...sumber],
      adaPenanda: rows.length ? (rows[rows.length - 1]?.adaPenanda ?? null) : null,
      titik: rows.map((r) => ({
        t: r.t,
        antrean: r.antrean,
        antreanMaks: r.antrean,
        total: r.total,
        masuk: r.masuk,
        keluar: r.keluar,
        menunggu: r.menunggu,
        antreanIo: r.antreanIo,
        antreanIoMaks: r.antreanIo,
        antreanKotak: r.antreanKotak,
        antreanKotakMaks: r.antreanKotak,
      })),
    };
  }
  const rows = db
    .select()
    .from(sampelMenit)
    .where(and(eq(sampelMenit.kameraId, kameraId), gte(sampelMenit.waktu, dari - MENIT + 1)))
    .orderBy(asc(sampelMenit.waktu))
    .all();
  for (const r of rows) sumber.add(r.sumber as 'cctv' | 'rekaman');
  return {
    kameraId,
    rentang,
    resolusi: 'menit',
    sumber: [...sumber],
    adaPenanda: null,
    titik: rows.map((r) => ({
      t: r.waktu,
      antrean: r.antreanRata,
      antreanMaks: r.antreanMaks,
      total: r.totalRata,
      masuk: r.masuk,
      keluar: r.keluar,
      menunggu: r.menungguRata,
      antreanIo: r.antreanIoRata,
      antreanIoMaks: r.antreanIoMaks,
      antreanKotak: r.antreanKotakRata,
      antreanKotakMaks: r.antreanKotakMaks,
    })),
  };
}

const JADWAL_MS = 3600_000;
type G = typeof globalThis & { __jadwalRetensiSampel?: ReturnType<typeof setInterval> };

/** Jadwal ringan: bersihkan sekali ±1 menit setelah mulai, lalu tiap jam. Idempoten per proses; timer di-unref. */
export function mulaiJadwalRetensi(log?: (pesan: string, meta?: Record<string, unknown>) => void) {
  const g = globalThis as G;
  if (g.__jadwalRetensiSampel) return;
  const jalan = () => {
    try {
      const r = bersihkanRetensi();
      if (r.detik || r.menit) log?.('sampel: retensi dibersihkan', r);
    } catch (e) {
      log?.('sampel: retensi gagal', {
        galat: (e instanceof Error ? e.message : '').slice(0, 200),
      });
    }
  };
  const awal = setTimeout(jalan, 60_000);
  (awal as { unref?: () => void }).unref?.();
  g.__jadwalRetensiSampel = setInterval(jalan, JADWAL_MS);
  (g.__jadwalRetensiSampel as { unref?: () => void }).unref?.();
}
