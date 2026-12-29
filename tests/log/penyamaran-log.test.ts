/**
 * Kebocoran alamat CCTV ke log: setiap turunan alamat (host, jalur, kunci, kueri) tidak boleh muncul di isi
 * `logBuffer` yang dicatat lewat `logger` (msg, meta bersarang, Error, stderr ffmpeg, host tanpa skema, beda
 * huruf, dan bentuk ter-encode).
 */
import { afterEach, beforeAll, describe, expect, test } from 'bun:test';
import {
  daftarkanRahasia,
  kosongkanRegistriRahasia,
  samarkanLog,
  turunanRahasia,
} from '../../server/cctv/penyamaran';
import { logger } from '../../server/logger';
import { logBuffer } from '../../server/mcp/log-buffer';

const URL_PALSU = 'https://cam-rahasia.example.test/live/AbCdEf123456/index.m3u8?token=TOK123456';

const isiBuffer = () => JSON.stringify(logBuffer.query({ limit: 2000 })).toLowerCase();

function pastikanBersih() {
  const teks = isiBuffer();
  const bocor = turunanRahasia(URL_PALSU).filter((r) => teks.includes(r.toLowerCase()));
  expect(bocor).toEqual([]);
}

beforeAll(() => {
  kosongkanRegistriRahasia();
  daftarkanRahasia(URL_PALSU);
});
afterEach(() => logBuffer.clear());

describe('penyamaran log', () => {
  test('msg', () => {
    logger.warn(`gagal membuka ${URL_PALSU}`);
    logger.error({ kameraId: 'c1' }, `sumber ${URL_PALSU} gagal`);
    pastikanBersih();
    expect(isiBuffer()).toContain('[url]');
  });

  test('meta bersarang sampai kedalaman 3 dan array', () => {
    logger.warn(
      { a: { b: { c: URL_PALSU } }, daftar: [URL_PALSU, { x: 'host cam-rahasia.example.test' }] },
      'meta bersarang',
    );
    pastikanBersih();
  });

  test('objek lebih dalam dari 3 tingkat tidak lolos mentah', () => {
    logger.warn({ a: { b: { c: { d: URL_PALSU } } } }, 'sangat dalam');
    pastikanBersih();
  });

  test('Error: hanya nama dan pesan, tanpa stack, tersamar', () => {
    logger.error(new Error(`fetch ${URL_PALSU} gagal`), 'galat umum');
    logger.error({ err: new Error(`dalam ${URL_PALSU}`) }, 'galat di meta');
    pastikanBersih();
    expect(isiBuffer()).not.toContain('stack');
  });

  test('stderr ffmpeg: host tanpa skema', () => {
    logger.warn('Failed to resolve hostname cam-rahasia.example.test: Name or service not known');
    pastikanBersih();
  });

  test('beda huruf besar/kecil', () => {
    logger.warn(
      'HOST CAM-RAHASIA.EXAMPLE.TEST dan jalur /LIVE/ABCDEF123456/INDEX.M3U8 kunci tok123456',
    );
    pastikanBersih();
  });

  test('URL ter-encode', () => {
    logger.warn(
      `redirect ke ${encodeURIComponent(URL_PALSU)} dan ${encodeURIComponent('AbCdEf123456')}`,
    );
    pastikanBersih();
  });

  test('pola skema:// selalu aktif walau tidak terdaftar', () => {
    expect(samarkanLog('buka rtsp://10.1.2.3:554/stream1 sekarang')).toBe('buka [url] sekarang');
  });

  test('registri dibatasi dan pendaftaran ulang tidak menggandakan', () => {
    daftarkanRahasia(URL_PALSU);
    daftarkanRahasia(URL_PALSU);
    expect(samarkanLog('cam-rahasia.example.test')).toBe('[url]');
    expect(samarkanLog('teks biasa tanpa rahasia')).toBe('teks biasa tanpa rahasia');
  });

  test('nilai non-string dan teks tidak berkaitan dipertahankan', () => {
    logger.info({ jumlah: 3, aktif: true, kosong: null }, 'status biasa');
    const e = logBuffer.query({ limit: 1 })[0];
    expect(e).toMatchObject({ jumlah: 3, aktif: true, kosong: null, msg: 'status biasa' });
  });
});

describe('regresi: kata umum dari URL tidak ikut tersamar', () => {
  const URL_KATA =
    'https://cam-rahasia.example.test/live/stream/cam1/index.m3u8?token=TOK123456&type=live&quality=high';

  test('kata umum tetap terbaca, field terstruktur utuh, host/token/URL utuh tersamar', () => {
    daftarkanRahasia(URL_KATA);
    const pesan = samarkanLog('live: sumber gagal streaming dari stream kamera type quality high');
    expect(pesan).toBe('live: sumber gagal streaming dari stream kamera type quality high');

    logger.warn(
      { modul: 'live', jenis: 'dns', kodeHttp: 403, kameraId: 'cam-x' },
      'live: sumber gagal streaming dari stream kamera',
    );
    const e = logBuffer.query({ limit: 1 })[0];
    expect(e).toMatchObject({
      modul: 'live',
      jenis: 'dns',
      kodeHttp: 403,
      msg: 'live: sumber gagal streaming dari stream kamera',
    });

    expect(samarkanLog('resolve cam-rahasia.example.test gagal')).toBe('resolve [url] gagal');
    expect(samarkanLog('kunci TOK123456 ditolak')).toBe('kunci [url] ditolak');
    expect(samarkanLog(`buka ${URL_KATA} sekarang`)).toBe('buka [url] sekarang');
  });

  test('batas registri membuang alamat terlama beserta turunannya, yang terbaru tetap tersamar', () => {
    kosongkanRegistriRahasia();
    const url = (i: number) =>
      `https://host${i}-kamera.example.test/p/kunci${i}abcdef/x.m3u8?k=KEY${i}987654`;
    for (let i = 0; i < 600; i++) daftarkanRahasia(url(i));
    expect(samarkanLog('host0-kamera.example.test')).toBe('host0-kamera.example.test');
    expect(samarkanLog('host599-kamera.example.test')).toBe('[url]');
    kosongkanRegistriRahasia();
    daftarkanRahasia(URL_PALSU);
  });

  test('objek non-polos (URL, Map) di meta disamarkan', () => {
    logger.warn({ u: new URL(URL_KATA), peta: new Map([['a', URL_KATA]]) }, 'objek khusus');
    const teks = isiBuffer();
    expect(teks).not.toContain('cam-rahasia');
    expect(teks).not.toContain('tok123456');
  });
});
