/**
 * Simpang dan kaki (/api/app/simpang...): izin (baca semua peran, tulis super-admin), CRUD, batasan (kamera unik,
 * arah unik, kamera harus ada), cascade, seed Cacaban idempoten, dan tanpa alamat CCTV di respons/log.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { layananCctv } from '../server/cctv/layanan';
import { db } from '../server/db';
import { auditLog, simpang, simpangKaki } from '../server/db/schema';
import { repoSimpang } from '../server/simpang/bawaan';
import { RepoSimpang } from '../server/simpang/repo';
import { ID_SIMPANG_CACABAN, KAKI_CACABAN, seedSimpangCacaban } from '../server/simpang/seed';
import {
  CACABAN,
  panggilJson,
  pasangDaftar,
  siapkanPengguna,
  tangkapLog,
} from './helpers/cctv-simpang';

const PENANDA = 'simpang-rahasia-31';
const log = tangkapLog();
const siap = siapkanPengguna();
const semuaRespons: string[] = [];
let lepas = () => {};

beforeAll(() => {
  lepas = pasangDaftar([...CACABAN, 'cam-a', 'cam-b', 'cam-c', 'cam-d', 'cam-e'], PENANDA);
});
afterAll(async () => {
  lepas();
  log.pulihkan();
  await siap.bersihkan();
});
afterEach(() => {
  db.delete(simpangKaki).run();
  db.delete(simpang).run();
});

async function minta(method: string, jalur: string, cookie?: string, body?: unknown) {
  const r = await panggilJson(method, jalur, cookie, body);
  semuaRespons.push(r.teks);
  return r;
}

describe('izin', () => {
  test('anonim 401; semua peran login boleh baca; tulis hanya super-admin', async () => {
    const u = await siap.pengguna('user');
    const a = await siap.pengguna('admin');
    const s = await siap.pengguna('super');
    expect((await minta('GET', '/simpang')).status).toBe(401);
    expect((await minta('POST', '/simpang', undefined, { nama: 'X', daerah: 'Y' })).status).toBe(
      401,
    );
    await minta('POST', '/simpang', s.cookie, { id: 's1', nama: 'Simpang Satu', daerah: 'Kota' });
    for (const p of [u, a, s]) {
      expect((await minta('GET', '/simpang', p.cookie)).status).toBe(200);
      expect((await minta('GET', '/simpang/s1', p.cookie)).status).toBe(200);
    }
    const tulis: Array<[string, string, unknown?]> = [
      ['POST', '/simpang', { nama: 'X', daerah: 'Y' }],
      ['PUT', '/simpang/s1', { nama: 'Z' }],
      ['DELETE', '/simpang/s1'],
      ['POST', '/simpang/s1/kaki', { kameraId: 'cam-a', arah: 'U' }],
      ['PUT', '/simpang/s1/kaki/cam-a', { arah: 'T' }],
      ['DELETE', '/simpang/s1/kaki/cam-a'],
    ];
    for (const p of [u, a])
      for (const [m, j, b] of tulis) expect((await minta(m, j, p.cookie, b)).status).toBe(403);
    expect(db.select().from(simpang).all()).toHaveLength(1); // tak ada yang berubah
  });
});

describe('CRUD', () => {
  test('buat dengan kaki, daftar (+ filter daerah), ambil, ubah, hapus (kaki ikut terhapus)', async () => {
    const s = await siap.pengguna('super');
    const r = await minta('POST', '/simpang', s.cookie, {
      nama: 'Simpang Uji Satu',
      daerah: 'Kota A',
      kaki: [
        { kameraId: 'cam-a', arah: 'U', zona: 'antrean utara' },
        { kameraId: 'cam-b', arah: 'T' },
        { kameraId: 'cam-c', arah: null },
      ],
    });
    expect(r.status).toBe(201);
    expect(r.json.simpang.id).toBe('simpang-uji-satu');
    expect(r.json.simpang.kaki).toHaveLength(3);
    expect(r.json.simpang.kaki[0]).toMatchObject({
      arah: 'U',
      kameraId: 'cam-a',
      zona: 'antrean utara',
      kamera: { ada: true, nama: 'Kamera cam-a', asal: 'berkas' },
    });
    expect(r.json.simpang.kaki[2].arah).toBeNull();
    await minta('POST', '/simpang', s.cookie, { id: 'lain', nama: 'Lain', daerah: 'Kota B' });

    const daftar = await minta('GET', '/simpang', s.cookie);
    expect(daftar.json.daerah).toEqual(['Kota A', 'Kota B']);
    expect(daftar.json.simpang).toHaveLength(2);
    const saring = await minta('GET', '/simpang?daerah=kota%20b', s.cookie);
    expect(saring.json.simpang.map((x: { id: string }) => x.id)).toEqual(['lain']);

    const ubah = await minta('PUT', '/simpang/lain', s.cookie, { nama: 'Lain Baru' });
    expect(ubah.json.simpang).toMatchObject({ nama: 'Lain Baru', daerah: 'Kota B' });

    expect((await minta('DELETE', '/simpang/simpang-uji-satu', s.cookie)).status).toBe(200);
    expect((await minta('GET', '/simpang/simpang-uji-satu', s.cookie)).status).toBe(404);
    expect(
      db.select().from(simpangKaki).where(eq(simpangKaki.simpangId, 'simpang-uji-satu')).all(),
    ).toHaveLength(0);
    // kamera dibebaskan: boleh dipakai simpang lain
    expect(
      (await minta('POST', '/simpang/lain/kaki', s.cookie, { kameraId: 'cam-a', arah: 'S' }))
        .status,
    ).toBe(201);
  });

  test('kaki: tambah, ubah arah/zona, lepas; batasan kamera dan arah', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/simpang', s.cookie, { id: 's1', nama: 'S1', daerah: 'K' });
    await minta('POST', '/simpang', s.cookie, { id: 's2', nama: 'S2', daerah: 'K' });
    expect(
      (await minta('POST', '/simpang/s1/kaki', s.cookie, { kameraId: 'cam-a', arah: 'U' })).status,
    ).toBe(201);
    const arahKembar = await minta('POST', '/simpang/s1/kaki', s.cookie, {
      kameraId: 'cam-b',
      arah: 'U',
    });
    expect(arahKembar.status).toBe(409);
    expect(arahKembar.json.code).toBe('ARAH_SUDAH_ADA');
    const kameraKembar = await minta('POST', '/simpang/s2/kaki', s.cookie, {
      kameraId: 'cam-a',
      arah: 'S',
    });
    expect(kameraKembar.status).toBe(409);
    expect(kameraKembar.json.code).toBe('KAMERA_SUDAH_TERTAUT');
    const tanpaKamera = await minta('POST', '/simpang/s1/kaki', s.cookie, {
      kameraId: 'tidak-ada',
      arah: 'T',
    });
    expect(tanpaKamera.status).toBe(404);
    expect(tanpaKamera.json.code).toBe('KAMERA_TIDAK_ADA');
    // dua kaki tanpa arah boleh (PTZ)
    expect(
      (await minta('POST', '/simpang/s1/kaki', s.cookie, { kameraId: 'cam-b', arah: null })).status,
    ).toBe(201);
    expect((await minta('POST', '/simpang/s1/kaki', s.cookie, { kameraId: 'cam-c' })).status).toBe(
      201,
    );

    const ubah = await minta('PUT', '/simpang/s1/kaki/cam-b', s.cookie, {
      arah: 'T',
      zona: 'antrean timur',
    });
    expect(ubah.status).toBe(200);
    expect(
      ubah.json.simpang.kaki.find((k: { kameraId: string }) => k.kameraId === 'cam-b'),
    ).toMatchObject({
      arah: 'T',
      zona: 'antrean timur',
    });
    const bentrokUbah = await minta('PUT', '/simpang/s1/kaki/cam-c', s.cookie, { arah: 'T' });
    expect(bentrokUbah.json.code).toBe('ARAH_SUDAH_ADA');
    // mengisi ulang arah sendiri tidak bentrok dengan dirinya
    expect((await minta('PUT', '/simpang/s1/kaki/cam-b', s.cookie, { arah: 'T' })).status).toBe(
      200,
    );
    expect((await minta('PUT', '/simpang/s1/kaki/cam-z', s.cookie, { arah: 'T' })).json.code).toBe(
      'KAKI_TIDAK_ADA',
    );

    const lepas = await minta('DELETE', '/simpang/s1/kaki/cam-b', s.cookie);
    expect(lepas.json.simpang.kaki.map((k: { kameraId: string }) => k.kameraId)).toEqual([
      'cam-a',
      'cam-c',
    ]);
    expect((await minta('DELETE', '/simpang/s1/kaki/cam-b', s.cookie)).status).toBe(404);
  });

  test('masukan tidak valid = 400; id duplikat = 409; simpang tidak ada = 404; kaki kembar dalam satu permintaan ditolak', async () => {
    const s = await siap.pengguna('super');
    for (const b of [
      {},
      { nama: 'X' },
      { nama: 'X', daerah: 'Y', id: 'Id Jelek' },
      { nama: 'X', daerah: 'Y', kaki: [{ kameraId: 'cam-a', arah: 'Q' }] },
      { nama: 'X', daerah: 'Y', kaki: 'bukan-larik' },
      { nama: '', daerah: 'Y' },
    ]) {
      const r = await minta('POST', '/simpang', s.cookie, b);
      expect(r.status).toBe(400);
      expect(r.json.code).toBe('DATA_TIDAK_VALID');
    }
    await minta('POST', '/simpang', s.cookie, { id: 's1', nama: 'S1', daerah: 'K' });
    expect(
      (await minta('POST', '/simpang', s.cookie, { id: 's1', nama: 'S1', daerah: 'K' })).status,
    ).toBe(409);
    expect((await minta('PUT', '/simpang/tak-ada', s.cookie, { nama: 'x' })).status).toBe(404);
    expect((await minta('DELETE', '/simpang/tak-ada', s.cookie)).status).toBe(404);
    const kembar = await minta('POST', '/simpang', s.cookie, {
      id: 's3',
      nama: 'S3',
      daerah: 'K',
      kaki: [
        { kameraId: 'cam-d', arah: 'U' },
        { kameraId: 'cam-e', arah: 'U' },
      ],
    });
    expect(kembar.json.code).toBe('ARAH_SUDAH_ADA');
    expect(db.select().from(simpang).where(eq(simpang.id, 's3')).all()).toHaveLength(0); // tidak setengah tersimpan
  });

  test('audit simpang.buat/ubah/hapus; respons dan log tanpa alamat CCTV', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/simpang', s.cookie, {
      id: 's9',
      nama: 'S9',
      daerah: 'K',
      kaki: [{ kameraId: 'cam-a', arah: 'U' }],
    });
    await minta('PUT', '/simpang/s9', s.cookie, { nama: 'S9b' });
    await minta('POST', '/simpang/s9/kaki', s.cookie, { kameraId: 'cam-b', arah: 'T' });
    await minta('DELETE', '/simpang/s9', s.cookie);
    await minta('GET', '/simpang', s.cookie);
    await new Promise((r) => setTimeout(r, 50));
    const aksi = db
      .select()
      .from(auditLog)
      .all()
      .filter((r) => r.action.startsWith('simpang.') && r.targetId === 's9')
      .map((r) => r.action);
    expect(aksi).toContain('simpang.buat');
    expect(aksi).toContain('simpang.ubah');
    expect(aksi).toContain('simpang.hapus');
    const semua = [...semuaRespons, ...log.semua].join('\n');
    expect(semua).not.toContain(PENANDA);
    expect(semua).not.toContain('.m3u8');
  });
});

describe('seed Cacaban', () => {
  const repo = () => new RepoSimpang({ kameraAda: (id) => layananCctv().daftar.cari(id) !== null });

  test('membuat simpang dengan 4 kaki (T, S, B, PTZ tanpa arah) dan idempoten', () => {
    const r = repo();
    const ada = (id: string) => layananCctv().daftar.cari(id) !== null;
    const h1 = seedSimpangCacaban(r, ada);
    expect(h1).toMatchObject({ simpangDibuat: true, kameraTidakAda: [] });
    expect(h1.kakiDitambah).toHaveLength(4);
    const s = r.ambil(ID_SIMPANG_CACABAN);
    expect(s?.daerah).toBe('Magelang');
    expect(s?.kaki.map((k) => [k.kameraId, k.arah])).toEqual(
      KAKI_CACABAN.map((k) => [k.kameraId, k.arah]),
    );
    expect(s?.kaki.at(-1)?.arah).toBeNull();
    const h2 = seedSimpangCacaban(r, ada);
    expect(h2).toMatchObject({ simpangDibuat: false, kakiDitambah: [] });
    expect(db.select().from(simpangKaki).all()).toHaveLength(4);
    expect(db.select().from(simpang).all()).toHaveLength(1);
  });

  test('hanya kamera yang ada di daftar; tanpa satu pun kamera tidak membuat simpang; edit manual tidak ditimpa', () => {
    const r = repo();
    const sebagian = (id: string) => id.endsWith('-timur') || id.endsWith('-barat');
    const h = seedSimpangCacaban(r, sebagian);
    expect(h.kakiDitambah).toEqual([CACABAN[0], CACABAN[2]]);
    expect(h.kameraTidakAda).toEqual([CACABAN[1], CACABAN[3]]);
    // pemilik mengubah zona Timur; seed berikutnya (semua ada) hanya menambah yang kurang
    r.ubahKaki(ID_SIMPANG_CACABAN, CACABAN[0] as string, { zona: 'antrean timur' });
    const h2 = seedSimpangCacaban(r, () => true);
    expect(h2.kakiDitambah).toEqual([CACABAN[1], CACABAN[3]]);
    expect(r.ambil(ID_SIMPANG_CACABAN)?.kaki.find((k) => k.kameraId === CACABAN[0])?.zona).toBe(
      'antrean timur',
    );

    db.delete(simpangKaki).run();
    db.delete(simpang).run();
    const kosong = seedSimpangCacaban(r, () => false);
    expect(kosong).toMatchObject({ simpangDibuat: false, kakiDitambah: [] });
    expect(db.select().from(simpang).all()).toHaveLength(0);
  });

  test('repo bawaan memakai daftar CCTV nyata proses (kamera tak dikenal ditolak)', () => {
    expect(() =>
      repoSimpang().buat(
        {
          id: 'x1',
          nama: 'X',
          daerah: 'K',
          kaki: [{ kameraId: 'tidak-ada', arah: 'U', urutan: null, zona: null }],
        },
        null,
      ),
    ).toThrow();
  });
});

describe('perbaikan review: pelanggaran unik jadi 409', () => {
  test('tambahKaki dan ubahKaki: balapan (kamera: pemeriksaan lolos, DB menolak) = galat 409 berkode, tanpa setengah tersimpan', () => {
    const r = new RepoSimpang({ kameraAda: () => true });
    r.buat(
      {
        id: 'sa',
        nama: 'A',
        daerah: 'K',
        kaki: [{ kameraId: 'cam-a', arah: 'U', urutan: null, zona: null }],
      },
      null,
    );
    r.buat(
      {
        id: 'sb',
        nama: 'B',
        daerah: 'K',
        kaki: [{ kameraId: 'cam-b', arah: 'U', urutan: null, zona: null }],
      },
      null,
    );
    const spy = spyOn(r, 'simpangDariKamera').mockReturnValue(null); // pemeriksaan "basi"
    try {
      expect(() =>
        r.tambahKaki('sb', { kameraId: 'cam-a', arah: 'T', urutan: null, zona: null }),
      ).toThrow(expect.objectContaining({ status: 409, code: 'KAMERA_SUDAH_TERTAUT' }));
    } finally {
      spy.mockRestore();
    }
    // transaksi tidak meninggalkan baris setengah jadi; penambahan normal tetap jalan
    r.tambahKaki('sa', { kameraId: 'cam-c', arah: null, urutan: null, zona: null });
    expect(db.select().from(simpangKaki).where(eq(simpangKaki.simpangId, 'sb')).all()).toHaveLength(
      1,
    );
    expect(db.select().from(simpangKaki).where(eq(simpangKaki.simpangId, 'sa')).all()).toHaveLength(
      2,
    );
  });

  test('daftar simpang memuat daftar daerah dari satu pembacaan; filter daerah tetap jalan', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/simpang', s.cookie, { id: 'd1', nama: 'D1', daerah: 'Kota A' });
    await minta('POST', '/simpang', s.cookie, { id: 'd2', nama: 'D2', daerah: 'Kota B' });
    const r = await minta('GET', '/simpang?daerah=Kota%20A', s.cookie);
    expect(r.json.daerah).toEqual(['Kota A', 'Kota B']);
    expect(r.json.simpang.map((x: { id: string }) => x.id)).toEqual(['d1']);
  });
});
