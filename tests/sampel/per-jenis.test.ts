/**
 * A1: masuk/keluar per jenis + masuk sisi di sampel (pemetaan jenis, selisih/reset, agregat menit, data lama null,
 * migrasi aman pada DB berisi data, kesetaraan total dengan jalur lama).
 */
import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { db } from '../../server/db';
import { sampelDetik, sampelMenit } from '../../server/db/schema';
import type { HitunganLive } from '../../server/deteksi/kontrak-live';
import {
  bacaJenis,
  gabungJenis,
  jenisDariKelas,
  petaKeJenis,
  selisihPerJenis,
} from '../../server/sampel/jenis';
import { type BarisSampel, PenulisSampel } from '../../server/sampel/penulis';
import { simpanBatch } from '../../server/sampel/penyimpanan';

const h = (o: Partial<HitunganLive> = {}): HitunganLive => ({
  perKelasDiZona: {},
  totalDiZona: 0,
  masuk: 0,
  keluar: 0,
  menunggu: 0,
  antreanPersen: null,
  adaPenanda: true,
  ...o,
});
const kaki = (masukSisi: number | undefined) =>
  ({
    nama: 'k',
    antreanIo: masukSisi === undefined ? null : { masukSisi },
    terlihat: { total: 0, perKelas: {} },
    antreanPersen: null,
  }) as unknown as NonNullable<HitunganLive['kaki']>[number];

const T0 = 1_700_000_040_000 - (1_700_000_040_000 % 60_000);
const kameraUji: string[] = [];
const kamera = (tag: string) => {
  const id = `uji-jenis-${tag}-${crypto.randomUUID().slice(0, 6)}`;
  kameraUji.push(id);
  return id;
};
afterEach(() => {
  for (const id of kameraUji.splice(0)) {
    db.delete(sampelDetik).where(eq(sampelDetik.kameraId, id)).run();
    db.delete(sampelMenit).where(eq(sampelMenit.kameraId, id)).run();
  }
});

describe('pemetaan jenis', () => {
  test('kelas dikenal tetap, lainnya masuk "lain"; nilai tak sah dibuang', () => {
    expect(jenisDariKelas('motor')).toBe('motor');
    expect(jenisDariKelas('becak')).toBe('becak');
    expect(jenisDariKelas('lainnya')).toBe('lain');
    expect(jenisDariKelas('pesawat')).toBe('lain');
    expect(
      petaKeJenis({ motor: 2, mobil: 1, lainnya: 1, pesawat: 2, bus: 0, truk: -1, x: Number.NaN }),
    ).toEqual({ motor: 2, mobil: 1, lain: 3 });
    expect(petaKeJenis(undefined)).toEqual({});
  });
  test('selisih per jenis: tidak negatif, reset = nilai baru', () => {
    expect(selisihPerJenis({ motor: 5, mobil: 2 }, { motor: 3, mobil: 2 }, false)).toEqual({
      motor: 2,
    });
    expect(selisihPerJenis({ motor: 1 }, { motor: 4, mobil: 2 }, false)).toEqual({});
    expect(selisihPerJenis({ motor: 1 }, { motor: 4, mobil: 2 }, true)).toEqual({ motor: 1 });
  });
  test('bacaJenis/gabungJenis: data lama null, JSON rusak null, penjumlahan', () => {
    expect(bacaJenis(null)).toBeNull();
    expect(bacaJenis('bukan json')).toBeNull();
    expect(bacaJenis([1])).toBeNull();
    expect(bacaJenis('{"motor":2,"x":"a"}')).toEqual({ motor: 2 });
    expect(gabungJenis([null, null])).toBeNull();
    expect(gabungJenis([{ motor: 1 }, null, { motor: 2, bus: 1 }, {}])).toEqual({
      motor: 3,
      bus: 1,
    });
  });
});

describe('PenulisSampel per jenis', () => {
  function jalankan(urutan: Array<{ dt: number; hit: HitunganLive }>): BarisSampel[] {
    const tertulis: BarisSampel[] = [];
    const p = new PenulisSampel({ simpan: (b) => tertulis.push(...b), ukuranBatch: 1000 });
    for (const { dt, hit } of urutan)
      p.catat({ kameraId: 'a', sumber: 'cctv', waktuMs: T0 + dt, hitungan: hit, fps: 5 });
    p.selesai('a');
    return tertulis;
  }

  test('selisih per jenis per detik, jumlahnya = masuk/keluar, sisi terpisah, lainnya -> lain', () => {
    const b = jalankan([
      { dt: 100, hit: h({ masuk: 2, keluar: 0, masukPerKelas: { motor: 2 }, keluarPerKelas: {} }) },
      {
        dt: 600,
        hit: h({
          masuk: 3,
          keluar: 1,
          masukPerKelas: { motor: 2, mobil: 1 },
          keluarPerKelas: { motor: 1 },
          kaki: [kaki(1), kaki(undefined)],
        }),
      },
      {
        dt: 1200,
        hit: h({
          masuk: 6,
          keluar: 1,
          masukPerKelas: { motor: 3, mobil: 1, lainnya: 2 },
          keluarPerKelas: { motor: 1 },
          kaki: [kaki(3)],
        }),
      },
    ]);
    expect(b).toHaveLength(2);
    expect(b[0]).toMatchObject({
      masuk: 3,
      keluar: 1,
      masukJenis: { motor: 2, mobil: 1 },
      keluarJenis: { motor: 1 },
      masukSisi: 1,
    });
    expect(b[1]).toMatchObject({
      masuk: 3,
      keluar: 0,
      masukJenis: { motor: 1, lain: 2 },
      keluarJenis: {},
      masukSisi: 2,
    });
    for (const x of b) {
      expect(Object.values(x.masukJenis ?? {}).reduce((a, c) => a + c, 0)).toBe(x.masuk);
      expect(Object.values(x.keluarJenis ?? {}).reduce((a, c) => a + c, 0)).toBe(x.keluar);
    }
  });

  test('reset penghitung (mesin dibuat ulang): selisih = nilai baru, tidak negatif', () => {
    const b = jalankan([
      { dt: 0, hit: h({ masuk: 5, masukPerKelas: { motor: 4, mobil: 1 }, keluarPerKelas: {} }) },
      { dt: 1000, hit: h({ masuk: 7, masukPerKelas: { motor: 6, mobil: 1 }, keluarPerKelas: {} }) },
      { dt: 2000, hit: h({ masuk: 1, masukPerKelas: { mobil: 1 }, keluarPerKelas: {} }) },
      { dt: 3000, hit: h({ masuk: 2, masukPerKelas: { mobil: 1, bus: 1 }, keluarPerKelas: {} }) },
    ]);
    expect(b.map((x) => x.masuk)).toEqual([5, 2, 1, 1]);
    expect(b.map((x) => x.masukJenis)).toEqual([
      { motor: 4, mobil: 1 },
      { motor: 2 },
      { mobil: 1 },
      { bus: 1 },
    ]);
  });

  test('satu jenis turun tanpa total turun (mesin dibuat ulang): reset, masuk = jumlah jenis, tidak turun', () => {
    const b = jalankan([
      { dt: 0, hit: h({ masuk: 6, masukPerKelas: { motor: 5, mobil: 1 }, keluarPerKelas: {} }) },
      // total naik 6 -> 7, tetapi motor turun 5 -> 1: dianggap reset
      { dt: 1000, hit: h({ masuk: 7, masukPerKelas: { motor: 1, mobil: 6 }, keluarPerKelas: {} }) },
    ]);
    expect(b.map((x) => x.masuk)).toEqual([6, 7]);
    expect(b[1]?.masukJenis).toEqual({ motor: 1, mobil: 6 });
    for (const x of b)
      expect(Object.values(x.masukJenis ?? {}).reduce((a, c) => a + c, 0)).toBe(x.masuk);
  });

  test('masuk sisi: kaki berkurang/hilang = reset tanpa negatif; tanpa kaki bergaris masuk = null', () => {
    const b = jalankan([
      { dt: 0, hit: h({ masukPerKelas: {}, keluarPerKelas: {}, kaki: [kaki(3), kaki(2)] }) },
      { dt: 1000, hit: h({ masukPerKelas: {}, keluarPerKelas: {}, kaki: [kaki(4)] }) },
      { dt: 2000, hit: h({ masukPerKelas: {}, keluarPerKelas: {}, kaki: [kaki(undefined)] }) },
      { dt: 3000, hit: h({ masukPerKelas: {}, keluarPerKelas: {}, kaki: [kaki(6)] }) },
    ]);
    expect(b.map((x) => x.masukSisi)).toEqual([5, 4, null, 2]);
  });

  test('tanpa penanda / tanpa garis masuk: kolom baru null (bukan nol)', () => {
    const b = jalankan([{ dt: 0, hit: h({ adaPenanda: false }) }]);
    expect(b[0]?.masukJenis).toBeNull();
    expect(b[0]?.keluarJenis).toBeNull();
    expect(b[0]?.masukSisi).toBeNull();
    const c = jalankan([{ dt: 0, hit: h({ masukPerKelas: {}, keluarPerKelas: {} }) }]);
    expect(c[0]?.masukJenis).toEqual({});
    expect(c[0]?.masukSisi).toBeNull();
  });

  test('kesetaraan: total masuk/keluar identik dengan rumus lama (acak, termasuk reset)', () => {
    let seed = 42;
    const acak = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const kelasAda = ['motor', 'mobil', 'bus', 'truk', 'lainnya'];
    const urutan: Array<{ dt: number; hit: HitunganLive }> = [];
    let mk: Record<string, number> = {};
    let kl: Record<string, number> = {};
    const lama = { masuk: [] as number[], keluar: [] as number[] };
    let lalM = 0;
    let lalK = 0;
    for (let i = 0; i < 300; i++) {
      if (acak() < 0.03) {
        mk = {};
        kl = {};
      }
      for (const k of kelasAda) {
        if (acak() < 0.2) mk[k] = (mk[k] ?? 0) + 1;
        if (acak() < 0.15) kl[k] = (kl[k] ?? 0) + 1;
      }
      const m = Object.values(mk).reduce((a, c) => a + c, 0);
      const k = Object.values(kl).reduce((a, c) => a + c, 0);
      urutan.push({
        dt: i * 1000,
        hit: h({ masuk: m, keluar: k, masukPerKelas: { ...mk }, keluarPerKelas: { ...kl } }),
      });
      // rumus lama (selisih): negatif = nilai baru
      lama.masuk.push(m >= lalM ? m - lalM : Math.max(0, m));
      lama.keluar.push(k >= lalK ? k - lalK : Math.max(0, k));
      lalM = m;
      lalK = k;
    }
    const b = jalankan(urutan);
    expect(b.map((x) => x.masuk)).toEqual(lama.masuk);
    expect(b.map((x) => x.keluar)).toEqual(lama.keluar);
    for (const x of b) {
      expect(Object.values(x.masukJenis ?? {}).reduce((a, c) => a + c, 0)).toBe(x.masuk);
      expect(Object.values(x.keluarJenis ?? {}).reduce((a, c) => a + c, 0)).toBe(x.keluar);
    }
  });
});

describe('penyimpanan per jenis', () => {
  const baris = (id: string, waktu: number, o: Partial<BarisSampel> = {}): BarisSampel => ({
    kameraId: id,
    waktu,
    sumber: 'cctv',
    antreanPersen: null,
    totalDiZona: 1,
    perKelas: {},
    masuk: 0,
    keluar: 0,
    menunggu: 0,
    fps: 5,
    adaPenanda: true,
    ...o,
  });

  test('detik menyimpan kolom baru; agregat menit menjumlahkan per jenis lintas batch; data lama null', () => {
    const id = kamera('agregat');
    simpanBatch([
      baris(id, T0, {
        masuk: 3,
        masukJenis: { motor: 2, mobil: 1 },
        keluarJenis: {},
        masukSisi: 1,
      }),
      baris(id, T0 + 1000, {
        masuk: 2,
        masukJenis: { motor: 1, bus: 1 },
        keluarJenis: { motor: 1 },
        keluar: 1,
        masukSisi: 0,
      }),
      baris(id, T0 + 60_000, { masuk: 1 }), // baris tanpa data jenis (lama)
    ]);
    simpanBatch([
      baris(id, T0 + 2000, { masuk: 1, masukJenis: { truk: 1 }, keluarJenis: {}, masukSisi: 2 }),
    ]);
    const detik = db.select().from(sampelDetik).where(eq(sampelDetik.kameraId, id)).all();
    const lama = detik.find((r) => r.waktu === T0 + 60_000);
    expect(lama?.masukJenis).toBeNull();
    expect(lama?.keluarJenis).toBeNull();
    expect(lama?.masukSisi).toBeNull();
    const per = detik.find((r) => r.waktu === T0);
    expect(per?.masukJenis).toEqual({ motor: 2, mobil: 1 });
    expect(per?.masukSisi).toBe(1);
    const menit = db.select().from(sampelMenit).where(eq(sampelMenit.kameraId, id)).all();
    menit.sort((a, b) => a.waktu - b.waktu);
    expect(menit).toHaveLength(2);
    expect(menit[0]).toMatchObject({
      masuk: 6,
      keluar: 1,
      masukJenis: { motor: 3, mobil: 1, bus: 1, truk: 1 },
      keluarJenis: { motor: 1 },
      masukSisi: 3,
    });
    expect(menit[1]?.masukJenis).toBeNull();
    expect(menit[1]?.keluarJenis).toBeNull();
    expect(menit[1]?.masukSisi).toBeNull();
    expect(menit[1]?.masuk).toBe(1);
  });
});

describe('migrasi 0006', () => {
  test('migrator drizzle asli pada DB sementara berisi data: kolom lama utuh, kolom baru null', () => {
    const asal = path.join(import.meta.dir, '..', '..', 'server', 'db', 'migrations');
    const jurnal = JSON.parse(readFileSync(path.join(asal, 'meta', '_journal.json'), 'utf8')) as {
      entries: Array<{ idx: number; tag: string; when: number }>;
    };
    const idx = jurnal.entries.findIndex((e) => e.tag.startsWith('0006_'));
    expect(idx).toBeGreaterThan(0);
    // `when` harus naik ketat: migrator drizzle hanya menjalankan migrasi yang `when`-nya > yang terakhir terpasang.
    for (let i = 1; i < jurnal.entries.length; i++)
      expect((jurnal.entries[i] as { when: number }).when).toBeGreaterThan(
        (jurnal.entries[i - 1] as { when: number }).when,
      );
    const dir = mkdtempSync(path.join(tmpdir(), 'mig0006-'));
    let lite: Database | null = null;
    try {
      // Folder lama: hanya migrasi sebelum 0006 (jurnal dipotong), seperti DB pemilik sebelum upgrade.
      const lama = path.join(dir, 'lama');
      mkdirSync(path.join(lama, 'meta'), { recursive: true });
      for (const e of jurnal.entries.slice(0, idx))
        copyFileSync(path.join(asal, `${e.tag}.sql`), path.join(lama, `${e.tag}.sql`));
      writeFileSync(
        path.join(lama, 'meta', '_journal.json'),
        JSON.stringify({ ...jurnal, entries: jurnal.entries.slice(0, idx) }),
      );
      const sql = new Database(path.join(dir, 'uji.db'));
      lite = sql;
      const d = drizzle(sql);
      migrate(d, { migrationsFolder: lama });
      sql.run(
        `INSERT INTO sampel_detik (kamera_id, waktu, sumber, total_di_zona, per_kelas, masuk, keluar, menunggu, fps, ada_penanda)
         VALUES ('k', 1, 'cctv', 2, '{"motor":2}', 4, 3, 1, 5, 1)`,
      );
      sql.run(
        `INSERT INTO sampel_menit (kamera_id, waktu, sumber, total_rata, masuk, keluar, menunggu_rata, jumlah_sampel)
         VALUES ('k', 0, 'cctv', 2, 4, 3, 1, 1)`,
      );
      migrate(d, { migrationsFolder: asal });
      const r = sql.query('SELECT * FROM sampel_detik').get() as Record<string, unknown>;
      expect(r).toMatchObject({ masuk: 4, keluar: 3, per_kelas: '{"motor":2}' });
      expect([r.masuk_jenis, r.keluar_jenis, r.masuk_sisi]).toEqual([null, null, null]);
      const m = sql.query('SELECT * FROM sampel_menit').get() as Record<string, unknown>;
      expect(m).toMatchObject({ masuk: 4, keluar: 3 });
      expect([m.masuk_jenis, m.keluar_jenis, m.masuk_sisi]).toEqual([null, null, null]);
    } finally {
      lite?.close();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* Windows menahan berkas SQLite sesaat; folder temp dibersihkan sistem */
      }
    }
  });
});
