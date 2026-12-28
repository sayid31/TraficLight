/**
 * Server log (/api/app/log-server...): akses super-admin saja, filter, limit, unduh NDJSON, dan tidak ada
 * kebocoran alamat CCTV (URL palsu) di respons mana pun, termasuk entri mentah yang melewati hook logger.
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { api } from '../../server/api';
import {
  daftarkanRahasia,
  kosongkanRegistriRahasia,
  turunanRahasia,
} from '../../server/cctv/penyamaran';
import { logBuffer } from '../../server/mcp/log-buffer';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const URL_PALSU = 'https://cam-rahasia.example.test/live/AbCdEf123456/index.m3u8?token=TOK123456';
const PENANDA = `uji-log-${crypto.randomUUID().slice(0, 8)}`;

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

afterAll(async () => {
  roleSpy.mockRestore();
  kosongkanRegistriRahasia();
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

const panggil = (jalur: string, cookie?: string) =>
  api.handle(
    new Request(`http://localhost/api/app/log-server${jalur}`, {
      headers: cookie ? { cookie } : {},
    }),
  );

const dorong = (level: number, msg: string, ekstra: Record<string, unknown> = {}) =>
  logBuffer.push({ level, time: Date.now(), msg, ...ekstra });

describe('akses', () => {
  test('anonim 401; user dan admin 403; super-admin 200 di semua endpoint', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const sa = await pengguna('super');
    for (const jalur of ['', '/ringkas', '/unduh']) {
      expect((await panggil(jalur)).status).toBe(401);
      expect((await panggil(jalur, user.cookie)).status).toBe(403);
      expect((await panggil(jalur, admin.cookie)).status).toBe(403);
      expect((await panggil(jalur, sa.cookie)).status).toBe(200);
    }
  });
});

describe('filter dan limit', () => {
  test('level minimum, modul, kamera, q, sebelum, dan limit dipotong', async () => {
    const sa = await pengguna('super');
    dorong(30, `${PENANDA} info-a`, { modul: 'db' });
    dorong(40, `${PENANDA} warn-b`, { modul: 'live', kameraId: 'cam-uji-1' });
    dorong(50, `${PENANDA} error-c`, {
      modul: 'live',
      kameraId: 'cam-uji-2',
      jenis: 'http-403',
      kodeHttp: 403,
    });

    const ambil = async (kueri: string) =>
      (await (await panggil(`?q=${PENANDA}${kueri}`, sa.cookie)).json()) as {
        baris: {
          seq: number;
          pesan: string;
          level: string;
          modul: string;
          jenis?: string;
          kodeHttp?: number;
        }[];
        total: number;
        sebelumBerikutnya: number | null;
      };

    const semua = await ambil('');
    expect(semua.baris.map((b) => b.pesan.split(' ')[1])).toEqual(['error-c', 'warn-b', 'info-a']);

    const warn = await ambil('&level=warn');
    expect(warn.baris.map((b) => b.level)).toEqual(['error', 'warn']);

    const modul = await ambil('&modul=db');
    expect(modul.baris).toHaveLength(1);

    const kamera = await ambil('&kamera=cam-uji-2');
    expect(kamera.baris).toHaveLength(1);
    expect(kamera.baris[0]?.jenis).toBe('http-403');
    expect(kamera.baris[0]?.kodeHttp).toBe(403);

    const seqBaru = semua.baris[0]?.seq ?? 0;
    const sebelum = await ambil(`&sebelum=${seqBaru}`);
    expect(sebelum.baris).toHaveLength(2);

    const satu = await ambil('&limit=1');
    expect(satu.baris).toHaveLength(1);
    expect(satu.total).toBe(3);
    expect(satu.sebelumBerikutnya).toBe(satu.baris[0]?.seq ?? -1);

    const salah = await panggil('?level=nyaring', sa.cookie);
    expect(salah.status).toBe(400);
    expect((await panggil('?sejak=bukan-tanggal', sa.cookie)).status).toBe(400);
    expect((await panggil('?level=constructor', sa.cookie)).status).toBe(400);
    expect((await panggil('?level=toString', sa.cookie)).status).toBe(400);
    expect((await panggil(`?q=${PENANDA}&q=lain`, sa.cookie)).status).toBe(200);
  });

  test('limit dibatasi maksimum 500 dan bawaan 200', async () => {
    const sa = await pengguna('super');
    const tanda = `${PENANDA}-banyak`;
    for (let i = 0; i < 600; i++) dorong(30, `${tanda} ${i}`, { modul: 'db' });
    const besar = (await (await panggil(`?q=${tanda}&limit=9999`, sa.cookie)).json()) as {
      baris: unknown[];
      total: number;
    };
    expect(besar.baris).toHaveLength(500);
    expect(besar.total).toBe(600);
    const bawaan = (await (await panggil(`?q=${tanda}`, sa.cookie)).json()) as { baris: unknown[] };
    expect(bawaan.baris).toHaveLength(200);
  });

  test('ringkas: jumlah per level dan modul, galat 1 jam, isi dan kapasitas buffer', async () => {
    const sa = await pengguna('super');
    dorong(50, `${PENANDA} galat-ringkas`, { modul: 'cctv' });
    const r = (await (await panggil('/ringkas', sa.cookie)).json()) as {
      perLevel: Record<string, number>;
      perModul: Record<string, number>;
      satuJam: { galat: number };
      buffer: { isi: number; kapasitas: number };
    };
    expect(r.perLevel.error).toBeGreaterThanOrEqual(1);
    expect(r.perModul.cctv).toBeGreaterThanOrEqual(1);
    expect(r.satuJam.galat).toBeGreaterThanOrEqual(1);
    expect(r.buffer.kapasitas).toBe(2000);
    expect(r.buffer.isi).toBeGreaterThan(0);
  });
});

describe('unduh', () => {
  test('NDJSON dengan Content-Disposition, satu objek per baris, maks 2000', async () => {
    const sa = await pengguna('super');
    const tanda = `${PENANDA}-unduh`;
    dorong(40, `${tanda} satu`);
    dorong(40, `${tanda} dua`);
    const res = await panggil(`/unduh?q=${tanda}`, sa.cookie);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(
      /^attachment; filename="server-log-.*\.ndjson"$/,
    );
    expect(res.headers.get('content-type')).toContain('ndjson');
    const baris = (await res.text()).trim().split('\n');
    expect(baris).toHaveLength(2);
    expect(JSON.parse(baris[0] ?? '{}').pesan).toBe(`${tanda} satu`);

    for (let i = 0; i < 2100; i++) dorong(30, `${tanda}-penuh`);
    const besar = await (await panggil(`/unduh?q=${tanda}-penuh&limit=99999`, sa.cookie)).text();
    expect(besar.trim().split('\n').length).toBeLessThanOrEqual(2000);
  });
});

describe('kebocoran alamat', () => {
  test('tak satu pun turunan alamat muncul di /, /ringkas, /unduh', async () => {
    const sa = await pengguna('super');
    daftarkanRahasia(URL_PALSU);
    // Entri mentah (melewati hook logger) membuktikan penyamaran ganda di API.
    dorong(50, `live: sumber gagal ${URL_PALSU}`, {
      modul: 'live',
      kameraId: 'cam-bocor',
      alamat: URL_PALSU,
      inang: 'cam-rahasia.example.test',
      jenis: 'dns',
    });
    const jawaban = [
      await (await panggil('?limit=500', sa.cookie)).text(),
      await (await panggil('/ringkas', sa.cookie)).text(),
      await (await panggil('/unduh', sa.cookie)).text(),
    ];
    expect(jawaban[0]).toContain('cam-bocor');
    for (const teks of jawaban) {
      const kecil = teks.toLowerCase();
      for (const rahasia of turunanRahasia(URL_PALSU)) {
        expect(kecil.includes(rahasia.toLowerCase())).toBe(false);
      }
    }
  });
});
