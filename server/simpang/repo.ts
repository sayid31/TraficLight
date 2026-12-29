/**
 * Repo simpang + kaki (SQLite sinkron lewat Drizzle bun-sqlite). Tulis hanya dari API super-admin atau seed.
 * `kameraAda` disuntik: kamera harus ada di daftar CCTV (berkas atau tambahan). Kamera tertaut maksimal satu simpang.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { simpang, simpangKaki } from '../db/schema';
import {
  type Arah,
  GalatSimpang,
  type KakiMasuk,
  type SimpangMasuk,
  slugSimpang,
  type UbahKakiMasuk,
} from './validasi';

export interface Kaki {
  arah: Arah | null;
  kameraId: string;
  urutan: number;
  zona: string | null;
}

export interface SimpangLengkap {
  id: string;
  nama: string;
  daerah: string;
  /** Zona waktu IANA untuk jam lokal analisis pola. */
  zonaWaktu: string;
  dibuatPada: string;
  kaki: Kaki[];
}

export interface OpsiRepoSimpang {
  kameraAda: (kameraId: string) => boolean;
}

type Baris = typeof simpang.$inferSelect;
type BarisKaki = typeof simpangKaki.$inferSelect;

const keKaki = (k: BarisKaki): Kaki => ({
  arah: (k.arah as Arah | null) ?? null,
  kameraId: k.kameraId,
  urutan: k.urutan,
  zona: k.zona,
});

function gabung(s: Baris, semuaKaki: BarisKaki[]): SimpangLengkap {
  return {
    id: s.id,
    nama: s.nama,
    daerah: s.daerah,
    zonaWaktu: s.zonaWaktu,
    dibuatPada: s.dibuatPada.toISOString(),
    kaki: semuaKaki
      .filter((k) => k.simpangId === s.id)
      .sort((a, b) => a.urutan - b.urutan || a.id - b.id)
      .map(keKaki),
  };
}

/** Pelanggaran unik SQLite (balapan antara pemeriksaan dan tulis) dipetakan ke 409; selain itu dilempar ulang. */
function petakanUnik(e: unknown): never {
  const teks = [e, (e as { cause?: unknown } | null)?.cause]
    .map((x) => (x instanceof Error ? `${(x as { code?: string }).code ?? ''} ${x.message}` : ''))
    .join(' ');
  if (/UNIQUE/i.test(teks)) {
    if (/kamera_id/.test(teks)) throw new GalatSimpang('KAMERA_SUDAH_TERTAUT');
    if (/simpang\.id|PRIMARY/i.test(teks)) throw new GalatSimpang('SIMPANG_SUDAH_ADA');
    throw new GalatSimpang('ARAH_SUDAH_ADA');
  }
  throw e;
}

export class RepoSimpang {
  private readonly o: OpsiRepoSimpang;
  constructor(o: OpsiRepoSimpang) {
    this.o = o;
  }

  daftar(daerah?: string): SimpangLengkap[] {
    const semua = db.select().from(simpang).orderBy(asc(simpang.daerah), asc(simpang.nama)).all();
    const kaki = db.select().from(simpangKaki).all();
    const hasil = semua.map((s) => gabung(s, kaki));
    return daerah ? hasil.filter((s) => s.daerah.toLowerCase() === daerah.toLowerCase()) : hasil;
  }

  ambil(id: string): SimpangLengkap | null {
    const s = db.select().from(simpang).where(eq(simpang.id, id)).get();
    if (!s) return null;
    return gabung(s, db.select().from(simpangKaki).where(eq(simpangKaki.simpangId, id)).all());
  }

  /** Simpang yang memuat kamera ini (atau null). */
  simpangDariKamera(kameraId: string): string | null {
    return (
      db
        .select({ s: simpangKaki.simpangId })
        .from(simpangKaki)
        .where(eq(simpangKaki.kameraId, kameraId))
        .get()?.s ?? null
    );
  }

  private pastikanAda(id: string): Baris {
    const s = db.select().from(simpang).where(eq(simpang.id, id)).get();
    if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
    return s;
  }

  private periksaKaki(simpangId: string, k: KakiMasuk, abaikanKamera?: string): void {
    if (!this.o.kameraAda(k.kameraId)) throw new GalatSimpang('KAMERA_TIDAK_ADA');
    if (k.kameraId !== abaikanKamera && this.simpangDariKamera(k.kameraId) !== null)
      throw new GalatSimpang('KAMERA_SUDAH_TERTAUT');
    if (k.arah !== null) {
      const pakai = db
        .select({ kameraId: simpangKaki.kameraId })
        .from(simpangKaki)
        .where(and(eq(simpangKaki.simpangId, simpangId), eq(simpangKaki.arah, k.arah)))
        .get();
      if (pakai && pakai.kameraId !== abaikanKamera) throw new GalatSimpang('ARAH_SUDAH_ADA');
    }
  }

  private sisipKaki(simpangId: string, k: KakiMasuk, urutanBawaan: number): void {
    db.insert(simpangKaki)
      .values({
        simpangId,
        arah: k.arah,
        kameraId: k.kameraId,
        urutan: k.urutan ?? urutanBawaan,
        zona: k.zona,
      })
      .run();
  }

  buat(masuk: SimpangMasuk, oleh: string | null): SimpangLengkap {
    let id = masuk.id;
    if (id === null) {
      const dasar = slugSimpang(masuk.nama);
      id = dasar;
      for (let n = 2; this.ambil(id) !== null; n++) id = `${dasar.slice(0, 60)}-${n}`;
    } else if (this.ambil(id) !== null) throw new GalatSimpang('SIMPANG_SUDAH_ADA');
    const sid = id;
    // Validasi seluruh kaki sebelum menulis; pelanggaran antar-kaki dalam satu permintaan ikut terdeteksi.
    const kameraDalam = new Set<string>();
    const arahDalam = new Set<string>();
    for (const k of masuk.kaki) {
      if (!this.o.kameraAda(k.kameraId)) throw new GalatSimpang('KAMERA_TIDAK_ADA');
      if (this.simpangDariKamera(k.kameraId) !== null || kameraDalam.has(k.kameraId))
        throw new GalatSimpang('KAMERA_SUDAH_TERTAUT');
      kameraDalam.add(k.kameraId);
      if (k.arah !== null) {
        if (arahDalam.has(k.arah)) throw new GalatSimpang('ARAH_SUDAH_ADA');
        arahDalam.add(k.arah);
      }
    }
    try {
      db.transaction((tx) => {
        tx.insert(simpang)
          .values({ id: sid, nama: masuk.nama, daerah: masuk.daerah, dibuatOleh: oleh })
          .run();
        masuk.kaki.forEach((k, i) => {
          tx.insert(simpangKaki)
            .values({
              simpangId: sid,
              arah: k.arah,
              kameraId: k.kameraId,
              urutan: k.urutan ?? i,
              zona: k.zona,
            })
            .run();
        });
      });
    } catch (e) {
      petakanUnik(e);
    }
    const hasil = this.ambil(sid);
    if (!hasil) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
    return hasil;
  }

  ubah(id: string, h: { nama?: string; daerah?: string }): SimpangLengkap {
    this.pastikanAda(id);
    db.update(simpang).set(h).where(eq(simpang.id, id)).run();
    return this.ambil(id) as SimpangLengkap;
  }

  hapus(id: string): void {
    this.pastikanAda(id);
    db.delete(simpang).where(eq(simpang.id, id)).run(); // kaki ikut terhapus (cascade)
  }

  tambahKaki(simpangId: string, k: KakiMasuk): SimpangLengkap {
    this.pastikanAda(simpangId);
    this.periksaKaki(simpangId, k);
    const n =
      db
        .select({ n: sql<number>`count(*)` })
        .from(simpangKaki)
        .where(eq(simpangKaki.simpangId, simpangId))
        .get()?.n ?? 0;
    try {
      db.transaction(() => this.sisipKaki(simpangId, k, n));
    } catch (e) {
      petakanUnik(e);
    }
    return this.ambil(simpangId) as SimpangLengkap;
  }

  ubahKaki(simpangId: string, kameraId: string, h: UbahKakiMasuk): SimpangLengkap {
    this.pastikanAda(simpangId);
    const lama = db
      .select()
      .from(simpangKaki)
      .where(and(eq(simpangKaki.simpangId, simpangId), eq(simpangKaki.kameraId, kameraId)))
      .get();
    if (!lama) throw new GalatSimpang('KAKI_TIDAK_ADA');
    const baru: KakiMasuk = {
      kameraId,
      arah: 'arah' in h ? (h.arah ?? null) : ((lama.arah as Arah | null) ?? null),
      urutan: h.urutan ?? lama.urutan,
      zona: 'zona' in h ? (h.zona ?? null) : lama.zona,
    };
    this.periksaKaki(simpangId, baru, kameraId);
    try {
      db.transaction((tx) => {
        tx.update(simpangKaki)
          .set({ arah: baru.arah, urutan: baru.urutan ?? lama.urutan, zona: baru.zona })
          .where(eq(simpangKaki.id, lama.id))
          .run();
      });
    } catch (e) {
      petakanUnik(e);
    }
    return this.ambil(simpangId) as SimpangLengkap;
  }

  hapusKaki(simpangId: string, kameraId: string): SimpangLengkap {
    this.pastikanAda(simpangId);
    const lama = db
      .select({ id: simpangKaki.id })
      .from(simpangKaki)
      .where(and(eq(simpangKaki.simpangId, simpangId), eq(simpangKaki.kameraId, kameraId)))
      .get();
    if (!lama) throw new GalatSimpang('KAKI_TIDAK_ADA');
    db.delete(simpangKaki).where(eq(simpangKaki.id, lama.id)).run();
    return this.ambil(simpangId) as SimpangLengkap;
  }
}
