/**
 * Sampel angka per detik: penulis (gabung per detik, selisih masuk/keluar, batch, rekaman bisa dimatikan),
 * penyimpanan SQLite (agregat per menit, retensi), dan endpoint GET /api/app/kamera/:id/sampel per peran.
 */
import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../../server/api';
import { db } from '../../server/db';
import { sampelDetik, sampelMenit } from '../../server/db/schema';
import type { HitunganLive } from '../../server/deteksi/kontrak-live';
import * as rolesMod from '../../server/roles';
import { type BarisSampel, PenulisSampel } from '../../server/sampel/penulis';
import {
  bacaDeret,
  bersihkanRetensi,
  RETENSI_DETIK_MS,
  RETENSI_MENIT_MS,
  simpanBatch,
} from '../../server/sampel/penyimpanan';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const h = (o: Partial<HitunganLive> = {}): HitunganLive => ({
  perKelasDiZona: { motor: 2, mobil: 1 },
  totalDiZona: 3,
  masuk: 0,
  keluar: 0,
  menunggu: 1,
  antreanPersen: 40,
  adaPenanda: true,
  ...o,
});

const kameraUji: string[] = [];
const kamera = (tag: string) => {
  const id = `uji-sampel-${tag}-${crypto.randomUUID().slice(0, 6)}`;
  kameraUji.push(id);
  return id;
};
afterEach(() => {
  for (const id of kameraUji.splice(0)) {
    db.delete(sampelDetik).where(eq(sampelDetik.kameraId, id)).run();
    db.delete(sampelMenit).where(eq(sampelMenit.kameraId, id)).run();
  }
});

describe('PenulisSampel', () => {
  test('frame dalam satu detik digabung jadi satu baris (rata-rata), masuk/keluar = selisih', () => {
    const tertulis: BarisSampel[] = [];
    const p = new PenulisSampel({ simpan: (b) => tertulis.push(...b), ukuranBatch: 100 });
    const t0 = 1_700_000_000_000;
    p.catat({
      kameraId: 'a',
      sumber: 'cctv',
      waktuMs: t0 + 100,
      hitungan: h({ masuk: 2 }),
      fps: 5,
    });
    p.catat({
      kameraId: 'a',
      sumber: 'cctv',
      waktuMs: t0 + 600,
      hitungan: h({ masuk: 3, antreanPersen: 60, totalDiZona: 5, perKelasDiZona: { motor: 4 } }),
      fps: 6,
    });
    p.catat({
      kameraId: 'a',
      sumber: 'cctv',
      waktuMs: t0 + 1200,
      hitungan: h({ masuk: 5, keluar: 1 }),
      fps: 6,
    });
    // mesin dibuat ulang: kumulatif turun ke 1 -> selisih = 1
    p.catat({
      kameraId: 'a',
      sumber: 'cctv',
      waktuMs: t0 + 2100,
      hitungan: h({ masuk: 1 }),
      fps: 6,
    });
    expect(tertulis).toHaveLength(0);
    p.selesai('a');
    expect(tertulis).toHaveLength(3);
    expect(tertulis[0]).toMatchObject({
      waktu: t0,
      masuk: 3,
      keluar: 0,
      antreanPersen: 50,
      totalDiZona: 4,
      perKelas: { motor: 3, mobil: 0.5 },
      fps: 6,
    });
    expect(tertulis[1]).toMatchObject({ waktu: t0 + 1000, masuk: 2, keluar: 1 });
    expect(tertulis[2]).toMatchObject({ waktu: t0 + 2000, masuk: 1 });
    expect(tertulis.reduce((n, b) => n + b.masuk, 0)).toBe(6);
  });

  test('ditulis per batch; antrean null bila tidak ada; rekaman bisa dimatikan; galat simpan ditelan', () => {
    const batch: number[] = [];
    const p = new PenulisSampel({ simpan: (b) => batch.push(b.length), ukuranBatch: 3 });
    for (let i = 0; i < 7; i++)
      p.catat({
        kameraId: 'b',
        sumber: 'cctv',
        waktuMs: i * 1000,
        hitungan: h({ antreanPersen: null }),
        fps: 5,
      });
    expect(batch).toEqual([3, 3]); // detik ke-7 masih terbuka
    p.selesai('b');
    expect(batch).toEqual([3, 3, 1]);

    const mati = new PenulisSampel({
      simpan: () => batch.push(-1),
      ukuranBatch: 1,
      rekaman: false,
    });
    mati.catat({ kameraId: 'klip-uji', sumber: 'rekaman', waktuMs: 0, hitungan: h(), fps: 5 });
    mati.selesai('klip-uji');
    expect(batch).toEqual([3, 3, 1]);

    const log: string[] = [];
    const rusak = new PenulisSampel({
      simpan: () => {
        throw new Error('disk penuh');
      },
      ukuranBatch: 1,
      log: (m) => log.push(m),
    });
    rusak.catat({ kameraId: 'c', sumber: 'cctv', waktuMs: 0, hitungan: h(), fps: 5 });
    expect(() => rusak.selesai('c')).not.toThrow();
    expect(log).toEqual(['sampel: gagal menulis batch']);
  });
});

describe('penyimpanan SQLite', () => {
  const baris = (kameraId: string, waktu: number, o: Partial<BarisSampel> = {}): BarisSampel => ({
    kameraId,
    waktu,
    sumber: 'cctv',
    antreanPersen: 20,
    totalDiZona: 2,
    perKelas: { motor: 2 },
    masuk: 1,
    keluar: 0,
    menunggu: 1,
    fps: 5,
    adaPenanda: true,
    ...o,
  });

  test('agregat per menit benar dan diperbarui lintas batch', () => {
    const id = kamera('agregat');
    const m0 = 1_700_000_040_000 - (1_700_000_040_000 % 60_000);
    simpanBatch([baris(id, m0), baris(id, m0 + 1000, { antreanPersen: 40, masuk: 2 })]);
    simpanBatch([
      baris(id, m0 + 2000, { antreanPersen: null, totalDiZona: 5, keluar: 3 }),
      baris(id, m0 + 60_000, { antreanPersen: 10 }),
    ]);
    const rows = db.select().from(sampelMenit).where(eq(sampelMenit.kameraId, id)).all();
    rows.sort((a, b) => a.waktu - b.waktu);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      waktu: m0,
      antreanRata: 30,
      antreanMaks: 40,
      totalRata: 3,
      masuk: 4,
      keluar: 3,
      jumlahSampel: 3,
      sumber: 'cctv',
    });
    expect(rows[1]).toMatchObject({ waktu: m0 + 60_000, jumlahSampel: 1, antreanRata: 10 });
  });

  test('antrean input-output: rata-rata per detik dari penulis, agregat menit, deret, null untuk data lama', () => {
    const tertulis: BarisSampel[] = [];
    const p = new PenulisSampel({ simpan: (b) => tertulis.push(...b), ukuranBatch: 100 });
    const t0 = 1_700_000_100_000 - (1_700_000_100_000 % 60_000);
    const io = (total: number, perKelas: Record<string, number>) =>
      h({ antreanIo: { total, perKelas } });
    p.catat({
      kameraId: 'x',
      sumber: 'cctv',
      waktuMs: t0 + 100,
      hitungan: io(4, { motor: 4 }),
      fps: 5,
    });
    p.catat({
      kameraId: 'x',
      sumber: 'cctv',
      waktuMs: t0 + 500,
      hitungan: io(6, { motor: 4, mobil: 2 }),
      fps: 5,
    });
    p.catat({ kameraId: 'x', sumber: 'cctv', waktuMs: t0 + 900, hitungan: h(), fps: 5 });
    p.catat({ kameraId: 'x', sumber: 'cctv', waktuMs: t0 + 1100, hitungan: h(), fps: 5 });
    p.selesai('x');
    expect(tertulis[0]).toMatchObject({ antreanIo: 5, antreanIoPerKelas: { motor: 4, mobil: 1 } });
    expect(tertulis[1]).toMatchObject({ antreanIo: null, antreanIoPerKelas: null });
    const id = kamera('io');
    simpanBatch([
      { ...(tertulis[0] as BarisSampel), kameraId: id },
      { ...(tertulis[0] as BarisSampel), kameraId: id, waktu: t0 + 2000, antreanIo: 9 },
      { ...(tertulis[1] as BarisSampel), kameraId: id },
    ]);
    const m = db.select().from(sampelMenit).where(eq(sampelMenit.kameraId, id)).get();
    expect(m).toMatchObject({ antreanIoRata: 7, antreanIoMaks: 9 });
    const d = bacaDeret(id, '10m', t0 + 5000);
    expect(d.titik.map((x) => x.antreanIo)).toEqual([5, null, 9]);
    expect(bacaDeret(id, '1h', t0 + 5000).titik[0]).toMatchObject({
      antreanIo: 7,
      antreanIoMaks: 9,
    });
  });

  test('antrean % dari kotak disimpan terpisah dari antrean % latar (detik, menit, deret); data lama null', () => {
    const tertulis: BarisSampel[] = [];
    const p = new PenulisSampel({ simpan: (b) => tertulis.push(...b), ukuranBatch: 100 });
    const t0 = 1_700_000_100_000 - (1_700_000_100_000 % 60_000);
    p.catat({
      kameraId: 'k',
      sumber: 'cctv',
      waktuMs: t0 + 100,
      hitungan: h({ antreanKotakPersen: 20, antreanPersen: null }),
      fps: 5,
    });
    p.catat({
      kameraId: 'k',
      sumber: 'cctv',
      waktuMs: t0 + 600,
      hitungan: h({ antreanKotakPersen: 30, antreanPersen: 10 }),
      fps: 5,
    });
    p.catat({ kameraId: 'k', sumber: 'cctv', waktuMs: t0 + 1100, hitungan: h(), fps: 5 });
    p.selesai('k');
    expect(tertulis[0]).toMatchObject({ antreanKotak: 25, antreanPersen: 10 });
    expect(tertulis[1]).toMatchObject({ antreanKotak: null, antreanPersen: 40 });
    const id = kamera('kotak');
    simpanBatch(tertulis.map((b) => ({ ...b, kameraId: id })));
    const m = db.select().from(sampelMenit).where(eq(sampelMenit.kameraId, id)).get();
    expect(m).toMatchObject({ antreanKotakRata: 25, antreanKotakMaks: 25 });
    expect(bacaDeret(id, '10m', t0 + 5000).titik.map((x) => [x.antreanKotak, x.antrean])).toEqual([
      [25, 10],
      [null, 40],
    ]);
    expect(bacaDeret(id, '1h', t0 + 5000).titik[0]).toMatchObject({
      antreanKotak: 25,
      antreanKotakMaks: 25,
    });
  });

  test('bacaDeret: per detik untuk 10m, per menit untuk 1h/24h', () => {
    const id = kamera('baca');
    const now = 1_800_000_000_000;
    simpanBatch([
      baris(id, now - 700_000), // di luar 10 menit
      baris(id, now - 5000),
      baris(id, now - 4000, { antreanPersen: 50 }),
    ]);
    const d = bacaDeret(id, '10m', now);
    expect(d.resolusi).toBe('detik');
    expect(d.titik.map((x) => x.t)).toEqual([now - 5000, now - 4000]);
    expect(d.adaPenanda).toBe(true);
    const j = bacaDeret(id, '1h', now);
    expect(j.resolusi).toBe('menit');
    expect(j.titik.reduce((n, x) => n + x.masuk, 0)).toBe(3);
    expect(bacaDeret(id, '24h', now).titik.length).toBe(j.titik.length);
    expect(bacaDeret('tidak-ada-sampel', '10m', now).titik).toEqual([]);
  });

  test('retensi: per detik > 7 hari dan per menit > 1 tahun dihapus', () => {
    const id = kamera('retensi');
    const now = 1_900_000_000_000;
    simpanBatch([
      baris(id, now - RETENSI_DETIK_MS - 120_000),
      baris(id, now - RETENSI_DETIK_MS + 120_000),
    ]);
    db.insert(sampelMenit)
      .values({
        kameraId: id,
        waktu: now - RETENSI_MENIT_MS - 120_000,
        sumber: 'cctv',
        totalRata: 1,
        masuk: 0,
        keluar: 0,
        menungguRata: 0,
        jumlahSampel: 1,
      })
      .run();
    const r = bersihkanRetensi(now);
    expect(r.detik).toBeGreaterThanOrEqual(1);
    expect(r.menit).toBeGreaterThanOrEqual(1);
    expect(db.select().from(sampelDetik).where(eq(sampelDetik.kameraId, id)).all()).toHaveLength(1);
    // agregat menit 8 hari lalu tetap ada (retensi 1 tahun)
    expect(db.select().from(sampelMenit).where(eq(sampelMenit.kameraId, id)).all()).toHaveLength(2);
  });
});

describe('GET /api/app/kamera/:id/sampel', () => {
  const dibuat: PenggunaUji[] = [];
  const superIds = new Set<string>();
  const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
    id: string;
    role?: string | null;
  }) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
  afterAll(async () => {
    roleSpy.mockRestore();
    for (const p of dibuat) await hapusPengguna(p);
  });
  const panggil = (jalur: string, cookie?: string) =>
    api.handle(
      new Request(`http://localhost/api/app${jalur}`, { headers: cookie ? { cookie } : {} }),
    );

  test('401 tanpa sesi; semua peran boleh; rentang divalidasi; tanpa URL', async () => {
    const id = kamera('api');
    simpanBatch([
      {
        kameraId: id,
        waktu: Date.now() - 3000,
        sumber: 'cctv',
        antreanPersen: 12.5,
        totalDiZona: 4,
        perKelas: { mobil: 4 },
        masuk: 1,
        keluar: 1,
        menunggu: 2,
        fps: 5,
        adaPenanda: true,
      },
    ]);
    expect((await panggil(`/kamera/${id}/sampel`)).status).toBe(401);
    for (const peran of ['user', 'admin', 'super'] as const) {
      const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
      dibuat.push(p);
      if (peran === 'super') superIds.add(p.id);
      for (const rentang of ['10m', '1h', '24h']) {
        const r = await panggil(`/kamera/${id}/sampel?rentang=${rentang}`, p.cookie);
        expect(r.status).toBe(200);
        const teks = await r.text();
        expect(teks).not.toMatch(/https?:|m3u8|rtsp/i);
        const d = JSON.parse(teks);
        expect(d.titik).toHaveLength(1);
        expect(Object.keys(d.titik[0]).sort()).toEqual(
          [
            'antrean',
            'antreanIo',
            'antreanIoMaks',
            'antreanKotak',
            'antreanKotakMaks',
            'antreanMaks',
            'keluar',
            'masuk',
            'menunggu',
            't',
            'total',
          ].sort(),
        );
      }
    }
    const u = dibuat[0] as PenggunaUji;
    expect((await panggil(`/kamera/${id}/sampel`, u.cookie)).status).toBe(200);
    expect((await panggil(`/kamera/${id}/sampel?rentang=7d`, u.cookie)).status).toBe(422);
    expect((await panggil('/kamera/..%2F/sampel', u.cookie)).status).toBe(400);
  });
});
