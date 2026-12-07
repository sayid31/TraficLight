/**
 * Pembuatan latar ujung-ke-ujung terhadap HLS UJI LOKAL (ffmpeg nyata, `Hls` nyata; TIDAK menyentuh CCTV nyata):
 * video abu-abu polos 160x96 -> latar 160x96 bernilai sama, hanya `latar.png` + `latar.json` yang ditulis (tanpa
 * segmen/video), kunci satu-kamera dilepas, alamat tidak muncul di status/log. Dilewati bila ffmpeg tidak ada.
 */
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dekodePng, jalurLatar, PembuatLatar } from '../../server/cctv/latar';
import { turunanRahasia } from '../../server/cctv/penyamaran';
import { Hls } from '../../server/deteksi/hls';
import { buatHlsUji, sajikanStatis } from '../../tools/hls-uji';

const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const uji = ffmpeg ? test : test.skip;
const KUNCI = 'KUNCIhlslatar81aa';
let dir = '';
let server: ReturnType<typeof sajikanStatis> | null = null;
let envFrame: string | undefined;
let envFfmpeg: string | undefined;

beforeAll(async () => {
  envFrame = process.env.FRAME_DIR;
  envFfmpeg = process.env.FFMPEG_PATH;
  dir = mkdtempSync(join(tmpdir(), 'cctv-latar-hls-'));
  process.env.FRAME_DIR = join(dir, 'frame');
  if (!ffmpeg) return;
  process.env.FFMPEG_PATH = ffmpeg;
  const sumber = join(dir, 'abu.mp4');
  const p = Bun.spawn(
    [
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x808080:s=160x96:r=10:d=4',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      sumber,
    ],
    { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
  );
  expect(await p.exited).toBe(0);
  const hls = join(dir, 'hls');
  mkdirSync(hls, { recursive: true });
  await buatHlsUji({ ffmpeg, masukan: sumber, keluarDir: join(hls, `live-${KUNCI}`) });
  server = sajikanStatis(hls, 0);
}, 120_000);

afterAll(() => {
  server?.stop(true);
  if (envFrame === undefined) delete process.env.FRAME_DIR;
  else process.env.FRAME_DIR = envFrame;
  if (envFfmpeg === undefined) delete process.env.FFMPEG_PATH;
  else process.env.FFMPEG_PATH = envFfmpeg;
  rmSync(dir, { recursive: true, force: true });
});

uji(
  'HLS lokal: latar 160x96 abu-abu, hanya latar.png + latar.json ditulis, kunci dilepas, tanpa alamat',
  async () => {
    const url = `http://127.0.0.1:${server?.port}/live-${KUNCI}/index.m3u8?token=${KUNCI}`;
    let kunci: string | null = null;
    const log: string[] = [];
    const p = new PembuatLatar(
      {
        adaKamera: () => true,
        sesiLive: () => null,
        dengarFrame: () => null,
        kunciAktif: () => kunci,
        setKunci: (id) => {
          kunci = id;
        },
        snapshotAktif: () => null,
        bukaSumber: (id, fpsMaks) => ({
          sumber: Hls({ url, label: id, fpsMaks, kapasitas: 1, kebijakan: 'terbaru' }),
          rahasia: turunanRahasia(url),
        }),
        privasi: () => null,
        log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
      },
      { frame: 4, durasiMs: 3000, jedaCekMs: 20 },
    );
    p.mulai('hls-lokal', { id: 'u1', nama: 'Uji' }, { actor: null, headers: null });
    expect(kunci as string | null).toBe('hls-lokal');
    await p.tunggu();
    const st = p.status('hls-lokal');
    expect(st?.keadaan).toBe('selesai');
    expect(kunci as string | null).toBeNull();
    const { png } = jalurLatar('hls-lokal');
    const c = dekodePng(new Uint8Array(readFileSync(png)));
    expect(c?.lebar).toBe(160);
    expect(c?.tinggi).toBe(96);
    // abu-abu 0x80 lewat yuv420p -> rgb24: toleransi konversi warna
    const v = c?.data[(48 * 160 + 80) * 3] ?? 0;
    expect(Math.abs(v - 128)).toBeLessThanOrEqual(3);
    expect(readdirSync(join(dir, 'frame'), { recursive: true }).map(String).sort()).toEqual([
      'hls-lokal',
      join('hls-lokal', 'latar.json'),
      join('hls-lokal', 'latar.png'),
    ]);
    const semua = JSON.stringify([st, log]);
    expect(semua).not.toContain(KUNCI);
    expect(semua).not.toContain('m3u8');
  },
  60_000,
);
