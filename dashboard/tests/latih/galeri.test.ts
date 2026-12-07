/**
 * Galeri frame (A) dan frame jadi gambar acuan (B): otorisasi (401/403), validasi nama (traversal), daftar, gambar
 * penuh, thumbnail, hapus satu/banyak (termasuk pasangan berlabel), 409 saat tugas aktif, rasio aspek acuan
 * (ditolak tanpa `paksa`, sukses dengan `paksa`, acuan lama utuh bila gagal), dan audit. Semua di folder sementara
 * (LATIH dir sendiri + FRAME_DIR); `latih/` dan `storage/` nyata tidak tersentuh. JPEG dibuat ffmpeg (lavfi).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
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
import { api } from '../../server/api';
import { AUDIT_ACTIONS, audit } from '../../server/audit';
import { dimensiJpeg } from '../../server/cctv/snapshot';
import { db } from '../../server/db';
import { auditLog } from '../../server/db/schema';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import { dirMini, hapusSatuFrame, pastikanMini } from '../../server/latih/galeri';
import { dirBerlabel, dirFrame, dirFrameMeta, siapkanFolder } from '../../server/latih/jalur';
import {
  type AksiAuditAlat,
  gantiLayananLatih,
  jalurFfprobe,
  LayananLatih,
} from '../../server/latih/layanan';
import { type PemijahRekam, pemijahRekamBun } from '../../server/latih/rekam';
import { logger } from '../../server/logger';
import { jalurFrame } from '../../server/penanda/frame';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const ffmpeg = jalurFfmpeg();
const adaFfmpeg = Boolean(Bun.which(ffmpeg) || existsSync(ffmpeg));
const jalan = adaFfmpeg ? describe : describe.skip;
if (!adaFfmpeg) console.log('[latih/galeri] dilewati: ffmpeg tidak ada');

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
const K2 = 'magelang_20261202-1200';
const KGT = 'magelang_20261204-0900';
const f = (k: string, n: number) => `${k}_f${String(n).padStart(6, '0')}.jpg`;

let dir = '';
let frameDir = '';
let envFrameLama: string | undefined;
let ukuranPenanda: { lebar: number; tinggi: number } | null = null;

function buatJpeg(tujuan: string, lebar: number, tinggi: number, warna = 'gray') {
  const r = Bun.spawnSync([
    ffmpeg,
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'lavfi',
    '-i',
    `color=c=${warna}:s=${lebar}x${tinggi}`,
    '-frames:v',
    '1',
    '-y',
    tujuan,
  ]);
  if (r.exitCode !== 0) throw new Error('ffmpeg gagal membuat JPEG uji');
}

function tulisMeta(klip: string, gt: boolean, jumlah: number) {
  mkdirSync(dirFrameMeta(dir), { recursive: true });
  writeFileSync(
    join(dirFrameMeta(dir), `${klip}.json`),
    JSON.stringify({
      klip,
      kameraId: 'lt-a',
      gt,
      intervalDetik: 2.5,
      buangMirip: false,
      jumlah,
      diambil: new Date(0).toISOString(),
    }),
  );
}

/** Frame polos; `berlabel` menaruh salinan di berlabel/images + labels. */
function taruhFrame(klip: string, n: number, lebar: number, tinggi: number, berlabel = false) {
  const nama = f(klip, n);
  buatJpeg(join(dirFrame(dir), nama), lebar, tinggi);
  if (berlabel) {
    const bl = dirBerlabel(dir);
    mkdirSync(join(bl, 'images'), { recursive: true });
    mkdirSync(join(bl, 'labels'), { recursive: true });
    writeFileSync(join(bl, 'images', nama), readFileSync(join(dirFrame(dir), nama)));
    writeFileSync(join(bl, 'labels', `${nama.slice(0, -4)}.txt`), '0 0.5 0.5 0.1 0.1\n');
  }
}

function taruhSemua() {
  rmSync(dirFrame(dir), { recursive: true, force: true });
  rmSync(dirBerlabel(dir), { recursive: true, force: true });
  siapkanFolder(dir);
  taruhFrame(K1, 1, 640, 360);
  taruhFrame(K1, 2, 640, 360);
  taruhFrame(K1, 3, 640, 360, true);
  taruhFrame(K2, 1, 640, 480); // 4:3
  taruhFrame(K2, 2, 32, 32); // terlalu kecil untuk acuan
  taruhFrame(KGT, 1, 640, 360);
  tulisMeta(K1, false, 3);
  tulisMeta(K2, false, 2);
  tulisMeta(KGT, true, 1);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-galeri-'));
  frameDir = mkdtempSync(join(tmpdir(), 'frame-galeri-'));
  envFrameLama = process.env.FRAME_DIR;
  process.env.FRAME_DIR = frameDir;
  const peta: Record<AksiAuditAlat, (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS]> = {
    frame: AUDIT_ACTIONS.LATIH_FRAME,
    frame_batal: AUDIT_ACTIONS.LATIH_REKAM_BATAL,
    hapus_frame: AUDIT_ACTIONS.LATIH_HAPUS_FRAME,
    hapus_frame_pilih: AUDIT_ACTIONS.LATIH_HAPUS_FRAME_PILIH,
    frame_acuan: AUDIT_ACTIONS.LATIH_FRAME_ACUAN,
    hapus_label: AUDIT_ACTIONS.LATIH_HAPUS_LABEL,
    dataset: AUDIT_ACTIONS.LATIH_DATASET,
    unduh_dataset: AUDIT_ACTIONS.LATIH_UNDUH_DATASET,
  };
  gantiLayananLatih(
    new LayananLatih({
      dir,
      urlUntuk: () => null,
      lokasi: (id) => (id === 'lt-a' ? 'magelang' : null),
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
      ukuranPenanda: () => ukuranPenanda,
      auditAlat(e) {
        void audit({
          actor: e.konteks.actor,
          headers: e.konteks.headers,
          action: peta[e.aksi],
          targetType: e.targetType ?? 'klip',
          targetId: e.targetId,
          summary: e.ringkas,
          meta: e.meta,
        });
      },
    }),
  );
  if (adaFfmpeg) taruhSemua();
});

afterAll(async () => {
  gantiLayananLatih(null);
  roleSpy.mockRestore();
  for (const s of spies) s.mockRestore();
  if (envFrameLama === undefined) delete process.env.FRAME_DIR;
  else process.env.FRAME_DIR = envFrameLama;
  rmSync(dir, { recursive: true, force: true });
  rmSync(frameDir, { recursive: true, force: true });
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
const panggilMentah = (method: string, jalur: string, cookie?: string, body?: unknown) =>
  api.handle(
    new Request(`http://localhost/api/app/latih${jalur}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
const panggil = async (method: string, jalur: string, cookie?: string, body?: unknown) => {
  const r = await panggilMentah(method, jalur, cookie, body);
  const teks = await r.text();
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi };
};

async function jumlahAudit(aksi: string, targetId: string) {
  for (let i = 0; i < 60; i++) {
    const b = await db.select().from(auditLog).where(eq(auditLog.action, aksi));
    const n = b.filter((r) => r.targetId === targetId).length;
    if (n > 0) return n;
    await new Promise((r) => setTimeout(r, 50));
  }
  return 0;
}

const sha = (p: string) => new Bun.CryptoHasher('sha256').update(readFileSync(p)).digest('hex');

describe('otorisasi dan validasi nama', () => {
  test('anonim 401; user dan admin 403 di semua rute baru', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const rute: Array<[string, string, unknown?]> = [
      ['GET', `/frame/${K1}`],
      ['GET', `/frame/${K1}/${f(K1, 1)}`],
      ['GET', `/frame/${K1}/${f(K1, 1)}/mini`],
      ['POST', `/frame/${K1}/hapus`, { nama: [f(K1, 1)] }],
      ['POST', `/frame/${K1}/${f(K1, 1)}/acuan`, {}],
    ];
    for (const [m, j, b] of rute) {
      expect((await panggil(m, j, undefined, b)).status).toBe(401);
      expect((await panggil(m, j, user.cookie, b)).status).toBe(403);
      expect((await panggil(m, j, admin.cookie, b)).status).toBe(403);
    }
  });

  test('nama klip/berkas tidak sah ditolak (traversal) dan tidak membocorkan berkas lain', async () => {
    const sa = await pengguna('super');
    const buruk = [
      `/frame/..`,
      `/frame/%2e%2e%2f%2e%2e/${f(K1, 1)}`,
      `/frame/${K1}/..%2f..%2fklip`,
      `/frame/${K1}/..%5c..%5cx.jpg`,
      `/frame/${K1}/bukan-frame.jpg`,
      `/frame/${K1}/${f(K2, 1)}`, // frame milik klip lain
      `/frame/${K1}/${f(K1, 1).replace('.jpg', '.png')}`,
    ];
    for (const j of buruk) {
      const r = await panggilMentah('GET', j, sa.cookie);
      expect({ j, status: [400, 404].includes(r.status) ? 'ok' : r.status }).toEqual({
        j,
        status: 'ok',
      });
      expect(r.headers.get('content-type') ?? '').not.toContain('image/');
    }
    const h = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, {
      nama: ['../../x.jpg'],
    });
    expect(h.status).toBe(400);
    const a = await panggil('POST', `/frame/${K1}/..%2fx.jpg/acuan`, sa.cookie, {});
    expect([400, 404]).toContain(a.status);
  });
});

jalan('galeri: daftar, gambar, thumbnail', () => {
  test('daftar frame: nomor, berlabel, tanda GT, kamera; tanpa detik', async () => {
    const sa = await pengguna('super');
    const r = await panggil('GET', `/frame/${K1}`, sa.cookie);
    expect(r.status).toBe(200);
    expect(r.isi.klip).toBe(K1);
    expect(r.isi.kameraId).toBe('lt-a');
    expect(r.isi.gt).toBe(false);
    expect(r.isi.frame.map((x: Isi) => x.nomor)).toEqual([1, 2, 3]);
    expect(r.isi.frame.map((x: Isi) => x.berlabel)).toEqual([false, false, true]);
    expect(JSON.stringify(r.isi)).not.toMatch(/"(detik|waktu)"/);
    const gt = await panggil('GET', `/frame/${KGT}`, sa.cookie);
    expect(gt.isi.gt).toBe(true);
    const kosong = await panggil('GET', `/frame/magelang_20260101-0000`, sa.cookie);
    expect(kosong.status).toBe(200);
    expect(kosong.isi.frame).toEqual([]);
  });

  test('gambar penuh: JPEG apa adanya, no-store, nosniff; frame tak ada 404', async () => {
    const sa = await pengguna('super');
    const r = await panggilMentah('GET', `/frame/${K1}/${f(K1, 1)}`, sa.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(r.headers.get('cache-control')).toContain('no-store');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    const b = new Uint8Array(await r.arrayBuffer());
    expect(dimensiJpeg(b)).toEqual({ lebar: 640, tinggi: 360 });
    const tak = await panggil('GET', `/frame/${K1}/${f(K1, 99)}`, sa.cookie);
    expect(tak).toMatchObject({ status: 404, isi: { code: 'FRAME_TIDAK_ADA' } });
  });

  test('thumbnail: lebar 320, di-cache di frame/.mini, frame berlabel-saja juga bisa', async () => {
    const sa = await pengguna('super');
    const r = await panggilMentah('GET', `/frame/${K1}/${f(K1, 2)}/mini`, sa.cookie);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(r.headers.get('cache-control')).toContain('no-store');
    const b = new Uint8Array(await r.arrayBuffer());
    expect(dimensiJpeg(b)).toEqual({ lebar: 320, tinggi: 180 });
    expect(existsSync(join(dir, 'frame', '.mini', f(K1, 2)))).toBe(true);
    // frame hanya ada di berlabel (hilang dari frame/)
    rmSync(join(dirFrame(dir), f(K1, 3)));
    const r2 = await panggilMentah('GET', `/frame/${K1}/${f(K1, 3)}/mini`, sa.cookie);
    expect(r2.status).toBe(200);
    const d = await panggil('GET', `/frame/${K1}`, sa.cookie);
    expect(d.isi.frame.find((x: Isi) => x.nomor === 3)).toMatchObject({
      berlabel: true,
      diFrame: false,
    });
    taruhSemua();
  });
});

jalan('galeri: hapus', () => {
  test('hapus satu frame biasa; thumbnail ikut hilang; audit tercatat', async () => {
    taruhSemua();
    const sa = await pengguna('super');
    await panggilMentah('GET', `/frame/${K1}/${f(K1, 1)}/mini`, sa.cookie);
    expect(existsSync(join(dir, 'frame', '.mini', f(K1, 1)))).toBe(true);
    const r = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [f(K1, 1)] });
    expect(r).toMatchObject({ status: 200, isi: { dihapus: 1, berlabel: 0 } });
    expect(existsSync(join(dirFrame(dir), f(K1, 1)))).toBe(false);
    expect(existsSync(join(dir, 'frame', '.mini', f(K1, 1)))).toBe(false);
    expect(existsSync(join(dirFrame(dir), f(K1, 2)))).toBe(true);
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_HAPUS_FRAME_PILIH, K1)).toBe(1);
    const lagi = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [f(K1, 1)] });
    expect(lagi).toMatchObject({ status: 404, isi: { code: 'FRAME_TIDAK_ADA' } });
  });

  test('hapus frame berlabel ikut menghapus images dan labels; meta dibuang bila habis', async () => {
    taruhSemua();
    const sa = await pengguna('super');
    const bl = dirBerlabel(dir);
    const r = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, {
      nama: [f(K1, 3), f(K1, 2), f(K1, 3)],
    });
    expect(r).toMatchObject({ status: 200, isi: { dihapus: 2, berlabel: 1 } });
    expect(existsSync(join(bl, 'images', f(K1, 3)))).toBe(false);
    expect(existsSync(join(bl, 'labels', `${f(K1, 3).slice(0, -4)}.txt`))).toBe(false);
    expect(existsSync(join(dirFrameMeta(dir), `${K1}.json`))).toBe(true);
    const sisa = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [f(K1, 1)] });
    expect(sisa.status).toBe(200);
    expect(existsSync(join(dirFrameMeta(dir), `${K1}.json`))).toBe(false);
    // klip lain tak tersentuh
    expect(existsSync(join(dirFrame(dir), f(K2, 1)))).toBe(true);
  });

  test('nama tak sah dalam daftar menggagalkan seluruh hapus; daftar kosong 422', async () => {
    taruhSemua();
    const sa = await pengguna('super');
    const r = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, {
      nama: [f(K1, 1), 'x/../y.jpg'],
    });
    expect(r.status).toBe(400);
    expect(existsSync(join(dirFrame(dir), f(K1, 1)))).toBe(true);
    expect((await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [] })).status).toBe(422);
  });

  test('ditolak 409 saat tugas latih lain aktif', async () => {
    taruhSemua();
    const sa = await pengguna('super');
    const l = (globalThis as { __layananLatih?: { pythonSibuk: boolean } }).__layananLatih;
    if (!l) throw new Error('layanan uji tidak terpasang');
    l.pythonSibuk = true;
    try {
      const r = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [f(K1, 1)] });
      expect(r).toMatchObject({ status: 409, isi: { code: 'TUGAS_BERJALAN' } });
      expect(existsSync(join(dirFrame(dir), f(K1, 1)))).toBe(true);
    } finally {
      l.pythonSibuk = false;
    }
  });
});

jalan('frame jadi gambar acuan', () => {
  const acuan = () => jalurFrame('lt-a', frameDir);

  test('rasio sama dengan penanda: tersimpan; acuan baru = isi frame; audit', async () => {
    taruhSemua();
    rmSync(join(frameDir, 'lt-a'), { recursive: true, force: true });
    ukuranPenanda = { lebar: 1280, tinggi: 720 }; // 16:9, resolusi beda tidak masalah
    const sa = await pengguna('super');
    const r = await panggil('POST', `/frame/${K1}/${f(K1, 1)}/acuan`, sa.cookie, {});
    expect(r.status).toBe(200);
    expect(r.isi).toMatchObject({ kameraId: 'lt-a', lebar: 640, tinggi: 360, rasioBeda: false });
    expect(sha(acuan())).toBe(sha(join(dirFrame(dir), f(K1, 1))));
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_FRAME_ACUAN, 'lt-a')).toBe(1);
  });

  test('rasio beda dengan penanda: 409 tanpa paksa, acuan lama utuh; dengan paksa tersimpan', async () => {
    const sa = await pengguna('super');
    const sebelum = sha(acuan());
    const r = await panggil('POST', `/frame/${K2}/${f(K2, 1)}/acuan`, sa.cookie, {});
    expect(r.status).toBe(409);
    expect(r.isi).toMatchObject({
      code: 'ACUAN_RASIO_BEDA',
      frame: { lebar: 640, tinggi: 480 },
      pembanding: { sumber: 'penanda', lebar: 1280, tinggi: 720 },
    });
    expect(sha(acuan())).toBe(sebelum);
    const p = await panggil('POST', `/frame/${K2}/${f(K2, 1)}/acuan`, sa.cookie, { paksa: true });
    expect(p).toMatchObject({ status: 200, isi: { rasioBeda: true, lebar: 640, tinggi: 480 } });
    expect(sha(acuan())).toBe(sha(join(dirFrame(dir), f(K2, 1))));
  });

  test('tanpa penanda, rasio dibandingkan dengan acuan lama', async () => {
    const sa = await pengguna('super');
    ukuranPenanda = null;
    // acuan sekarang 4:3 (dari tes sebelumnya); frame 16:9 ditolak
    const r = await panggil('POST', `/frame/${K1}/${f(K1, 2)}/acuan`, sa.cookie, {});
    expect(r).toMatchObject({
      status: 409,
      isi: { code: 'ACUAN_RASIO_BEDA', pembanding: { sumber: 'acuan', lebar: 640, tinggi: 480 } },
    });
    // tanpa penanda maupun acuan: bebas
    rmSync(join(frameDir, 'lt-a'), { recursive: true, force: true });
    const b = await panggil('POST', `/frame/${K1}/${f(K1, 2)}/acuan`, sa.cookie, {});
    expect(b.status).toBe(200);
  });

  test('gagal tidak merusak acuan lama: frame terlalu kecil, kamera tak ada, kamera tak sah', async () => {
    const sa = await pengguna('super');
    const sebelum = sha(acuan());
    const kecil = await panggil('POST', `/frame/${K2}/${f(K2, 2)}/acuan`, sa.cookie, {
      paksa: true,
    });
    expect(kecil).toMatchObject({ status: 422, isi: { code: 'ACUAN_DIMENSI_TIDAK_VALID' } });
    const tak = await panggil('POST', `/frame/${K1}/${f(K1, 2)}/acuan`, sa.cookie, {
      kameraId: 'kamera-lain',
    });
    expect(tak).toMatchObject({ status: 404, isi: { code: 'KAMERA_TIDAK_ADA' } });
    const buruk = await panggil('POST', `/frame/${K1}/${f(K1, 2)}/acuan`, sa.cookie, {
      kameraId: '../x',
    });
    expect([400, 404]).toContain(buruk.status);
    const hilang = await panggil('POST', `/frame/${K1}/${f(K1, 99)}/acuan`, sa.cookie, {});
    expect(hilang.status).toBe(404);
    expect(sha(acuan())).toBe(sebelum);
  });
});

/** ffmpeg palsu: menyalin sumber ke berkas keluaran (argumen terakhir) setelah jeda, sambil mencatat serentak. */
function pemijahPalsu(o: { jeda?: number; kode?: number; sebelumSelesai?: () => void }) {
  const st = { panggilan: 0, aktif: 0, puncak: 0 };
  const pemijah: PemijahRekam = (_biner, args) => {
    st.panggilan++;
    st.aktif++;
    st.puncak = Math.max(st.puncak, st.aktif);
    const masuk = args[args.indexOf('-i') + 1] as string;
    const keluar = args[args.length - 1] as string;
    const isi = readFileSync(masuk); // ffmpeg nyata membaca sumber di awal
    const exited = new Promise<number>((ok) =>
      setTimeout(() => {
        o.sebelumSelesai?.();
        if ((o.kode ?? 0) === 0) writeFileSync(keluar, isi);
        st.aktif--;
        ok(o.kode ?? 0);
      }, o.jeda ?? 30),
    );
    return { stdout: null, stderr: null, exited, kill() {}, berhenti() {} };
  };
  return { st, pemijah };
}

const daftarMini = () => (existsSync(dirMini(dir)) ? readdirSync(dirMini(dir)) : []);
const sisaSementara = () =>
  readdirSync(join(dir, 'frame', '.sementara')).filter((x) => x.startsWith('mini-'));

jalan('thumbnail: antrean, gabung, galat, yatim', () => {
  test('ffmpeg gagal: MINI_GAGAL (kode keluar) dan FFMPEG_TIDAK_ADA (tak bisa dijalankan); tanpa sisa', async () => {
    taruhSemua();
    rmSync(dirMini(dir), { recursive: true, force: true });
    const gagal = pemijahPalsu({ kode: 1 });
    await expect(
      pastikanMini(dir, K1, f(K1, 1), { ffmpeg: 'x', pemijah: gagal.pemijah }),
    ).rejects.toMatchObject({ status: 502, code: 'MINI_GAGAL' });
    const mati: PemijahRekam = () => {
      throw new Error('ENOENT');
    };
    await expect(
      pastikanMini(dir, K1, f(K1, 1), { ffmpeg: 'x', pemijah: mati }),
    ).rejects.toMatchObject({ status: 503, code: 'FFMPEG_TIDAK_ADA' });
    expect(daftarMini()).toEqual([]);
    expect(sisaSementara()).toEqual([]);
  });

  test('dua permintaan bersamaan untuk frame yang sama = satu proses', async () => {
    taruhSemua();
    rmSync(dirMini(dir), { recursive: true, force: true });
    const p = pemijahPalsu({ jeda: 80 });
    const o = { ffmpeg: 'x', pemijah: p.pemijah };
    const [a, b] = await Promise.all([
      pastikanMini(dir, K1, f(K1, 1), o),
      pastikanMini(dir, K1, f(K1, 1), o),
    ]);
    expect(a).toBe(b);
    expect(p.st.panggilan).toBe(1);
    // sudah di-cache: tanpa proses baru
    await pastikanMini(dir, K1, f(K1, 1), o);
    expect(p.st.panggilan).toBe(1);
  });

  test('paling banyak 2 ffmpeg serentak untuk frame berbeda', async () => {
    taruhSemua();
    rmSync(dirMini(dir), { recursive: true, force: true });
    const p = pemijahPalsu({ jeda: 60 });
    const o = { ffmpeg: 'x', pemijah: p.pemijah };
    const nama = [f(K1, 1), f(K1, 2), f(K1, 3), f(K2, 1), f(K2, 2), f(KGT, 1)];
    const klipDari = (n: string) => n.slice(0, n.indexOf('_f'));
    await Promise.all(nama.map((n) => pastikanMini(dir, klipDari(n), n, o)));
    expect(p.st.panggilan).toBe(6);
    expect(p.st.puncak).toBe(2);
  });

  test('frame dihapus saat thumbnail dibuat: 404 dan tidak ada .mini atau sementara yatim', async () => {
    taruhSemua();
    rmSync(dirMini(dir), { recursive: true, force: true });
    const p = pemijahPalsu({ sebelumSelesai: () => hapusSatuFrame(dir, K1, f(K1, 1)) });
    await expect(
      pastikanMini(dir, K1, f(K1, 1), { ffmpeg: 'x', pemijah: p.pemijah }),
    ).rejects.toMatchObject({ status: 404, code: 'FRAME_TIDAK_ADA' });
    expect(daftarMini()).toEqual([]);
    expect(sisaSementara()).toEqual([]);
  });

  test('hapus frame satu klip penuh menyapu .mini klip itu (juga yatim saat frame sudah tak ada)', async () => {
    taruhSemua();
    const sa = await pengguna('super');
    await panggilMentah('GET', `/frame/${K1}/${f(K1, 1)}/mini`, sa.cookie);
    await panggilMentah('GET', `/frame/${K2}/${f(K2, 1)}/mini`, sa.cookie);
    expect(daftarMini().sort()).toEqual([f(K1, 1), f(K2, 1)].sort());
    const r = await panggil('DELETE', `/frame/${K1}`, sa.cookie);
    expect(r.status).toBe(200);
    expect(daftarMini()).toEqual([f(K2, 1)]);
    // thumbnail yatim tanpa frame: hapus klip penuh menjawab 404 tetapi tetap menyapu
    writeFileSync(join(dirMini(dir), f(K1, 7)), 'yatim');
    const lagi = await panggil('DELETE', `/frame/${K1}`, sa.cookie);
    expect(lagi.status).toBe(404);
    expect(daftarMini()).toEqual([f(K2, 1)]);
  });
});
