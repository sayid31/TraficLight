/**
 * Aliran mode `mse` dengan ffmpeg ASLI pada klip uji (asset/clip_60s.mp4, MPEG-4 Part 2 -> wajib encode ulang ke
 * H.264). Dilewati bila ffmpeg (FFMPEG_PATH atau PATH) atau klip tidak ada. Tanpa jaringan, tanpa disk.
 */

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { samarkan, turunanRahasia } from '../../server/cctv/penyamaran';
import { SumberFfmpegMse } from '../../server/deteksi/aliran-mse';
import { hitungSampel } from '../../server/deteksi/fmp4';

const klip = path.resolve(import.meta.dir, '../../../asset/clip_60s.mp4');
const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const ada = Boolean(ffmpeg) && existsSync(klip);
if (!ada)
  console.log('[aliran-nyata] dilewati: ffmpeg (FFMPEG_PATH) atau asset/clip_60s.mp4 tidak ada');

describe.skipIf(!ada)('SumberFfmpegMse pada klip uji', () => {
  test('init H.264 dikirim sebelum fragmen; frame deteksi membawa pts video yang naik', async () => {
    const s = new SumberFfmpegMse({
      sumber: klip,
      jenis: 'berkas',
      label: 'uji',
      fpsMaks: 5,
      filterPrivasi: null,
      ffmpeg,
      sambungUlang: false,
    });
    const urut: string[] = [];
    const infoVideo: { mime: string; encodeUlang: boolean; lebar: number }[] = [];
    let sampel = 0;
    let init: Uint8Array | null = null;
    s.pasangPenerima({
      video(info, i) {
        urut.push('video');
        infoVideo.push(info);
        init = i;
      },
      fragmen(d) {
        urut.push('fragmen');
        sampel += hitungSampel(d);
      },
    });
    try {
      await s.buka();
      const pts: number[] = [];
      const it = s.bingkai()[Symbol.asyncIterator]();
      const batas = Date.now() + 15_000;
      while (pts.length < 6 && Date.now() < batas) {
        const r = await it.next();
        if (r.done) break;
        pts.push(r.value.pts);
        expect(r.value.data.length).toBe(1280 * 574 * 3);
      }
      expect(urut[0]).toBe('video');
      expect(urut.filter((x) => x === 'video')).toHaveLength(1);
      expect(infoVideo[0]?.mime).toMatch(/^video\/mp4; codecs="avc1\.[0-9a-f]{6}"$/);
      expect(infoVideo[0]?.encodeUlang).toBe(true); // MPEG-4 Part 2 tidak diputar browser
      expect(new TextDecoder('latin1').decode((init as unknown as Uint8Array).subarray(4, 8))).toBe(
        'ftyp',
      );
      expect(urut.filter((x) => x === 'fragmen').length).toBeGreaterThanOrEqual(10);
      expect(sampel).toBeGreaterThan(0);
      expect(pts.length).toBeGreaterThanOrEqual(4);
      expect(pts.every((p) => Number.isFinite(p))).toBe(true);
      for (let i = 1; i < pts.length; i++)
        expect(pts[i] as number).toBeGreaterThan(pts[i - 1] as number);
      const st = s.statistik();
      expect(st.encodeUlang).toBe(true);
      expect(st.kodek).toBe('lain');
    } finally {
      await s.tutup();
    }
    expect(s.info.status).toBe('ditutup');
  }, 30_000);

  test('alamat sintetis yang tak terjangkau: galat tidak memuat URL/kunci setelah disamarkan', async () => {
    const url = 'https://kamera-uji-7c1e90.invalid/hidup/kunci-4455.m3u8?token=qq7788';
    const s = new SumberFfmpegMse({
      sumber: url,
      jenis: 'hls',
      label: 'cam-uji',
      fpsMaks: 5,
      filterPrivasi: null,
      ffmpeg,
      sambungUlang: true,
    });
    let pesan = '';
    try {
      await s.buka();
    } catch (e) {
      pesan = e instanceof Error ? e.message : String(e);
    } finally {
      await s.tutup();
    }
    const aman = samarkan(pesan, turunanRahasia(url)) + (s.info.galatTerakhir ?? '');
    for (const b of ['https://', 'kamera-uji-7c1e90', 'kunci-4455', 'qq7788'])
      expect(aman).not.toContain(b);
  }, 40_000);
});
