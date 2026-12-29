/**
 * GET /api/app/simpang/:id/bayangan/keputusan (+ /ringkasan): 401 tanpa sesi, 404 seragam, validasi, json/csv, batas,
 * retensi 30 hari, tanpa URL CCTV. DB sementara (preload), data sintetis.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import type { BarisKeputusan } from '../server/bayangan/log-keputusan';
import { bersihkanKeputusan, simpanKeputusan } from '../server/bayangan/log-penyimpanan';
import { db } from '../server/db';
import { bayanganKeputusan, simpang, simpangKaki } from '../server/db/schema';
import { repoSimpang } from '../server/simpang/bawaan';
import { panggilJson, pasangDaftar, siapkanPengguna } from './helpers/cctv-simpang';

const PENANDA = 'keputusan-rahasia-77';
const siap = siapkanPengguna();
let lepas = () => {};
const SP = 'sp-keputusan';
const KAM = ['kep-a', 'kep-b'];

function baris(waktu: number, o: Partial<BarisKeputusan> = {}): BarisKeputusan {
  return {
    simpangId: SP,
    waktu,
    detikSimulasi: 10,
    mode: 'max-pressure',
    jenis: 'algoritma',
    fasePrev: 'U',
    faseDipilih: 'T',
    lamaHijauS: 20,
    tekanan: { U: 1, T: 3 },
    masukan: { U: { masukTotal: 5, masukPerMenit: 6, antrean: 1 } },
    alasan: 'Timur dipilih setelah Utara: contoh',
    ...o,
  };
}

beforeAll(() => {
  lepas = pasangDaftar(KAM, PENANDA);
  repoSimpang().buat(
    {
      id: SP,
      nama: 'Simpang Keputusan',
      daerah: 'Kota',
      kaki: [
        { kameraId: 'kep-a', arah: 'U', urutan: 0 },
        { kameraId: 'kep-b', arah: 'T', urutan: 1 },
      ],
    } as never,
    'tes',
  );
});
afterEach(() => {
  db.delete(bayanganKeputusan).where(eq(bayanganKeputusan.simpangId, SP)).run();
});
afterAll(async () => {
  db.delete(simpangKaki).run();
  db.delete(simpang).run();
  lepas();
  await siap.bersihkan();
});

const sekarang = Date.now();
const U = `/simpang/${SP}/bayangan/keputusan`;

describe('log keputusan bayangan: API', () => {
  test('anonim 401 (log dan ringkasan); simpang tak ada 404', async () => {
    expect((await panggilJson('GET', U)).status).toBe(401);
    expect((await panggilJson('GET', `${U}/ringkasan`)).status).toBe(401);
    const u = await siap.pengguna('user');
    expect(
      (await panggilJson('GET', '/simpang/tidak-ada/bayangan/keputusan', u.cookie)).status,
    ).toBe(404);
  });

  test('json: urut naik waktu, rentang, batas, tanpa URL CCTV', async () => {
    simpanKeputusan([
      baris(sekarang - 3000),
      baris(sekarang - 2000, { faseDipilih: 'S', mode: 'timer' }),
      baris(sekarang - 1000),
      baris(sekarang - 40 * 24 * 3600_000), // di luar 24 jam bawaan
    ]);
    const u = await siap.pengguna('user');
    const r = await panggilJson('GET', U, u.cookie);
    expect(r.status).toBe(200);
    expect(r.json.jumlah).toBe(3);
    expect(r.json.satuan).toBe('kendaraan');
    expect(r.json.keputusan.map((k: { waktu: number }) => k.waktu)).toEqual([
      sekarang - 3000,
      sekarang - 2000,
      sekarang - 1000,
    ]);
    expect(r.json.keputusan[0].tekanan).toEqual({ U: 1, T: 3 });
    expect(r.json.keputusan[0].id).toBeUndefined();
    expect(JSON.stringify(r.json)).not.toContain(PENANDA);
    const dua = await panggilJson('GET', `${U}?batas=2`, u.cookie);
    expect(dua.json.keputusan.map((k: { waktu: number }) => k.waktu)).toEqual([
      sekarang - 2000,
      sekarang - 1000,
    ]);
    const semua = await panggilJson('GET', `${U}?dari=0&sampai=${sekarang}`, u.cookie);
    expect(semua.json.jumlah).toBe(4);
  });

  test('csv: header Indonesia, content-type, no-store, tanpa URL', async () => {
    simpanKeputusan([baris(sekarang - 1000)]);
    const u = await siap.pengguna('user');
    const res = await api.handle(
      new Request(`http://localhost/api/app${U}?format=csv`, { headers: { cookie: u.cookie } }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/csv');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const teks = await res.text();
    const [header, isi] = teks.trimEnd().split('\r\n');
    expect(header).toContain('waktu_iso,waktu_ms,simpang');
    expect(header).toContain('fase_dipilih');
    expect(isi).toContain(SP);
    expect(isi).toContain('U=1 T=3');
    expect(teks).not.toContain(PENANDA);
  });

  test('validasi: batas, format, tanggal, dari > sampai = 400', async () => {
    const u = await siap.pengguna('user');
    for (const q of [
      'batas=0',
      'batas=abc',
      'batas=-1',
      'format=xml',
      'dari=bukan',
      'dari=9&sampai=1',
    ])
      expect((await panggilJson('GET', `${U}?${q}`, u.cookie)).status).toBe(400);
    // batas di atas 5000 dipotong ke 5000, bukan galat
    const besar = await panggilJson('GET', `${U}?batas=99999`, u.cookie);
    expect(besar.status).toBe(200);
    expect(besar.json.batas).toBe(5000);
  });

  test('ringkasan: jumlah, persen waktu mode, distribusi fase', async () => {
    simpanKeputusan([
      baris(sekarang - 3000, { lamaHijauS: 30 }),
      baris(sekarang - 2000, { mode: 'timer', lamaHijauS: 10, faseDipilih: 'S' }),
      baris(sekarang - 1000, { lamaHijauS: 20 }),
    ]);
    const u = await siap.pengguna('user');
    const r = await panggilJson('GET', `${U}/ringkasan`, u.cookie);
    expect(r.status).toBe(200);
    expect(r.json.jumlah).toBe(3);
    expect(r.json.persenMode.maxPressure).toBeCloseTo(83.3, 1);
    expect(r.json.persenMode.timer).toBeCloseTo(16.7, 1);
    expect(r.json.distribusiFase.T.jumlah).toBe(2);
    expect(r.json.distribusiFase.S.jumlah).toBe(1);
    const kosong = await panggilJson('GET', `${U}/ringkasan?dari=1&sampai=2`, u.cookie);
    expect(kosong.json.jumlah).toBe(0);
    expect(kosong.json.persenMode.timer).toBeNull();
  });

  test('retensi: baris > 30 hari dihapus, yang baru tetap', () => {
    simpanKeputusan([baris(sekarang - 31 * 24 * 3600_000), baris(sekarang - 1000)]);
    expect(bersihkanKeputusan(sekarang)).toBe(1);
    expect(
      db.select().from(bayanganKeputusan).where(eq(bayanganKeputusan.simpangId, SP)).all(),
    ).toHaveLength(1);
  });
});
