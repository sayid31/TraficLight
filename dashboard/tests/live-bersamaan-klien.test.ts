/**
 * Klien live untuk live satu kamera bersama live simpang (29 Des 2026): status `simpang`/`tanpaDeteksi`, pesan `video`
 * baru saat sesi dialihkan, simpang berhenti saat ditonton, dan teks format. Soket tiruan (tanpa server/CCTV).
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  judulGalat,
  TEKS_TAMPILAN_RINGAN,
  TEKS_VIDEO_SAJA,
  teksMenontonSimpang,
  teksSimpangBerhenti,
} from '../app/lib/live/format';
import { KlienLive, type OpsiKlien, type StatusKlien } from '../app/lib/live/klien-live';

class SoketPalsu {
  readyState = 1;
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: unknown) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terkirim: string[] = [];
  tertutup = false;
  send(d: string) {
    this.terkirim.push(d);
  }
  close() {
    this.tertutup = true;
  }
  masuk(p: unknown) {
    this.onmessage?.({ data: JSON.stringify(p) });
  }
}

function buat(tambahan: Partial<OpsiKlien> = {}) {
  const soket: SoketPalsu[] = [];
  const status: StatusKlien[] = [];
  const video: unknown[] = [];
  const k = new KlienLive({
    url: 'ws://x',
    onStatus: (s) => status.push(s),
    onFrame: () => {},
    onVideo: (v) => video.push(v),
    buatSoket: () => {
      const s = new SoketPalsu();
      soket.push(s);
      return s;
    },
    ...tambahan,
  });
  k.mulai('cam-1', 'cctv', true);
  const s = soket[0] as SoketPalsu;
  s.onopen?.({});
  return { k, s, soket, status, video };
}

const statusDasar = {
  t: 'status',
  keadaan: 'berjalan',
  kameraId: 'cam-1',
  sumber: 'cctv',
  fps: 0,
  peringatanFps: false,
  percobaanSambung: 0,
  penonton: 1,
} as const;

describe('status simpang dan video saja', () => {
  test('status membawa simpang -> penonton simpang, klik henti hanya melepas', () => {
    const { k, s } = buat();
    s.masuk({ ...statusDasar, simpang: { id: 'sp-1', nama: 'Simpang Satu' } });
    expect(k.keadaan.simpang).toEqual({ id: 'sp-1', nama: 'Simpang Satu' });
    expect(k.keadaan.tanpaDeteksi).toBe(false);
    k.henti();
    const kirim = s.terkirim.map((t) => JSON.parse(t).t);
    expect(kirim).toEqual(['mulai', 'henti']); // tidak ada panggilan lain (penghentian simpang = HTTP DELETE)
  });

  test('tanpaDeteksi true dan false dibaca dari status', () => {
    const { k, s } = buat();
    s.masuk({ ...statusDasar, tanpaDeteksi: true });
    expect(k.keadaan.tanpaDeteksi).toBe(true);
    expect(k.keadaan.simpang).toBeNull();
    s.masuk({ ...statusDasar });
    expect(k.keadaan.tanpaDeteksi).toBe(false);
  });

  test('pengalihan video-saja ke tile: pesan video baru + status simpang, tanpa tutup/mulai ulang', () => {
    const { k, s, soket, video } = buat();
    s.masuk({ ...statusDasar, tanpaDeteksi: true });
    s.masuk({ t: 'video', mode: 'mse', mime: 'video/mp4', lebar: 640, tinggi: 360 });
    s.masuk({ ...statusDasar, simpang: { id: 'sp-1', nama: 'Simpang Satu' } });
    s.masuk({ t: 'video', mode: 'mse', mime: 'video/mp4', lebar: 640, tinggi: 360 });
    expect(video).toHaveLength(2); // pemutar menyambung ulang tiap pesan video
    expect(k.keadaan.simpang?.nama).toBe('Simpang Satu');
    expect(k.keadaan.tanpaDeteksi).toBe(false);
    expect(soket).toHaveLength(1);
    expect(s.tertutup).toBe(false);
    expect(s.terkirim).toHaveLength(1); // hanya `mulai` awal
  });

  test('simpang berhenti saat ditonton: sesi ditutup, tanpa sambung ulang otomatis', () => {
    const { k, s, soket } = buat({ tutupBilaSimpangBerhenti: true });
    s.masuk({ ...statusDasar, simpang: { id: 'sp-1', nama: 'Simpang Satu' } });
    s.masuk({
      t: 'status',
      keadaan: 'diam',
      kameraId: null,
      sumber: null,
      fps: 0,
      peringatanFps: false,
      percobaanSambung: 0,
      penonton: 0,
      simpang: { id: 'sp-1', nama: 'Simpang Satu' },
    });
    expect(k.keadaan.keadaan).toBe('diam');
    expect(k.keadaan.simpangBerhenti).toEqual({ nama: 'Simpang Satu' });
    expect(k.keadaan.simpang).toBeNull();
    expect(s.tertutup).toBe(true);
    expect(soket).toHaveLength(1);
    // Lanjut live satu kamera = mulai baru oleh pengguna.
    k.mulai('cam-1', 'cctv', true);
    expect(k.keadaan.simpangBerhenti).toBeNull();
    expect(soket).toHaveLength(2);
  });

  test('tanpa opsi tutupBilaSimpangBerhenti (tile Layar pantau) perilaku lama', () => {
    const { k, s } = buat();
    s.masuk({ ...statusDasar, simpang: { id: 'sp-1', nama: 'Simpang Satu' } });
    s.masuk({ ...statusDasar, keadaan: 'diam', simpang: { id: 'sp-1', nama: 'Simpang Satu' } });
    expect(k.keadaan.simpangBerhenti).toBeNull();
    expect(s.tertutup).toBe(false);
  });
});

describe('teks dan UI', () => {
  test('format: judul galat dan teks Indonesia', () => {
    expect(judulGalat('VIDEO_BUTUH_MSE')).toBe('Video saja butuh pemutar video langsung');
    expect(judulGalat('LIVE_KAMERA_AKTIF')).toBe('Live satu kamera sedang berjalan');
    expect(judulGalat('SIMPANG_AKTIF')).toBe('Simpang sedang dipantau');
    expect(teksMenontonSimpang('Pasar')).toBe('Menonton live simpang Pasar');
    expect(TEKS_VIDEO_SAJA).toBe('Video saja: deteksi dimatikan');
    expect(TEKS_TAMPILAN_RINGAN).toBe('Tampilan ringan');
    expect(teksSimpangBerhenti('Pasar')).toContain('Pasar');
  });

  test('PanelLive memuat tombol dan alert yang diminta (tes sumber; state hook tak bisa diset di render statis)', () => {
    const src = readFileSync(
      path.join(import.meta.dir, '../app/components/live/PanelLive.tsx'),
      'utf8',
    );
    expect(src).toContain("simpang || status.penonton > 1 ? 'Berhenti menonton'");
    expect(src).toContain('Lanjut live satu kamera');
    expect(src).toContain('{!tanpaDeteksi && <KartuHitungan');
    expect(src).toContain('{!modeMse && !tanpaDeteksi && (');
    expect(src).toContain("status.keadaan === 'berjalan' && !tanpaDeteksi");
  });
});
