/**
 * Penyebab gagal rekam (tanpa CCTV dan tanpa ffmpeg): proses palsu menulis stderr ffmpeg tertentu. Diperiksa:
 * klasifikasi penyebab aman (tanpa URL), alasan tercatat di status dan log, relay lokal dicoba sekali bila
 * sambungan langsung gagal sertifikat (rantai TLS tidak lengkap), dan relay HLS meneruskan daftar putar + segmen.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lepasKunci } from '../../server/deteksi/kunci-kamera';
import {
  klasifikasiGalat,
  type PemijahRekam,
  PerekamKlip,
  type ProsesRekam,
} from '../../server/latih/rekam';
import { mulaiRelayHls, tulisUlangDaftarPutar } from '../../server/latih/relay-hls';
import type { KonfigLatih } from '../../server/latih/retensi';

const URL_RAHASIA = 'https://rahasia-cctv.example.test:5444/live/KUNCI-RAHASIA/index.m3u8';
const KONFIG: KonfigLatih = {
  kuotaByte: 1e9,
  umurJam: 48,
  umurGtHari: 14,
  hapusSetelahFrame: true,
};

function teks(s: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(s));
      c.close();
    },
  });
}
function proses(kode: number, stderr: string): ProsesRekam {
  return {
    stdout: null,
    stderr: teks(stderr),
    exited: Promise.resolve(kode),
    kill() {},
    berhenti() {},
  };
}

let dir = '';
let log: string[] = [];
afterEach(() => {
  lepasKunci('rekam');
  log = [];
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function buat(
  pemijah: PemijahRekam,
  relay?: (u: string) => Promise<{ url: string; tutup(): void }>,
) {
  dir = mkdtempSync(join(tmpdir(), 'latih-galat-'));
  mkdirSync(dir, { recursive: true });
  return new PerekamKlip({
    dir,
    urlUntuk: () => URL_RAHASIA,
    lokasi: () => 'pasuruan',
    privasi: () => null,
    ffmpeg: () => 'ffmpeg-palsu',
    ffprobe: () => 'ffprobe-palsu',
    pemijah,
    relay,
    konfig: () => KONFIG,
    terpakaiByte: () => 0,
    snapshotAktif: () => null,
    durasiMin: 3,
    log: (m, meta) => log.push(`${m} ${JSON.stringify(meta ?? {})}`),
  });
}

describe('klasifikasiGalat', () => {
  test.each([
    ['[tls @ 0x1] Peer certificate failed verification\nError opening input', 'SERTIFIKAT'],
    ['Server returned 403 Forbidden (access denied)', 'DITOLAK'],
    ['Server returned 404 Not Found', 'TIDAK_DITEMUKAN'],
    ['Connection refused', 'SAMBUNGAN_DITOLAK'],
    ['Connection timed out', 'TIDAK_TERJANGKAU'],
    ['Failed to resolve hostname x: Name or service not known', 'TIDAK_TERJANGKAU'],
    ['Unsupported codec', 'CODEC'],
    ['Invalid data found when processing input', 'DATA_RUSAK'],
    ['', 'TIDAK_ADA_DATA'],
  ])('%s -> %s', (stderr, alasan) => {
    const r = klasifikasiGalat(stderr);
    expect(r.alasan).toBe(alasan as string);
    expect(r.teks).not.toMatch(/https?:|rahasia/i);
  });
});

describe('alasan gagal di status dan log', () => {
  test('sertifikat tanpa relay: alasan SERTIFIKAT, URL tidak bocor', async () => {
    const p = buat(() =>
      proses(251, `[tls @ 0x1] Peer certificate failed verification\nError opening ${URL_RAHASIA}`),
    );
    p.mulai('cam', 3, false, { actor: null });
    await p.menunggu();
    const s = p.status();
    expect(s).toMatchObject({ keadaan: 'gagal', kode: 'REKAM_GAGAL', alasan: 'SERTIFIKAT' });
    expect(s?.pesan).toContain('sertifikat');
    const semua = JSON.stringify(s) + log.join('\n');
    expect(semua).not.toContain('KUNCI-RAHASIA');
    expect(semua).not.toContain('rahasia-cctv');
    expect(log.some((l) => l.includes('latih: rekam gagal') && l.includes('SERTIFIKAT'))).toBe(
      true,
    );
    expect(existsSync(join(dir, 'rekaman', '.sementara', 'pasuruan_20261201-0000.ts'))).toBe(false);
  });

  test('sambungan ditolak: alasan SAMBUNGAN_DITOLAK dan relay TIDAK dicoba', async () => {
    let relayDipanggil = 0;
    const p = buat(
      () => proses(251, 'Connection refused'),
      async () => {
        relayDipanggil++;
        return { url: 'http://127.0.0.1:1/m.m3u8', tutup() {} };
      },
    );
    p.mulai('cam', 3, false, { actor: null });
    await p.menunggu();
    expect(p.status()).toMatchObject({ keadaan: 'gagal', alasan: 'SAMBUNGAN_DITOLAK' });
    expect(relayDipanggil).toBe(0);
  });

  test('gagal sertifikat lalu relay dipakai sekali; ffmpeg kedua memakai alamat relay (bukan URL asli)', async () => {
    const dipakai: string[] = [];
    let tutup = 0;
    const p = buat(
      (_b, args) => {
        const i = args.indexOf('-i');
        dipakai.push(args[i + 1] ?? '');
        if (args.includes('mpegts') && dipakai.length === 1)
          return proses(251, '[tls @ 0x1] Peer certificate failed verification');
        if (args.includes('mpegts')) {
          writeFileSync(args[args.length - 1] as string, 'x'.repeat(5000));
          return proses(0, '');
        }
        return proses(1, 'Invalid data found when processing input'); // remux palsu gagal
      },
      async () => ({
        url: 'http://127.0.0.1:1/m.m3u8',
        tutup: () => {
          tutup++;
        },
      }),
    );
    p.mulai('cam', 3, false, { actor: null });
    await p.menunggu();
    expect(dipakai[0]).toBe(URL_RAHASIA);
    expect(dipakai[1]).toBe('http://127.0.0.1:1/m.m3u8');
    expect(tutup).toBe(1);
    expect(p.status()).toMatchObject({ keadaan: 'gagal', alasan: 'REMUX' });
    expect(log.some((l) => l.includes('relay lokal'))).toBe(true);
  });

  test('klip tidak terbaca: alasan DURASI_PENDEK', async () => {
    const p = buat((_b, args) => {
      if (args.includes('mpegts')) {
        writeFileSync(args[args.length - 1] as string, 'x'.repeat(100));
        return proses(0, '');
      }
      if (args.includes('mp4')) {
        writeFileSync(args[args.length - 1] as string, 'y');
        return proses(0, '');
      }
      return { ...proses(0, ''), stdout: teks('0.5\n') }; // ffprobe: 0,5 dtk dari 3 diminta
    });
    p.mulai('cam', 3, false, { actor: null });
    await p.menunggu();
    expect(p.status()).toMatchObject({ keadaan: 'gagal', alasan: 'DURASI_PENDEK' });
    expect(p.status()?.pesan).toContain('terlalu pendek');
  });
});

describe('relay HLS', () => {
  test('tulisUlangDaftarPutar: relatif dan absolut satu asal jadi /r/..., asal lain dibiarkan', () => {
    const dasar = new URL('https://a.test:5444/live/x/index.m3u8?k=1');
    const keluar = tulisUlangDaftarPutar(
      [
        '#EXTM3U',
        '#EXT-X-KEY:METHOD=AES-128,URI="kunci.bin"',
        '#EXTINF:2.0,',
        'seg1.ts',
        'https://a.test:5444/lain/seg2.ts?t=9',
        'https://b.test/seg3.ts',
      ].join('\n'),
      dasar,
    ).split('\n');
    expect(keluar[1]).toContain('URI="/r/live/x/kunci.bin"');
    expect(keluar[3]).toBe('/r/live/x/seg1.ts');
    expect(keluar[4]).toBe('/r/lain/seg2.ts?t=9');
    expect(keluar[5]).toBe('https://b.test/seg3.ts');
  });

  test('meneruskan daftar putar dan segmen dari hulu; menolak jalur di luar /r/ dan ..', async () => {
    const hulu = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/live/index.m3u8')
          return new Response('#EXTM3U\n#EXTINF:2,\nseg1.ts\n');
        if (u.pathname === '/live/seg1.ts') return new Response('DATA-SEGMEN');
        return new Response('x', { status: 404 });
      },
    });
    const relay = await mulaiRelayHls(`http://127.0.0.1:${hulu.port}/live/index.m3u8`);
    try {
      const m = await (await fetch(relay.url)).text();
      expect(m).toContain('/r/live/seg1.ts');
      const dasar = new URL(relay.url);
      expect(await (await fetch(new URL('/r/live/seg1.ts', dasar))).text()).toBe('DATA-SEGMEN');
      expect((await fetch(new URL('/lain', dasar))).status).toBe(404);
      expect((await fetch(new URL('/r/live/nada.ts', dasar))).status).toBe(502);
    } finally {
      relay.tutup();
      hulu.stop(true);
    }
  });
});
