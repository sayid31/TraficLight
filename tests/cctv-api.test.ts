/**
 * Endpoint CCTV (/api/app/cctv...) terhadap HLS UJI LOKAL (127.0.0.1, port acak) dan CSV sintetis.
 * TIDAK menyentuh CCTV nyata. Bagian yang butuh ffmpeg dilewati otomatis bila ffmpeg tidak ada
 * (FFMPEG_PATH atau PATH). Penanda unik pada alamat uji tidak boleh muncul di respons maupun log mana pun.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { buatLayananCctv, gantiLayananCctv } from '../server/cctv/layanan';
import { dimensiJpeg, jpegUtuh } from '../server/cctv/snapshot';
import { db } from '../server/db';
import { auditLog } from '../server/db/schema';
import { logger } from '../server/logger';
import * as rolesMod from '../server/roles';
import { buatHlsUji, sajikanStatis } from '../tools/hls-uji';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const ada = Boolean(ffmpeg);
if (!ada) console.log('[cctv-api] bagian snapshot dilewati: ffmpeg (FFMPEG_PATH/PATH) tidak ada');
const uji = ada ? test : test.skip;

const PENANDA_JALUR = 'live-RHS9f3a1c';
const PENANDA_KUNCI = 'KUNCI55aa77bb99';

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
let server: ReturnType<typeof sajikanStatis>;
let penandaPort = '';
const envAsli: Record<string, string | undefined> = {};
const KUNCI_ENV = ['CCTV_CSV', 'CCTV_PILIHAN', 'CCTV_PRIVASI', 'FFMPEG_PATH'];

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
  dir = mkdtempSync(join(tmpdir(), 'cctv-api-'));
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
  penandaPort = String(server.port);
  const basis = `http://127.0.0.1:${server.port}/${PENANDA_JALUR}`;
  const urlBaik = `${basis}/index.m3u8?token=${PENANDA_KUNCI}`;
  const baris = [
    ['cam-hidup', 'Kota Uji', 'Simpang Hidup', urlBaik],
    ['cam-privasi', 'Kota Uji', 'Simpang Privasi', urlBaik],
    ['cam-mati', 'Kota Uji', 'Simpang Mati', `${basis}/tidak-ada.m3u8?token=${PENANDA_KUNCI}`],
    [
      'cam-tutup',
      'Kota Uji',
      'Simpang Tutup',
      `http://127.0.0.1:1/${PENANDA_JALUR}/x.m3u8?token=${PENANDA_KUNCI}`,
    ],
  ];
  writeFileSync(
    join(dir, 'urlcctv.csv'),
    `kelompok,lokasi,no,id,nama,format,keterangan,url\n${baris
      .map(([id, lokasi, nama, url], i) => `ATCS,${lokasi},${i + 1},${id},${nama},HLS,,${url}`)
      .join('\n')}\n`,
  );
  writeFileSync(
    join(dir, 'cctv-pilihan.json'),
    JSON.stringify({
      kamera: [
        ...baris.map(([id, lokasi, nama]) => ({ id, lokasi, nama })),
        { id: 'cam-tanpa-csv', lokasi: 'Kota Uji', nama: 'Tanpa CSV' },
      ],
    }),
  );
  writeFileSync(
    join(dir, 'privasi-cctv.json'),
    JSON.stringify({
      'cam-privasi': {
        kotak: [{ x: 0.25, y: 0.25, lebar: 0.5, tinggi: 0.5 }],
        lingkaran: [{ x: 0.9, y: 0.9, r: 0.05 }],
      },
    }),
  );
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
    new Request(`http://localhost/api/app/cctv${jalur}`, {
      method,
      headers: cookie ? { cookie } : {},
    }),
  );

async function jsonDari(r: Response): Promise<Record<string, any>> {
  const teks = await r.text();
  semuaRespons.push(teks);
  return JSON.parse(teks) as Record<string, any>;
}

async function bytesDari(r: Response): Promise<Uint8Array> {
  return new Uint8Array(await r.arrayBuffer());
}

/** Piksel abu-abu 320x240 dari JPEG (didekode ffmpeg lewat stdin). */
async function pikselAbu(jpeg: Uint8Array): Promise<Uint8Array> {
  const p = Bun.spawn(
    [
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-c:v',
      'mjpeg',
      '-i',
      'pipe:0',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      'pipe:1',
    ],
    { stdin: new Blob([jpeg as BlobPart]), stdout: 'pipe', stderr: 'ignore' },
  );
  return new Uint8Array(await new Response(p.stdout).arrayBuffer());
}

describe('otorisasi', () => {
  test('anonim 401 di semua endpoint; daftar 200 untuk user/admin/super; periksa dan snapshot 403 untuk user/admin', async () => {
    const jalur: Array<[string, string]> = [
      ['GET', ''],
      ['POST', '/cam-hidup/periksa'],
      ['GET', '/cam-hidup/snapshot'],
    ];
    for (const [m, j] of jalur) expect((await panggil(m, j)).status).toBe(401);
    const u = await pengguna('user');
    const a = await pengguna('admin');
    const s = await pengguna('super');
    for (const p of [u, a, s]) expect((await panggil('GET', '', p.cookie)).status).toBe(200);
    for (const p of [u, a])
      for (const [m, j] of jalur.slice(1)) {
        const r = await panggil(m, j, p.cookie);
        expect(r.status).toBe(403);
        expect((await jsonDari(r)).code).toBe('FORBIDDEN');
      }
  });

  test('respons daftar untuk user tidak memuat alamat atau kunci CCTV', async () => {
    const u = await pengguna('user');
    const r = await panggil('GET', '', u.cookie);
    expect(r.status).toBe(200);
    await jsonDari(r);
    const teks = semuaRespons[semuaRespons.length - 1].toLowerCase();
    for (const p of [`127.0.0.1:${penandaPort}`, PENANDA_JALUR, PENANDA_KUNCI, 'http://', 'm3u8'])
      expect({ p, ada: teks.includes(p.toLowerCase()) }).toEqual({ p, ada: false });
  });
});

describe('daftar, status, periksa ulang', () => {
  test('daftar hanya id/lokasi/nama/status/waktu; status mengikuti HLS uji (hidup, 404, tertutup, tanpa alamat)', async () => {
    const s = await pengguna('super');
    let isi: Record<string, any> = {};
    // pemeriksaan berjalan di latar; ulangi GET sampai semua kamera punya hasil
    for (let i = 0; i < 40; i++) {
      const r = await panggil('GET', '', s.cookie);
      expect(r.status).toBe(200);
      isi = await jsonDari(r);
      if (isi.kamera.every((k: any) => k.status !== 'belum' && !k.memeriksa)) break;
      await new Promise((r2) => setTimeout(r2, 100));
    }
    expect(isi.pilihanAda).toBe(true);
    expect(isi.csvAda).toBe(true);
    const per = Object.fromEntries(isi.kamera.map((k: any) => [k.id, k]));
    expect(Object.keys(per).sort()).toEqual([
      'cam-hidup',
      'cam-mati',
      'cam-privasi',
      'cam-tanpa-csv',
      'cam-tutup',
    ]);
    expect(Object.keys(per['cam-hidup']).sort()).toEqual([
      'alasan',
      'asal',
      'diperiksaPada',
      'id',
      'kodeHttp',
      'lokasi',
      'memeriksa',
      'nama',
      'periksaBerikutnya',
      'status',
    ]);
    if (ada) expect(per['cam-hidup'].status).toBe('hidup');
    expect(per['cam-mati']).toMatchObject({ status: 'mati', alasan: 'http-4xx', kodeHttp: 404 });
    expect(per['cam-tutup']).toMatchObject({ status: 'mati', alasan: 'jaringan' });
    expect(per['cam-tanpa-csv']).toMatchObject({ status: 'mati', alasan: 'tidak-ada-url' });
    // kamera mati punya jadwal periksa otomatis berikutnya (backoff 30 dtk)
    expect(Date.parse(per['cam-mati'].periksaBerikutnya)).toBeGreaterThan(
      Date.parse(per['cam-mati'].diperiksaPada),
    );
  });

  test('POST periksa: id dikenal 200; id tak dikenal atau berbahaya 404 dengan bentuk galat seragam', async () => {
    const s = await pengguna('super');
    const ok = await panggil('POST', '/cam-tutup/periksa', s.cookie);
    expect(ok.status).toBe(200);
    expect((await jsonDari(ok)).kamera.id).toBe('cam-tutup');
    for (const id of ['tidak-ada', '..%2F..%2Fetc', 'http%3A%2F%2Fx.test%2Fa.m3u8']) {
      const r = await panggil('POST', `/${id}/periksa`, s.cookie);
      expect(r.status).toBe(404);
      const b = await jsonDari(r);
      expect(b).toMatchObject({ code: 'KAMERA_TIDAK_ADA', status: 404 });
      expect(typeof b.error).toBe('string');
      expect(typeof b.requestId).toBe('string');
    }
  });
});

describe('snapshot', () => {
  uji(
    'JPEG valid dari HLS uji: header, ukuran, dimensi 320x240; no-store; cache 5 dtk; audit tercatat',
    async () => {
      const s = await pengguna('super');
      const r = await panggil('GET', '/cam-hidup/snapshot', s.cookie);
      expect(r.status).toBe(200);
      expect(r.headers.get('content-type')).toBe('image/jpeg');
      expect(r.headers.get('cache-control')).toBe('private, no-store');
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
      const b = await bytesDari(r);
      expect(jpegUtuh(b)).toBe(true);
      expect(b.length).toBeGreaterThan(300); // gambar putih polos 320x240 kecil (sekitar 700 byte)
      expect(dimensiJpeg(b)).toEqual({ lebar: 320, tinggi: 240 });
      expect(r.headers.get('x-snapshot-lebar')).toBe('320');
      // permintaan kedua < 5 dtk: gambar yang sama dari cache (ffmpeg tidak dibuka lagi)
      const r2 = await panggil('GET', '/cam-hidup/snapshot', s.cookie);
      expect(r2.status).toBe(200);
      expect(r2.headers.get('x-snapshot-diambil')).toBe(r.headers.get('x-snapshot-diambil'));
      expect((await bytesDari(r2)).length).toBe(b.length);
      // audit (asinkron): tepat satu entri untuk pengambilan segar
      let baris: unknown[] = [];
      for (let i = 0; i < 20 && baris.length === 0; i++) {
        baris = await db.select().from(auditLog).where(eq(auditLog.targetId, 'cam-hidup'));
        if (baris.length === 0) await new Promise((x) => setTimeout(x, 50));
      }
      expect(baris.filter((l: any) => l.action === 'cctv.snapshot')).toHaveLength(1);
    },
    60_000,
  );

  uji(
    'area privasi (kotak dan lingkaran) ditutup hitam; area lain tetap putih; kamera tanpa entri tidak diubah',
    async () => {
      const s = await pengguna('super');
      const priv = await panggil('GET', '/cam-privasi/snapshot', s.cookie);
      expect(priv.status).toBe(200);
      const px = await pikselAbu(await bytesDari(priv));
      expect(px.length).toBe(320 * 240);
      const di = (x: number, y: number) => px[y * 320 + x];
      expect(di(160, 120)).toBeLessThan(40); // tengah: kotak
      expect(di(288, 216)).toBeLessThan(40); // lingkaran 0.9,0.9
      expect(di(10, 10)).toBeGreaterThan(200); // luar penutup
      expect(di(20, 230)).toBeGreaterThan(200);
      const polos = await pikselAbu(
        await bytesDari(await panggil('GET', '/cam-hidup/snapshot', s.cookie)),
      );
      expect(polos[120 * 320 + 160]).toBeGreaterThan(200);
    },
    60_000,
  );

  uji(
    'kamera mati: 502 SNAPSHOT_GAGAL tanpa URL; kamera lain tetap bisa sesudahnya (mutex dilepas)',
    async () => {
      const s = await pengguna('super');
      for (const id of ['cam-mati', 'cam-tutup']) {
        const r = await panggil('GET', `/${id}/snapshot`, s.cookie);
        expect(r.status).toBe(502);
        const b = await jsonDari(r);
        expect(b).toMatchObject({ code: 'SNAPSHOT_GAGAL', status: 502 });
        expect(typeof b.requestId).toBe('string');
      }
      expect((await panggil('GET', '/cam-privasi/snapshot', s.cookie)).status).toBe(200);
    },
    60_000,
  );

  test('id tak dikenal 404; tanpa alamat di CSV 404', async () => {
    const s = await pengguna('super');
    for (const id of ['tidak-ada', 'cam-tanpa-csv']) {
      const r = await panggil('GET', `/${id}/snapshot`, s.cookie);
      expect(r.status).toBe(404);
      expect((await jsonDari(r)).code).toBe('KAMERA_TIDAK_ADA');
    }
  });

  test('satu kamera aktif: snapshot kedua selagi yang pertama berjalan = 409 KAMERA_SIBUK', async () => {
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
      const pertama = panggil('GET', '/cam-hidup/snapshot', s.cookie);
      for (let i = 0; i < 100 && layanan.snapshot.kameraAktif === null; i++)
        await new Promise((x) => setTimeout(x, 10));
      expect(layanan.snapshot.kameraAktif).toBe('cam-hidup');
      const kedua = await panggil('GET', '/cam-privasi/snapshot', s.cookie);
      expect(kedua.status).toBe(409);
      const b = await jsonDari(kedua);
      expect(b).toMatchObject({ code: 'KAMERA_SIBUK', status: 409 });
      expect(typeof b.requestId).toBe('string');
      lepas();
      const hasil = await pertama;
      expect(hasil.status).toBe(502); // proses palsu tidak menghasilkan gambar
      await hasil.text();
      expect(layanan.snapshot.kameraAktif).toBeNull();
    } finally {
      gantiLayananCctv(null);
    }
  });

  uji(
    'berkas privasi rusak menahan snapshot (500 PRIVASI_TIDAK_VALID), bukan meloloskan gambar tanpa penutup',
    async () => {
      const asli = process.env.CCTV_PRIVASI as string;
      const rusak = join(dir, 'privasi-rusak.json');
      writeFileSync(rusak, '{bukan json');
      process.env.CCTV_PRIVASI = rusak;
      gantiLayananCctv(null);
      try {
        const s = await pengguna('super');
        const r = await panggil('GET', '/cam-hidup/snapshot', s.cookie);
        expect(r.status).toBe(500);
        expect((await jsonDari(r)).code).toBe('PRIVASI_TIDAK_VALID');
      } finally {
        process.env.CCTV_PRIVASI = asli;
        gantiLayananCctv(null);
      }
    },
  );
});

describe('tanpa daftar pilihan', () => {
  test('cctv-pilihan.json tidak ada: pilihanAda=false dan daftar kosong (UI menampilkan cara membuatnya)', async () => {
    const asli = process.env.CCTV_PILIHAN as string;
    process.env.CCTV_PILIHAN = join(dir, 'nihil.json');
    try {
      const s = await pengguna('super');
      const r = await panggil('GET', '', s.cookie);
      expect(r.status).toBe(200);
      expect(await jsonDari(r)).toEqual({ pilihanAda: false, csvAda: true, kamera: [] });
    } finally {
      process.env.CCTV_PILIHAN = asli;
    }
  });
});

describe('tidak ada kebocoran alamat', () => {
  test(`penanda unik (host:port, jalur, kunci) tidak muncul di respons JSON maupun di log mana pun`, () => {
    expect(semuaRespons.length).toBeGreaterThan(5);
    expect(semuaLog.length).toBeGreaterThan(0);
    const penanda = [`127.0.0.1:${penandaPort}`, PENANDA_JALUR, PENANDA_KUNCI, 'urlcctv'];
    const gabung = `${semuaRespons.join('\n')}\n${semuaLog.join('\n')}`.toLowerCase();
    for (const p of penanda)
      expect({ p, ada: gabung.includes(p.toLowerCase()) }).toEqual({ p, ada: false });
    expect(gabung).not.toContain('http://127.0.0.1');
    // bukti tes ini bermakna: stderr ffmpeg asli memuat alamat, dan log hanya memuat hasil samarannya
    if (ada) expect(gabung).toMatch(/\[url\]|\[sumber\]/);
  });
});
