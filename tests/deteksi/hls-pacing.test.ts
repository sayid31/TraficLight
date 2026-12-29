import { describe, expect, test } from 'bun:test';
import { argsHulu } from '../../server/deteksi/aliran-mse';
import { modePacingHls } from '../../server/deteksi/ffmpeg';
import { bangunArgsFfmpeg, pacingHlsAktif, pilihModePacing } from '../../server/deteksi/sumber';

const hls = { sumber: 'http://x/a.m3u8', jenis: 'hls' as const, fpsMaks: 5 };

describe('pacing HLS (tahap 0c)', () => {
  test('mati: argumen identik dengan yang lama', () => {
    const lama = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-protocol_whitelist',
      'http,https,tcp,tls,crypto',
      '-rw_timeout',
      '15000000',
      '-i',
      'http://x/a.m3u8',
      '-an',
      '-vf',
      'fps=5',
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ];
    expect(bangunArgsFfmpeg(hls)).toEqual(lama);
    expect(bangunArgsFfmpeg({ ...hls, pacingHls: false })).toEqual(lama);
  });

  test('nyala: flag ada dan sebelum -i; berkas tidak terpengaruh', () => {
    const a = bangunArgsFfmpeg({ ...hls, pacingHls: 're' });
    expect(a).toContain('-re');
    expect(a).not.toContain('-readrate');
    expect(a.slice(a.indexOf('-live_start_index'), a.indexOf('-live_start_index') + 2)).toEqual([
      '-live_start_index',
      '-1',
    ]);
    expect(a.indexOf('-re')).toBeLessThan(a.indexOf('-i'));
    expect(a.indexOf('-live_start_index')).toBeLessThan(a.indexOf('-i'));
    const r = bangunArgsFfmpeg({ ...hls, pacingHls: 'readrate' });
    const i = r.indexOf('-readrate');
    expect(r.slice(i, i + 2)).toEqual(['-readrate', '1']);
    expect(i).toBeLessThan(r.indexOf('-i'));
    expect(r).not.toContain('-re');
    const b = bangunArgsFfmpeg({ sumber: 'a.mp4', jenis: 'berkas', pacingHls: 're' });
    expect(b).not.toContain('-live_start_index');
    expect(b).not.toContain('-re');
  });

  test('versi ffmpeg dan env', () => {
    expect(pilihModePacing('ffmpeg version 6.1.1 Copyright')).toBe('readrate');
    expect(pilihModePacing('ffmpeg version 5.0 Copyright')).toBe('readrate');
    expect(pilihModePacing('ffmpeg version n7.0-1 Copyright')).toBe('readrate');
    expect(pilihModePacing('ffmpeg version 4.4.2 Copyright')).toBe('re');
    expect(pilihModePacing('ffmpeg version N-112345-gabc Copyright')).toBe('re');
    expect(pilihModePacing(null)).toBe('re');
  });

  test('saklar env: bawaan aktif, hanya 0/false/off/no mematikan', () => {
    expect(pacingHlsAktif({})).toBe(true);
    expect(pacingHlsAktif({ DETEKSI_HLS_PACING: '' })).toBe(true);
    expect(pacingHlsAktif({ DETEKSI_HLS_PACING: '1' })).toBe(true);
    for (const v of ['true', 'on', 'yes', 'aneh', '2']) {
      expect(pacingHlsAktif({ DETEKSI_HLS_PACING: v })).toBe(true);
    }
    for (const v of ['0', ' 0 ', 'false', 'FALSE', 'Off', 'no', 'NO']) {
      expect(pacingHlsAktif({ DETEKSI_HLS_PACING: v })).toBe(false);
    }
  });

  test('modePacingHls: deteksi sekali (cache) dan gagal = -re', async () => {
    let panggilan = 0;
    const teks = (t: string) =>
      new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(t));
          c.close();
        },
      });
    const pemijah = () => {
      panggilan++;
      return {
        stdout: teks('ffmpeg version 6.0'),
        stderr: null,
        exited: Promise.resolve(0),
        kill() {},
      };
    };
    expect(await modePacingHls('ff-a', pemijah as never)).toBe('readrate');
    expect(await modePacingHls('ff-a', pemijah as never)).toBe('readrate');
    expect(panggilan).toBe(1);
    const gagal = () => {
      throw new Error('tidak ada');
    };
    expect(await modePacingHls('ff-b', gagal as never)).toBe('re');
  });

  test('argsHulu: -live_start_index hanya bila saklar nyala dan HLS', () => {
    const d = { sumber: 'http://x/a.m3u8', jenis: 'hls' as const, fpsMaks: 5, filterPrivasi: null };
    expect(argsHulu(d)).not.toContain('-live_start_index');
    const n = argsHulu({ ...d, hlsTepiLive: true });
    expect(n.indexOf('-live_start_index')).toBeLessThan(n.indexOf('-i'));
    expect(argsHulu({ ...d, jenis: 'berkas', hlsTepiLive: true })).not.toContain(
      '-live_start_index',
    );
  });
});
