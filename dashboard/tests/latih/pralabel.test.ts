/**
 * Pra-label (C4): `POST /frame/:klip/:nama/pralabel` dengan detektor dan dekode palsu (tanpa model/ffmpeg):
 * pemetaan kelas (kelas lain dibuang), normalisasi + jepit, ambang conf, 409 live/sibuk, 503 model/ffmpeg,
 * 400/404/422, 401/403, dan tidak ada berkas label tertulis. Satu tes nyata (model ONNX + ffmpeg + clip_60s) dilewati
 * bila tidak ada. Folder sementara; `latih/` nyata tidak tersentuh.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { api } from '../../server/api';
import { GalatCctv } from '../../server/cctv/galat';
import type { Detektor } from '../../server/deteksi/detektor';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import { konfigDeteksi } from '../../server/deteksi/pengelola-bawaan';
import { dirBerlabel, dirFrame, siapkanFolder } from '../../server/latih/jalur';
import { gantiLayananLatih, jalurFfprobe, LayananLatih } from '../../server/latih/layanan';
import { dekodeFfmpeg, Pralabel, petakanDeteksi } from '../../server/latih/pralabel';
import { pemijahRekamBun } from '../../server/latih/rekam';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
const spies = (['info', 'warn', 'error', 'debug'] as const).map((n) =>
  spyOn(logger, n).mockImplementation((() => {}) as never),
);

const K1 = 'magelang_20261201-0715';
const f = (n: number) => `${K1}_f${String(n).padStart(6, '0')}.jpg`;
const LEBAR = 200;
const TINGGI = 100;

let dir = '';
let live = false;
let dekodeGalat: Error | null = null;
let muatGalat: Error | null = null;
let tahan: Promise<void> | null = null;
let dets: number[] = [];
let jumlahMuat = 0;
let jumlahTutup = 0;
const log: string[] = [];

const detektorPalsu = (): Detektor => ({
  async muat() {
    jumlahMuat++;
    if (muatGalat) throw muatGalat;
  },
  async deteksi() {
    if (tahan) await tahan;
    return { dets, inferMs: 12.4 };
  },
  async tutup() {
    jumlahTutup++;
  },
});

function pasangPralabel() {
  const p = new Pralabel({
    fabrikDetektor: detektorPalsu,
    dekode: async () => {
      if (dekodeGalat) throw dekodeGalat;
      return { rgb: new Uint8Array(LEBAR * TINGGI * 3), lebar: LEBAR, tinggi: TINGGI };
    },
    liveAktif: () => live,
  });
  gantiLayananLatih(
    new LayananLatih({
      dir,
      urlUntuk: () => null,
      lokasi: () => null,
      privasi: () => null,
      ffmpeg: jalurFfmpeg,
      ffprobe: () => jalurFfprobe(),
      pemijah: pemijahRekamBun,
      konfig: () => ({
        kuotaByte: 1024 ** 3,
        umurJam: 48,
        umurGtHari: 14,
        hapusSetelahFrame: true,
      }),
      snapshotAktif: () => null,
      pralabel: p,
      log: (pesan, meta) => {
        log.push(`${pesan} ${JSON.stringify(meta ?? {})}`);
      },
    }),
  );
  return p;
}

let pralabel: Pralabel;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-pralabel-'));
  siapkanFolder(dir);
  writeFileSync(join(dirFrame(dir), f(1)), 'JPG-palsu');
  pralabel = pasangPralabel();
});

afterAll(async () => {
  await pralabel.tutup();
  gantiLayananLatih(null);
  roleSpy.mockRestore();
  for (const s of spies) s.mockRestore();
  rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

// biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
type Isi = Record<string, any>;
const panggil = async (jalur: string, cookie?: string, body?: unknown) => {
  const r = await api.handle(
    new Request(`http://localhost/api/app/latih${jalur}`, {
      method: 'POST',
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const teks = await r.text();
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi, teks, header: r.headers };
};
const J = `/frame/${K1}/${f(1)}/pralabel`;

function adaBerkasLabel(): boolean {
  const l = join(dirBerlabel(dir), 'labels');
  const g = join(dirBerlabel(dir), 'images');
  return (
    (existsSync(l) && readdirSync(l).length > 0) || (existsSync(g) && readdirSync(g).length > 0)
  );
}

describe('petakanDeteksi (murni)', () => {
  test('kelas internal 3/2/5/7 -> 0/1/2/3, kelas lain dibuang', () => {
    const d = [
      10,
      10,
      50,
      50,
      0.9,
      3, // motor
      10,
      10,
      50,
      50,
      0.8,
      2, // mobil
      10,
      10,
      50,
      50,
      0.7,
      5, // bus
      10,
      10,
      50,
      50,
      0.6,
      7, // truk
      10,
      10,
      50,
      50,
      0.9,
      1, // sepeda: kelas 4
      10,
      10,
      50,
      50,
      0.9,
      100, // becak: kelas 5
      10,
      10,
      50,
      50,
      0.9,
      0, // orang: dibuang
    ];
    expect(petakanDeteksi(d, 100, 100, 0.25).map((k) => k.kelas)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(petakanDeteksi([10, 10, 50, 50, 0.9, 101], 100, 100, 0.25)[0]?.kelas).toBe(6); // bentor
  });

  test('normalisasi YOLO, jepit 0-1, w/h > 0, conf', () => {
    const k = petakanDeteksi([20, 10, 60, 30, 0.5, 2, -10, -5, 300, 150, 0.4, 7], 200, 100, 0.25);
    expect(k[0]).toEqual({ kelas: 1, cx: 0.2, cy: 0.2, w: 0.2, h: 0.2, skor: 0.5 });
    // melewati tepi: dijepit ke seluruh gambar
    expect(k[1]).toEqual({ kelas: 3, cx: 0.5, cy: 0.5, w: 1, h: 1, skor: 0.4 });
    // di bawah conf, kotak nol atau di luar gambar, NaN: dibuang
    expect(petakanDeteksi([1, 1, 5, 5, 0.2, 2], 100, 100, 0.25)).toEqual([]);
    expect(petakanDeteksi([10, 10, 10, 20, 0.9, 2], 100, 100, 0.25)).toEqual([]);
    expect(petakanDeteksi([150, 10, 180, 20, 0.9, 2], 100, 100, 0.25)).toEqual([]);
    expect(petakanDeteksi([Number.NaN, 1, 5, 5, 0.9, 2], 100, 100, 0.25)).toEqual([]);
    for (const x of k) for (const v of [x.cx, x.cy, x.w, x.h]) expect(v >= 0 && v <= 1).toBe(true);
  });
});

describe('dekodeFfmpeg dan pemantau live', () => {
  const jpgMini = () => {
    // header JPEG minimal (SOI + SOF0 2x2) cukup untuk dimensiJpeg
    const j = join(dir, 'mini.jpg');
    const b = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x02, 0x01, 0x01, 0x11, 0x00,
      0xff, 0xd9, 0, 0, 0, 0, 0,
    ]);
    writeFileSync(j, b);
    return j;
  };

  test('dekode macet: dibunuh setelah batas waktu (500 PRALABEL_GAGAL); permintaan berikutnya tidak 409', async () => {
    let dibunuh = 0;
    const macet = () => ({
      stdout: new ReadableStream({ start() {} }),
      exited: new Promise<number>(() => {}),
      kill() {
        dibunuh++;
      },
    });
    const j = jpgMini();
    await expect(dekodeFfmpeg(j, { batasMs: 40, spawn: macet })).rejects.toMatchObject({
      status: 500,
      code: 'PRALABEL_GAGAL',
    });
    expect(dibunuh).toBe(1);
    // keluaran tak cocok: dibunuh juga
    const salah = () => ({
      stdout: new Response(new Uint8Array(5)).body,
      exited: Promise.resolve(0),
      kill() {
        dibunuh++;
      },
    });
    await expect(dekodeFfmpeg(j, { batasMs: 1000, spawn: salah })).rejects.toMatchObject({
      code: 'PRALABEL_GAGAL',
    });
    expect(dibunuh).toBe(2);
    // lewat Pralabel: galat dekode tidak mengunci `sibuk`
    let n = 0;
    const p = new Pralabel({
      fabrikDetektor: detektorPalsu,
      dekode: (x) => {
        n++;
        return n === 1
          ? dekodeFfmpeg(x, { batasMs: 30, spawn: macet })
          : Promise.resolve({ rgb: new Uint8Array(12), lebar: 2, tinggi: 2 });
      },
      liveAktif: () => false,
    });
    dets = [];
    await expect(p.usulkan(j, 0.25)).rejects.toMatchObject({ code: 'PRALABEL_GAGAL' });
    expect(p.berjalan).toBe(false);
    await expect(p.usulkan(j, 0.25)).resolves.toMatchObject({ kotak: [] });
    await p.tutup();
  });

  test('live menyala saat detektor hidup (menganggur): detektor ditutup oleh pemantau', async () => {
    let tutup = 0;
    let adaLive = false;
    const p = new Pralabel({
      fabrikDetektor: () => ({
        ...detektorPalsu(),
        async tutup() {
          tutup++;
        },
      }),
      dekode: async () => ({ rgb: new Uint8Array(12), lebar: 2, tinggi: 2 }),
      liveAktif: () => adaLive,
      pantauLiveMs: 10,
    });
    dets = [];
    await p.usulkan('x', 0.25);
    await new Promise((r) => setTimeout(r, 50));
    expect(tutup).toBe(0);
    adaLive = true;
    await new Promise((r) => setTimeout(r, 60));
    expect(tutup).toBe(1);
    // permintaan berikutnya saat live aktif ditolak 409
    await expect(p.usulkan('x', 0.25)).rejects.toMatchObject({ code: 'LIVE_AKTIF' });
  });

  test('model aktif berganti: detektor lama ditutup, detektor baru dimuat (bagian H)', async () => {
    let id = 'bawaan';
    const muat: string[] = [];
    const tutup: string[] = [];
    const p = new Pralabel({
      fabrikDetektor: () => {
        const ini = id;
        return {
          ...detektorPalsu(),
          async muat() {
            muat.push(ini);
          },
          async tutup() {
            tutup.push(ini);
          },
        };
      },
      dekode: async () => ({ rgb: new Uint8Array(12), lebar: 2, tinggi: 2 }),
      liveAktif: () => false,
      idModel: () => id,
    });
    dets = [];
    await p.usulkan('x', 0.25);
    await p.usulkan('x', 0.25);
    expect(muat).toEqual(['bawaan']);
    id = 'm20261203-101010-abcdef12';
    await p.usulkan('x', 0.25);
    expect(muat).toEqual(['bawaan', 'm20261203-101010-abcdef12']);
    expect(tutup).toEqual(['bawaan']);
    await p.tutup();
  });

  test('live menyala saat infer berjalan: ditutup tepat setelah infer selesai', async () => {
    let tutup = 0;
    let adaLive = false;
    let lepas: () => void = () => {};
    const gerbang = new Promise<void>((ok) => {
      lepas = ok;
    });
    const p = new Pralabel({
      fabrikDetektor: () => ({
        async muat() {},
        async deteksi() {
          await gerbang;
          return { dets: [], inferMs: 1 };
        },
        async tutup() {
          tutup++;
        },
      }),
      dekode: async () => ({ rgb: new Uint8Array(12), lebar: 2, tinggi: 2 }),
      liveAktif: () => adaLive,
      pantauLiveMs: 10,
    });
    const r = p.usulkan('x', 0.25);
    await new Promise((x) => setTimeout(x, 30));
    adaLive = true;
    await new Promise((x) => setTimeout(x, 40));
    expect(tutup).toBe(0); // masih infer
    lepas();
    await r;
    expect(tutup).toBe(1);
  });
});

describe('endpoint pralabel', () => {
  test('401 anonim, 403 user dan admin', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    expect((await panggil(J, undefined, {})).status).toBe(401);
    expect((await panggil(J, user.cookie, {})).status).toBe(403);
    expect((await panggil(J, admin.cookie, {})).status).toBe(403);
  });

  test('sukses: bentuk respons, no-store, conf bawaan 0,25, tanpa jalur, tanpa berkas label, log satu baris', async () => {
    dets = [20, 10, 60, 30, 0.9, 3, 20, 10, 60, 30, 0.2, 2, 5, 5, 9, 9, 0.5, 0];
    const sa = await pengguna('super');
    const r = await panggil(J, sa.cookie, {});
    expect(r.status).toBe(200);
    expect(r.isi).toEqual({
      kotak: [{ kelas: 0, cx: 0.2, cy: 0.2, w: 0.2, h: 0.2, skor: 0.9 }],
      inferMs: 12,
    });
    expect(r.header.get('cache-control')).toContain('no-store');
    expect(r.teks).not.toContain(dir);
    expect(adaBerkasLabel()).toBe(false);
    expect(log.some((l) => l.startsWith('latih: pra-label') && l.includes('"jumlah":1'))).toBe(
      true,
    );
    // tanpa body juga diterima
    expect((await panggil(J, sa.cookie)).status).toBe(200);
  });

  test('conf: 0,1 meloloskan skor 0,2; batas 0,05 dan 0,9 sah; di luar rentang 422 CONF_SALAH', async () => {
    dets = [20, 10, 60, 30, 0.9, 3, 20, 10, 60, 30, 0.2, 2];
    const sa = await pengguna('super');
    expect((await panggil(J, sa.cookie, { conf: 0.1 })).isi.kotak).toHaveLength(2);
    expect((await panggil(J, sa.cookie, { conf: 0.05 })).status).toBe(200);
    expect((await panggil(J, sa.cookie, { conf: 0.9 })).isi.kotak).toHaveLength(1);
    for (const c of [0.04, 0.91, 0, 1, -1]) {
      const r = await panggil(J, sa.cookie, { conf: c });
      expect({ c, s: r.status, k: r.isi.code }).toEqual({ c, s: 422, k: 'CONF_SALAH' });
    }
  });

  test('400 nama tidak sah, 404 frame tidak ada', async () => {
    const sa = await pengguna('super');
    const b = await panggil(`/frame/${K1}/bukan-frame.jpg/pralabel`, sa.cookie, {});
    expect(b.status).toBe(400);
    expect(b.isi.code).toBe('NAMA_TIDAK_VALID');
    const t = await panggil(`/frame/${K1}/${f(9)}/pralabel`, sa.cookie, {});
    expect(t.status).toBe(404);
    expect(t.isi.code).toBe('FRAME_TIDAK_ADA');
  });

  test('gambar hanya di berlabel/images tetap bisa dipra-label', async () => {
    const sa = await pengguna('super');
    mkdirSync(join(dirBerlabel(dir), 'images'), { recursive: true });
    writeFileSync(join(dirBerlabel(dir), 'images', f(2)), 'JPG-palsu');
    dets = [];
    const r = await panggil(`/frame/${K1}/${f(2)}/pralabel`, sa.cookie, {});
    expect(r.status).toBe(200);
    expect(r.isi.kotak).toEqual([]);
    rmSync(join(dirBerlabel(dir), 'images'), { recursive: true, force: true });
  });

  test('409 LIVE_AKTIF saat live berjalan', async () => {
    const sa = await pengguna('super');
    live = true;
    try {
      const r = await panggil(J, sa.cookie, {});
      expect(r.status).toBe(409);
      expect(r.isi.code).toBe('LIVE_AKTIF');
    } finally {
      live = false;
    }
    expect((await panggil(J, sa.cookie, {})).status).toBe(200);
  });

  test('409 PRALABEL_SIBUK untuk permintaan kedua; selesai: normal lagi', async () => {
    const sa = await pengguna('super');
    let lepas: () => void = () => {};
    tahan = new Promise<void>((ok) => {
      lepas = ok;
    });
    dets = [];
    const pertama = panggil(J, sa.cookie, {});
    await new Promise((r) => setTimeout(r, 50));
    try {
      const r = await panggil(J, sa.cookie, {});
      expect(r.status).toBe(409);
      expect(r.isi.code).toBe('PRALABEL_SIBUK');
    } finally {
      tahan = null;
      lepas();
    }
    expect((await pertama).status).toBe(200);
    expect((await panggil(J, sa.cookie, {})).status).toBe(200);
  });

  test('503 MODEL_TIDAK_ADA saat model gagal dimuat, lalu pulih; 503 FFMPEG_TIDAK_ADA dari dekode', async () => {
    const sa = await pengguna('super');
    await pralabel.tutup();
    muatGalat = new Error('model tidak ada: x.onnx');
    try {
      const r = await panggil(J, sa.cookie, {});
      expect(r.status).toBe(503);
      expect(r.isi.code).toBe('MODEL_TIDAK_ADA');
      expect(r.teks).not.toContain('x.onnx');
    } finally {
      muatGalat = null;
    }
    dekodeGalat = new GalatCctv(503, 'FFMPEG_TIDAK_ADA', 'ffmpeg tidak bisa dijalankan.');
    try {
      const r = await panggil(J, sa.cookie, {});
      expect(r.status).toBe(503);
      expect(r.isi.code).toBe('FFMPEG_TIDAK_ADA');
    } finally {
      dekodeGalat = null;
    }
    expect((await panggil(J, sa.cookie, {})).status).toBe(200);
    expect(adaBerkasLabel()).toBe(false);
  });

  test('detektor dimuat sekali untuk permintaan beruntun, ditutup setelah menganggur', async () => {
    const sa = await pengguna('super');
    await pralabel.tutup();
    const m0 = jumlahMuat;
    const t0 = jumlahTutup;
    await panggil(J, sa.cookie, {});
    await panggil(J, sa.cookie, {});
    expect(jumlahMuat - m0).toBe(1);
    await pralabel.tutup();
    expect(jumlahTutup - t0).toBe(1);
  });

  test('menganggur: detektor ditutup otomatis setelah batas waktu', async () => {
    let tutup = 0;
    const p = new Pralabel({
      fabrikDetektor: () => ({
        ...detektorPalsu(),
        async tutup() {
          tutup++;
        },
      }),
      dekode: async () => ({ rgb: new Uint8Array(12), lebar: 2, tinggi: 2 }),
      liveAktif: () => false,
      menganggurMs: 30,
    });
    dets = [];
    await p.usulkan('x', 0.25);
    expect(tutup).toBe(0);
    await new Promise((r) => setTimeout(r, 120));
    expect(tutup).toBe(1);
  });
});

const KLIP = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const adaNyata =
  existsSync(konfigDeteksi().model) &&
  existsSync(KLIP) &&
  Boolean(Bun.which(jalurFfmpeg()) || existsSync(jalurFfmpeg()));
(adaNyata ? describe : describe.skip)('pra-label nyata (model ONNX + ffmpeg)', () => {
  test('satu frame dari clip_60s.mp4', async () => {
    const jpg = join(dir, 'nyata.jpg');
    const r = Bun.spawnSync([
      jalurFfmpeg(),
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      '10',
      '-i',
      KLIP,
      '-frames:v',
      '1',
      '-y',
      jpg,
    ]);
    expect(r.exitCode).toBe(0);
    const { DetektorWorker } = await import('../../server/deteksi/detektor');
    const k = konfigDeteksi();
    const nyata = new Pralabel({
      fabrikDetektor: () =>
        new DetektorWorker({ model: k.model, H: k.tinggi, W: k.lebar, intra: 4, conf: 0.05 }),
      dekode: dekodeFfmpeg,
      liveAktif: () => false,
    });
    try {
      const h = await nyata.usulkan(jpg, 0.25);
      console.log(`[pralabel nyata] kotak=${h.kotak.length} inferMs=${h.inferMs}`);
      expect(h.inferMs).toBeGreaterThan(0);
      for (const b of h.kotak) {
        expect([0, 1, 2, 3]).toContain(b.kelas);
        expect(b.w).toBeGreaterThan(0);
        expect(b.h).toBeGreaterThan(0);
        expect(b.cx - b.w / 2).toBeGreaterThanOrEqual(-1e-6);
        expect(b.cx + b.w / 2).toBeLessThanOrEqual(1 + 1e-6);
      }
    } finally {
      await nyata.tutup();
    }
  }, 120_000);
});
