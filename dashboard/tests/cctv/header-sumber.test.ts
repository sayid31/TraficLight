import { afterEach, describe, expect, test } from 'bun:test';
import {
  argsHeaderFfmpeg,
  headerFetch,
  headerSumber,
  pasangPembacaHeader,
  uraiEnvHeaderSumber,
} from '../../server/cctv/header-sumber';
import { argsSnapshot } from '../../server/cctv/snapshot';
import { probeDaftarPutar } from '../../server/cctv/validasi-url';
import { argsHulu } from '../../server/deteksi/aliran-mse';
import { probeStderr } from '../../server/deteksi/ffmpeg';
import { SAMBUNG_LIVE } from '../../server/deteksi/pengelola';
import {
  bangunArgsFfmpeg,
  JEDA_403_MS,
  jedaSambung,
  jedaSambungSebab,
  SAMBUNG_BAWAAN,
} from '../../server/deteksi/sumber';
import { periksaDaftarPutar } from '../../tools/pilih-cctv';

const ID = 'denpasar-atcs-a045-surabi';
const ATCS = 'https://atcs.denpasarkota.go.id';
const HEADERS = `Referer: ${ATCS}\r\nOrigin: ${ATCS}\r\n`;
const ENV = 'CCTV_HEADER_SUMBER';
const awal = process.env[ENV];

afterEach(() => {
  if (awal === undefined) delete process.env[ENV];
  else process.env[ENV] = awal;
});

describe('headerSumber', () => {
  test('Denpasar: Referer dan Origin ATCS; kota lain: kosong', () => {
    delete process.env[ENV];
    expect(headerSumber(ID)).toEqual({ referer: ATCS, origin: ATCS });
    expect(headerSumber('magelang-pasar-1')).toEqual({});
    expect(headerSumber('')).toEqual({});
    expect(headerSumber(undefined)).toEqual({});
    expect(argsHeaderFfmpeg('magelang-pasar-1')).toEqual([]);
    expect(headerFetch('magelang-pasar-1')).toEqual({});
  });

  test('helper keluaran', () => {
    delete process.env[ENV];
    expect(argsHeaderFfmpeg(ID)).toEqual(['-headers', HEADERS]);
    expect(headerFetch(ID)).toEqual({ referer: ATCS, origin: ATCS });
  });

  test('env valid menambah awalan, userAgent opsional, menimpa bawaan', () => {
    process.env[ENV] = JSON.stringify({
      'kota-x-': {
        referer: 'https://situs.example.org',
        origin: 'https://situs.example.org',
        userAgent: 'UA/1',
      },
      'denpasar-atcs-a045': { referer: 'https://lain.example.org' },
    });
    expect(argsHeaderFfmpeg('kota-x-1')).toEqual([
      '-headers',
      'Referer: https://situs.example.org\r\nOrigin: https://situs.example.org\r\n',
      '-user_agent',
      'UA/1',
    ]);
    expect(headerFetch('kota-x-1')['user-agent']).toBe('UA/1');
    // awalan terpanjang menang
    expect(headerSumber(ID)).toEqual({ referer: 'https://lain.example.org' });
    // kamera Denpasar lain tetap bawaan
    expect(headerSumber('denpasar-atcs-a041-gemitir').origin).toBe(ATCS);
  });

  test('env rusak diabaikan dengan peringatan tanpa nilai; bawaan tetap', () => {
    const pesan: string[] = [];
    expect(uraiEnvHeaderSumber('{bukan json rahasia-123', (p) => pesan.push(p))).toEqual({});
    expect(uraiEnvHeaderSumber('[1]', (p) => pesan.push(p))).toEqual({});
    expect(
      uraiEnvHeaderSumber(
        JSON.stringify({
          a: { referer: 'ftp://x' },
          b: { referer: 'https://ok.example.org\r\nX: y' },
          c: 5,
          d: { referer: 'https://u:p@x.example.org' },
        }),
        (p) => pesan.push(p),
      ),
    ).toEqual({});
    expect(pesan).toHaveLength(3);
    expect(pesan.join(' ')).not.toContain('rahasia-123');
    expect(pesan.join(' ')).not.toContain('ftp');

    process.env[ENV] = '{rusak';
    expect(headerSumber(ID)).toEqual({ referer: ATCS, origin: ATCS });
  });
});

describe('pemasangan di semua jalur', () => {
  const hls = { sumber: 'http://x/a.m3u8', jenis: 'hls' as const, fpsMaks: 5 };

  test('ffmpeg live: -headers sebelum -i; tanpa kameraId argumen lama', () => {
    delete process.env[ENV];
    const a = bangunArgsFfmpeg({ ...hls, kameraId: ID });
    expect(a[a.indexOf('-headers') + 1]).toBe(HEADERS);
    expect(a.indexOf('-headers')).toBeLessThan(a.indexOf('-i'));
    expect(bangunArgsFfmpeg(hls)).not.toContain('-headers');
    expect(bangunArgsFfmpeg({ ...hls, kameraId: 'magelang-1' })).not.toContain('-headers');
  });

  test('MSE hulu dan snapshot', () => {
    delete process.env[ENV];
    const h = argsHulu({ ...hls, filterPrivasi: null, kameraId: ID });
    expect(h[h.indexOf('-headers') + 1]).toBe(HEADERS);
    expect(h.indexOf('-headers')).toBeLessThan(h.indexOf('-i'));
    expect(argsHulu({ ...hls, filterPrivasi: null })).not.toContain('-headers');
    const s = argsSnapshot('http://x/a.m3u8', null, ID);
    expect(s[s.indexOf('-headers') + 1]).toBe(HEADERS);
    expect(s.indexOf('-headers')).toBeLessThan(s.indexOf('-i'));
    expect(argsSnapshot('http://x/a.m3u8', null)).not.toContain('-headers');
  });

  test('probe ffmpeg', async () => {
    delete process.env[ENV];
    let args: string[] = [];
    const pemijah = ((_b: string, a: string[]) => {
      args = a;
      const kosong = new ReadableStream<Uint8Array>({ start: (c) => c.close() });
      return {
        stdout: kosong,
        stderr: new ReadableStream<Uint8Array>({ start: (c) => c.close() }),
        exited: Promise.resolve(0),
        kill() {},
      };
    }) as never;
    await probeStderr('http://x/a.m3u8', { hls: true, kameraId: ID, pemijah, ffmpeg: 'ffmpeg' });
    expect(args[args.indexOf('-headers') + 1]).toBe(HEADERS);
    await probeStderr('http://x/a.m3u8', { hls: true, pemijah, ffmpeg: 'ffmpeg' });
    expect(args).not.toContain('-headers');
  });

  test('fetch probe: periksaDaftarPutar dan probeDaftarPutar', async () => {
    delete process.env[ENV];
    const dilihat: Array<Record<string, string>> = [];
    const f = (async (_u: string, init?: RequestInit) => {
      dilihat.push(init?.headers as Record<string, string>);
      return new Response('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\ns.ts\n', { status: 200 });
    }) as unknown as typeof fetch;
    await periksaDaftarPutar('https://cctv.example.org/a.m3u8', { fetchFn: f, kameraId: ID });
    await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      kameraId: ID,
      resolver: async () => ['93.184.216.34'],
    });
    await periksaDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      kameraId: 'magelang-1',
    });
    expect(dilihat[0].referer).toBe(ATCS);
    expect(dilihat[0].origin).toBe(ATCS);
    expect(dilihat[1].referer).toBe(ATCS);
    expect(dilihat[1].origin).toBe(ATCS);
    expect(dilihat[2].referer).toBeUndefined();
    expect(dilihat[2]['user-agent']).toBe('pemeriksa-cctv/1.0');
  });
});

describe('pembaca header di globalThis', () => {
  test('pembaca terpasang terbaca lewat globalThis (satu untuk semua salinan modul) dan bisa dilepas', () => {
    const g = globalThis as typeof globalThis & { __pembacaHeaderCctv?: unknown };
    pasangPembacaHeader((id) => (id === 'kota-g-1' ? { referer: 'https://g.example.org' } : null));
    try {
      expect(typeof g.__pembacaHeaderCctv).toBe('function');
      expect(headerSumber('kota-g-1')).toEqual({ referer: 'https://g.example.org' });
      expect(headerSumber('lain')).toEqual({});
    } finally {
      pasangPembacaHeader(null);
    }
    expect(g.__pembacaHeaderCctv).toBeNull();
  });
});

describe('jeda 403 beruntun', () => {
  test('5, 10, 30, 30 menit; bukan 403 tetap 2 dtk', () => {
    expect(JEDA_403_MS).toEqual([300_000, 600_000, 1_800_000]);
    const jeda = [1, 2, 3, 4].map((n) => jedaSambungSebab(n, SAMBUNG_LIVE, n));
    expect(jeda).toEqual([300_000, 600_000, 1_800_000, 1_800_000]);
    // setelah sukses (beruntun403 = 0) kembali ke jeda biasa
    expect(jedaSambungSebab(1, SAMBUNG_LIVE, 0)).toBe(2000);
    expect(jedaSambungSebab(3, SAMBUNG_LIVE, 0)).toBe(jedaSambung(3, SAMBUNG_LIVE));
    expect(jedaSambungSebab(1, SAMBUNG_BAWAAN, 0)).toBe(jedaSambung(1, SAMBUNG_BAWAAN));
  });
});
