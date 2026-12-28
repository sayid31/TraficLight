import { describe, expect, test } from 'bun:test';
import { type JenisGalat, keBaris, klasifikasiGalat } from '../../server/log/format';
import type { LogEntry } from '../../server/mcp/log-buffer';
import { alasanDariKodeHttp, periksaDaftarPutar, sebabGalatFetch } from '../../tools/pilih-cctv';

describe('klasifikasiGalat', () => {
  const kasus: Array<[string, JenisGalat, number | null]> = [
    ['Server returned 403 Forbidden (access denied)', 'http-403', 403],
    ['HTTP error 429 Too Many Requests', 'http-429', 429],
    ['Server returned 404 Not Found', 'http-4xx', 404],
    ['Server returned 4XX Client Error, but reason is unknown', 'http-4xx', null],
    ['Server returned 503 Service Unavailable', 'http-5xx', 503],
    ['Failed to resolve hostname kamera.test: Name or service not known', 'dns', null],
    ['getaddrinfo ENOTFOUND kamera.test', 'dns', null],
    ['Connection timed out', 'batas-waktu', null],
    ['dns-timeout', 'batas-waktu', null],
    ['error:0A000438:SSL routines: tls handshake failure', 'tls', null],
    ['sesuatu yang aneh', 'lain', null],
    ['', 'lain', null],
  ];
  for (const [teks, jenis, kode] of kasus)
    test(`"${teks}" -> ${jenis}`, () => {
      expect(klasifikasiGalat(teks)).toEqual({ jenis, kodeHttp: kode });
    });
});

describe('keBaris', () => {
  const dasar: LogEntry = { level: 40, time: 1_700_000_000_000, msg: 'x', seq: 7 };

  test('modul dari prefiks pesan, termasuk dengan spasi, dan dari field modul', () => {
    expect(keBaris({ ...dasar, msg: 'live: sumber gagal' }).modul).toBe('live');
    expect(keBaris({ ...dasar, msg: 'pantau otomatis: putaran gagal' }).modul).toBe(
      'pantau-otomatis',
    );
    expect(keBaris({ ...dasar, msg: 'apa saja', modul: 'latar' }).modul).toBe('latar');
    expect(keBaris({ ...dasar, msg: 'tanpa prefiks' }).modul).toBe('server');
    expect(keBaris({ ...dasar, msg: 'asing: x', modul: 'bukan-modul' }).modul).toBe('server');
  });

  test('level, seq, waktu, kamera, simpang, jenis, kodeHttp', () => {
    const b = keBaris({
      ...dasar,
      level: 50,
      msg: 'cctv: status mati (http-403)',
      cctvId: 'cam-1',
      simpangId: 's1',
      jenis: 'http-403',
      kodeHttp: 403,
    });
    expect(b).toMatchObject({
      seq: 7,
      level: 'error',
      modul: 'cctv',
      kameraId: 'cam-1',
      simpangId: 's1',
      jenis: 'http-403',
      kodeHttp: 403,
    });
    expect(b.waktu).toBe(new Date(1_700_000_000_000).toISOString());
    expect(keBaris({ ...dasar, level: 30 }).level).toBe('info');
    expect(keBaris({ ...dasar, level: 40 }).level).toBe('warn');
  });

  test('jenis tidak dikenal dibuang', () => {
    expect(keBaris({ ...dasar, jenis: 'ngawur' }).jenis).toBeUndefined();
  });

  test('rincian: tanpa env/pid/hostname/stack/objek; teks dipotong 500', () => {
    const b = keBaris({
      ...dasar,
      env: 'production',
      pid: 1,
      hostname: 'h',
      stack: 's',
      err: { a: 1 },
      objek: { a: 1 },
      angka: 5,
      benar: true,
      kosong: null,
      panjang: 'x'.repeat(900),
      msg: 'y'.repeat(900),
    });
    expect(Object.keys(b.rincian).sort()).toEqual(['angka', 'benar', 'kosong', 'panjang']);
    expect(b.rincian.panjang).toHaveLength(500);
    expect(b.pesan).toHaveLength(500);
    expect(JSON.stringify(b)).not.toMatch(/production|hostname|"pid"|stack/);
  });
});

describe('alasan galat pemeriksa CCTV', () => {
  test('alasanDariKodeHttp', () => {
    expect(alasanDariKodeHttp(403)).toBe('http-403');
    expect(alasanDariKodeHttp(429)).toBe('http-429');
    expect(alasanDariKodeHttp(404)).toBe('http-4xx');
    expect(alasanDariKodeHttp(502)).toBe('http-5xx');
  });

  test('sebabGalatFetch: DNS dari kode atau pesan, batas waktu dari nama', () => {
    expect(sebabGalatFetch(Object.assign(new Error('x'), { code: 'ENOTFOUND' }))).toBe('dns');
    expect(sebabGalatFetch(new Error('getaddrinfo EAI_AGAIN host'))).toBe('dns');
    const abort = new Error('x');
    abort.name = 'AbortError';
    expect(sebabGalatFetch(abort)).toBe('batas-waktu');
    expect(sebabGalatFetch(new Error('ECONNREFUSED'))).toBeNull();
    expect(sebabGalatFetch('bukan galat')).toBeNull();
  });

  test('periksaDaftarPutar: 403, 429, ENOTFOUND, port localhost tertutup', async () => {
    const res = (s: number) =>
      (async () => new Response('x', { status: s })) as unknown as typeof fetch;
    expect(await periksaDaftarPutar('http://x.test/a.m3u8', { fetchFn: res(403) })).toMatchObject({
      alasan: 'http-403',
      kodeHttp: 403,
    });
    expect(await periksaDaftarPutar('http://x.test/a.m3u8', { fetchFn: res(429) })).toMatchObject({
      alasan: 'http-429',
    });
    const dns = (async () => {
      throw Object.assign(new Error('x'), { code: 'ENOTFOUND' });
    }) as unknown as typeof fetch;
    expect(await periksaDaftarPutar('http://x.test/a.m3u8', { fetchFn: dns })).toMatchObject({
      alasan: 'dns',
    });
    // port localhost yang tertutup: tidak boleh dianggap DNS
    const tertutup = await periksaDaftarPutar('http://127.0.0.1:1/a.m3u8', { timeoutMs: 3000 });
    expect(tertutup.hidup).toBe(false);
    expect(tertutup.alasan).not.toBe('dns');
  });
});
