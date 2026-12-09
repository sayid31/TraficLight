/**
 * Validasi ulang alamat tersimpan kamera asal 'ui' sebelum status, snapshot, dan live. Alamat uji berupa IP literal
 * 127.0.0.1 (pengganti "DNS berubah ke alamat privat") ke server lokal sungguhan: kamera berkas (perilaku lama)
 * tetap hidup, kamera 'ui' ditolak tanpa fetch. Tanpa CCTV nyata dan tanpa ffmpeg.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GalatCctv } from '../server/cctv/galat';
import { buatLayananCctv, gantiLayananCctv, type LayananCctv } from '../server/cctv/layanan';
import { buatDepBawaan } from '../server/deteksi/pengelola-bawaan';

const PLAYLIST = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg1.ts\n';
let dir = '';
let server: ReturnType<typeof Bun.serve>;
let layanan: LayananCctv;
let permintaan = 0;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'cctv-ui-'));
  server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: () => {
      permintaan++;
      return new Response(PLAYLIST);
    },
  });
  const url = `http://127.0.0.1:${server.port}/a.m3u8`;
  const csv = join(dir, 'u.csv');
  const pil = join(dir, 'p.json');
  writeFileSync(
    csv,
    `kelompok,lokasi,no,id,nama,format,keterangan,url\nA,K,1,cam-berkas,B,HLS,,${url}\n`,
  );
  writeFileSync(pil, JSON.stringify({ kamera: [{ id: 'cam-berkas', lokasi: 'K', nama: 'B' }] }));
  layanan = buatLayananCctv({
    jalurCsv: () => csv,
    jalurPilihan: () => pil,
    tambahan: {
      kamera: () => [{ id: 'cam-ui', lokasi: 'K', nama: 'U' }],
      url: () => url,
    },
  });
  gantiLayananCctv(layanan);
});
afterAll(() => {
  gantiLayananCctv(null);
  server.stop(true);
  rmSync(dir, { recursive: true, force: true });
});

describe('kamera asal ui divalidasi ulang', () => {
  test('pastikanAlamatAman: berkas lolos, ui ke alamat privat ditolak tanpa membawa alamat', async () => {
    await expect(layanan.pastikanAlamatAman('cam-berkas')).resolves.toBeUndefined();
    const e = await layanan.pastikanAlamatAman('cam-ui').then(
      () => null,
      (x) => x,
    );
    expect(e).toBeInstanceOf(GalatCctv);
    expect(e).toMatchObject({ status: 403, code: 'HOST_DILARANG' });
    expect(String(e.message)).not.toContain('127.0.0.1');
  });

  test('status: berkas hidup (perilaku lama); ui mati (jaringan) tanpa permintaan keluar', async () => {
    const sebelum = permintaan;
    const b = await layanan.status.periksaSekarang('cam-berkas');
    expect(b.status).toBe('hidup');
    const sesudahBerkas = permintaan;
    expect(sesudahBerkas).toBe(sebelum + 1);
    const u = await layanan.status.periksaSekarang('cam-ui');
    expect(u).toMatchObject({ status: 'mati', alasan: 'jaringan' });
    expect(permintaan).toBe(sesudahBerkas);
  });

  test('snapshot: ui ditolak sebelum ffmpeg dengan HOST_DILARANG', async () => {
    const e = await layanan.snapshot.ambil('cam-ui').then(
      () => null,
      (x) => x,
    );
    expect(e).toMatchObject({ status: 403, code: 'HOST_DILARANG' });
    expect(String(e.message)).not.toContain('127.0.0.1');
    expect(layanan.snapshot.kameraAktif).toBeNull();
  });

  test('live: validasiAlamat melempar GalatLive HOST_DILARANG untuk ui; berkas dan rekaman lolos', async () => {
    const dep = buatDepBawaan();
    await expect(dep.validasiAlamat?.('cam-ui', 'cctv')).rejects.toMatchObject({
      kode: 'HOST_DILARANG',
    });
    await expect(dep.validasiAlamat?.('cam-berkas', 'cctv')).resolves.toBeUndefined();
    await expect(dep.validasiAlamat?.('cam-ui', 'rekaman')).resolves.toBeUndefined();
  });
});
