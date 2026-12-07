/**
 * Label per frame di UI (C1 + C3): status per frame di galeri, GET/PUT/DELETE `/frame/:klip/:nama/label`,
 * otorisasi, validasi (422/400/404/409), aturan gambar berlabel hanya bila label ada, DELETE memindahkan gambar
 * balik ke frame/ bila sudah hilang dari sana, audit `hapus_label`, dan tanpa jalur/URL di respons. Python `.venv`
 * nyata; semua di folder sementara (`latih/` nyata tidak tersentuh). Tanpa ffmpeg (gambar berupa byte palsu).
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
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { api } from '../../server/api';
import { AUDIT_ACTIONS, audit } from '../../server/audit';
import { db } from '../../server/db';
import { auditLog } from '../../server/db/schema';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import { dirBerlabel, dirFrame, dirFrameMeta, siapkanFolder } from '../../server/latih/jalur';
import {
  type AksiAuditAlat,
  gantiLayananLatih,
  jalurFfprobe,
  LayananLatih,
  layananLatih,
} from '../../server/latih/layanan';
import {
  AlatPython,
  jalurPython,
  type PemijahPython,
  pemijahPythonBun,
} from '../../server/latih/python';
import { pemijahRekamBun } from '../../server/latih/rekam';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const PY = jalurPython();
const adaPython =
  existsSync(PY) && existsSync(resolve(import.meta.dir, '../../../latih/alat_ui.py'));
const jalan = adaPython ? describe : describe.skip;
if (!adaPython) console.log('[latih/label] dilewati: Python .venv tidak ada');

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
const KGT = 'magelang_20261204-0900';
const f = (k: string, n: number) => `${k}_f${String(n).padStart(6, '0')}.jpg`;
const stem = (nama: string) => nama.slice(0, -4);

let dir = '';
let tahan: Promise<void> | null = null;
const pemijahTes: PemijahPython = (b, a, ms) =>
  tahan ? tahan.then(() => pemijahPythonBun(b, a, ms)) : pemijahPythonBun(b, a, ms);

const jLabel = (nama: string) => join(dirBerlabel(dir), 'labels', `${stem(nama)}.txt`);
const jGambarBl = (nama: string) => join(dirBerlabel(dir), 'images', nama);
const jFrame = (nama: string) => join(dirFrame(dir), nama);

function taruhFrame(klip: string, n: number, gt = false) {
  mkdirSync(dirFrameMeta(dir), { recursive: true });
  writeFileSync(jFrame(f(klip, n)), `JPG-${klip}-${n}`);
  writeFileSync(
    join(dirFrameMeta(dir), `${klip}.json`),
    JSON.stringify({ klip, kameraId: 'lt-a', gt, intervalDetik: 2.5, jumlah: n, diambil: '' }),
  );
}

/** Frame yang sudah berlabel (gambar + label) lewat berkas langsung, dengan/ tanpa salinan di frame/. */
function taruhBerlabel(klip: string, n: number, isi: string, diFrame = true) {
  const nama = f(klip, n);
  taruhFrame(klip, n);
  mkdirSync(join(dirBerlabel(dir), 'images'), { recursive: true });
  mkdirSync(join(dirBerlabel(dir), 'labels'), { recursive: true });
  writeFileSync(jGambarBl(nama), readFileSync(jFrame(nama)));
  writeFileSync(jLabel(nama), isi);
  if (!diFrame) rmSync(jFrame(nama), { force: true });
}

function reset() {
  rmSync(dirFrame(dir), { recursive: true, force: true });
  rmSync(dirBerlabel(dir), { recursive: true, force: true });
  siapkanFolder(dir);
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-label-'));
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
      konfig: () => ({
        kuotaByte: 1024 ** 3,
        umurJam: 48,
        umurGtHari: 14,
        hapusSetelahFrame: true,
      }),
      snapshotAktif: () => null,
      python: new AlatPython({ python: () => PY, pemijah: pemijahTes }),
      indonesia: () => [],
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
  reset();
});

afterAll(async () => {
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
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi, teks, header: r.headers };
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

const kotak1 = { kelas: 0, cx: 0.5, cy: 0.5, w: 0.2, h: 0.25 };

/** Aturan data: setiap gambar di berlabel/images punya label pasangan. */
function semuaGambarPunyaLabel() {
  const gam = join(dirBerlabel(dir), 'images');
  if (!existsSync(gam)) return true;
  return readdirSync(gam)
    .filter((n) => n.endsWith('.jpg'))
    .every((n) => existsSync(jLabel(n)));
}

describe('otorisasi', () => {
  test('anonim 401; user dan admin 403', async () => {
    reset();
    taruhFrame(K1, 1);
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const j = `/frame/${K1}/${f(K1, 1)}/label`;
    const rute: Array<[string, unknown?]> = [['GET'], ['PUT', { kosong: true }], ['DELETE']];
    for (const [m, b] of rute) {
      expect((await panggil(m, j, undefined, b)).status).toBe(401);
      expect((await panggil(m, j, user.cookie, b)).status).toBe(403);
      expect((await panggil(m, j, admin.cookie, b)).status).toBe(403);
    }
    expect(existsSync(jLabel(f(K1, 1)))).toBe(false);
  });
});

jalan('status label di galeri dan info frame', () => {
  test('belum, sudah, kosong per frame + kotak; infoFrame menghitung kosong', async () => {
    reset();
    taruhFrame(K1, 1); // belum
    taruhBerlabel(K1, 2, '0 0.500000 0.500000 0.200000 0.200000\n3 0.3 0.3 0.1 0.1\n');
    taruhBerlabel(K1, 3, ''); // kosong
    taruhBerlabel(K1, 4, '  \n\n'); // hanya spasi = kosong
    const sa = await pengguna('super');
    const r = await panggil('GET', `/frame/${K1}`, sa.cookie);
    expect(r.status).toBe(200);
    const per = Object.fromEntries(r.isi.frame.map((x: Isi) => [x.nama, x]));
    expect(per[f(K1, 1)]).toMatchObject({ status: 'belum', kotak: 0 });
    expect(per[f(K1, 2)]).toMatchObject({ status: 'sudah', kotak: 2 });
    expect(per[f(K1, 3)]).toMatchObject({ status: 'kosong', kotak: 0 });
    expect(per[f(K1, 4)]).toMatchObject({ status: 'kosong', kotak: 0 });
    const info = await panggil('GET', '/frame', sa.cookie);
    const k = info.isi.klip.find((x: Isi) => x.nama === K1);
    expect(k).toMatchObject({ jumlah: 4, berlabel: 3, kosong: 2 });
  });
});

jalan('GET label', () => {
  test('bentuk respons, kameraId dari meta, gt, tanpa jalur/URL', async () => {
    reset();
    taruhBerlabel(K1, 1, '2 0.500000 0.400000 0.200000 0.100000\n');
    taruhFrame(KGT, 1, true);
    const sa = await pengguna('super');
    const r = await panggil('GET', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie);
    expect(r.status).toBe(200);
    expect(r.isi).toEqual({
      status: 'sudah',
      kotak: [{ kelas: 2, cx: 0.5, cy: 0.4, w: 0.2, h: 0.1 }],
      gt: false,
      kameraId: 'lt-a',
    });
    expect(r.header.get('cache-control')).toContain('no-store');
    expect(r.teks).not.toContain(dir);
    expect(r.teks).not.toMatch(/https?:|rtsp:/);
    const b = await panggil('GET', `/frame/${KGT}/${f(KGT, 1)}/label`, sa.cookie);
    expect(b.isi).toMatchObject({ status: 'belum', kotak: [], gt: true });
  });

  test('400 nama tidak sah, 404 frame tidak ada', async () => {
    const sa = await pengguna('super');
    for (const j of [
      `/frame/${K1}/..%2f..%2fx/label`,
      `/frame/${K1}/bukan-frame.jpg/label`,
      `/frame/${K1}/${f(KGT, 1)}/label`,
      `/frame/..%2f/${f(K1, 1)}/label`,
    ]) {
      const r = await panggil('GET', j, sa.cookie);
      expect({ j, ok: [400, 404].includes(r.status) }).toEqual({ j, ok: true });
    }
    const r = await panggil('GET', `/frame/${K1}/bukan-frame.jpg/label`, sa.cookie);
    expect(r.status).toBe(400);
    expect(r.isi.code).toBe('NAMA_TIDAK_VALID');
    const t = await panggil('GET', `/frame/${K1}/${f(K1, 99)}/label`, sa.cookie);
    expect(t.status).toBe(404);
    expect(t.isi.code).toBe('FRAME_TIDAK_ADA');
  });
});

jalan('PUT label', () => {
  test('simpan kotak: format 6 desimal, gambar disalin, status, GET membaca', async () => {
    reset();
    taruhFrame(K1, 1);
    const sa = await pengguna('super');
    const nama = f(K1, 1);
    const r = await panggil('PUT', `/frame/${K1}/${nama}/label`, sa.cookie, {
      kotak: [kotak1, { kelas: 6, cx: 0.123456789, cy: 0.3, w: 0.1, h: 0.1 }],
    });
    expect(r.status).toBe(200);
    expect(r.isi).toEqual({ status: 'sudah', kotak: 2, gt: false });
    expect(r.header.get('cache-control')).toContain('no-store');
    expect(r.teks).not.toContain(dir);
    expect(readFileSync(jLabel(nama), 'utf8')).toBe(
      '0 0.500000 0.500000 0.200000 0.250000\n6 0.123457 0.300000 0.100000 0.100000\n',
    );
    expect(readFileSync(jGambarBl(nama), 'utf8')).toBe(readFileSync(jFrame(nama), 'utf8'));
    expect(semuaGambarPunyaLabel()).toBe(true);
    const g = await panggil('GET', `/frame/${K1}/${nama}/label`, sa.cookie);
    expect(g.isi.kotak[1]).toMatchObject({ kelas: 6, cx: 0.123457 });
    const gal = await panggil('GET', `/frame/${K1}`, sa.cookie);
    expect(gal.isi.frame[0]).toMatchObject({ status: 'sudah', kotak: 2, berlabel: true });
    // berkas sementara permintaan sudah dibersihkan
    const sisa = existsSync(join(dir, 'frame', '.sementara'))
      ? readdirSync(join(dir, 'frame', '.sementara')).filter((n) => n.startsWith('label-'))
      : [];
    expect(sisa).toEqual([]);
  });

  test('kosong: true menulis label kosong; ditimpa dengan kotak lalu kosong lagi', async () => {
    reset();
    taruhFrame(K1, 1);
    const sa = await pengguna('super');
    const nama = f(K1, 1);
    const j = `/frame/${K1}/${nama}/label`;
    expect((await panggil('PUT', j, sa.cookie, { kosong: true })).isi).toEqual({
      status: 'kosong',
      kotak: 0,
      gt: false,
    });
    expect(readFileSync(jLabel(nama), 'utf8')).toBe('');
    expect((await panggil('PUT', j, sa.cookie, { kotak: [kotak1] })).isi.status).toBe('sudah');
    expect(readFileSync(jLabel(nama), 'utf8')).toBe('0 0.500000 0.500000 0.200000 0.250000\n');
    expect((await panggil('PUT', j, sa.cookie, { kosong: true })).isi.status).toBe('kosong');
    expect(readFileSync(jLabel(nama), 'utf8')).toBe('');
  });

  test('klip GT: respons gt true dan klip_gt.json diperbarui', async () => {
    reset();
    taruhFrame(KGT, 1, true);
    const sa = await pengguna('super');
    const r = await panggil('PUT', `/frame/${KGT}/${f(KGT, 1)}/label`, sa.cookie, { kosong: true });
    expect(r.isi.gt).toBe(true);
    expect(JSON.parse(readFileSync(join(dirBerlabel(dir), 'klip_gt.json'), 'utf8'))).toContain(KGT);
  });

  test('422 untuk isi salah dan tidak menulis apa pun', async () => {
    reset();
    taruhFrame(K1, 1);
    const sa = await pengguna('super');
    const j = `/frame/${K1}/${f(K1, 1)}/label`;
    const kasus: Array<[unknown, string]> = [
      [{ kotak: [] }, 'LABEL_KOSONG_TANPA_TANDA'],
      [{}, 'LABEL_KOSONG_TANPA_TANDA'],
      [{ kosong: true, kotak: [kotak1] }, 'LABEL_KOSONG_TANPA_TANDA'],
      [{ kotak: [{ ...kotak1, kelas: 7 }] }, 'KELAS_SALAH'],
      [{ kotak: [{ ...kotak1, kelas: -1 }] }, 'KELAS_SALAH'],
      [{ kotak: [{ ...kotak1, kelas: 1.5 }] }, 'KELAS_SALAH'],
      [{ kotak: [{ ...kotak1, cx: 1.5 }] }, 'KOORDINAT_SALAH'],
      [{ kotak: [{ ...kotak1, w: 0 }] }, 'KOORDINAT_SALAH'],
      [{ kotak: [{ ...kotak1, cx: 0.95, w: 0.2 }] }, 'KOTAK_KELUAR_GAMBAR'],
      [{ kotak: Array.from({ length: 501 }, () => kotak1) }, 'TERLALU_BANYAK_KOTAK'],
    ];
    for (const [b, kode] of kasus) {
      const r = await panggil('PUT', j, sa.cookie, b);
      expect({ kode, status: r.status, code: r.isi.code }).toEqual({
        kode,
        status: 422,
        code: kode,
      });
      expect(typeof r.isi.error).toBe('string');
    }
    expect(existsSync(jLabel(f(K1, 1)))).toBe(false);
    expect(existsSync(jGambarBl(f(K1, 1)))).toBe(false);
  });

  test('404 frame tidak ada, 400 nama tidak sah', async () => {
    reset();
    const sa = await pengguna('super');
    const t = await panggil('PUT', `/frame/${K1}/${f(K1, 5)}/label`, sa.cookie, { kosong: true });
    expect(t.status).toBe(404);
    expect(t.isi.code).toBe('FRAME_TIDAK_ADA');
    const b = await panggil('PUT', `/frame/${K1}/..%2fx.jpg/label`, sa.cookie, { kosong: true });
    expect([400, 404]).toContain(b.status);
    expect(existsSync(join(dirBerlabel(dir), 'labels'))).toBe(false);
  });

  test('409 TUGAS_BERJALAN saat dataset berjalan, lalu normal setelah selesai', async () => {
    reset();
    taruhFrame(K1, 1);
    taruhBerlabel(K1, 2, '0 0.5 0.5 0.1 0.1\n');
    const sa = await pengguna('super');
    let lepas: () => void = () => {};
    tahan = new Promise<void>((ok) => {
      lepas = ok;
    });
    const dataset = panggil('POST', '/dataset', sa.cookie, { peranGrup: {} });
    await new Promise((r) => setTimeout(r, 100));
    try {
      const r = await panggil('PUT', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie, {
        kosong: true,
      });
      expect(r.status).toBe(409);
      expect(r.isi.code).toBe('TUGAS_BERJALAN');
      expect(existsSync(jLabel(f(K1, 1)))).toBe(false);
      const h = await panggil('DELETE', `/frame/${K1}/${f(K1, 2)}/label`, sa.cookie);
      expect(h.status).toBe(409);
      expect(existsSync(jLabel(f(K1, 2)))).toBe(true);
    } finally {
      tahan = null;
      lepas();
      await dataset;
    }
    const ok = await panggil('PUT', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie, { kosong: true });
    expect(ok.status).toBe(200);
  });

  test('409 simpan dan hapus label saat ambil frame klip yang sama berjalan; klip lain tetap boleh', async () => {
    reset();
    taruhFrame(K1, 1);
    taruhBerlabel(K1, 2, '0 0.5 0.5 0.1 0.1\n');
    taruhFrame(KGT, 1);
    const sa = await pengguna('super');
    const pengambil = layananLatih().frame;
    Object.defineProperty(pengambil, 'namaAktif', { get: () => K1, configurable: true });
    try {
      const p = await panggil('PUT', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie, { kosong: true });
      expect(p.status).toBe(409);
      expect(p.isi.code).toBe('TUGAS_BERJALAN');
      expect(existsSync(jLabel(f(K1, 1)))).toBe(false);
      const h = await panggil('DELETE', `/frame/${K1}/${f(K1, 2)}/label`, sa.cookie);
      expect(h.status).toBe(409);
      expect(existsSync(jLabel(f(K1, 2)))).toBe(true);
      const lain = await panggil('PUT', `/frame/${KGT}/${f(KGT, 1)}/label`, sa.cookie, {
        kosong: true,
      });
      expect(lain.status).toBe(200);
    } finally {
      delete (pengambil as unknown as Record<string, unknown>).namaAktif;
    }
  });

  test('409 hapus frame terpilih saat simpan label berjalan', async () => {
    reset();
    taruhFrame(K1, 1);
    taruhFrame(K1, 2);
    const sa = await pengguna('super');
    let lepas: () => void = () => {};
    tahan = new Promise<void>((ok) => {
      lepas = ok;
    });
    const simpan = panggil('PUT', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie, { kosong: true });
    await new Promise((r) => setTimeout(r, 100));
    try {
      const h = await panggil('POST', `/frame/${K1}/hapus`, sa.cookie, { nama: [f(K1, 2)] });
      expect(h.status).toBe(409);
      expect(h.isi.code).toBe('TUGAS_BERJALAN');
      expect(existsSync(jFrame(f(K1, 2)))).toBe(true);
    } finally {
      tahan = null;
      lepas();
      expect((await simpan).status).toBe(200);
    }
  });

  test('simpan bersamaan diantrekan dan semuanya berhasil', async () => {
    reset();
    for (let i = 1; i <= 4; i++) taruhFrame(K1, i);
    const sa = await pengguna('super');
    const hasil = await Promise.all(
      [1, 2, 3, 4].map((i) =>
        panggil('PUT', `/frame/${K1}/${f(K1, i)}/label`, sa.cookie, { kotak: [kotak1] }),
      ),
    );
    expect(hasil.map((h) => h.status)).toEqual([200, 200, 200, 200]);
    expect(semuaGambarPunyaLabel()).toBe(true);
  });
});

jalan('DELETE label', () => {
  test('hapus gambar berlabel lalu label bila frame/ masih ada; audit; status belum', async () => {
    reset();
    taruhBerlabel(K1, 1, '0 0.5 0.5 0.1 0.1\n');
    const sa = await pengguna('super');
    const nama = f(K1, 1);
    const r = await panggil('DELETE', `/frame/${K1}/${nama}/label`, sa.cookie);
    expect(r.status).toBe(200);
    expect(r.isi).toEqual({ status: 'belum' });
    expect(r.header.get('cache-control')).toContain('no-store');
    expect(existsSync(jLabel(nama))).toBe(false);
    expect(existsSync(jGambarBl(nama))).toBe(false);
    expect(existsSync(jFrame(nama))).toBe(true);
    expect(semuaGambarPunyaLabel()).toBe(true);
    expect(await jumlahAudit(AUDIT_ACTIONS.LATIH_HAPUS_LABEL, nama)).toBe(1);
    const g = await panggil('GET', `/frame/${K1}/${nama}/label`, sa.cookie);
    expect(g.isi).toMatchObject({ status: 'belum', kotak: [] });
  });

  test('frame/ sudah hilang: gambar berlabel dipindah balik, bukan dihapus', async () => {
    reset();
    taruhBerlabel(K1, 1, '0 0.5 0.5 0.1 0.1\n', false);
    const sa = await pengguna('super');
    const nama = f(K1, 1);
    expect(existsSync(jFrame(nama))).toBe(false);
    const r = await panggil('DELETE', `/frame/${K1}/${nama}/label`, sa.cookie);
    expect(r.status).toBe(200);
    expect(readFileSync(jFrame(nama), 'utf8')).toBe(`JPG-${K1}-1`);
    expect(existsSync(jGambarBl(nama))).toBe(false);
    expect(existsSync(jLabel(nama))).toBe(false);
    const gal = await panggil('GET', `/frame/${K1}`, sa.cookie);
    expect(gal.isi.frame[0]).toMatchObject({
      nama,
      status: 'belum',
      berlabel: false,
      diFrame: true,
    });
  });

  test('frame belum berlabel: idempoten; tidak ada sama sekali: 404; nama tidak sah: 400', async () => {
    reset();
    taruhFrame(K1, 1);
    const sa = await pengguna('super');
    const ok = await panggil('DELETE', `/frame/${K1}/${f(K1, 1)}/label`, sa.cookie);
    expect(ok.isi).toEqual({ status: 'belum' });
    expect(existsSync(jFrame(f(K1, 1)))).toBe(true);
    const t = await panggil('DELETE', `/frame/${K1}/${f(K1, 9)}/label`, sa.cookie);
    expect(t.status).toBe(404);
    expect(t.isi.code).toBe('FRAME_TIDAK_ADA');
    const b = await panggil('DELETE', `/frame/${K1}/bukan.jpg/label`, sa.cookie);
    expect(b.status).toBe(400);
  });
});
