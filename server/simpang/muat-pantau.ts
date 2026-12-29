/**
 * Pemuat data ringkasan pantau (S5): baca `sampel_detik`/`sampel_menit` + status live koleksi, lalu panggil logika
 * murni di `ringkasan.ts`. Hanya BACA: tidak memulai atau memperpanjang sesi live. Tanpa alamat CCTV.
 * Cache 1 detik per simpang (polling 1-2 detik oleh banyak penonton tidak melipatgandakan kueri).
 */
import { and, asc, eq, gt, lte, sql } from 'drizzle-orm';
import { db } from '../db';
import { sampelDetik, sampelMenit } from '../db/schema';
import type { StatusKoleksi } from '../deteksi/koleksi-live';
import type { SimpangLengkap } from './repo';
import {
  bacaAmbang,
  JENDELA_ARUS_MS,
  JENDELA_MENIT_MS,
  type LiveKaki,
  type MasukanKaki,
  type RingkasanSimpang,
  type SampelDetikMin,
  type SampelMenitMin,
  type StatusLiveSimpang,
  susunRingkasanSimpang,
  type TotalJamIni,
} from './ringkasan';

const JAM_MS = 3_600_000;

export function muatDetik(kameraId: string, sekarang: number): SampelDetikMin[] {
  return db
    .select({
      waktu: sampelDetik.waktu,
      antreanPersen: sampelDetik.antreanPersen,
      antreanKotak: sampelDetik.antreanKotak,
      totalDiZona: sampelDetik.totalDiZona,
      perKelas: sampelDetik.perKelas,
      masuk: sampelDetik.masuk,
      keluar: sampelDetik.keluar,
      antreanIo: sampelDetik.antreanIo,
      masukJenis: sampelDetik.masukJenis,
      keluarJenis: sampelDetik.keluarJenis,
      masukSisi: sampelDetik.masukSisi,
    })
    .from(sampelDetik)
    .where(
      and(
        eq(sampelDetik.kameraId, kameraId),
        gt(sampelDetik.waktu, sekarang - JENDELA_ARUS_MS),
        lte(sampelDetik.waktu, sekarang),
      ),
    )
    .orderBy(asc(sampelDetik.waktu))
    .all();
}

export function muatMenit(kameraId: string, sekarang: number): SampelMenitMin[] {
  return db
    .select({
      waktu: sampelMenit.waktu,
      antreanRata: sampelMenit.antreanRata,
      antreanKotakRata: sampelMenit.antreanKotakRata,
    })
    .from(sampelMenit)
    .where(
      and(
        eq(sampelMenit.kameraId, kameraId),
        gt(sampelMenit.waktu, sekarang - JENDELA_MENIT_MS),
        lte(sampelMenit.waktu, sekarang),
      ),
    )
    .orderBy(asc(sampelMenit.waktu))
    .all();
}

export function muatJamIni(kameraId: string, sekarang: number): TotalJamIni | null {
  const awal = Math.floor(sekarang / JAM_MS) * JAM_MS;
  const r = db
    .select({
      n: sql<number>`COUNT(*)`,
      masuk: sql<number>`COALESCE(SUM(${sampelDetik.masuk}), 0)`,
      keluar: sql<number>`COALESCE(SUM(${sampelDetik.keluar}), 0)`,
      pertama: sql<number>`MIN(${sampelDetik.waktu})`,
      terakhir: sql<number>`MAX(${sampelDetik.waktu})`,
    })
    .from(sampelDetik)
    .where(
      and(
        eq(sampelDetik.kameraId, kameraId),
        gt(sampelDetik.waktu, awal - 1),
        lte(sampelDetik.waktu, sekarang),
      ),
    )
    .get();
  if (!r || Number(r.n) === 0) return null;
  return {
    masuk: Number(r.masuk),
    keluar: Number(r.keluar),
    pertama: Number(r.pertama),
    terakhir: Number(r.terakhir),
  };
}

export function liveKaki(
  status: StatusKoleksi | null,
  simpangId: string,
  kameraId: string,
): LiveKaki {
  const k =
    status?.aktif && status.simpangId === simpangId
      ? status.kamera.find((x) => x.kameraId === kameraId)
      : undefined;
  if (!k) return { disesi: false, hidup: false, keadaan: null, fps: null, galatKode: null };
  return {
    disesi: true,
    hidup: !k.berhenti && !k.gagal,
    keadaan: k.keadaan,
    fps: Number.isFinite(k.fps) ? k.fps : null,
    galatKode: k.galat?.kode ?? null,
  };
}

export function liveSimpang(status: StatusKoleksi | null, simpangId: string): StatusLiveSimpang {
  const ini = !!status?.aktif && status.simpangId === simpangId;
  return {
    aktif: ini,
    simpangLainAktif: !!status?.aktif && !ini,
    sewaSampai: ini ? (status?.sewaSampai ?? null) : null,
    fpsPerKamera: ini ? (status?.fpsPerKamera ?? null) : null,
    peringatanAnggaran: ini ? !!status?.peringatanAnggaran : false,
  };
}

export interface DepMuat {
  sekarang?: number;
  /** Nama kamera (tanpa alamat). */
  namaKamera?: (id: string) => string | null;
  ambang?: ReturnType<typeof bacaAmbang>;
}

/** `status` = status koleksi TANPA provider (superAdmin=false); null bila koleksi tak tersedia. */
export function muatRingkasanSimpang(
  s: SimpangLengkap,
  status: StatusKoleksi | null,
  dep: DepMuat = {},
): RingkasanSimpang {
  const sekarang = dep.sekarang ?? Date.now();
  const kaki: MasukanKaki[] = s.kaki.map((k) => ({
    arah: k.arah,
    kameraId: k.kameraId,
    nama: dep.namaKamera?.(k.kameraId) ?? null,
    live: liveKaki(status, s.id, k.kameraId),
    detik: muatDetik(k.kameraId, sekarang),
    menit: muatMenit(k.kameraId, sekarang),
    jamIni: muatJamIni(k.kameraId, sekarang),
  }));
  return susunRingkasanSimpang({ id: s.id, nama: s.nama }, kaki, liveSimpang(status, s.id), {
    sekarang,
    ambang: dep.ambang ?? bacaAmbang(),
  });
}

/** Dari cache: `waktuServer` dan `usiaDetik` dihitung ulang; `basi` bisa tertinggal sampai 1 detik (didokumentasikan). */
function segarkanWaktu(r: RingkasanSimpang, t: number): RingkasanSimpang {
  return {
    ...r,
    waktuServer: t,
    kaki: r.kaki.map((k) => ({
      ...k,
      usiaDetik: k.waktuData === null ? null : Math.round(Math.max(0, t - k.waktuData) / 1000),
    })),
  };
}

const cache = new Map<string, { sampai: number; nilai: RingkasanSimpang }>();
export const CACHE_MS = 1000;
export function bersihkanCachePantau(): void {
  cache.clear();
}
/** Dengan cache 1 detik per simpang (status live ikut di-cache). */
export function ringkasanSimpangCache(
  s: SimpangLengkap,
  ambilStatus: () => StatusKoleksi | null,
  dep: DepMuat = {},
): RingkasanSimpang {
  const t = dep.sekarang ?? Date.now();
  const c = cache.get(s.id);
  if (c && c.sampai > t) return segarkanWaktu(c.nilai, t);
  const nilai = muatRingkasanSimpang(s, ambilStatus(), { ...dep, sekarang: t });
  cache.set(s.id, { sampai: t + CACHE_MS, nilai });
  return nilai;
}
