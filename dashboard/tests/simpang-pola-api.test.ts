/**
 * GET /api/app/simpang/:id/pola (Tahap 5): izin semua peran, no-store, 404 seragam, validasi hari/kaki, data dari
 * `sampel_menit` sintetis, cache, tanpa URL kamera; migrasi 0007 `zona_waktu`; seed demo menolak storage/app.db.
 */
import { Database } from 'bun:sqlite';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import {
  copyFileSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import {
  buatMenitDemo,
  PENANDA_DEMO,
  periksaIsiDbDemo,
  periksaJalurDbDemo,
} from '../server/analisis/demo-pola';
import { bersihkanCachePola } from '../server/analisis/muat-pola';
import { hitungPola } from '../server/analisis/pola';
import { db } from '../server/db';
import { sampelMenit, simpang, simpangKaki } from '../server/db/schema';
import { repoSimpang } from '../server/simpang/bawaan';
import { panggilJson, pasangDaftar, siapkanPengguna } from './helpers/cctv-simpang';

const PENANDA = 'pola-rahasia-55';
const siap = siapkanPengguna();
let lepas = () => {};
const KAM = ['pola-a', 'pola-b'];
const HARI = 86_400_000;

function isi(kameraId: string, jamLokalWib: number, hariLalu: number, masuk: number, n = 60) {
  const awalHari = Math.floor((Date.now() - hariLalu * HARI) / HARI) * HARI;
  // jam lokal WIB = UTC + 7
  const mulai = awalHari + (jamLokalWib - 7) * 3_600_000;
  db.insert(sampelMenit)
    .values(
      Array.from({ length: n }, (_, i) => ({
        kameraId,
        waktu: mulai + i * 60_000,
        sumber: 'cctv',
        antreanRata: null,
        antreanMaks: null,
        totalRata: 3,
        masuk,
        keluar: masuk,
        menungguRata: 0,
        jumlahSampel: 60,
        antreanKotakRata: 10,
        masukJenis: { motor: masuk } as Record<string, number>,
      })),
    )
    .run();
}

beforeAll(() => {
  lepas = pasangDaftar(KAM, PENANDA);
  repoSimpang().buat(
    {
      id: 'sp-pola',
      nama: 'Simpang Pola',
      daerah: 'Kota',
      kaki: [
        { kameraId: 'pola-a', arah: 'T', urutan: 0 },
        { kameraId: 'pola-b', arah: 'S', urutan: 1 },
      ],
    } as never,
    'tes',
  );
});
afterEach(() => {
  bersihkanCachePola();
  for (const k of KAM) db.delete(sampelMenit).where(eq(sampelMenit.kameraId, k)).run();
});
afterAll(async () => {
  db.delete(simpangKaki).run();
  db.delete(simpang).run();
  lepas();
  await siap.bersihkan();
});

describe('GET /simpang/:id/pola', () => {
  test('anonim 401; semua peran 200 dengan no-store; simpang tak ada 404 seragam', async () => {
    expect((await panggilJson('GET', '/simpang/sp-pola/pola')).status).toBe(401);
    const u = await siap.pengguna('user');
    const tak = await panggilJson('GET', '/simpang/tidak-ada/pola', u.cookie);
    expect(tak.status).toBe(404);
    const tak2 = await panggilJson('GET', '/simpang/tidak-ada/pantau', u.cookie);
    expect(tak.json.code).toBe(tak2.json.code);
    for (const peran of ['user', 'admin', 'super'] as const) {
      const p = await siap.pengguna(peran);
      const r = await panggilJson('GET', '/simpang/sp-pola/pola', p.cookie);
      expect(r.status).toBe(200);
      expect(r.json.hari).toBe(7);
      expect(r.json.zonaWaktu).toBe('Asia/Jakarta');
      expect(r.json.labelZona).toBe('WIB');
      expect(r.json.profil).toHaveLength(24);
      expect(r.json.cakupan.status).toBe('kosong');
      expect(r.json.kalimat).toBeNull();
    }
  });

  test('cache-control no-store', async () => {
    const u = await siap.pengguna('user');
    const res = await (await import('../server/api')).api.handle(
      new Request('http://localhost/api/app/simpang/sp-pola/pola', {
        headers: { cookie: u.cookie },
      }),
    );
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  test('validasi hari dan kaki', async () => {
    const u = await siap.pengguna('user');
    for (const h of ['5', '0', '31', 'abc', '7.5', '-7', '90']) {
      const r = await panggilJson('GET', `/simpang/sp-pola/pola?hari=${h}`, u.cookie);
      expect(r.status).toBe(400);
    }
    for (const h of ['7', '14', '30']) {
      const r = await panggilJson('GET', `/simpang/sp-pola/pola?hari=${h}`, u.cookie);
      expect(r.status).toBe(200);
      expect(r.json.hari).toBe(Number(h));
    }
    expect(
      (await panggilJson('GET', '/simpang/sp-pola/pola?kaki=bukan-kaki', u.cookie)).status,
    ).toBe(400);
    const k = await panggilJson('GET', '/simpang/sp-pola/pola?kaki=pola-b', u.cookie);
    expect(k.status).toBe(200);
    expect(k.json.mode).toBe('kaki');
    expect(k.json.kaki).toHaveLength(1);
  });

  test('data dari sampel_menit: profil jam 08 WIB, gabungan dan per kaki; tanpa URL kamera', async () => {
    const u = await siap.pengguna('user');
    for (const h of [1, 2, 3]) {
      isi('pola-a', 8, h, 2);
      isi('pola-b', 8, h, 1);
    }
    const r = await panggilJson('GET', '/simpang/sp-pola/pola?hari=7', u.cookie);
    expect(r.status).toBe(200);
    expect(r.json.profil[8].arus).toBe(180); // 120 + 60
    expect(r.json.profil[8].penuh).toBe(true);
    expect(r.json.profil[8].jumlahHari).toBe(3);
    expect(r.json.komposisi[8].total).toBe(540);
    expect(r.json.komposisi[8].persen.motor).toBe(100);
    expect(r.json.cakupan.jamBerdata).toBe(1);
    expect(r.teks).not.toContain(PENANDA);
    expect(r.teks).not.toMatch(/https?:\/\//);
    bersihkanCachePola();
    const a = await panggilJson('GET', '/simpang/sp-pola/pola?kaki=pola-a', u.cookie);
    expect(a.json.profil[8].arus).toBe(120);
  });

  test('cache 5 menit: data baru tidak langsung terlihat sampai cache dibersihkan', async () => {
    const u = await siap.pengguna('user');
    const r1 = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
    expect(r1.json.cakupan.menitBerdata).toBe(0);
    for (const h of [1, 2]) isi('pola-a', 8, h, 1);
    const r2 = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
    expect(r2.json.cakupan.menitBerdata).toBe(0);
    bersihkanCachePola();
    const r3 = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
    expect(r3.json.cakupan.menitBerdata).toBe(120);
  });

  test('zona waktu simpang dipakai: Asia/Makassar menggeser jam', async () => {
    db.update(simpang).set({ zonaWaktu: 'Asia/Makassar' }).where(eq(simpang.id, 'sp-pola')).run();
    try {
      const u = await siap.pengguna('user');
      for (const h of [1, 2]) isi('pola-a', 8, h, 1);
      const r = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
      expect(r.json.labelZona).toBe('WITA');
      expect(r.json.profil[8].arus).toBeNull();
      expect(r.json.profil[9].arus).toBe(60);
    } finally {
      db.update(simpang).set({ zonaWaktu: 'Asia/Jakarta' }).where(eq(simpang.id, 'sp-pola')).run();
    }
  });
});

describe('cache dan zona tak sah', () => {
  test('cache memuat tanda tangan konfigurasi: ambang PANTAU_* dan daftar kaki', async () => {
    const u = await siap.pengguna('user');
    for (const h of [1, 2, 3]) {
      // 60 menit macet di jam 16 WIB tiap hari (indeks 10 normal, jadi isi manual).
      const awalHari = Math.floor((Date.now() - h * HARI) / HARI) * HARI + 9 * 3_600_000;
      db.insert(sampelMenit)
        .values(
          Array.from({ length: 60 }, (_, i) => ({
            kameraId: 'pola-a',
            waktu: awalHari + i * 60_000,
            sumber: 'cctv',
            antreanRata: null,
            antreanMaks: null,
            totalRata: 3,
            masuk: 1,
            keluar: 1,
            menungguRata: 0,
            jumlahSampel: 60,
            antreanKotakRata: 60,
          })),
        )
        .run();
    }
    const lama = process.env.PANTAU_AMBANG_MACET;
    try {
      const r1 = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
      expect(r1.json.macet[16].hariMacet).toBe(3);
      process.env.PANTAU_AMBANG_MACET = '70'; // tanpa membersihkan cache
      const r2 = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
      expect(r2.json.ambang.macet).toBe(70);
      expect(r2.json.macet[16].hariMacet).toBe(0);
    } finally {
      if (lama === undefined) delete process.env.PANTAU_AMBANG_MACET;
      else process.env.PANTAU_AMBANG_MACET = lama;
    }
    // Daftar kaki berubah: kunci cache beda (lepas lalu pasang kaki b dengan arah lain).
    const sebelum = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
    expect(sebelum.json.kaki).toHaveLength(2);
    db.update(simpangKaki).set({ arah: 'U' }).where(eq(simpangKaki.kameraId, 'pola-b')).run();
    try {
      const sesudah = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
      expect(
        sesudah.json.kaki.find((k: { kameraId: string }) => k.kameraId === 'pola-b').arah,
      ).toBe('U');
    } finally {
      db.update(simpangKaki).set({ arah: 'S' }).where(eq(simpangKaki.kameraId, 'pola-b')).run();
    }
  });

  test('zona waktu tak sah di DB: 200 dengan WIB, bukan 500', async () => {
    db.update(simpang).set({ zonaWaktu: 'Bukan/Zona' }).where(eq(simpang.id, 'sp-pola')).run();
    try {
      const u = await siap.pengguna('user');
      const r = await panggilJson('GET', '/simpang/sp-pola/pola', u.cookie);
      expect(r.status).toBe(200);
      expect(r.json.labelZona).toBe('WIB');
    } finally {
      db.update(simpang).set({ zonaWaktu: 'Asia/Jakarta' }).where(eq(simpang.id, 'sp-pola')).run();
    }
  });
});

describe('migrasi 0007 zona_waktu', () => {
  test('migrator asli: ADD COLUMN aman, isi awal Denpasar = Makassar, lainnya Jakarta', () => {
    const asal = path.join(import.meta.dir, '..', 'server', 'db', 'migrations');
    const jurnal = JSON.parse(readFileSync(path.join(asal, 'meta', '_journal.json'), 'utf8')) as {
      entries: Array<{ idx: number; tag: string; when: number }>;
    };
    const idx = jurnal.entries.findIndex((e) => e.tag.startsWith('0007_'));
    expect(idx).toBeGreaterThan(0);
    const dir = mkdtempSync(path.join(tmpdir(), 'mig0007-'));
    let lite: Database | null = null;
    try {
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
      const ins = (id: string, daerah: string) =>
        sql.run('INSERT INTO simpang (id, nama, daerah, dibuat_pada) VALUES (?, ?, ?, 1)', [
          id,
          `Simpang ${id}`,
          daerah,
        ]);
      ins('a', 'Magelang');
      ins('b', 'Denpasar');
      ins('c', 'Kota Denpasar, Bali');
      migrate(d, { migrationsFolder: asal });
      const baris = sql
        .query('SELECT id, nama, daerah, zona_waktu FROM simpang ORDER BY id')
        .all() as Array<Record<string, string>>;
      expect(baris.map((b) => b.zona_waktu)).toEqual([
        'Asia/Jakarta',
        'Asia/Makassar',
        'Asia/Makassar',
      ]);
      expect(baris[0]).toMatchObject({ nama: 'Simpang a', daerah: 'Magelang' });
      ins('d', 'Jayapura');
      expect(
        (sql.query("SELECT zona_waktu FROM simpang WHERE id='d'").get() as Record<string, string>)
          .zona_waktu,
      ).toBe('Asia/Jakarta');
    } finally {
      lite?.close();
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        /* Windows menahan berkas SQLite sesaat */
      }
    }
  });
});

describe('seed demo', () => {
  test('menolak jalur storage/app.db dan jalur kosong; menerima berkas sementara', () => {
    expect(() => periksaJalurDbDemo('storage/app.db', '/x/dashboard')).toThrow(/Ditolak/);
    expect(() => periksaJalurDbDemo('C:\\proyek\\dashboard\\storage\\app.db')).toThrow(/Ditolak/);
    expect(() => periksaJalurDbDemo('/data/storage/app.db')).toThrow(/Ditolak/);
    expect(() => periksaJalurDbDemo('./lain/app.db')).toThrow(/Ditolak/);
    expect(() => periksaJalurDbDemo(undefined)).toThrow(/wajib/);
    expect(() => periksaJalurDbDemo('')).toThrow(/wajib/);
    expect(() => periksaJalurDbDemo(':memory:')).toThrow();
    expect(periksaJalurDbDemo('/tmp/pola-demo.db', '/x')).toContain('pola-demo.db');
  });

  test('trik jalur: huruf besar-kecil, akhiran titik/spasi, ::$DATA, berkas pendamping', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'seed-tolak-'));
    try {
      mkdirSync(path.join(dir, 'storage'));
      const app = path.join(dir, 'storage', 'app.db');
      writeFileSync(app, '');
      const cek = (j: string) => periksaJalurDbDemo(j, dir, [app]);
      expect(() => cek(app)).toThrow(/Ditolak/);
      expect(() => cek('storage/app.db')).toThrow(/Ditolak/);
      expect(() => cek('STORAGE/APP.DB')).toThrow(/Ditolak/);
      expect(() => cek('storage/../storage/app.db')).toThrow(/Ditolak/);
      expect(() => cek('storage/app.db.')).toThrow(/Ditolak/);
      expect(() => cek('storage/app.db ')).toThrow(/Ditolak/);
      expect(() => cek('storage/app.db::$DATA')).toThrow(/Ditolak/);
      expect(() => cek('storage/app.db-wal')).toThrow(/Ditolak/);
      // Berkas baru dan berkas sementara biasa boleh.
      expect(cek('baru.db')).toBe(path.join(dir, 'baru.db'));
      expect(cek('sub/belum/ada/demo.db')).toContain('demo.db');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('symlink dan hardlink ke app.db ditolak (nama lain, berkas sama)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'seed-link-'));
    try {
      mkdirSync(path.join(dir, 'storage'));
      const app = path.join(dir, 'storage', 'app.db');
      writeFileSync(app, 'x');
      let dibuat = 0;
      try {
        symlinkSync(app, path.join(dir, 'tautan-simbolis.db'));
        expect(() => periksaJalurDbDemo('tautan-simbolis.db', dir, [app])).toThrow(/Ditolak/);
        dibuat++;
      } catch (e) {
        if ((e as Error).message.includes('Ditolak')) throw e; // izin symlink tak ada: lewati
      }
      try {
        linkSync(app, path.join(dir, 'tautan-keras.db'));
        expect(() => periksaJalurDbDemo('tautan-keras.db', dir, [app])).toThrow(/Ditolak/);
        dibuat++;
      } catch (e) {
        if ((e as Error).message.includes('Ditolak')) throw e;
      }
      expect(dibuat).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('isi DB: kosong atau hanya data demo boleh; data lain ditolak', () => {
    const kamera = ['k1', 'k2'];
    expect(() => periksaIsiDbDemo({ simpang: [], kameraSampel: [] }, kamera)).not.toThrow();
    expect(() =>
      periksaIsiDbDemo(
        { simpang: [{ id: 'demo-pola', dibuatOleh: PENANDA_DEMO }], kameraSampel: ['k1'] },
        kamera,
      ),
    ).not.toThrow();
    expect(() =>
      periksaIsiDbDemo(
        { simpang: [{ id: 'cacaban-magelang', dibuatOleh: 'seed' }], kameraSampel: [] },
        kamera,
      ),
    ).toThrow(/data selain data demo/);
    expect(() =>
      periksaIsiDbDemo(
        { simpang: [{ id: 'demo-pola', dibuatOleh: 'orang' }], kameraSampel: [] },
        kamera,
      ),
    ).toThrow();
    expect(() =>
      periksaIsiDbDemo({ simpang: [], kameraSampel: ['kamera-nyata'] }, kamera),
    ).toThrow();
  });
  test('data demo menghasilkan pola berisi: jam kosong, puncak, macet, kalimat', () => {
    const sekarang = Date.now();
    const kaki = [0, 1].map((i) => ({
      kameraId: `k${i}`,
      arah: i ? 'S' : 'T',
      nama: null,
      menit: buatMenitDemo(sekarang, i),
    }));
    const p = hitungPola(kaki, { zonaWaktu: 'Asia/Jakarta', hari: 7, sekarang });
    expect(p.profil[2]?.arus).toBeNull(); // dini hari kosong
    expect(p.profil[8]?.arus).not.toBeNull();
    expect(p.macet[16]?.jumlahEpisode).toBeGreaterThan(0);
    expect(p.kalimat).not.toBeNull();
    expect(p.cakupan.jamBerdata).toBeLessThan(24);
  });
});
