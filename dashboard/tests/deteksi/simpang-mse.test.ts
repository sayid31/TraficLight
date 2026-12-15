/**
 * Video MSE di live simpang (tahap 2 plan video MSE): sesi mse/rgb per kamera, izin penonton tile, batas slot,
 * jawaban jpeg (fallback), encode malas, statistik super-admin. Sumber/detektor PALSU (tanpa ffmpeg, ONNX, CCTV).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mseMaksEfektif } from '../../server/deteksi/koleksi-live';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import { lepasKunci, PEMILIK_LIVE } from '../../server/deteksi/kunci-kamera';
import {
  dibuat,
  type G,
  KlienPalsu,
  KONTEKS_SA,
  KONTEKS_USER,
  lepasSemuaKunciUji,
  rakit,
  tidur,
  tunggu,
} from '../helpers/koleksi-palsu';

class KlienMse extends KlienPalsu {
  biner = 0;
  kirimBiner = (_d: Uint8Array) => {
    this.biner++;
  };
}

afterEach(async () => {
  for (const k of dibuat.splice(0)) await k.henti(undefined, 'tutup-server').catch(() => false);
  lepasSemuaKunciUji();
  (globalThis as G).__koleksiLive = null;
  lepasKunci(PEMILIK_LIVE);
});

const video = (k: KlienPalsu) =>
  k.pesan.filter((p): p is Extract<PesanServer, { t: 'video' }> => p.t === 'video');

describe('mseMaksEfektif', () => {
  test('rgb = 0; mse dibatasi 1 sampai tahap 3-4; nilai tak sah = 1', () => {
    expect(mseMaksEfektif({ videoSimpang: 'rgb', mseMaks: 4 })).toBe(0);
    expect(mseMaksEfektif({})).toBe(0);
    expect(mseMaksEfektif({ videoSimpang: 'mse' })).toBe(1);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: 4 })).toBe(1);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: 0 })).toBe(1);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: Number.NaN })).toBe(1);
  });
});

describe('sesi simpang mode rgb (bawaan)', () => {
  test('tanpa kamera mse; permintaan mse dijawab jpeg dan tetap menerima frame JPEG', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(r.sumberMse.size).toBe(0);
    expect(r.koleksi.status().kamera.every((k) => k.video === 'jpeg')).toBe(true);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(() => video(k).length >= 1);
    expect(video(k)[0]?.mode).toBe('jpeg');
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    expect(k.biner).toBe(0);
  });
});

describe('sesi simpang mode mse', () => {
  const konfig = { videoSimpang: 'mse' as const, mseMaks: 4 };

  test('hanya satu kamera (pertama) bermode mse; sisanya JPEG', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const mode = Object.fromEntries(r.koleksi.status().kamera.map((k) => [k.kameraId, k.video]));
    expect(mode).toEqual({ 'cac-timur': 'mse', 'cac-selatan': 'jpeg', 'cac-barat': 'jpeg' });
    await tunggu(() => r.sumber.size >= 2 && r.sumberMse.size >= 1);
    expect([...r.sumberMse.keys()]).toEqual(['cac-timur']);
    expect(r.sumber.has('cac-timur')).toBe(false); // kamera mse tidak memakai sumber rgb
  });

  test('tile meminta mse: video mse + init + fragmen + deteksi; tanpa frame JPEG', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(() => k.pesan.some((p) => p.t === 'deteksi'));
    expect(video(k)[0]?.mode).toBe('mse');
    expect(k.biner).toBeGreaterThanOrEqual(1); // init segment
    expect(k.pesan.some((p) => p.t === 'frame')).toBe(false);
    // encode malas: diminta nyala selama ada penonton mse
    expect(r.sumberMse.get('cac-timur')?.[0]?.perlu.at(-1)).toBe(true);
    expect(JSON.stringify(k.pesan)).not.toMatch(/https?:/);
  });

  test('kamera JPEG di sesi mse: permintaan mse dijawab jpeg', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-selatan', k, KONTEKS_USER, { mse: true });
    await tunggu(() => video(k).length >= 1);
    expect(video(k)[0]?.mode).toBe('jpeg');
  });

  test('klien tanpa kirimBiner tidak pernah mse (dijawab tetap bisa JPEG)', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienPalsu();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    expect(video(k).every((v) => v.mode === 'jpeg' || k.pesan.length === 0)).toBe(true);
  });

  test('tile tanpa meminta mse di kamera mse: menerima frame JPEG (tile biasa)', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER);
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    expect(k.biner).toBe(0);
  });

  test('batas penonton mse per kamera: yang melebihi dijawab jpeg', async () => {
    const r = rakit({ konfig, batasPenontonMse: 2 });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const ks = [new KlienMse(), new KlienMse(), new KlienMse()];
    for (const k of ks) r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(
      () => video(ks[2] as KlienMse).length >= 1 && video(ks[1] as KlienMse).length >= 1,
    );
    expect(video(ks[0] as KlienMse)[0]?.mode).toBe('mse');
    expect(video(ks[1] as KlienMse)[0]?.mode).toBe('mse');
    expect(video(ks[2] as KlienMse)[0]?.mode).toBe('jpeg');
    await tunggu(() => (ks[2] as KlienMse).pesan.some((p) => p.t === 'frame'));
  });

  test('encode malas: dimatikan setelah penonton mse terakhir pergi, dinyalakan lagi saat ada penonton', async () => {
    const r = rakit({ konfig, encodeUlangMse: true });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const sumber = () => r.sumberMse.get('cac-timur')?.[0];
    // tanpa penonton mse: encode tidak pernah dinyalakan
    await tidur(150);
    expect(sumber()?.perlu.includes(true) ?? false).toBe(false);
    const k = new KlienMse();
    const t = r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(() => sumber()?.perlu.at(-1) === true);
    t.pengelola.lepas(t.klien);
    await tunggu(() => sumber()?.perlu.at(-1) === false);
    const k2 = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-timur', k2, KONTEKS_USER, { mse: true });
    await tunggu(() => sumber()?.perlu.at(-1) === true);
  });

  test('status: video per kamera untuk semua peran; statistik video hanya super-admin', async () => {
    const r = rakit({ konfig, encodeUlangMse: true });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER, { mse: true });
    await tunggu(() => k.pesan.some((p) => p.t === 'deteksi'));
    const biasa = r.koleksi.status(false).kamera.find((x) => x.kameraId === 'cac-timur');
    expect(biasa?.video).toBe('mse');
    expect(biasa?.statistikVideo).toBeUndefined();
    const sa = r.koleksi.status(true).kamera.find((x) => x.kameraId === 'cac-timur');
    expect(sa?.statistikVideo).toMatchObject({
      penontonMse: 1,
      fpsSumber: 25,
      kbpsKlien: 900,
      encodeUlang: true,
    });
    const lain = r.koleksi.status(true).kamera.find((x) => x.kameraId === 'cac-selatan');
    expect(lain?.statistikVideo).toBeUndefined();
    expect(JSON.stringify(r.koleksi.status(true))).not.toMatch(/https?:/);
    void KONTEKS_SA;
  });
});
