/**
 * Gambar acuan dari snapshot CCTV (POST/GET /api/app/cctv/:id/acuan) terhadap HLS UJI LOKAL. TIDAK menyentuh
 * CCTV nyata. Folder tulis dialihkan ke folder sementara lewat FRAME_DIR (storage/frame pengguna tidak tersentuh).
 * Bagian yang butuh ffmpeg dilewati bila ffmpeg tidak ada (FFMPEG_PATH atau PATH).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { MAKS_BYTE_ACUAN, periksaJpegAcuan, simpanAcuan, statusAcuan } from '../server/cctv/acuan';
import { buatLayananCctv, gantiLayananCctv } from '../server/cctv/layanan';
import { db } from '../server/db';
import { auditLog } from '../server/db/schema';
import { logger } from '../server/logger';
import * as rolesMod from '../server/roles';
import { buatHlsUji, sajikanStatis } from '../tools/hls-uji';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const ada = Boolean(ffmpeg);
if (!ada) console.log('[cctv-acuan] bagian HLS dilewati: ffmpeg (FFMPEG_PATH/PATH) tidak ada');
const uji = ada ? test : test.skip;

const PENANDA_JALUR = 'live-ACU7c41d2';
const PENANDA_KUNCI = 'KUNCIacu42ff10';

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
let frameDir = '';
let server: ReturnType<typeof sajikanStatis>;
let port = '';
const envAsli: Record<string, string | undefined> = {};
const KUNCI_ENV = ['CCTV_CSV', 'CCTV_PILIHAN', 'CCTV_PRIVASI', 'FFMPEG_PATH', 'FRAME_DIR'];

/** JPEG sintetis minimal (SOI + SOF0 + isi + EOI) dengan dimensi dan panjang total yang ditentukan. */
function jpegPalsu(lebar: number, tinggi: number, total = 400): Uint8Array {
  const b = new Uint8Array(total);
  b.set([
    0xff,
    0xd8,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    tinggi >> 8,
    tinggi & 255,
    lebar >> 8,
    lebar & 255,
  ]);
  b.set([0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01], 11);
  b[total - 2] = 0xff;
  b[total - 1] = 0xd9;
  return b;
}

/** Pemijah palsu yang mengeluarkan `data` lalu selesai (kode 0). */
const pemijahBerisi = (data: Uint8Array) => () => ({
  stdout: new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(data);
      c.close();
    },
  }),
  stderr: null,
  exited: Promise.resolve(0),
  kill: () => undefined,
});

async function jalankan(args: string[]): Promise<void> {
  const p = Bun.spawn([ffmpeg, '-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  if ((await p.exited) !== 0)
    throw new Error(`ffmpeg gagal: ${await new Response(p.stderr).text()}`);
}

beforeAll(async () => {
  for (const k of KUNCI_ENV) envAsli[k] = process.env[k];
  dir = mkdtempSync(join(tmpdir(), 'cctv-acuan-'));
  frameDir = join(dir, 'frame');
  process.env.FRAME_DIR = frameDir;
  const hls = join(dir, 'hls');
  mkdirSync(hls, { recursive: true });
  if (ada) {
    const sumber = join(dir, 'putih.mp4');
    await jalankan([
      '-f',
      'lavfi',
      '-i',
      'color=c=white:s=320x240:r=10:d=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      sumber,
    ]);
    await buatHlsUji({ ffmpeg, masukan: sumber, keluarDir: join(hls, PENANDA_JALUR) });
    process.env.FFMPEG_PATH = ffmpeg;
  }
  server = sajikanStatis(hls, 0);
  port = String(server.port);
  const url = `http://127.0.0.1:${server.port}/${PENANDA_JALUR}/index.m3u8?token=${PENANDA_KUNCI}`;
  const kamera = ['acu-hidup', 'acu-lain'];
  writeFileSync(
    join(dir, 'urlcctv.csv'),
    `kelompok,lokasi,no,id,nama,format,keterangan,url\n${kamera
      .map((id, i) => `ATCS,Kota Uji,${i + 1},${id},Simpang ${id},HLS,,${url}`)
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
}, 120_000);

afterAll(async () => {
  gantiLayananCctv(null);
  for (const k of KUNCI_ENV) {
    if (envAsli[k] === undefined) delete process.env[k];
    else process.env[k] = envAsli[k];
  }
  roleSpy.mockRestore();
  for (const s of spies) s.mockRestore();
  server?.stop(true);
  if (dir) rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

const panggil = (method: string, jalur: string, cookie?: string) =>
  api.handle(
    new Request(`http://localhost/api/app${jalur}`, { method, headers: cookie ? { cookie } : {} }),
  );

async function jsonDari(r: Response): Promise<Record<string, any>> {
  const teks = await r.text();
  semuaRespons.push(teks);
  return JSON.parse(teks) as Record<string, any>;
}

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

describe('otorisasi dan id', () => {
  test('anonim 401; user/admin 403 (POST dan GET); id tak dikenal atau berbahaya 404', async () => {
    for (const m of ['POST', 'GET'])
      expect((await panggil(m, '/cctv/acu-hidup/acuan')).status).toBe(401);
    const u = await pengguna('user');
    const a = await pengguna('admin');
    for (const p of [u, a])
      for (const m of ['POST', 'GET']) {
        const r = await panggil(m, '/cctv/acu-hidup/acuan', p.cookie);
        expect(r.status).toBe(403);
        expect((await jsonDari(r)).code).toBe('FORBIDDEN');
      }
    const s = await pengguna('super');
    for (const id of [
      'tidak-ada',
      '..%2F..%2Fetc',
      '%2e%2e%2f%2e%2e%2fx',
      'acu-hidup%2F..%2Facu-lain',
    ]) {
      for (const m of ['POST', 'GET']) {
        const r = await panggil(m, `/cctv/${id}/acuan`, s.cookie);
        expect(r.status).toBe(404);
        const b = await jsonDari(r);
        expect(b).toMatchObject({ code: 'KAMERA_TIDAK_ADA', status: 404 });
        expect(typeof b.requestId).toBe('string');
      }
    }
    expect(existsSync(frameDir) ? readdirSync(frameDir) : []).toEqual([]);
  });
});

describe('simpan acuan (HLS uji)', () => {
  uji(
    'GET sebelum ada = ada:false; snapshot lalu POST memakai cache (<60 dtk): sha sama; berkas atomik; frame dilayani; audit tanpa URL',
    async () => {
      const s = await pengguna('super');
      const kosong = await jsonDari(await panggil('GET', '/cctv/acu-hidup/acuan', s.cookie));
      expect(kosong).toMatchObject({ ada: false, lebar: null, tinggi: null });

      const snap = await panggil('GET', '/cctv/acu-hidup/snapshot', s.cookie);
      expect(snap.status).toBe(200);
      const bSnap = new Uint8Array(await snap.arrayBuffer());
      const diambilHeader = snap.headers.get('x-snapshot-diambil');
      await new Promise((r) => setTimeout(r, 5200)); // lewat jeda minimum 5 dtk: cache 60 dtk tetap dipakai

      const r = await panggil('POST', '/cctv/acu-hidup/acuan', s.cookie);
      expect(r.status).toBe(200);
      const b = await jsonDari(r);
      expect(Object.keys(b).sort()).toEqual(['diambil', 'lebar', 'sha256', 'tinggi']);
      expect(b).toMatchObject({
        lebar: 320,
        tinggi: 240,
        sha256: sha(bSnap),
        diambil: diambilHeader,
      });

      // berkas di disk: byte sama, metadata cocok, tanpa sisa berkas sementara
      const folder = join(frameDir, 'acu-hidup');
      const disk = new Uint8Array(readFileSync(join(folder, 'acuan.jpg')));
      expect(sha(disk)).toBe(b.sha256);
      expect(readdirSync(folder).sort()).toEqual(['acuan.jpg', 'acuan.json']);
      const meta = JSON.parse(readFileSync(join(folder, 'acuan.json'), 'utf8'));
      expect(meta).toMatchObject({
        lebar: 320,
        tinggi: 240,
        sha256: b.sha256,
        penulis: { id: s.id },
      });

      // GET metadata tanpa gambar
      const st = await jsonDari(await panggil('GET', '/cctv/acu-hidup/acuan', s.cookie));
      expect(st).toMatchObject({ ada: true, lebar: 320, tinggi: 240, sha256: b.sha256 });

      // gambar dilayani rute frame yang ada (id kamera CCTV)
      const fr = await panggil('GET', '/kamera/acu-hidup/frame', s.cookie);
      expect(fr.status).toBe(200);
      expect(fr.headers.get('content-type')).toBe('image/jpeg');
      expect(sha(new Uint8Array(await fr.arrayBuffer()))).toBe(b.sha256);

      // audit
      let baris: any[] = [];
      for (let i = 0; i < 20 && !baris.some((l) => l.action === 'cctv.acuan'); i++) {
        baris = await db.select().from(auditLog).where(eq(auditLog.targetId, 'acu-hidup'));
        if (!baris.some((l) => l.action === 'cctv.acuan'))
          await new Promise((x) => setTimeout(x, 50));
      }
      const a = baris.filter((l) => l.action === 'cctv.acuan');
      expect(a).toHaveLength(1);
      expect(a[0].meta).toMatchObject({
        kameraId: 'acu-hidup',
        lebar: 320,
        tinggi: 240,
        sha256: b.sha256,
      });
      const teksAudit = JSON.stringify(a).toLowerCase();
      for (const p of [port, PENANDA_JALUR, PENANDA_KUNCI, 'http://', 'm3u8'])
        expect(teksAudit.includes(p.toLowerCase())).toBe(false);
    },
    60_000,
  );

  uji(
    'tanpa cache segar: POST mengambil snapshot segar; menimpa acuan lama secara atomik',
    async () => {
      const s = await pengguna('super');
      gantiLayananCctv(null); // cache memori kosong
      const r = await panggil('POST', '/cctv/acu-lain/acuan', s.cookie);
      expect(r.status).toBe(200);
      const b = await jsonDari(r);
      expect(b).toMatchObject({ lebar: 320, tinggi: 240 });
      const folder = join(frameDir, 'acu-lain');
      expect(readdirSync(folder).sort()).toEqual(['acuan.jpg', 'acuan.json']);
      const lama = statusAcuan('acu-lain');
      await new Promise((x) => setTimeout(x, 5200));
      gantiLayananCctv(null);
      const r2 = await panggil('POST', '/cctv/acu-lain/acuan', s.cookie);
      expect(r2.status).toBe(200);
      expect(readdirSync(folder).sort()).toEqual(['acuan.jpg', 'acuan.json']);
      expect(statusAcuan('acu-lain').ada).toBe(true);
      expect(lama.ada).toBe(true);
    },
    60_000,
  );
});

describe('penolakan', () => {
  test('JPEG terlalu besar (>2 MB tetapi lolos batas snapshot) ditolak 422 dan acuan lama tidak berubah', async () => {
    const sebelum = statusAcuan('acu-hidup');
    gantiLayananCctv(
      buatLayananCctv({
        snapshot: { pemijah: pemijahBerisi(jpegPalsu(320, 240, MAKS_BYTE_ACUAN + 1000)) },
      }),
    );
    try {
      const s = await pengguna('super');
      const r = await panggil('POST', '/cctv/acu-hidup/acuan', s.cookie);
      expect(r.status).toBe(422);
      const b = await jsonDari(r);
      expect(b).toMatchObject({ code: 'ACUAN_TERLALU_BESAR', status: 422 });
      expect(typeof b.requestId).toBe('string');
      expect(statusAcuan('acu-hidup')).toEqual(sebelum);
    } finally {
      gantiLayananCctv(null);
    }
  });

  test('bukan JPEG dari kamera ditolak (502 SNAPSHOT_GAGAL); acuan lama tidak berubah', async () => {
    const sebelum = statusAcuan('acu-hidup');
    gantiLayananCctv(
      buatLayananCctv({
        snapshot: { pemijah: pemijahBerisi(new TextEncoder().encode('x'.repeat(500))) },
      }),
    );
    try {
      const s = await pengguna('super');
      const r = await panggil('POST', '/cctv/acu-lain/acuan', s.cookie);
      expect([422, 502]).toContain(r.status);
      expect(['SNAPSHOT_GAGAL', 'ACUAN_TIDAK_VALID']).toContain((await jsonDari(r)).code);
      expect(statusAcuan('acu-hidup')).toEqual(sebelum);
    } finally {
      gantiLayananCctv(null);
    }
  });

  test('periksaJpegAcuan: bukan JPEG, terpotong, dimensi di luar batas ditolak; JPEG wajar lolos', () => {
    const kode = (f: () => unknown) => {
      try {
        f();
        return 'lolos';
      } catch (e) {
        return (e as { code: string }).code;
      }
    };
    expect(kode(() => periksaJpegAcuan(new Uint8Array(500)))).toBe('ACUAN_TIDAK_VALID');
    expect(kode(() => periksaJpegAcuan(jpegPalsu(320, 240).slice(0, 300)))).toBe(
      'ACUAN_TIDAK_VALID',
    );
    expect(kode(() => periksaJpegAcuan(jpegPalsu(10, 10)))).toBe('ACUAN_DIMENSI_TIDAK_VALID');
    expect(kode(() => periksaJpegAcuan(jpegPalsu(5000, 240)))).toBe('ACUAN_DIMENSI_TIDAK_VALID');
    expect(kode(() => periksaJpegAcuan(jpegPalsu(1280, 720)))).toBe('lolos');
  });

  test('simpanAcuan: id berbahaya atau tak valid ditolak (path traversal) dan tidak menulis apa pun', () => {
    const sebelum = existsSync(frameDir) ? readdirSync(frameDir).sort() : [];
    for (const id of ['../x', '..\\x', 'a/b', 'Besar', '', 'x'.repeat(65), '%2e%2e']) {
      expect(() =>
        simpanAcuan({
          kameraId: id,
          jpeg: jpegPalsu(320, 240),
          diambilMs: Date.now(),
          penulis: { id: 'u', nama: 'U' },
        }),
      ).toThrow();
    }
    expect(existsSync(frameDir) ? readdirSync(frameDir).sort() : []).toEqual(sebelum);
    expect(existsSync(join(dir, 'x'))).toBe(false);
  });
});

describe('kamera sibuk', () => {
  test('POST acuan selagi kamera lain sedang diambil = 409 KAMERA_SIBUK', async () => {
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => {
      lepas = r;
    });
    const layanan = buatLayananCctv({
      snapshot: {
        pemijah: () => ({
          stdout: new ReadableStream<Uint8Array>({
            async start(c) {
              await tahan;
              c.close();
            },
          }),
          stderr: null,
          exited: tahan.then(() => 1),
          kill: () => lepas(),
        }),
      },
    });
    gantiLayananCctv(layanan);
    try {
      const s = await pengguna('super');
      const pertama = panggil('GET', '/cctv/acu-hidup/snapshot', s.cookie);
      for (let i = 0; i < 100 && layanan.snapshot.kameraAktif === null; i++)
        await new Promise((x) => setTimeout(x, 10));
      const kedua = await panggil('POST', '/cctv/acu-lain/acuan', s.cookie);
      expect(kedua.status).toBe(409);
      const b = await jsonDari(kedua);
      expect(b).toMatchObject({ code: 'KAMERA_SIBUK', status: 409 });
      expect(typeof b.requestId).toBe('string');
      lepas();
      await (await pertama).text();
    } finally {
      gantiLayananCctv(null);
    }
  });
});

describe('tanpa kebocoran alamat', () => {
  test('penanda unik (host:port, jalur, kunci) tidak muncul di respons maupun log', () => {
    expect(semuaRespons.length).toBeGreaterThan(3);
    const gabung = `${semuaRespons.join('\n')}\n${semuaLog.join('\n')}`.toLowerCase();
    for (const p of [`127.0.0.1:${port}`, PENANDA_JALUR, PENANDA_KUNCI, 'urlcctv'])
      expect({ p, ada: gabung.includes(p.toLowerCase()) }).toEqual({ p, ada: false });
  });
});
