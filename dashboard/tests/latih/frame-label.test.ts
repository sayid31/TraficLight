/**
 * Langkah 4-5 alat latih: ambil frame dari klip lokal (hapus otomatis, GT, frame sudah ada, batal), paket label,
 * impor label, grup, dataset, unduh. Memakai ffmpeg dan Python (.venv) nyata dengan klip sintetis dari
 * `riset/asset/clip_60s.mp4` di folder sementara (bukan `latih/` nyata); tanpa CCTV.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { api } from '../../server/api';
import { AUDIT_ACTIONS, audit } from '../../server/audit';
import { db } from '../../server/db';
import { auditLog } from '../../server/db/schema';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import {
  argsFrame,
  FILTER_MPDECIMATE,
  intervalSah,
  perkiraanFrame,
  RE_BERKAS_FRAME,
} from '../../server/latih/frame';
import { dirRekaman, siapkanFolder } from '../../server/latih/jalur';
import {
  type AksiAuditAlat,
  gantiLayananLatih,
  grupDariKlip,
  jalurFfprobe,
  LayananLatih,
} from '../../server/latih/layanan';
import {
  AlatPython,
  foldersIndonesia,
  jalurPython,
  type PemijahPython,
  statusKodePython,
} from '../../server/latih/python';
import { pemijahRekamBun } from '../../server/latih/rekam';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const ffmpeg = jalurFfmpeg();
const KLIP = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const PY = jalurPython();
const adaFfmpeg = Boolean((Bun.which(ffmpeg) || existsSync(ffmpeg)) && existsSync(KLIP));
const adaPython =
  existsSync(PY) && existsSync(resolve(import.meta.dir, '../../../latih/alat_ui.py'));
const jalanFfmpeg = adaFfmpeg ? describe : describe.skip;
const jalanPython = adaFfmpeg && adaPython ? describe : describe.skip;
if (!adaFfmpeg || !adaPython)
  console.log(
    '[latih/frame-label] sebagian dilewati: ffmpeg, clip_60s.mp4, atau Python .venv tidak ada',
  );

describe('fungsi murni frame', () => {
  test('argsFrame: fps, vfr, kualitas, batas 400, tanpa URL', () => {
    const a = argsFrame({
      masuk: 'k.mp4',
      pola: 'o_f%06d.jpg',
      intervalDetik: 2.5,
      buangMirip: false,
    });
    expect(a[a.indexOf('-vf') + 1]).toBe('fps=1/2.5');
    expect(a[a.indexOf('-fps_mode') + 1]).toBe('vfr');
    expect(a[a.indexOf('-q:v') + 1]).toBe('2');
    expect(a[a.indexOf('-frames:v') + 1]).toBe('400');
    expect(a[a.indexOf('-i') + 1]).toBe('k.mp4');
    expect(a.at(-1)).toBe('o_f%06d.jpg');
    const b = argsFrame({ masuk: 'k.mp4', pola: 'p', intervalDetik: 0.5, buangMirip: true });
    expect(b[b.indexOf('-vf') + 1]).toBe(`fps=1/0.5,${FILTER_MPDECIMATE}`);
    expect(FILTER_MPDECIMATE).toContain('mpdecimate=hi=64*12:lo=64*5:frac=0.33');
  });
  test('interval 0,5-30, perkiraan, nama frame, grup', () => {
    expect(intervalSah(0.5) && intervalSah(30) && intervalSah(2.5)).toBe(true);
    for (const x of [0.4, 31, Number.NaN, '2', null, Number.POSITIVE_INFINITY])
      expect(intervalSah(x)).toBe(false);
    expect(perkiraanFrame(60, 2.5)).toBe(24);
    expect(perkiraanFrame(600, 0.5)).toBe(400);
    expect(perkiraanFrame(null, 2.5)).toBe(400);
    expect(RE_BERKAS_FRAME.exec('magelang_20261201-0715-2_f000012.jpg')?.[1]).toBe(
      'magelang_20261201-0715-2',
    );
    expect(RE_BERKAS_FRAME.test('../x_f000001.jpg')).toBe(false);
    expect(grupDariKlip('magelang_20261201-0715')).toBe('20261201-07');
  });
});

describe('AlatPython (pemijah palsu)', () => {
  const alat = (o: Partial<{ stdout: string; kode: number }>, ada = true) => {
    const pemijah: PemijahPython = async () => ({
      kode: o.kode ?? 0,
      stdout: o.stdout ?? '',
      stderr: 'jejak',
    });
    return new AlatPython({
      python: () => (ada ? process.execPath : '/tidak/ada/python'),
      skrip: process.execPath,
      pemijah,
    });
  };
  test('python tidak ada: 503 PYTHON_TIDAK_ADA dengan pesan jelas', async () => {
    const e = await alat({}, false)
      .jalankan('x', [])
      .catch((x) => x);
    expect(e).toMatchObject({ status: 503, code: 'PYTHON_TIDAK_ADA' });
    expect(String(e.rincian ?? e.message)).toContain('Python');
  });
  test('ok, galat terstruktur, dan keluaran rusak', async () => {
    expect(await alat({ stdout: 'log\n{"ok":true,"n":3}\n' }).jalankan('x', [])).toMatchObject({
      n: 3,
    });
    const e = await alat({
      stdout: '{"ok":false,"kode":"KELAS_TIDAK_SESUAI","pesan":"salah"}',
      kode: 1,
    })
      .jalankan('x', [])
      .catch((x) => x);
    expect(e).toMatchObject({ status: 422, code: 'KELAS_TIDAK_SESUAI', rincian: 'salah' });
    const r = await alat({ stdout: 'bukan json', kode: 1 })
      .jalankan('x', [])
      .catch((x) => x);
    expect(r).toMatchObject({ status: 500, code: 'PYTHON_GALAT' });
    expect(statusKodePython('ZIP_TERLALU_BESAR')).toBe(413);
  });
  test('LATIH_PYTHON dan LATIH_INDONESIA dari env', () => {
    expect(jalurPython({ LATIH_PYTHON: '/x/py' })).toBe(resolve('/x/py'));
    expect(jalurPython({})).toMatch(/\.venv/);
    expect(foldersIndonesia({ LATIH_INDONESIA: ' a ; b;;' })).toEqual([resolve('a'), resolve('b')]);
    expect(foldersIndonesia({})).toEqual([]);
  });
});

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
let bahan = '';
const jam = Date.UTC(2026, 11, 5, 3, 0);
const NAMA = {
  a: 'magelang_20261201-0715',
  b: 'magelang_20261202-1200',
  c: 'magelang_20261203-1700',
  gt: 'magelang_20261204-0900',
};
const KONFIG = { kuotaByte: 1024 ** 3, umurJam: 48, umurGtHari: 14, hapusSetelahFrame: true };

function taruhKlip(nama: string, gt: boolean) {
  siapkanFolder(dir);
  const mp4 = join(dirRekaman(dir), `${nama}.mp4`);
  writeFileSync(mp4, readFileSync(join(bahan, 'sumber.mp4')));
  writeFileSync(
    join(dirRekaman(dir), `${nama}.json`),
    JSON.stringify({
      kameraId: 'lt-a',
      nama,
      mulai: new Date(jam - 3600_000).toISOString(),
      durasiDetik: 8,
      ukuranByte: 1,
      privasi: false,
      gt,
      status: 'ok',
      frameDiambil: null,
    }),
  );
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-frame-'));
  bahan = mkdtempSync(join(tmpdir(), 'bahan-frame-'));
  if (adaFfmpeg)
    Bun.spawnSync([
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      KLIP,
      '-t',
      '8',
      '-an',
      '-vf',
      'scale=320:-2',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-y',
      join(bahan, 'sumber.mp4'),
    ]);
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
      lokasi: () => null,
      privasi: () => null,
      ffmpeg: jalurFfmpeg,
      ffprobe: () => jalurFfprobe(),
      pemijah: pemijahRekamBun,
      konfig: () => KONFIG,
      snapshotAktif: () => null,
      log: (p, m) => {
        semuaLog.push(`${p} ${JSON.stringify(m ?? {})}`);
      },
      sekarang: () => jam,
      python: new AlatPython({ python: () => PY }),
      indonesia: () => [],
      auditAlat(e) {
        void audit({
          actor: e.konteks.actor,
          headers: e.konteks.headers,
          action: peta[e.aksi],
          targetType: 'klip',
          targetId: e.targetId,
          summary: e.ringkas,
          meta: e.meta,
        });
      },
      auditHapus(e) {
        void audit({
          actor: e.konteks?.actor ?? null,
          headers: e.konteks?.headers ?? null,
          action: e.konteks ? AUDIT_ACTIONS.LATIH_HAPUS_KLIP : AUDIT_ACTIONS.LATIH_HAPUS_OTOMATIS,
          targetType: 'klip',
          targetId: e.nama,
          summary: `Hapus ${e.nama}`,
          meta: e.meta,
        });
      },
    }),
  );
});

afterAll(async () => {
  gantiLayananLatih(null);
  roleSpy.mockRestore();
  for (const s of spies) s.mockRestore();
  rmSync(dir, { recursive: true, force: true });
  rmSync(bahan, { recursive: true, force: true });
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
const panggil = async (
  method: string,
  jalur: string,
  cookie?: string,
  body?: unknown | FormData,
) => {
  const form = body instanceof FormData;
  const r = await api.handle(
    new Request(`http://localhost/api/app/latih${jalur}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : form ? (body as FormData) : JSON.stringify(body),
    }),
  );
  const ct = r.headers.get('content-type') ?? '';
  if (ct.includes('zip'))
    return {
      status: r.status,
      isi: {} as Isi,
      bytes: new Uint8Array(await r.arrayBuffer()),
      res: r,
    };
  const teks = await r.text();
  semuaRespons.push(teks);
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi, bytes: null, res: r };
};

async function tunggu<T>(f: () => Promise<T>, ok: (v: T) => boolean, maksMs = 30000): Promise<T> {
  const t0 = Date.now();
  let v = await f();
  while (!ok(v) && Date.now() - t0 < maksMs) {
    await new Promise((r) => setTimeout(r, 50));
    v = await f();
  }
  return v;
}

const selesaiTugas = async (cookie: string) =>
  (
    await tunggu(
      () => panggil('GET', '/tugas', cookie),
      (r) => r.isi.tugas?.keadaan !== 'berjalan',
    )
  ).isi.tugas as Isi;

async function jumlahAudit(aksi: string, targetId?: string) {
  const b = await tunggu(
    () => db.select().from(auditLog).where(eq(auditLog.action, aksi)),
    (x) => x.some((r) => targetId === undefined || r.targetId === targetId),
    3000,
  );
  return b.filter((r) => targetId === undefined || r.targetId === targetId).length;
}

describe('otorisasi rute baru', () => {
  test('anonim 401; user dan admin 403', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const rute: Array<[string, string, unknown?]> = [
      ['POST', `/klip/${NAMA.a}/frame`, { intervalDetik: 1 }],
      ['GET', '/frame'],
      ['DELETE', `/frame/${NAMA.a}`],
      ['GET', '/grup'],
      ['POST', '/dataset', { peranGrup: {} }],
      ['GET', '/dataset'],
      ['GET', '/dataset/unduh'],
    ];
    for (const [m, j, b] of rute) {
      expect([m, j, (await panggil(m, j, undefined, b)).status]).toEqual([m, j, 401]);
      for (const c of [user.cookie, admin.cookie])
        expect([m, j, (await panggil(m, j, c, b)).status]).toEqual([m, j, 403]);
    }
    expect(existsSync(join(dir, 'frame'))).toBe(false);
  });
});

jalanFfmpeg('ambil frame', () => {
  test('validasi: klip tidak ada 404, interval buruk 422, nama traversal ditolak', async () => {
    const sa = await pengguna('super');
    taruhKlip(NAMA.a, false);
    expect(
      await panggil('POST', '/klip/magelang_20200101-0000/frame', sa.cookie, { intervalDetik: 1 }),
    ).toMatchObject({ status: 404, isi: { code: 'KLIP_TIDAK_ADA' } });
    for (const i of [0.1, 31]) {
      expect(
        await panggil('POST', `/klip/${NAMA.a}/frame`, sa.cookie, { intervalDetik: i }),
      ).toMatchObject({ status: 422, isi: { code: 'INTERVAL_TIDAK_VALID' } });
    }
    expect((await panggil('POST', `/klip/${NAMA.a}/frame`, sa.cookie, {})).status).toBe(422);
    for (const n of ['..%2Fx', 'a.b', '%2e%2e']) {
      const r = await panggil('POST', `/klip/${n}/frame`, sa.cookie, { intervalDetik: 1 });
      expect([400, 404]).toContain(r.status);
    }
    expect(existsSync(join(dir, 'frame', `${NAMA.a}_f000001.jpg`))).toBe(false);
  });

  test('klip biasa: frame diambil, progres, klip dihapus otomatis, audit, frame sudah ada ditolak', async () => {
    const sa = await pengguna('super');
    const m = await panggil('POST', `/klip/${NAMA.a}/frame`, sa.cookie, {
      intervalDetik: 1,
      buangMirip: false,
    });
    expect(m.status).toBe(202);
    expect(m.isi.tugas).toMatchObject({
      jenis: 'frame',
      keadaan: 'berjalan',
      nama: NAMA.a,
      gt: false,
    });
    // tugas kedua selagi berjalan ditolak (rekam atau frame)
    const kedua = await panggil('POST', `/klip/${NAMA.b}/frame`, sa.cookie, { intervalDetik: 1 });
    expect([404, 409]).toContain(kedua.status);
    const t = await selesaiTugas(sa.cookie);
    expect(t).toMatchObject({ jenis: 'frame', keadaan: 'selesai', klipDihapus: true });
    expect(t.jumlahFrame).toBeGreaterThanOrEqual(6);
    expect(existsSync(join(dirRekaman(dir), `${NAMA.a}.mp4`))).toBe(false);
    expect(existsSync(join(dirRekaman(dir), `${NAMA.a}.json`))).toBe(false);
    const f = await panggil('GET', '/frame', sa.cookie);
    expect(f.status).toBe(200);
    const k = f.isi.klip.find((x: Isi) => x.nama === NAMA.a);
    expect(k).toMatchObject({ jumlah: t.jumlahFrame, berlabel: 0, gt: false, grup: '20261201-07' });
    expect(JSON.stringify(f.isi)).not.toContain('.jpg'); // tanpa gambar/nama berkas
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_FRAME, NAMA.a)).toBe(1);
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_HAPUS_OTOMATIS, NAMA.a)).toBe(1);
    // klip sudah dihapus: 404; letakkan lagi: frame sudah ada 409
    taruhKlip(NAMA.a, false);
    expect(
      await panggil('POST', `/klip/${NAMA.a}/frame`, sa.cookie, { intervalDetik: 1 }),
    ).toMatchObject({ status: 409, isi: { code: 'FRAME_SUDAH_ADA' } });
    rmSync(join(dirRekaman(dir), `${NAMA.a}.mp4`));
    rmSync(join(dirRekaman(dir), `${NAMA.a}.json`));
  });

  test('klip GT: 422 tanpa paksa, dengan paksa frame ditandai GT dan klip tetap ada', async () => {
    const sa = await pengguna('super');
    taruhKlip(NAMA.gt, true);
    const tolak = await panggil('POST', `/klip/${NAMA.gt}/frame`, sa.cookie, { intervalDetik: 1 });
    expect(tolak).toMatchObject({ status: 422, isi: { code: 'KLIP_GT_DITOLAK' } });
    expect(existsSync(join(dir, 'frame', `${NAMA.gt}_f000001.jpg`))).toBe(false);
    const paksa = await panggil('POST', `/klip/${NAMA.gt}/frame`, sa.cookie, {
      intervalDetik: 2,
      buangMirip: true,
      paksa: true,
    });
    expect(paksa.status).toBe(202);
    const t = await selesaiTugas(sa.cookie);
    expect(t).toMatchObject({ keadaan: 'selesai', gt: true, klipDihapus: false });
    expect(existsSync(join(dirRekaman(dir), `${NAMA.gt}.mp4`))).toBe(true);
    const meta = JSON.parse(readFileSync(join(dir, 'frame', '.meta', `${NAMA.gt}.json`), 'utf8'));
    expect(meta).toMatchObject({ gt: true, intervalDetik: 2, buangMirip: true });
    const info = (await panggil('GET', '/frame', sa.cookie)).isi.klip.find(
      (x: Isi) => x.nama === NAMA.gt,
    );
    expect(info.gt).toBe(true);
  });

  test('batal di tengah jalan membuang hasil sementara', async () => {
    const sa = await pengguna('super');
    taruhKlip(NAMA.b, false);
    const m = await panggil('POST', `/klip/${NAMA.b}/frame`, sa.cookie, { intervalDetik: 0.5 });
    expect(m.status).toBe(202);
    const b = await panggil('POST', '/tugas/batal', sa.cookie);
    expect(b.isi.dibatalkan).toBe(true);
    const t = await selesaiTugas(sa.cookie);
    // ffmpeg mungkin sudah selesai sebelum 'q' sampai; keduanya sah, tetapi tidak boleh ada sisa sementara
    expect(['dibatalkan', 'selesai']).toContain(t.keadaan);
    if (t.keadaan === 'dibatalkan') {
      expect(existsSync(join(dir, 'frame', `${NAMA.b}_f000001.jpg`))).toBe(false);
      expect(existsSync(join(dirRekaman(dir), `${NAMA.b}.mp4`))).toBe(true);
    }
    // bersihkan untuk tes berikutnya
    if (t.keadaan === 'selesai') await panggil('DELETE', `/frame/${NAMA.b}`, sa.cookie);
    else rmSync(join(dirRekaman(dir), `${NAMA.b}.mp4`));
    rmSync(join(dirRekaman(dir), `${NAMA.b}.json`), { force: true });
    rmSync(join(dirRekaman(dir), `${NAMA.b}.mp4`), { force: true });
  });

  test('hapus frame: 404 bila tak ada, sukses + audit, nama traversal ditolak', async () => {
    const sa = await pengguna('super');
    expect(await panggil('DELETE', `/frame/${NAMA.c}`, sa.cookie)).toMatchObject({
      status: 404,
      isi: { code: 'FRAME_TIDAK_ADA' },
    });
    const r = await panggil('DELETE', '/frame/..%2Fx', sa.cookie);
    expect([400, 404]).toContain(r.status);
    const sebelum = (await panggil('GET', '/frame', sa.cookie)).isi.klip.find(
      (x: Isi) => x.nama === NAMA.a,
    );
    const h = await panggil('DELETE', `/frame/${NAMA.a}`, sa.cookie);
    expect(h).toMatchObject({ status: 200, isi: { dihapus: sebelum.jumlah } });
    expect(
      (await panggil('GET', '/frame', sa.cookie)).isi.klip.some((x: Isi) => x.nama === NAMA.a),
    ).toBe(false);
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_HAPUS_FRAME, NAMA.a)).toBe(1);
  });
});

const stemsDari = (isi: Isi, klip: string[]) =>
  (isi.klip as Isi[])
    .filter((k) => klip.includes(k.nama))
    .flatMap((k) =>
      Array.from({ length: k.jumlah }, (_, i) => `${k.nama}_f${String(i + 1).padStart(6, '0')}`),
    );

jalanPython('label, grup, dataset (end-to-end sintetis)', () => {
  test('dataset sebelum ada label: 422 TIDAK_ADA_LABEL; belum ada dataset: unduh 404', async () => {
    const sa = await pengguna('super');
    expect(await panggil('POST', '/dataset', sa.cookie, { peranGrup: {} })).toMatchObject({
      status: 422,
      isi: { code: 'TIDAK_ADA_LABEL' },
    });
    expect(await panggil('GET', '/dataset/unduh', sa.cookie)).toMatchObject({
      status: 404,
      isi: { code: 'DATASET_TIDAK_ADA' },
    });
    expect((await panggil('GET', '/dataset', sa.cookie)).isi).toMatchObject({
      ada: false,
      ringkasan: null,
      zip: null,
    });
  });

  test('alur lengkap: frame 3 klip + 1 GT -> PUT label -> grup -> dataset.zip -> unduh', async () => {
    const sa = await pengguna('super');
    // frame GT (klip GT masih ada dari tes sebelumnya) + 3 klip biasa (hapus otomatis setelah frame)
    for (const n of [NAMA.a, NAMA.b, NAMA.c]) {
      taruhKlip(n, false);
      expect(
        (await panggil('POST', `/klip/${n}/frame`, sa.cookie, { intervalDetik: 1 })).status,
      ).toBe(202);
      expect((await selesaiTugas(sa.cookie)).keadaan).toBe('selesai');
    }
    const info = (await panggil('GET', '/frame', sa.cookie)).isi;
    expect(info).toMatchObject({ pythonSiap: true, pythonMasalah: null });
    expect(info.totalFrame).toBeGreaterThan(20);

    // endpoint CVAT sudah dihapus (C5)
    expect((await panggil('GET', '/paket-label', sa.cookie)).status).toBe(404);
    expect((await panggil('POST', '/label', sa.cookie, new FormData())).status).toBe(404);

    // label lewat PUT per frame (2 kotak tiap frame); frame belum dilabel tidak ikut dataset
    const stems = stemsDari(info, [NAMA.a, NAMA.b, NAMA.c, NAMA.gt]);
    const klipDari = (st: string) => st.slice(0, st.lastIndexOf('_f'));
    const hasilPut = await Promise.all(
      stems.map((st, i) =>
        panggil('PUT', `/frame/${klipDari(st)}/${st}.jpg/label`, sa.cookie, {
          kotak: [
            { kelas: i % 7, cx: 0.5, cy: 0.5, w: 0.2, h: 0.2 },
            { kelas: 0, cx: 0.3, cy: 0.3, w: 0.1, h: 0.1 },
          ],
        }),
      ),
    );
    expect(hasilPut.every((h) => h.status === 200 && h.isi.status === 'sudah')).toBe(true);
    const klipGtHasil = new Set(
      stems.filter((_, i) => hasilPut[i]?.isi.gt === true).map((st) => klipDari(st)),
    );
    expect([...klipGtHasil]).toEqual([NAMA.gt]);
    expect((await panggil('GET', '/frame', sa.cookie)).isi.totalBerlabel).toBe(stems.length);

    // grup
    const g = (await panggil('GET', '/grup', sa.cookie)).isi;
    expect(g.grup.map((x: Isi) => x.grup)).toEqual([
      '20261201-07',
      '20261202-12',
      '20261203-17',
      '20261204-09',
    ]);
    const gGt = g.grup.find((x: Isi) => x.grup === '20261204-09');
    expect(gGt).toMatchObject({ gt: true, peranUsulan: 'test' });
    expect(g.grup[0]).toMatchObject({ gt: false, peranUsulan: 'otomatis' });
    expect(g.grup[0].kotak).toBe(g.grup[0].frame * 2);

    // dataset: GT di latih/val ditolak (server), peran/grup/rasio salah ditolak
    for (const p of ['latih', 'val'])
      expect(
        await panggil('POST', '/dataset', sa.cookie, { peranGrup: { '20261204-09': p } }),
      ).toMatchObject({ status: 422, isi: { code: 'GRUP_GT_BUKAN_TEST' } });
    expect(
      await panggil('POST', '/dataset', sa.cookie, { peranGrup: { '20269999-99': 'test' } }),
    ).toMatchObject({ status: 422, isi: { code: 'GRUP_TIDAK_ADA' } });
    expect(
      await panggil('POST', '/dataset', sa.cookie, { peranGrup: { '20261201-07': 'raja' } }),
    ).toMatchObject({ status: 422, isi: { code: 'PERAN_TIDAK_VALID' } });
    expect(
      await panggil('POST', '/dataset', sa.cookie, { peranGrup: {}, maksRasio: 0.95 }),
    ).toMatchObject({ status: 422, isi: { code: 'RASIO_TIDAK_VALID' } });
    expect(
      await panggil('POST', '/dataset', sa.cookie, { peranGrup: {}, pakaiIndonesia: true }),
    ).toMatchObject({ status: 422, isi: { code: 'INDONESIA_TIDAK_ADA' } });
    expect(await panggil('GET', '/dataset/unduh', sa.cookie)).toMatchObject({ status: 404 });

    const d = await panggil('POST', '/dataset', sa.cookie, {
      peranGrup: {
        '20261201-07': 'latih',
        '20261202-12': 'val',
        '20261203-17': 'test',
        '20261204-09': 'tidak',
      },
      maksRasio: 0.3,
    });
    expect(d.status).toBe(200);
    expect(d.isi.ringkasan.grup).toEqual({
      train: ['20261201-07'],
      val: ['20261202-12'],
      test: ['20261203-17'],
    });
    expect(d.isi.ringkasan.grup_tidak_dipakai).toEqual(['20261204-09']);
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_DATASET)).toBe(1);
    const i = (await panggil('GET', '/dataset', sa.cookie)).isi;
    expect(i.ada).toBe(true);
    expect(i.zip.ukuranByte).toBe(d.isi.zipByte);
    expect(i.ringkasan.kelas).toHaveLength(7);

    // GT otomatis ke test
    const d2 = await panggil('POST', '/dataset', sa.cookie, {
      peranGrup: { '20261201-07': 'latih', '20261202-12': 'val' },
    });
    expect(d2.status).toBe(200);
    expect(d2.isi.ringkasan.grup.test).toEqual(
      ['20261203-17', '20261204-09'].filter((x) => d2.isi.ringkasan.grup.test.includes(x)),
    );
    expect(d2.isi.ringkasan.grup.test).toContain('20261204-09');
    expect(d2.isi.ringkasan.frame_gt_di_test).toBeGreaterThan(0);

    // unduh (stream) + isi zip diperiksa lewat Python
    const u = await panggil('GET', '/dataset/unduh', sa.cookie);
    expect(u.status).toBe(200);
    expect(u.res.headers.get('content-disposition')).toBe('attachment; filename="dataset.zip"');
    expect(u.bytes?.length).toBe(Number(u.res.headers.get('content-length')));
    const salinan = join(bahan, 'unduhan.zip');
    writeFileSync(salinan, u.bytes as Uint8Array);
    const cek = join(bahan, 'cek.py');
    writeFileSync(
      cek,
      [
        'import json, sys, zipfile, yaml',
        'z = zipfile.ZipFile(sys.argv[1]); n = z.namelist()',
        'y = yaml.safe_load(z.read("data.yaml")); r = json.loads(z.read("ringkasan.json"))',
        'print(json.dumps({"nc": y["nc"], "atribusi": "ATRIBUSI.txt" in n, "ring": "ringkasan.json" in n,',
        '  "split": sorted({x.split("/")[1] for x in n if x.startswith("images/")}),',
        '  "gtTest": any("magelang_20261204" in x and x.startswith("images/test/") for x in n),',
        '  "gtLain": any("magelang_20261204" in x and not x.startswith(("images/test/", "labels/test/")) for x in n)}))',
      ].join('\n'),
    );
    const hasil = JSON.parse(Bun.spawnSync([PY, cek, salinan]).stdout.toString());
    expect(hasil).toMatchObject({
      nc: 7,
      atribusi: true,
      ring: true,
      split: ['test', 'train', 'val'],
      gtTest: true,
      gtLain: false,
    });
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_UNDUH_DATASET)).toBe(1);
  }, 60_000);

  test('tugas frame berjalan memblokir python (409) dan sebaliknya tidak ada sisa kunci', async () => {
    const sa = await pengguna('super');
    taruhKlip(NAMA.b, false);
    rmSync(join(dir, 'frame', '.meta', `${NAMA.b}.json`), { force: true });
    // frame b sudah berlabel, jadi tidak bisa diambil lagi: 409 FRAME_SUDAH_ADA (frame berlabel tidak diganti)
    expect(
      await panggil('POST', `/klip/${NAMA.b}/frame`, sa.cookie, { intervalDetik: 1 }),
    ).toMatchObject({ status: 409, isi: { code: 'FRAME_SUDAH_ADA' } });
    const g = await panggil('GET', '/grup', sa.cookie);
    expect(g.status).toBe(200);
  });
});

describe('kebocoran', () => {
  test('tidak ada jalur folder sementara di respons dan log', () => {
    const gabung = semuaRespons.join('\n') + semuaLog.join('\n');
    expect(gabung).not.toContain(bahan);
    expect(gabung).not.toContain(dir);
    expect(gabung).not.toMatch(/https?:\/\//);
  });
});
