/**
 * Penyimpanan log keputusan bayangan ke SQLite (`bayangan_keputusan`): tulis batch (satu transaksi), baca per
 * rentang waktu, dan pembersihan retensi 30 hari (jadwal ringan seperti `sampel/penyimpanan.ts`). Hanya angka dan
 * teks alasan; tanpa frame/URL CCTV.
 */
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { db } from '../db';
import { bayanganKeputusan } from '../db/schema';
import type { BarisKeputusan, BarisRingkas } from './log-keputusan';

export const RETENSI_KEPUTUSAN_MS = 30 * 24 * 3600_000;
export const BATAS_BACA_MAKS = 5000;

export function simpanKeputusan(baris: BarisKeputusan[]): void {
  if (!baris.length) return;
  db.transaction((tx) => {
    tx.insert(bayanganKeputusan).values(baris).run();
  });
}

/** Urut naik menurut waktu; bila lebih banyak dari `batas`, yang TERBARU yang diambil. */
export function bacaKeputusan(
  simpangId: string,
  dari: number,
  sampai: number,
  batas: number,
): BarisKeputusan[] {
  const n = Math.max(1, Math.min(BATAS_BACA_MAKS, Math.floor(batas)));
  const rows = db
    .select()
    .from(bayanganKeputusan)
    .where(
      and(
        eq(bayanganKeputusan.simpangId, simpangId),
        gte(bayanganKeputusan.waktu, dari),
        lte(bayanganKeputusan.waktu, sampai),
      ),
    )
    .orderBy(desc(bayanganKeputusan.waktu), desc(bayanganKeputusan.id))
    .limit(n)
    .all();
  return rows.reverse().map(({ id: _id, ...b }) => b as BarisKeputusan);
}

/** Kolom ringkas untuk ringkasan (tanpa JSON), seluruh rentang. */
export function bacaUntukRingkasan(
  simpangId: string,
  dari: number,
  sampai: number,
): BarisRingkas[] {
  return db
    .select({
      waktu: bayanganKeputusan.waktu,
      mode: bayanganKeputusan.mode,
      jenis: bayanganKeputusan.jenis,
      faseDipilih: bayanganKeputusan.faseDipilih,
      lamaHijauS: bayanganKeputusan.lamaHijauS,
    })
    .from(bayanganKeputusan)
    .where(
      and(
        eq(bayanganKeputusan.simpangId, simpangId),
        gte(bayanganKeputusan.waktu, dari),
        lte(bayanganKeputusan.waktu, sampai),
      ),
    )
    .orderBy(asc(bayanganKeputusan.waktu))
    .all() as BarisRingkas[];
}

/** Hapus baris lebih tua dari 30 hari. */
export function bersihkanKeputusan(sekarang = Date.now()): number {
  return db.$client
    .prepare('DELETE FROM bayangan_keputusan WHERE waktu < ?')
    .run(sekarang - RETENSI_KEPUTUSAN_MS).changes;
}

const JADWAL_MS = 3600_000;
type G = typeof globalThis & { __jadwalRetensiKeputusan?: ReturnType<typeof setInterval> };

/** Bersihkan sekali ±1 menit setelah mulai, lalu tiap jam. Idempoten per proses; timer di-unref. */
export function mulaiJadwalRetensiKeputusan(
  log?: (pesan: string, meta?: Record<string, unknown>) => void,
): void {
  const g = globalThis as G;
  if (g.__jadwalRetensiKeputusan) return;
  const jalan = () => {
    try {
      const n = bersihkanKeputusan();
      if (n) log?.('bayangan: retensi keputusan dibersihkan', { baris: n });
    } catch (e) {
      log?.('bayangan: retensi keputusan gagal', {
        galat: (e instanceof Error ? e.message : '').slice(0, 200),
      });
    }
  };
  const awal = setTimeout(jalan, 60_000);
  (awal as { unref?: () => void }).unref?.();
  g.__jadwalRetensiKeputusan = setInterval(jalan, JADWAL_MS);
  (g.__jadwalRetensiKeputusan as { unref?: () => void }).unref?.();
}
