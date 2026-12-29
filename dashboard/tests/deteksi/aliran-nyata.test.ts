/**
 * Aliran mode `mse` dengan ffmpeg ASLI pada klip uji (riset/asset/clip_60s.mp4, MPEG-4 Part 2 -> wajib encode ulang ke
 * H.264). Dilewati bila ffmpeg (FFMPEG_PATH atau PATH) atau klip tidak ada. Tanpa jaringan, tanpa disk.
 */

import { describe, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { samarkan, turunanRahasia } from '../../server/cctv/penyamaran';
import { SumberFfmpegMse } from '../../server/deteksi/aliran-mse';
import { hitungSampel } from '../../server/deteksi/fmp4';

const klip = path.resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const ada = Boolean(ffmpeg) && existsSync(klip);
if (!ada)
  console.log(
    '[aliran-nyata] dilewati: ffmpeg (FFMPEG_PATH) atau riset/asset/clip_60s.mp4 tidak ada',
  );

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

  test('encode malas: tanpa perluVideo tidak ada video ke klien (deteksi jalan); nyala saat diminta, mati saat dilepas', async () => {
    const s = new SumberFfmpegMse({
      sumber: klip,
      jenis: 'berkas',
      label: 'uji',
      fpsMaks: 5,
      filterPrivasi: 'drawbox=x=0:y=0:w=100:h=100:color=black:t=fill',
      ffmpeg,
      sambungUlang: false,
      enkodeMalas: true,
    });
    let video = 0;
    let fragmen = 0;
    s.pasangPenerima({
      video() {
        video++;
      },
      fragmen() {
        fragmen++;
      },
    });
    try {
      await s.buka();
      const it = s.bingkai()[Symbol.asyncIterator]();
      const ambil = async (n: number) => {
        for (let i = 0; i < n; i++) {
          const r = await Promise.race([
            it.next(),
            new Promise<{ done: true }>((res) => setTimeout(() => res({ done: true }), 15_000)),
          ]);
          if (r.done) throw new Error('frame deteksi tidak datang');
        }
      };
      await ambil(4); // deteksi jalan tanpa penonton video
      expect(video).toBe(0);
      expect(fragmen).toBe(0); // aliran asli (tanpa penutup privasi) tidak pernah diteruskan
      expect(s.statistik().encodeAktif).toBe(false);
      s.perluVideo(true);
      const batas = Date.now() + 15_000;
      while ((video < 1 || fragmen < 3) && Date.now() < batas) await ambil(1);
      expect(video).toBe(1);
      expect(fragmen).toBeGreaterThanOrEqual(3);
      expect(s.statistik().encodeAktif).toBe(true);
      s.perluVideo(false);
      expect(s.statistik().encodeAktif).toBe(false);
      await ambil(2); // deteksi tetap jalan setelah encode dimatikan
      const sebelum = fragmen;
      await ambil(3);
      expect(fragmen - sebelum).toBeLessThanOrEqual(2); // sisa yang sudah di pipa saja
    } finally {
      await s.tutup();
    }
  }, 60_000);

  test('encode malas: perluVideo(true) sebelum init tiba (sebelum buka) tetap menyalakan encode begitu init datang', async () => {
    const s = new SumberFfmpegMse({
      sumber: klip,
      jenis: 'berkas',
      label: 'uji',
      fpsMaks: 5,
      filterPrivasi: 'drawbox=x=0:y=0:w=100:h=100:color=black:t=fill',
      ffmpeg,
      sambungUlang: false,
      enkodeMalas: true,
    });
    let video = 0;
    let fragmen = 0;
    s.pasangPenerima({
      video() {
        video++;
      },
      fragmen() {
        fragmen++;
      },
    });
    s.perluVideo(true);
    try {
      await s.buka();
      const it = s.bingkai()[Symbol.asyncIterator]();
      const batas = Date.now() + 20_000;
      while ((video < 1 || fragmen < 2) && Date.now() < batas) {
        const r = await it.next();
        if (r.done) break;
      }
      expect(video).toBe(1);
      expect(fragmen).toBeGreaterThanOrEqual(2);
      expect(s.statistik().encodeAktif).toBe(true);
    } finally {
      await s.tutup();
    }
  }, 60_000);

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
