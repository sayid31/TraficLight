/**
 * Endpoint gambar latar (`POST/GET /api/app/cctv/:id/latar`, `POST .../latar/batal`): otorisasi per peran
 * (anonim 401, user/admin 403, super-admin boleh), id divalidasi terhadap daftar (404), 409 bila kamera lain
 * memegang kunci satu-kamera, dan alamat kamera tidak pernah muncul di respons. Pembuat latar PALSU (tanpa CCTV,
 * tanpa ffmpeg); berkas ke folder sementara (FRAME_DIR).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../../server/api';
import { PembuatLatar } from '../../server/cctv/latar';
import { gantiPembuatLatar } from '../../server/cctv/latar-bawaan';
import { gantiLayananCctv } from '../../server/cctv/layanan';
import { setKameraLiveAktif } from '../../server/deteksi/kunci-kamera';
import type { FrameMentah, SumberVideo } from '../../server/deteksi/sumber';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const KUNCI = 'KUNCIlatar5c1e77';
const URL_PALSU = `http://127.0.0.1:9/live-${KUNCI}/index.m3u8?token=${KUNCI}`;
const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
const semuaLog: string[] = [];
const spies = (['info', 'warn', 'error', 'debug'] as const).map((n) =>
  spyOn(logger, n).mockImplementation(((...a: unknown[]) => {
    semuaLog.push(JSON.stringify(a));
  }) as never),
);
const semuaRespons: string[] = [];
let dir = '';
const KUNCI_ENV = ['CCTV_CSV', 'CCTV_PILIHAN', 'CCTV_PRIVASI', 'FRAME_DIR'];
const envAsli: Record<string, string | undefined> = {};
let kunci: string | null = null;

/** Sumber palsu: frame abu-abu tanpa akhir. */
function sumberPalsu(): SumberVideo {
  let tutup = false;
  return {
    info: {
      label: 'palsu',
      status: 'berjalan',
      lebar: 8,
      tinggi: 4,
      fps: 10,
      dibuang: 0,
      sambungUlang: 0,
      tertinggalMs: 0,
      galatTerakhir: null,
    },
    buka: async () => {},
    async *bingkai() {
      for (let i = 0; !tutup; i++) {
        const f: FrameMentah = {
          pts: i,
          lebar: 8,
          tinggi: 4,
          data: new Uint8Array(96).fill(77),
          seq: i,
          diterimaMs: Date.now(),
        };
        yield f;
        await new Promise((r) => setTimeout(r, 2));
      }
    },
    tutup: async () => {
      tutup = true;
    },
  };
}

beforeAll(() => {
  for (const k of KUNCI_ENV) envAsli[k] = process.env[k];
  dir = mkdtempSync(join(tmpdir(), 'cctv-latar-api-'));
  process.env.FRAME_DIR = join(dir, 'frame');
  const kamera = ['lat-hidup', 'lat-lain'];
  writeFileSync(
    join(dir, 'urlcctv.csv'),
    `kelompok,lokasi,no,id,nama,format,keterangan,url\n${kamera
      .map((id, i) => `ATCS,Kota Uji,${i + 1},${id},Simpang ${id},HLS,,${URL_PALSU}`)
      .join('\n')}\n`,
  );
  writeFileSync(
    join(dir, 'cctv-pilihan.json'),
    JSON.stringify({
      kamera: kamera.map((id) => ({ id, lokasi: 'Kota Uji', nama: `Simpang ${id}` })),
    }),
  );
  writeFileSync(join(dir, 'privasi-cctv.json'), '{}');
  process.env.CCTV_CSV = join(dir, 'urlcctv.csv');
  process.env.CCTV_PILIHAN = join(dir, 'cctv-pilihan.json');
  process.env.CCTV_PRIVASI = join(dir, 'privasi-cctv.json');
  gantiLayananCctv(null);
  gantiPembuatLatar(
    new PembuatLatar(
      {
        adaKamera: (id) => kamera.includes(id),
        sesiLive: () => null,
        dengarFrame: () => null,
        kunciAktif: () => kunci,
        setKunci: (id) => {
          kunci = id;
        },
        snapshotAktif: () => null,
        bukaSumber: () => ({ sumber: sumberPalsu(), rahasia: [KUNCI] }),
        privasi: () => null,
      },
      { frame: 3, durasiMs: 20, jedaCekMs: 1 },
    ),
  );
});

afterAll(async () => {
  gantiLayananCctv(null);
  gantiPembuatLatar(null);
  setKameraLiveAktif(null);
  for (const k of KUNCI_ENV) {
    if (envAsli[k] === undefined) delete process.env[k];
    else process.env[k] = envAsli[k];
  }
  roleSpy.mockRestore();
  for (const s of spies) s.mockRestore();
  if (dir) rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

const panggil = async (method: string, jalur: string, cookie?: string) => {
  const r = await api.handle(
    new Request(`http://localhost/api/app${jalur}`, { method, headers: cookie ? { cookie } : {} }),
  );
  const teks = await r.text();
  semuaRespons.push(teks);
  // biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
  type Isi = Record<string, any>;
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi };
};

describe('API gambar latar', () => {
  test('otorisasi per peran: anonim 401, user 403, admin 403', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    for (const [m, j] of [
      ['GET', '/cctv/lat-hidup/latar'],
      ['POST', '/cctv/lat-hidup/latar'],
      ['POST', '/cctv/lat-hidup/latar/batal'],
    ] as const) {
      expect((await panggil(m, j)).status).toBe(401);
      expect((await panggil(m, j, user.cookie)).status).toBe(403);
      expect((await panggil(m, j, admin.cookie)).status).toBe(403);
    }
  });

  test('super-admin: GET status kosong, POST 202 lalu selesai, GET status ada + tidak basi', async () => {
    const sa = await pengguna('super');
    const awal = await panggil('GET', '/cctv/lat-hidup/latar', sa.cookie);
    expect(awal.status).toBe(200);
    expect(awal.isi.latar.ada).toBe(false);
    expect(awal.isi.pengaturan).toMatchObject({
      frame: expect.any(Number),
      durasiDetik: expect.any(Number),
    });
    const mulai = await panggil('POST', '/cctv/lat-hidup/latar', sa.cookie);
    expect(mulai.status).toBe(202);
    expect(mulai.isi.proses).toMatchObject({ kameraId: 'lat-hidup', total: 3 });
    const t0 = Date.now();
    let s = await panggil('GET', '/cctv/lat-hidup/latar', sa.cookie);
    while (s.isi.proses?.keadaan !== 'selesai' && Date.now() - t0 < 5000) {
      await new Promise((r) => setTimeout(r, 20));
      s = await panggil('GET', '/cctv/lat-hidup/latar', sa.cookie);
    }
    expect(s.isi.proses.keadaan).toBe('selesai');
    expect(s.isi.latar).toMatchObject({
      ada: true,
      lebar: 8,
      tinggi: 4,
      jumlahFrame: 3,
      basi: false,
    });
    expect(kunci).toBeNull();
  });

  test('409 bila kamera lain memegang kunci satu-kamera; 404 kamera tidak di daftar; batal tanpa proses = false', async () => {
    const sa = await pengguna('super');
    kunci = 'lat-lain';
    const r = await panggil('POST', '/cctv/lat-hidup/latar', sa.cookie);
    expect(r.status).toBe(409);
    expect(r.isi.code).toBe('KAMERA_SIBUK');
    kunci = null;
    expect((await panggil('POST', '/cctv/tidak-ada/latar', sa.cookie)).status).toBe(404);
    expect((await panggil('GET', '/cctv/tidak-ada/latar', sa.cookie)).status).toBe(404);
    const b = await panggil('POST', '/cctv/lat-hidup/latar/batal', sa.cookie);
    expect(b).toMatchObject({ status: 200, isi: { dibatalkan: false } });
  });

  test('GET /latar/gambar: super-admin 200 PNG privat; user/admin 403; anonim 401; id tak dikenal/belum ada 404', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const sa = await pengguna('super');
    const ambil = (jalur: string, cookie?: string) =>
      api.handle(
        new Request(`http://localhost/api/app${jalur}`, { headers: cookie ? { cookie } : {} }),
      );
    // Dibuat oleh tes sebelumnya (lat-hidup selesai); lat-lain belum punya gambar latar.
    const ok = await ambil('/cctv/lat-hidup/latar/gambar', sa.cookie);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    const b = new Uint8Array(await ok.arrayBuffer());
    expect([...b.slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect((await ambil('/cctv/lat-hidup/latar/gambar')).status).toBe(401);
    expect((await ambil('/cctv/lat-hidup/latar/gambar', user.cookie)).status).toBe(403);
    expect((await ambil('/cctv/lat-hidup/latar/gambar', admin.cookie)).status).toBe(403);
    expect((await ambil('/cctv/tidak-ada/latar/gambar', sa.cookie)).status).toBe(404);
    const belum = await ambil('/cctv/lat-lain/latar/gambar', sa.cookie);
    expect(belum.status).toBe(404);
    const teks = await belum.text();
    semuaRespons.push(teks);
    expect(JSON.parse(teks).code).toBe('LATAR_TIDAK_ADA');
    const traversal = await ambil('/cctv/..%2F..%2Fx/latar/gambar', sa.cookie);
    expect([400, 404]).toContain(traversal.status);
  });

  test('alamat/kunci kamera tidak pernah muncul di respons atau log', () => {
    const semua = semuaRespons.join('\n') + semuaLog.join('\n');
    expect(semua).not.toContain(KUNCI);
    expect(semua).not.toContain('m3u8');
  });
});
