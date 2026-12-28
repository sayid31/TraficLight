/**
 * Loop sambung ulang `SumberFfmpegMse` dengan proses ffmpeg PALSU (tanpa ffmpeg/jaringan): jeda 403 beruntun
 * 5/10/30 menit, reset saat ada frame, dan galat putaran lalu tidak dihitung lagi (reset `galat` per putaran).
 */
import { describe, expect, test } from 'bun:test';
import { type ProsesMse, SumberFfmpegMse } from '../../server/deteksi/aliran-mse';

const W = 64;
const H = 48;
const MENIT = 60_000;

const teks = (t: string) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      if (t) c.enqueue(new TextEncoder().encode(t));
      c.close();
    },
  });

function proses(o: { stdout?: Uint8Array; stderr?: string; kode?: number } = {}): ProsesMse {
  return {
    stdin: { write: () => 0, flush: () => 0, end: () => {} },
    stdout: new ReadableStream<Uint8Array>({
      start(c) {
        if (o.stdout) c.enqueue(o.stdout);
        c.close();
      },
    }),
    stderr: teks(o.stderr ?? ''),
    exited: Promise.resolve(o.kode ?? 1),
    kill() {},
  };
}

type Putaran = { stderr?: string; frame?: boolean };

/** Satu entri `putaran` per putaran sambung; putaran terakhir diulang. Probe ukuran dijawab otomatis. */
function rakit(putaran: Putaran[], berhentiSetelah: number) {
  const jeda: number[] = [];
  let hulu = 0;
  const sumber: SumberFfmpegMse = new SumberFfmpegMse({
    sumber: 'http://x/a.m3u8',
    jenis: 'hls',
    label: 'uji',
    kameraId: 'denpasar-atcs-a045-surabi',
    fpsMaks: 5,
    filterPrivasi: null,
    sambungUlang: true,
    sambung: { awalMs: 2000, maksMs: 60_000, faktor: 2, maksPercobaan: Number.MAX_SAFE_INTEGER },
    pemijah: (_b, args) => {
      if (!args.includes('pipe:1'))
        return proses({ stderr: `Stream #0:0: Video: h264 (High), yuv420p, ${W}x${H}, 25 fps\n` });
      if (args.includes('copy')) {
        const p = putaran[Math.min(hulu++, putaran.length - 1)] ?? {};
        return proses({ stderr: p.stderr ? `${p.stderr}\n` : '' });
      }
      if (args.includes('rawvideo')) {
        const p = putaran[Math.min(Math.max(hulu - 1, 0), putaran.length - 1)] ?? {};
        return proses({ stdout: p.frame ? new Uint8Array(W * H * 3) : undefined });
      }
      return proses();
    },
    tidur: async (ms) => {
      jeda.push(ms);
      if (jeda.length >= berhentiSetelah) await sumber.tutup();
    },
  });
  return { sumber, jeda };
}

const F403 = { stderr: 'Server returned 403 Forbidden (access denied)' };

describe('SumberFfmpegMse: jeda sambung ulang', () => {
  test('403 beruntun: 5, 10, 30, 30 menit; putaran dengan frame mengembalikan jeda biasa', async () => {
    const { sumber, jeda } = rakit(
      [F403, F403, F403, F403, { frame: true, stderr: 'Connection reset' }],
      5,
    );
    await sumber.buka();
    for await (const _ of sumber.bingkai()) {
      /* kosongkan antrean sampai ditutup */
    }
    expect(jeda).toEqual([5 * MENIT, 10 * MENIT, 30 * MENIT, 30 * MENIT, 2000]);
  });

  test('putaran gagal tanpa stderr tidak dihitung 403 dari galat putaran lalu', async () => {
    const { sumber, jeda } = rakit([F403, F403, {}], 3);
    await sumber.buka();
    for await (const _ of sumber.bingkai()) {
      /* kosongkan antrean sampai ditutup */
    }
    // putaran ke-3 tanpa keterangan: jeda biasa ke-3 (8 dtk), bukan 30 menit
    expect(jeda).toEqual([5 * MENIT, 10 * MENIT, 8000]);
  });
});
