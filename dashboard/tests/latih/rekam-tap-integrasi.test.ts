/**
 * Integrasi rekam menumpang dengan ffmpeg NYATA tetapi sumber lokal: salinan H.264 `riset/asset/clip_60s.mp4` (jenis
 * `berkas`) dijadikan fMP4 seperti ffmpeg hulu live, dipisah `PemisahFmp4`, lalu disalurkan lewat `TapRekam` ke
 * `PerekamKlip` (ffmpeg rekam dari pipe). Tanpa CCTV, tanpa jaringan. Dilewati bila ffmpeg/klip tidak ada.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import { PemisahFmp4 } from '../../server/deteksi/fmp4';
import type { TapHulu } from '../../server/deteksi/tap-hulu';
import { jalurKlip } from '../../server/latih/jalur';
import { jalurFfprobe } from '../../server/latih/layanan';
import {
  bacaMeta,
  type KonteksRekam,
  PerekamKlip,
  pemijahRekamBun,
} from '../../server/latih/rekam';

const ffmpeg = jalurFfmpeg();
const ada = Boolean(Bun.which(ffmpeg) || existsSync(ffmpeg));
const KLIP = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const adaKlip = existsSync(KLIP);
const jalan = ada && adaKlip ? describe : describe.skip;
if (!ada) console.log('[latih/rekam-tap-integrasi] dilewati: ffmpeg tidak ada');
if (!adaKlip)
  console.log('[latih/rekam-tap-integrasi] dilewati: riset/asset/clip_60s.mp4 tidak ada');

const KONTEKS: KonteksRekam = { actor: null };
let bahan = '';
let dir = '';
let SUMBER_H264 = '';

beforeAll(() => {
  bahan = mkdtempSync(join(tmpdir(), 'tap-bahan-'));
  dir = mkdtempSync(join(tmpdir(), 'tap-latih-'));
  if (!(ada && adaKlip)) return;
  SUMBER_H264 = join(bahan, 'sumber-h264.mp4');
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
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-g',
    '15',
    '-pix_fmt',
    'yuv420p',
    '-y',
    SUMBER_H264,
  ]);
});
afterAll(() => {
  rmSync(bahan, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

/** Seperti ffmpeg hulu: salin video ke fMP4 di stdout (tanpa pacing; seluruh klip dikirim cepat). */
async function alirkan(
  sumber: string,
  tap: TapHulu,
  potongSetelah?: number,
  akhiriLive = true,
): Promise<void> {
  const p = Bun.spawn(
    [
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      sumber,
      '-an',
      '-c',
      'copy',
      '-movflags',
      'frag_keyframe+empty_moov+default_base_moof',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { stdout: 'pipe', stderr: 'ignore' },
  );
  const pisah = new PemisahFmp4();
  let n = 0;
  for await (const c of p.stdout) {
    const h = pisah.push(c);
    if (h.init) tap.init(h.init);
    for (const f of h.fragmen) {
      tap.fragmen(f);
      n++;
      if (potongSetelah !== undefined && n >= potongSetelah) {
        p.kill();
        tap.selesai();
        return;
      }
    }
  }
  if (akhiriLive) tap.selesai();
}

function perekam(adaPrivasi = false): { p: PerekamKlip; tap: () => TapHulu } {
  let tap: TapHulu | null = null;
  const p = new PerekamKlip({
    dir,
    urlUntuk: () => {
      throw new Error('mode menumpang tidak boleh meminta alamat');
    },
    lokasi: () => 'magelang',
    privasi: () =>
      adaPrivasi
        ? {
            kotak: [{ x: 0.1, y: 0.1, lebar: 0.3, tinggi: 0.3 }],
            lingkaran: [{ x: 0.7, y: 0.6, r: 0.1 }],
          }
        : null,
    ffmpeg: () => ffmpeg,
    ffprobe: () => jalurFfprobe(),
    pemijah: pemijahRekamBun,
    konfig: () => ({
      kuotaByte: 1024 ** 3,
      umurJam: 48,
      umurGtHari: 14,
      hapusSetelahFrame: true,
    }),
    terpakaiByte: () => 0,
    snapshotAktif: () => null,
    pasangTap: (_id, t) => {
      tap = t;
      return { ok: true, lepas: () => {} };
    },
    durasiMin: 3,
    jedaBatalMs: 3000,
  });
  return { p, tap: () => tap as unknown as TapHulu };
}

jalan('rekam menumpang dengan ffmpeg nyata (sumber berkas)', () => {
  test('klip jadi dari fMP4 hulu: ok, durasi mendekati yang diminta, bisa dibaca ffprobe', async () => {
    const { p, tap } = perekam();
    const s = p.mulai('cam-a', 4, false, KONTEKS);
    expect(s.mode).toBe('menumpang');
    // Live tetap berjalan (tanpa selesai): ffmpeg rekam berhenti sendiri di batas `-t`.
    await alirkan(SUMBER_H264, tap(), undefined, false);
    await p.menunggu();
    expect(p.status()).toMatchObject({ keadaan: 'selesai', kode: null });
    const meta = bacaMeta(jalurKlip(dir, s.nama).json);
    expect(meta?.status).toBe('ok');
    expect(meta?.durasiDetik).toBeGreaterThan(2);
    expect(meta?.durasiDetik).toBeLessThanOrEqual(4.5);
    expect(readFileSync(jalurKlip(dir, s.nama).mp4).length).toBeGreaterThan(1000);
  }, 60_000);

  test('dengan area privasi: drawbox + libx264 + -threads 2 dari pipa; klip ok dan durasi wajar', async () => {
    const { p, tap } = perekam(true);
    const s = p.mulai('cam-a', 4, false, KONTEKS);
    expect(s.mode).toBe('menumpang');
    await alirkan(SUMBER_H264, tap(), undefined, false);
    await p.menunggu();
    expect(p.status()).toMatchObject({ keadaan: 'selesai', kode: null });
    const meta = bacaMeta(jalurKlip(dir, s.nama).json);
    expect(meta?.status).toBe('ok');
    expect(meta?.privasi).toBe(true);
    expect(meta?.durasiDetik).toBeGreaterThan(2);
    expect(meta?.durasiDetik).toBeLessThanOrEqual(4.5);
    expect(readFileSync(jalurKlip(dir, s.nama).mp4).length).toBeGreaterThan(1000);
  }, 60_000);

  test('live berhenti di tengah: klip terpotong tetapi diterima (>= 50% durasi)', async () => {
    const { p, tap } = perekam();
    const s = p.mulai('cam-a', 8, false, KONTEKS);
    // Sumber 8 detik, GOP 15 frame: potong sesudah sebagian besar fragmen terkirim.
    const frag = Math.floor((8 * 30) / 15 / 2) + 3;
    await alirkan(SUMBER_H264, tap(), frag);
    await p.menunggu();
    const st = p.status();
    const meta = bacaMeta(jalurKlip(dir, s.nama).json);
    expect(st?.keadaan).toBe('selesai');
    expect(meta?.status).toBe('terpotong');
    expect(meta?.durasiDetik).toBeGreaterThanOrEqual(4);
    expect(meta?.durasiDetik).toBeLessThan(8);
  }, 60_000);
});
