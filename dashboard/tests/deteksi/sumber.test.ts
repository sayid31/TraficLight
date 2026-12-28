import { describe, expect, test } from 'bun:test';
import { type Pemijah, type ProsesAnak, SumberFfmpeg } from '../../server/deteksi/ffmpeg';
import {
  AntreanBingkai,
  bangunArgsFfmpeg,
  type FrameMentah,
  jedaSambung,
  lolosStride,
  PembatasFps,
  PemecahFrame,
  parseUkuranStderr,
  sembunyikanKredensial,
} from '../../server/deteksi/sumber';

describe('logika murni sumber', () => {
  test('PemecahFrame: potongan acak menjadi frame utuh', () => {
    const p = new PemecahFrame(6);
    const semua = Uint8Array.from({ length: 20 }, (_, i) => i);
    const hasil: Uint8Array[] = [];
    for (const [a, b] of [
      [0, 4],
      [4, 5],
      [5, 13],
      [13, 20],
    ] as const)
      hasil.push(...p.push(semua.slice(a, b)));
    expect(hasil.length).toBe(3);
    expect(Array.from(hasil[1])).toEqual([6, 7, 8, 9, 10, 11]);
    expect(p.tertahan).toBe(2);
  });

  test('lolosStride meniru --vid-stride', () => {
    const lolos = [...Array(10).keys()].filter((i) => lolosStride(i, 3));
    expect(lolos).toEqual([0, 3, 6, 9]);
    expect(() => lolosStride(0, 0)).toThrow();
  });

  test('PembatasFps: 30 fps masuk -> sekitar 10 fps keluar', () => {
    const b = new PembatasFps(10);
    let n = 0;
    for (let i = 0; i < 300; i++) if (b.lolos(i / 30)) n++;
    expect(n).toBe(100);
  });

  test('jedaSambung bertahap dan berbatas', () => {
    const k = { awalMs: 1000, maksMs: 8000, faktor: 2, maksPercobaan: 5 };
    expect([1, 2, 3, 4, 5, 9].map((i) => jedaSambung(i, k))).toEqual([
      1000, 2000, 4000, 8000, 8000, 8000,
    ]);
    expect(jedaSambung(0, k)).toBe(0);
  });

  test('sembunyikanKredensial membuang URL dan kredensial', () => {
    const url = 'https://user:rahasia@cctv.contoh.id/live/abc/index.m3u8?token=xyz';
    const t = sembunyikanKredensial(`gagal membuka ${url}: 404 ; ulang http://x.id/a.ts`, [url]);
    expect(t).not.toContain('rahasia');
    expect(t).not.toContain('contoh.id');
    expect(t).not.toContain('token');
    expect(sembunyikanKredensial('Server returned 404 untuk rtsp://u:p@h/x')).toBe(
      'Server returned 404 untuk [url]',
    );
  });

  test('parseUkuranStderr: abaikan kode hex, ambil ukuran dan fps', () => {
    const e = [
      "Input #0, mov,mp4, from 'x.mp4':",
      '  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1280x574 [SAR 1:1 DAR 640:287], 2000 kb/s, 30 fps, 30 tbr',
    ].join('\n');
    expect(parseUkuranStderr(e)).toEqual({ lebar: 1280, tinggi: 574, fps: 30 });
    expect(parseUkuranStderr('tidak ada apa-apa')).toBeNull();
  });

  test('bangunArgsFfmpeg: stride + fps, rgb24 ke pipa; HLS punya rw_timeout', () => {
    const b = bangunArgsFfmpeg({ sumber: 'a.mp4', jenis: 'berkas', stride: 3 });
    expect(b).toContain("select='not(mod(n,3))'");
    expect(b.slice(-7, -1)).toEqual([
      '-fps_mode',
      'passthrough',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
    ]);
    expect(b.at(-1)).toBe('pipe:1');
    expect(b).not.toContain('-rw_timeout');
    const h = bangunArgsFfmpeg({
      sumber: 'http://x/a.m3u8',
      jenis: 'hls',
      fpsMaks: 5,
      timeoutDetik: 7,
    });
    expect(h).toContain('-rw_timeout');
    expect(h).toContain('7000000');
    expect(h).toContain('fps=5');
    // daftar putar dari luar tidak boleh menunjuk berkas lokal
    expect(h.join(' ')).toContain('-protocol_whitelist http,https,tcp,tls,crypto');
    expect(b).not.toContain('-protocol_whitelist');
  });

  test('AntreanBingkai: terbaru membuang yang lama, berurutan menahan produsen', async () => {
    const f = (seq: number): FrameMentah => ({
      pts: seq,
      lebar: 1,
      tinggi: 1,
      data: new Uint8Array(3),
      seq,
      diterimaMs: 0,
    });
    const a = new AntreanBingkai(2, 'terbaru');
    for (let i = 0; i < 5; i++) a.push(f(i));
    expect(a.dibuang).toBe(3);
    expect((await a.ambil())?.seq).toBe(3);

    const b = new AntreanBingkai(1, 'berurutan');
    b.push(f(0));
    let lanjut = false;
    const prod = b.tungguRuang().then(() => {
      lanjut = true;
    });
    await Promise.resolve();
    expect(lanjut).toBe(false);
    await b.ambil();
    await prod;
    expect(lanjut).toBe(true);
    b.tutup();
    expect(await b.ambil()).toBeNull();
  });
});

// ---------- adapter dengan proses palsu ----------

function aliran(potongan: Uint8Array[]): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream({
    pull(c) {
      if (i < potongan.length) c.enqueue(potongan[i++]);
      else c.close();
    },
  });
}

function palsu(
  skenario: Array<{ frame: number; kode: number; err?: string }>,
  ukuran: number,
  dipanggil: string[][] = [],
): Pemijah {
  let k = 0;
  return (_b, args) => {
    dipanggil.push(args);
    const s = skenario[Math.min(k++, skenario.length - 1)];
    const potongan: Uint8Array[] = [];
    for (let i = 0; i < s.frame; i++) potongan.push(new Uint8Array(ukuran).fill(i + 1));
    const p: ProsesAnak = {
      stdout: aliran(potongan),
      stderr: aliran(s.err ? [new TextEncoder().encode(s.err)] : []),
      exited: Promise.resolve(s.kode),
      kill() {},
    };
    return p;
  };
}

async function kumpulkan(s: SumberFfmpeg, maks = 1000): Promise<FrameMentah[]> {
  const out: FrameMentah[] = [];
  for await (const f of s.bingkai()) {
    out.push(f);
    if (out.length >= maks) break;
  }
  return out;
}

describe('SumberFfmpeg dengan ffmpeg palsu', () => {
  const dasar = { label: 'uji', lebar: 4, tinggi: 2, fps: 30 };
  const ukuran = 4 * 2 * 3;

  test('berkas: urutan frame, pts mengikuti stride, status selesai', async () => {
    const s = new SumberFfmpeg({
      ...dasar,
      sumber: 'a.mp4',
      jenis: 'berkas',
      stride: 3,
      sambungUlang: false,
      kebijakan: 'berurutan',
      pemijah: palsu([{ frame: 5, kode: 0 }], ukuran),
    });
    await s.buka();
    const f = await kumpulkan(s);
    expect(f.map((x) => x.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(f[0].data[0]).toBe(1);
    expect(f[4].data[0]).toBe(5);
    expect(f[3].pts).toBeCloseTo(0.3, 5); // 3 * 3 / 30
    expect(s.info.status).toBe('selesai');
    expect(s.info.dibuang).toBe(0);
  });

  test('HLS: sambung ulang dengan jeda bertahap lalu menyerah (putus), URL tersembunyi', async () => {
    const jeda: number[] = [];
    const url = 'https://u:p@kamera.contoh.id/hidup/index.m3u8';
    const s = new SumberFfmpeg({
      ...dasar,
      sumber: url,
      jenis: 'hls',
      sambungUlang: true,
      sambung: { awalMs: 100, maksMs: 300, faktor: 2, maksPercobaan: 4 },
      tidur: async (ms) => {
        jeda.push(ms);
      },
      pemijah: palsu([{ frame: 0, kode: 1, err: `Server returned 404 Not Found ${url}` }], ukuran),
    });
    await s.buka();
    expect(await kumpulkan(s)).toEqual([]);
    expect(jeda).toEqual([100, 200, 300]);
    expect(s.info.status).toBe('putus');
    expect(s.info.sambungUlang).toBe(3);
    expect(s.info.galatTerakhir).not.toContain('contoh.id');
    expect(s.info.galatTerakhir).not.toContain('u:p');
  });

  test('HLS: 403 beruntun -> jeda 5, 10, 30, 30 menit; sukses mengembalikan jeda biasa', async () => {
    const jeda: number[] = [];
    const s = new SumberFfmpeg({
      ...dasar,
      sumber: 'http://x/a.m3u8',
      jenis: 'hls',
      kameraId: 'denpasar-atcs-a045-surabi',
      sambungUlang: true,
      sambung: { awalMs: 2000, maksMs: 60_000, faktor: 2, maksPercobaan: 9 },
      tidur: async (ms) => {
        jeda.push(ms);
      },
      pemijah: palsu(
        [
          ...Array.from({ length: 4 }, () => ({
            frame: 0,
            kode: 1,
            err: 'Server returned 403 Forbidden (access denied)',
          })),
          { frame: 1, kode: 1 },
          { frame: 0, kode: 1, err: 'Connection reset' },
        ],
        ukuran,
      ),
    });
    await s.buka();
    await kumpulkan(s, 1);
    // sesudah satu frame sukses: gagalBeruntun kembali 1 -> jeda biasa 2 dtk (bukan 403)
    expect(jeda.slice(0, 5)).toEqual([300_000, 600_000, 1_800_000, 1_800_000, 2000]);
    await s.tutup();
  });

  test('HLS: putaran gagal tanpa stderr tidak dihitung 403 dari galat putaran lalu', async () => {
    const jeda: number[] = [];
    const s: SumberFfmpeg = new SumberFfmpeg({
      ...dasar,
      sumber: 'http://x/a.m3u8',
      jenis: 'hls',
      sambungUlang: true,
      sambung: { awalMs: 2000, maksMs: 60_000, faktor: 2, maksPercobaan: 9 },
      tidur: async (ms) => {
        jeda.push(ms);
        if (jeda.length >= 3) await s.tutup();
      },
      pemijah: palsu(
        [
          { frame: 0, kode: 1, err: 'Server returned 403 Forbidden (access denied)' },
          { frame: 0, kode: 1, err: 'Server returned 403 Forbidden (access denied)' },
          { frame: 0, kode: 1 },
        ],
        ukuran,
      ),
    });
    await s.buka();
    await kumpulkan(s);
    expect(jeda).toEqual([300_000, 600_000, 8000]);
  });

  test('HLS: setelah ada frame, hitungan gagal direset dan stream tersambung lagi', async () => {
    const s = new SumberFfmpeg({
      ...dasar,
      sumber: 'http://x/a.m3u8',
      jenis: 'hls',
      sambungUlang: true,
      tidur: async () => {},
      pemijah: palsu(
        [
          { frame: 2, kode: 1 },
          { frame: 0, kode: 1 },
          { frame: 3, kode: 1 },
        ],
        ukuran,
      ),
    });
    await s.buka();
    const f = await kumpulkan(s, 5);
    expect(f.length).toBe(5);
    expect(f.map((x) => x.seq)).toEqual([0, 1, 2, 3, 4]);
    expect(s.info.sambungUlang).toBeGreaterThanOrEqual(2);
    await s.tutup();
    expect(s.info.status).toBe('ditutup');
  });

  test('kebijakan terbaru: konsumen lambat -> frame lama dibuang dan dihitung', async () => {
    const s = new SumberFfmpeg({
      ...dasar,
      sumber: 'http://x/a.m3u8',
      jenis: 'hls',
      sambungUlang: false,
      kebijakan: 'terbaru',
      kapasitas: 2,
      pemijah: palsu([{ frame: 10, kode: 0 }], ukuran),
    });
    await s.buka();
    await new Promise((r) => setTimeout(r, 30)); // biarkan pembaca selesai sebelum konsumen mengambil
    const f = await kumpulkan(s);
    expect(f.map((x) => x.seq)).toEqual([8, 9]);
    expect(s.info.dibuang).toBe(8);
  });
});
