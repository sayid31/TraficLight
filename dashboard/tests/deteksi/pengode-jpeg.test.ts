/**
 * Pengode JPEG (ffmpeg persisten, stdin rgb24 -> stdout MJPEG) dan pemisah aliran JPEG. Bagian yang butuh
 * ffmpeg dilewati otomatis bila ffmpeg tidak ada (FFMPEG_PATH atau PATH). Tidak ada berkas yang ditulis.
 */
import { describe, expect, test } from 'bun:test';
import { dimensiJpeg, jpegUtuh } from '../../server/cctv/snapshot';
import { argsPengode, fabrikPengodeFfmpeg, PemecahJpeg } from '../../server/deteksi/pengode-jpeg';

const ffmpeg = process.env.FFMPEG_PATH?.trim() || Bun.which('ffmpeg') || '';
const uji = ffmpeg ? test : test.skip;
if (!ffmpeg) console.log('[pengode-jpeg] bagian ffmpeg dilewati: ffmpeg tidak ada');

const jpegPalsu = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, 0x00, n, 0xff, 0xd9]);

async function dekode(jpeg: Uint8Array, w: number, h: number): Promise<Uint8Array> {
  const p = Bun.spawn(
    [
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-f',
      'mjpeg',
      '-i',
      'pipe:0',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { stdin: jpeg, stdout: 'pipe', stderr: 'ignore' },
  );
  const data = new Uint8Array(await new Response(p.stdout).arrayBuffer());
  await p.exited;
  expect(data.length).toBe(w * h * 3);
  return data;
}

describe('PemecahJpeg', () => {
  test('memisahkan JPEG berurutan walau datang terpotong-potong; FF00 di dalam data bukan akhir', () => {
    const a = jpegPalsu(1);
    const b = jpegPalsu(2);
    const semua = new Uint8Array([...a, ...b]);
    const p = new PemecahJpeg();
    const hasil: Uint8Array[] = [];
    for (let i = 0; i < semua.length; i += 3) hasil.push(...p.push(semua.slice(i, i + 3)));
    expect(hasil).toHaveLength(2);
    expect([...(hasil[0] as Uint8Array)]).toEqual([...a]);
    expect([...(hasil[1] as Uint8Array)]).toEqual([...b]);
  });

  test('sampah sebelum SOI dibuang; JPEG belum lengkap ditahan', () => {
    const p = new PemecahJpeg();
    expect(p.push(new Uint8Array([9, 9, 0xff, 0xd8, 1, 2]))).toHaveLength(0);
    const r = p.push(new Uint8Array([3, 0xff, 0xd9]));
    expect(r).toHaveLength(1);
    expect([...(r[0] as Uint8Array)]).toEqual([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
  });
});

describe('argsPengode', () => {
  test('rawvideo dari stdin, MJPEG ke stdout, tanpa jaringan dan tanpa berkas', () => {
    const a = argsPengode({ lebar: 64, tinggi: 48, filter: null });
    expect(a).toContain('pipe:0');
    expect(a.at(-1)).toBe('pipe:1');
    expect(a).toContain('64x48');
    expect(a).not.toContain('-vf');
    expect(a.join(' ')).not.toMatch(/https?:|\.m3u8|\.jpg|\.mp4/);
    expect(argsPengode({ lebar: 64, tinggi: 48, filter: 'drawbox=x=0' })).toContain('drawbox=x=0');
  });
});

describe('PengodeJpeg (ffmpeg nyata)', () => {
  uji(
    'beberapa frame berurutan menghasilkan JPEG utuh berukuran benar (permintaan-jawaban)',
    async () => {
      process.env.FFMPEG_PATH = ffmpeg;
      const p = fabrikPengodeFfmpeg({ lebar: 64, tinggi: 48, filter: null });
      try {
        for (let i = 0; i < 4; i++) {
          const rgb = new Uint8Array(64 * 48 * 3).fill(40 * i + 20);
          const j = await p.kode(rgb);
          expect(jpegUtuh(j)).toBe(true);
          expect(dimensiJpeg(j)).toEqual({ lebar: 64, tinggi: 48 });
        }
      } finally {
        p.tutup();
      }
    },
  );

  uji('filter privasi menutup hitam area sebelum gambar keluar', async () => {
    process.env.FFMPEG_PATH = ffmpeg;
    const p = fabrikPengodeFfmpeg({
      lebar: 64,
      tinggi: 48,
      filter: "drawbox=x='iw*0':y='ih*0':w='iw*0.5':h='ih*1':color=black:t=fill",
      kualitas: 2,
    });
    try {
      const j = await p.kode(new Uint8Array(64 * 48 * 3).fill(255));
      const rgb = await dekode(j, 64, 48);
      const px = (x: number, y: number) => rgb[(y * 64 + x) * 3] as number;
      expect(px(10, 24)).toBeLessThan(30); // kiri: ditutup
      expect(px(54, 24)).toBeGreaterThan(220); // kanan: utuh
    } finally {
      p.tutup();
    }
  });

  uji('ukuran frame salah ditolak; setelah ditutup menolak; tutup berulang aman', async () => {
    process.env.FFMPEG_PATH = ffmpeg;
    const p = fabrikPengodeFfmpeg({ lebar: 64, tinggi: 48, filter: null });
    await expect(p.kode(new Uint8Array(10))).rejects.toThrow('ukuran frame');
    p.tutup();
    await expect(p.kode(new Uint8Array(64 * 48 * 3))).rejects.toThrow();
    p.tutup();
  });
});
