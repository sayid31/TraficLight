// Uji nyata dengan ffmpeg + riset/asset/clip_60s.mp4. Dilewati otomatis bila ffmpeg atau klip tidak ada.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { BerkasVideo } from '../../server/deteksi/berkas';
import { Hls } from '../../server/deteksi/hls';
import type { FrameMentah } from '../../server/deteksi/sumber';
import { buatHlsUji, sajikanStatis } from '../../tools/hls-uji';

const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const klip = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const ada = Boolean(ffmpeg) && existsSync(klip);
if (!ada)
  console.log(
    '[sumber-nyata] dilewati: ffmpeg (FFMPEG_PATH) atau riset/asset/clip_60s.mp4 tidak ada',
  );
const uji = ada ? test : test.skip;

let dir = '';
let server: ReturnType<typeof sajikanStatis> | null = null;

beforeAll(async () => {
  if (!ada) return;
  dir = mkdtempSync(join(tmpdir(), 'hls-uji-'));
  await buatHlsUji({ ffmpeg, masukan: klip, keluarDir: dir });
  server = sajikanStatis(dir, 0);
}, 120_000);

afterAll(() => {
  server?.stop(true);
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function hitung(s: { bingkai(): AsyncIterable<FrameMentah> }) {
  let n = 0;
  let pertama: FrameMentah | null = null;
  for await (const f of s.bingkai()) {
    n++;
    pertama ??= f;
  }
  return { n, pertama };
}

describe('sumber nyata (ffmpeg)', () => {
  uji(
    'BerkasVideo stride 3 pada clip_60s: 1280x574, sekitar 600 frame',
    async () => {
      const s = BerkasVideo({ jalur: klip, stride: 3, ffmpeg, label: 'klip' });
      const t0 = performance.now();
      const { n, pertama } = await hitung(s);
      console.log(
        `[berkas] ${n} frame, ${((n / (performance.now() - t0)) * 1000).toFixed(1)} frame/dtk`,
      );
      expect(pertama?.lebar).toBe(1280);
      expect(pertama?.tinggi).toBe(574);
      expect(pertama?.data.length).toBe(1280 * 574 * 3);
      expect(n).toBeGreaterThanOrEqual(595);
      expect(n).toBeLessThanOrEqual(605);
      expect(s.info.status).toBe('selesai');
    },
    120_000,
  );

  uji(
    'Hls (VOD uji lewat Bun.serve lokal, port acak) dengan batas 10 fps: sekitar 600 frame',
    async () => {
      expect(server?.port).not.toBe(3005);
      const s = Hls({
        url: `http://127.0.0.1:${server?.port}/index.m3u8`,
        label: 'hls-uji',
        ffmpeg,
        fpsMaks: 10,
        kebijakan: 'berurutan',
        sambungUlang: false,
      });
      const t0 = performance.now();
      const { n, pertama } = await hitung(s);
      console.log(
        `[hls] ${n} frame, ${((n / (performance.now() - t0)) * 1000).toFixed(1)} frame/dtk`,
      );
      expect(pertama?.lebar).toBe(1280);
      expect(pertama?.tinggi).toBe(574);
      expect(n).toBeGreaterThanOrEqual(590); // 60 dtk * 10 fps (filter fps ffmpeg, waktu aliran)
      expect(n).toBeLessThanOrEqual(610);
      expect(s.info.status).toBe('selesai');
    },
    180_000,
  );
});
