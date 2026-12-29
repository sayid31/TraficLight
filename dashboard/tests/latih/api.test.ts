/**
 * API alat latih (`/api/app/latih`): hanya super-admin (anonim 401, user/admin 403), galat `{error, code}`,
 * rekam dari sumber suntikan (tanpa CCTV), progres, daftar klip + kuota, hapus klip, validasi `:nama` (traversal),
 * audit tercatat, dan jalur sumber (diperlakukan rahasia) tidak muncul di respons maupun log.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { eq } from 'drizzle-orm';
import { api } from '../../server/api';
import { AUDIT_ACTIONS, audit } from '../../server/audit';
import { db } from '../../server/db';
import { auditLog } from '../../server/db/schema';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import { lepasKunci } from '../../server/deteksi/kunci-kamera';
import { dirRekaman } from '../../server/latih/jalur';
import { gantiLayananLatih, jalurFfprobe, LayananLatih } from '../../server/latih/layanan';
import { PROTOKOL_JARINGAN, pemijahRekamBun } from '../../server/latih/rekam';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const ffmpeg = jalurFfmpeg();
const KLIP = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const ada = Boolean((Bun.which(ffmpeg) || existsSync(ffmpeg)) && existsSync(KLIP));
const jalan = ada ? describe : describe.skip;
if (!ada)
  console.log('[latih/api] bagian rekam dilewati: ffmpeg atau riset/asset/clip_60s.mp4 tidak ada');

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
let sumber = '';
const jam = Date.UTC(2026, 11, 1, 10, 15);

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-api-'));
  bahan = mkdtempSync(join(tmpdir(), 'RAHASIA-api-'));
  sumber = join(bahan, 'RAHASIA-sumber-api.mp4');
  if (ada)
    Bun.spawnSync([
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      KLIP,
      '-t',
      '6',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-y',
      sumber,
    ]);
  gantiLayananLatih(
    new LayananLatih({
      dir,
      urlUntuk: (id) => (id === 'lt-a' ? sumber : null),
      lokasi: (id) => (id === 'lt-a' ? 'magelang' : null),
      privasi: () => null,
      ffmpeg: jalurFfmpeg,
      ffprobe: () => jalurFfprobe(),
      pemijah: pemijahRekamBun,
      protokol: `file,${PROTOKOL_JARINGAN}`,
      konfig: () => ({
        kuotaByte: 1024 * 1024 * 1024,
        umurJam: 48,
        umurGtHari: 14,
        hapusSetelahFrame: true,
      }),
      snapshotAktif: () => null,
      log: (pesan, meta) => {
        semuaLog.push(`${pesan} ${JSON.stringify(meta ?? {})}`);
      },
      sekarang: () => jam,
      durasiMin: 3,
      audit(e) {
        void audit({
          actor: e.konteks.actor,
          headers: e.konteks.headers,
          action: e.aksi === 'rekam' ? AUDIT_ACTIONS.LATIH_REKAM : AUDIT_ACTIONS.LATIH_REKAM_BATAL,
          targetType: 'klip',
          targetId: String(e.meta.nama),
          summary: `Rekam ${String(e.meta.nama)}`,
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

afterEach(() => lepasKunci('rekam'));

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

const panggil = async (method: string, jalur: string, cookie?: string, body?: unknown) => {
  const r = await api.handle(
    new Request(`http://localhost/api/app/latih${jalur}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  const teks = await r.text();
  semuaRespons.push(teks);
  // biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
  type Isi = Record<string, any>;
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi };
};

async function tunggu<T>(f: () => Promise<T>, ok: (v: T) => boolean, maksMs = 20000): Promise<T> {
  const t0 = Date.now();
  let v = await f();
  while (!ok(v) && Date.now() - t0 < maksMs) {
    await new Promise((r) => setTimeout(r, 50));
    v = await f();
  }
  return v;
}

async function baris(aksi: string, targetId: string) {
  return tunggu(
    () => db.select().from(auditLog).where(eq(auditLog.targetId, targetId)),
    (b) => b.some((x) => x.action === aksi),
    3000,
  ).then((b) => b.filter((x) => x.action === aksi));
}

describe('otorisasi', () => {
  test('anonim 401; user dan admin 403 di semua rute', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const rute: Array<[string, string, unknown?]> = [
      ['GET', '/klip'],
      ['POST', '/rekam', { kameraId: 'lt-a', durasiDetik: 60 }],
      ['GET', '/tugas'],
      ['POST', '/tugas/batal'],
      ['DELETE', '/klip/magelang_20261201-1715'],
    ];
    for (const [m, j, b] of rute) {
      const a = await panggil(m, j, undefined, b);
      expect([m, j, a.status]).toEqual([m, j, 401]);
      for (const c of [user.cookie, admin.cookie]) {
        const r = await panggil(m, j, c, b);
        expect([m, j, r.status]).toEqual([m, j, 403]);
        expect(r.isi).toMatchObject({ code: 'FORBIDDEN' });
        expect(typeof r.isi.error).toBe('string');
      }
    }
    expect(existsSync(join(dir, 'rekaman'))).toBe(false); // 403 tidak menyentuh disk
  });
});

describe('validasi super-admin', () => {
  test('klip kosong, kamera tidak ada 404, durasi/isian buruk 422, nama traversal 400/404 tanpa menghapus', async () => {
    const sa = await pengguna('super');
    const k = await panggil('GET', '/klip', sa.cookie);
    expect(k.status).toBe(200);
    expect(k.isi).toMatchObject({
      klip: [],
      kuota: { terpakaiByte: 0, penuh: false },
      pengaturan: { umurJam: 48, umurGtHari: 14, hapusSetelahFrame: true },
      tugas: null,
    });
    const t = await panggil('GET', '/tugas', sa.cookie);
    expect(t).toMatchObject({ status: 200, isi: { tugas: null } });
    expect(await panggil('POST', '/tugas/batal', sa.cookie)).toMatchObject({
      status: 200,
      isi: { dibatalkan: false },
    });
    const tidakAda = await panggil('POST', '/rekam', sa.cookie, { kameraId: 'x', durasiDetik: 60 });
    expect(tidakAda).toMatchObject({ status: 404, isi: { code: 'KAMERA_TIDAK_ADA' } });
    const pendek = await panggil('POST', '/rekam', sa.cookie, { kameraId: 'lt-a', durasiDetik: 1 });
    expect(pendek).toMatchObject({ status: 422, isi: { code: 'DURASI_TIDAK_VALID' } });
    const buruk = await panggil('POST', '/rekam', sa.cookie, { kameraId: 5 });
    expect(buruk).toMatchObject({ status: 422, isi: { code: 'VALIDATION' } });

    mkdirSync(dirRekaman(dir), { recursive: true });
    const luar = join(dir, 'penting_20261201-1715.mp4');
    const dalam = join(dirRekaman(dir), 'penting_20261201-1715.mp4');
    writeFileSync(luar, 'x');
    writeFileSync(dalam, 'x');
    for (const nama of [
      '..%2Fpenting_20261201-1715',
      '..%2F..%2Fetc%2Fpasswd',
      'a.b',
      '%2e%2e',
      'A_20261201-1715',
    ]) {
      const r = await panggil('DELETE', `/klip/${nama}`, sa.cookie);
      expect([nama, [400, 404].includes(r.status)]).toEqual([nama, true]);
      expect(r.isi).toHaveProperty('code');
    }
    expect(existsSync(luar)).toBe(true);
    expect(existsSync(dalam)).toBe(true);
    const hilang = await panggil('DELETE', '/klip/magelang_20200101-0000', sa.cookie);
    expect(hilang).toMatchObject({ status: 404, isi: { code: 'KLIP_TIDAK_ADA' } });
    rmSync(luar);
    rmSync(dalam);
  });
});

jalan('rekam lewat API (sumber suntikan)', () => {
  test('rekam -> progres -> daftar -> hapus; audit tercatat; jalur rahasia tidak bocor', async () => {
    const sa = await pengguna('super');
    const mulai = await panggil('POST', '/rekam', sa.cookie, {
      kameraId: 'lt-a',
      durasiDetik: 3,
      hitunganManual: true,
    });
    expect(mulai.status).toBe(202);
    const nama = mulai.isi.tugas.nama as string;
    expect(nama).toBe('magelang_20261201-1715');
    // tugas kedua selagi berjalan: 409 (bila masih berjalan) — setelah selesai 202 lagi, jadi hanya cek bila belum selesai
    const lagi = await panggil('POST', '/rekam', sa.cookie, { kameraId: 'lt-a', durasiDetik: 3 });
    if (lagi.status !== 202)
      expect(lagi).toMatchObject({ status: 409, isi: { code: 'TUGAS_BERJALAN' } });

    const akhir = await tunggu(
      () => panggil('GET', '/tugas', sa.cookie),
      (r) => ['selesai', 'gagal', 'dibatalkan'].includes(r.isi.tugas?.keadaan),
    );
    if (lagi.status === 202) {
      // tugas kedua ikut selesai: tunggu supaya tidak mengganggu tes lain
      await tunggu(
        () => panggil('GET', '/tugas', sa.cookie),
        (r) =>
          ['selesai', 'gagal'].includes(r.isi.tugas?.keadaan) && r.isi.tugas.nama !== undefined,
      );
    }
    expect(akhir.isi.tugas).toMatchObject({ keadaan: expect.stringMatching(/selesai|gagal/) });
    const k = await tunggu(
      () => panggil('GET', '/klip', sa.cookie),
      (r) =>
        r.isi.tugas !== null &&
        !['menyambung', 'merekam', 'memproses'].includes(r.isi.tugas.keadaan),
    );
    const klip = k.isi.klip.find((x: { nama: string }) => x.nama === nama);
    expect(klip).toMatchObject({
      nama,
      gt: true,
      kameraId: 'lt-a',
      dikelola: true,
      frameDiambil: false,
      privasi: false,
    });
    expect(klip.ukuranByte > 1000).toBe(true);
    expect(k.isi.kuota.terpakaiByte > 1000).toBe(true);

    const rekam = await baris(AUDIT_ACTIONS.LATIH_REKAM, nama);
    expect(rekam).toHaveLength(1);
    expect(rekam[0]?.meta).toMatchObject({
      kameraId: 'lt-a',
      durasiDetik: 3,
      hitunganManual: true,
    });
    expect(rekam[0]?.actorId).toBe(sa.id);

    const del = await panggil('DELETE', `/klip/${nama}`, sa.cookie);
    expect(del).toMatchObject({ status: 200, isi: { dihapus: nama } });
    expect(existsSync(join(dirRekaman(dir), `${nama}.mp4`))).toBe(false);
    const hapus = await baris(AUDIT_ACTIONS.LATIH_HAPUS_KLIP, nama);
    expect(hapus).toHaveLength(1);
    expect(hapus[0]?.actorId).toBe(sa.id);

    const teks = `${semuaRespons.join('\n')}\n${semuaLog.join('\n')}\n${JSON.stringify(rekam)}\n${JSON.stringify(hapus)}`;
    for (const rahasia of [sumber, 'RAHASIA-sumber-api', 'RAHASIA-api-', bahan])
      expect(teks).not.toContain(rahasia);
  });

  test('batal lewat API: tugas dibatalkan, audit rekam_batal, tidak ada klip', async () => {
    const sa = await pengguna('super');
    const m = await panggil('POST', '/rekam', sa.cookie, { kameraId: 'lt-a', durasiDetik: 3 });
    expect([202, 409]).toContain(m.status);
    if (m.status !== 202) return;
    const b = await panggil('POST', '/tugas/batal', sa.cookie);
    // bila ffmpeg sudah selesai sebelum batal, dibatalkan = false (balapan sah pada klip pendek)
    if (b.isi.dibatalkan) {
      const t = await tunggu(
        () => panggil('GET', '/tugas', sa.cookie),
        (r) => r.isi.tugas?.keadaan === 'dibatalkan',
      );
      expect(t.isi.tugas.keadaan).toBe('dibatalkan');
      expect(await baris(AUDIT_ACTIONS.LATIH_REKAM_BATAL, m.isi.tugas.nama)).toHaveLength(1);
    }
    await tunggu(
      () => panggil('GET', '/tugas', sa.cookie),
      (r) => !['menyambung', 'merekam', 'memproses'].includes(r.isi.tugas?.keadaan),
    );
  });
});
