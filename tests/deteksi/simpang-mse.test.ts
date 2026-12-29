/**
 * Video MSE di live simpang (plan video MSE tahap 2-4): sesi mse/rgb per kamera, izin penonton tile, batas slot,
 * jawaban jpeg (fallback), encode malas, statistik super-admin. Sumber/detektor PALSU (tanpa ffmpeg, ONNX, CCTV).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { MSE_MAKS_BAWAAN, mseMaksEfektif } from '../../server/deteksi/koleksi-live';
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
  SIMPANG,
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
  test('rgb = 0; mse = mseMaks (bulat >= 1); <1 atau tak valid = bawaan 4', () => {
    expect(mseMaksEfektif({ videoSimpang: 'rgb', mseMaks: 4 })).toBe(0);
    expect(mseMaksEfektif({})).toBe(0);
    expect(mseMaksEfektif({ videoSimpang: 'mse' })).toBe(MSE_MAKS_BAWAAN);
    expect(MSE_MAKS_BAWAAN).toBe(4);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: 1 })).toBe(1);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: 2.9 })).toBe(2);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: 0 })).toBe(4);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: -3 })).toBe(4);
    expect(mseMaksEfektif({ videoSimpang: 'mse', mseMaks: Number.NaN })).toBe(4);
  });
});

describe('sesi simpang mode rgb (bawaan)', () => {
  test('rgb: semua kamera jpeg dan buatSumberMse tidak pernah dipanggil', async () => {
    const r = rakit({ konfig: { videoSimpang: 'rgb', mseMaks: 4 } });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    await tunggu(() => r.sumber.size >= 3);
    expect(r.sumberMse.size).toBe(0);
    expect(r.koleksi.status().kamera.every((k) => k.video === 'jpeg')).toBe(true);
  });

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

  test('semua kamera sesi (hingga 4) bermode mse; tanpa sumber rgb', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const mode = Object.fromEntries(r.koleksi.status().kamera.map((k) => [k.kameraId, k.video]));
    expect(mode).toEqual({ 'cac-timur': 'mse', 'cac-selatan': 'mse', 'cac-barat': 'mse' });
    await tunggu(() => r.sumberMse.size >= 3);
    expect([...r.sumberMse.keys()].sort()).toEqual(['cac-barat', 'cac-selatan', 'cac-timur']);
    expect(r.sumber.size).toBe(0);
  });

  test('4 kamera bermode mse, kamera ke-5 dan seterusnya jpeg', async () => {
    const r = rakit({ konfig: { ...konfig, kameraMaks: 5 } });
    await r.koleksi.mulai('besar', KONTEKS_USER);
    const mode = r.koleksi.status().kamera.map((k) => k.video);
    expect(mode).toEqual(['mse', 'mse', 'mse', 'mse', 'jpeg']);
    await tunggu(() => r.sumber.size >= 1 && r.sumberMse.size >= 4);
    expect([...r.sumber.keys()]).toEqual(['besar-e']);
    const k = new KlienMse();
    r.koleksi.tonton('besar', 'besar-e', k, KONTEKS_USER, { mse: true });
    await tunggu(() => video(k).length >= 1);
    expect(video(k)[0]?.mode).toBe('jpeg');
  });

  test('4 kamera sekaligus masing-masing 1 penonton tidak melebihi batas penonton per kamera', async () => {
    const r = rakit({ konfig: { ...konfig, kameraMaks: 5 }, batasPenontonMse: 1 });
    await r.koleksi.mulai('besar', KONTEKS_USER);
    const ids = ['besar-a', 'besar-b', 'besar-c', 'besar-d'];
    const ks = ids.map(() => new KlienMse());
    ids.forEach((id, i) => {
      r.koleksi.tonton('besar', id, ks[i] as KlienMse, KONTEKS_USER, { mse: true });
    });
    await tunggu(() => ks.every((k) => video(k).length >= 1));
    expect(ks.map((k) => video(k)[0]?.mode)).toEqual(['mse', 'mse', 'mse', 'mse']);
    // penonton kedua di kamera yang sudah penuh dijawab jpeg; kamera lain tidak terpengaruh
    const lebih = new KlienMse();
    r.koleksi.tonton('besar', 'besar-a', lebih, KONTEKS_USER, { mse: true });
    await tunggu(() => video(lebih).length >= 1);
    expect(video(lebih)[0]?.mode).toBe('jpeg');
    for (const id of ids) {
      const v = r.koleksi.status(true).kamera.find((x) => x.kameraId === id)?.statistikVideo;
      expect(v?.penontonMse).toBe(1);
    }
  });

  test('mseMaks 2: dua kamera pertama mse, sisanya jpeg', async () => {
    const r = rakit({ konfig: { videoSimpang: 'mse', mseMaks: 2 } });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(r.koleksi.status().kamera.map((k) => k.video)).toEqual(['mse', 'mse', 'jpeg']);
  });

  test('kaki baru ikut mse tanpa perubahan kode (selama di bawah batas)', async () => {
    const asal = SIMPANG.lain?.kaki.slice() ?? [];
    try {
      SIMPANG.lain?.kaki.push({ kameraId: 'lain-s', arah: 'S', urutan: 2 });
      const r = rakit({ konfig });
      await r.koleksi.mulai('lain', KONTEKS_USER);
      expect(r.koleksi.status().kamera.map((k) => k.video)).toEqual(['mse', 'mse', 'mse']);
    } finally {
      if (SIMPANG.lain) SIMPANG.lain.kaki = asal;
    }
  });

  test('kegagalan sumber mse satu kamera tidak mengganggu kamera lain', async () => {
    const r = rakit({ konfig, mseGagal: ['cac-timur'] });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-selatan', k, KONTEKS_USER, { mse: true });
    await tunggu(() => k.pesan.some((p) => p.t === 'deteksi'));
    expect(video(k)[0]?.mode).toBe('mse');
    const st = r.koleksi.status().kamera;
    expect(st.find((x) => x.kameraId === 'cac-selatan')?.keadaan).not.toBe('galat');
    expect(st.find((x) => x.kameraId === 'cac-barat')?.keadaan).not.toBe('galat');
  });

  test('penonton mse tiap kamera: encode malas independen', async () => {
    const r = rakit({ konfig, encodeUlangMse: true });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienMse();
    r.koleksi.tonton('cacaban', 'cac-selatan', k, KONTEKS_USER, { mse: true });
    await tunggu(() => r.sumberMse.get('cac-selatan')?.[0]?.perlu.at(-1) === true);
    expect(r.sumberMse.get('cac-timur')?.[0]?.perlu.includes(true) ?? false).toBe(false);
  });

  test('henti simpang menutup semua sumber mse (tanpa sumber yatim)', async () => {
    const r = rakit({ konfig });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    await tunggu(() => r.sumberMse.size >= 3);
    await r.koleksi.henti(undefined, 'henti-simpang');
    for (const l of r.sumberMse.values()) for (const s of l) expect(s.ditutup).toBe(true);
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
    const r = rakit({ konfig: { videoSimpang: 'mse', mseMaks: 1 } });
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
    // semua kamera mse punya statistik (super-admin) dan total kbps; pengguna biasa tidak melihatnya
    const lain = r.koleksi.status(true).kamera.find((x) => x.kameraId === 'cac-selatan');
    expect(lain?.statistikVideo).toBeDefined();
    expect(r.koleksi.status(true).kbpsKlienTotal).toBe(900 * 3);
    expect(r.koleksi.status(false).kbpsKlienTotal).toBeUndefined();
    expect(r.koleksi.status(false).kamera.every((x) => x.statistikVideo === undefined)).toBe(true);
    expect(JSON.stringify(r.koleksi.status(true))).not.toMatch(/https?:/);
    void KONTEKS_SA;
  });
});
