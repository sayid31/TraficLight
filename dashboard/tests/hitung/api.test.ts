import { afterEach, describe, expect, test } from 'bun:test';
import {
  bacaBanding,
  buatSesi,
  infoKlipGt,
  pesanGalatGt,
  simpanSesi,
  urlCsvGt,
  urlVideoGt,
} from '../../app/lib/hitung/api';
import { urlEditorHitung } from '../../app/lib/hitung/tautan';
import type { LogGt } from '../../app/lib/hitung/tipe';
import { GalatLatihApi, pesanGalat } from '../../app/lib/latih/api';

const asli = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = asli;
});
const palsu = (status: number, body: unknown) => {
  const panggilan: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    panggilan.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return panggilan;
};

describe('klien API hitung', () => {
  test('url', () => {
    expect(urlVideoGt('k 1')).toBe('/api/app/latih/gt/k%201/video');
    expect(urlCsvGt('k', 's1')).toBe('/api/app/latih/gt/k/sesi/s1/csv');
    expect(urlEditorHitung('k', 'cam')).toBe('/app/penanda/cam?tab=hitung&klip=k');
    expect(urlEditorHitung('k')).toBe('/app/penanda?tab=hitung&klip=k');
  });
  test('info langsung; sesi dibungkus {sesi}', async () => {
    palsu(200, { fps: 30, lebar: 1280, tinggi: 574, durasi: 60, penanda: null });
    expect((await infoKlipGt('k')).fps).toBe(30);
    const log = { sid: 's1', klip: 'k' } as LogGt;
    const p = palsu(200, { sesi: log });
    expect((await buatSesi('k', 'utama')).sid).toBe('s1');
    expect(p[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(p[0]?.init?.body))).toEqual({ jenis: 'utama' });
  });
  test('simpan memakai PUT dan mengembalikan revisi baru; 409 REVISI_BASI', async () => {
    const p = palsu(200, { revisi: 4 });
    expect(await simpanSesi('k', { sid: 's1', revisi: 3 } as LogGt)).toBe(4);
    expect(p[0]?.init?.method).toBe('PUT');
    palsu(409, { code: 'REVISI_BASI' });
    const e = await simpanSesi('k', { sid: 's1', revisi: 3 } as LogGt).catch((x) => x);
    expect(e).toBeInstanceOf(GalatLatihApi);
    expect(e.code).toBe('REVISI_BASI');
    expect(pesanGalatGt(e)).toContain('revisi basi');
  });
  test('pesan galat kode baru', () => {
    for (const c of ['TUGAS_BERJALAN', 'SESI_KOSONG', 'PENANDA_TIDAK_ADA', 'LOG_TERLALU_BESAR'])
      expect(pesanGalatGt(new GalatLatihApi(422, c))).not.toBe(pesanGalat('GALAT'));
  });
  test('banding belum ada (404) = null', async () => {
    palsu(404, { code: 'BANDING_TIDAK_ADA' });
    expect(await bacaBanding('k', 's1')).toBeNull();
    palsu(404, { code: 'SESI_TIDAK_ADA' });
    await expect(bacaBanding('k', 's1')).rejects.toBeInstanceOf(GalatLatihApi);
    palsu(200, { keadaan: 'selesai', tabel: [], antre: [], kejadian: [] });
    expect((await bacaBanding('k', 's1'))?.keadaan).toBe('selesai');
    palsu(500, { code: 'GALAT' });
    await expect(bacaBanding('k', 's1')).rejects.toBeInstanceOf(GalatLatihApi);
  });
});
