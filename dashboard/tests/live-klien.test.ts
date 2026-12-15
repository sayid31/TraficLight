/**
 * Klien live (tanpa React): fungsi murni dan KlienLive terhadap server WebSocket tiruan (port acak) yang
 * mengirim pesan sesuai kontrak. Server nyata belum dipakai di sini.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  barisHitungan,
  judulGalat,
  labelMasukKeluar,
  ringkasPerKelas,
  skalaKotak,
  teksAntrean,
  teksFps,
  teksPeringatanFps,
  teksStatus,
  ukuranGaris,
  urlWsLive,
} from '../app/lib/live/format';
import { KlienLive, type StatusKlien } from '../app/lib/live/klien-live';

// JPEG 1x1 sintetis (cukup sebagai muatan; tidak didekode di tes ini).
const JPEG_KECIL =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

describe('fungsi murni', () => {
  test('urlWsLive menurunkan skema dari lokasi', () => {
    expect(urlWsLive({ protocol: 'http:', host: 'localhost:3005' })).toBe(
      'ws://localhost:3005/api/app/live/ws',
    );
    expect(urlWsLive({ protocol: 'https:', host: 'x.id' })).toBe('wss://x.id/api/app/live/ws');
  });

  test('teksStatus untuk tiap keadaan', () => {
    expect(teksStatus('diam').label).toBe('Belum berjalan');
    expect(teksStatus('menghubungkan').label).toContain('Menghubungkan');
    expect(teksStatus('berjalan').warna).toBe('green');
    expect(teksStatus('menyambung-ulang', 3).label).toBe('Menyambung ulang (ke-3)');
    expect(teksStatus('galat').warna).toBe('red');
  });

  test('teks FPS, peringatan, dan antrean', () => {
    expect(teksFps(2.345)).toBe('2.3 FPS');
    expect(teksFps(0)).toBe('-');
    expect(teksPeringatanFps(2)).toContain('di bawah 3');
    expect(teksAntrean(null)).toBe('Belum tersedia');
    expect(teksAntrean(42.4)).toBe('42%');
  });

  test('judulGalat mengenali kamera lain aktif', () => {
    expect(judulGalat('KAMERA_LAIN_AKTIF')).toBe('Kamera lain sedang ditayangkan');
    expect(judulGalat('SESI_SIBUK')).toBe('Kamera lain sedang dipantau');
    expect(judulGalat('XYZ')).toBe('Pantauan gagal dimulai');
  });

  test('barisHitungan urut abjad', () => {
    const b = barisHitungan({
      perKelasDiZona: { motor: 5, mobil: 2 },
      totalDiZona: 7,
      masuk: 0,
      keluar: 0,
      menunggu: 0,
      antreanPersen: null,
      adaPenanda: true,
    });
    expect(b.map((x) => x.label)).toEqual(['mobil', 'motor']);
  });

  test('rincian per kelas dan label masuk/keluar (antrean vs cara lama)', () => {
    expect(ringkasPerKelas({ motor: 5, mobil: 2, bus: 0 })).toBe('mobil 2 · motor 5');
    expect(ringkasPerKelas({})).toBeNull();
    expect(ringkasPerKelas(undefined)).toBeNull();
    expect(labelMasukKeluar({ adaGarisMasuk: true }).masuk).toBe('Masuk antrean');
    expect(labelMasukKeluar({ adaGarisMasuk: false }).keluar).toBe('Keluar (cara lama)');
    expect(labelMasukKeluar({}).masuk).toBe('Masuk (cara lama)');
  });

  test('skalaKotak: skala, jepit, dan tolak kotak tak valid', () => {
    const g = { lebar: 1000, tinggi: 500 };
    const k = { lebar: 500, tinggi: 250 };
    expect(skalaKotak({ x1: 100, y1: 100, x2: 300, y2: 200 }, g, k)).toEqual({
      x: 50,
      y: 50,
      w: 100,
      h: 50,
    });
    const j = skalaKotak({ x1: -50, y1: 0, x2: 2000, y2: 100 }, g, k);
    expect(j).toEqual({ x: 0, y: 0, w: 500, h: 50 });
    expect(skalaKotak({ x1: 10, y1: 10, x2: 10, y2: 50 }, g, k)).toBeNull();
    expect(skalaKotak({ x1: 0, y1: 0, x2: 5, y2: 5 }, { lebar: 0, tinggi: 0 }, k)).toBeNull();
    expect(skalaKotak({ x1: Number.NaN, y1: 0, x2: 5, y2: 5 }, g, k)).toBeNull();
  });

  test('ukuranGaris naik saat kanvas tampil lebih kecil, dibatasi', () => {
    expect(ukuranGaris(1280, 1280)).toEqual({ garis: 2, huruf: 12 });
    expect(ukuranGaris(1280, 640).huruf).toBe(24);
    expect(ukuranGaris(1280, 10).huruf).toBe(48);
  });
});

type Server = ReturnType<typeof Bun.serve>;
const servers: Server[] = [];
const klienAktif: KlienLive[] = [];

afterEach(() => {
  for (const k of klienAktif.splice(0)) k.putus();
  for (const s of servers.splice(0)) s.stop(true);
});

const tunggu = async (kondisi: () => boolean, ms = 3000) => {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('waktu habis menunggu kondisi');
    await Bun.sleep(10);
  }
};

function frame(seq: number) {
  return {
    t: 'frame',
    seq,
    pts: seq * 0.1,
    lebar: 640,
    tinggi: 360,
    jpegBase64: JPEG_KECIL,
    kotak: [{ x1: 10, y1: 10, x2: 100, y2: 80, skor: 0.8, kelas: 'mobil', id: 7 }],
    hitungan: {
      perKelasDiZona: { mobil: 1 },
      totalDiZona: 1,
      masuk: 2,
      keluar: 1,
      menunggu: 0,
      antreanPersen: null,
      adaPenanda: true,
    },
    fps: 2.1,
    latensiMs: 120,
  };
}

function buatServer(opsi: { galatKamera?: string } = {}) {
  const diterima: unknown[] = [];
  let tutup = 0;
  const s = Bun.serve({
    port: 0,
    fetch(req, srv) {
      if (srv.upgrade(req)) return undefined;
      return new Response('x', { status: 400 });
    },
    websocket: {
      message(ws, m) {
        const p = JSON.parse(String(m));
        diterima.push(p);
        if (p.t !== 'mulai') return;
        if (opsi.galatKamera && p.kameraId === opsi.galatKamera) {
          ws.send(
            JSON.stringify({
              t: 'galat',
              kode: 'KAMERA_LAIN_AKTIF',
              pesan: 'Kamera lain sedang aktif.',
            }),
          );
          return;
        }
        ws.send(
          JSON.stringify({
            t: 'status',
            keadaan: 'berjalan',
            kameraId: p.kameraId,
            sumber: p.sumber,
            fps: 2.1,
            peringatanFps: true,
            percobaanSambung: 0,
          }),
        );
        ws.send(JSON.stringify(frame(1)));
      },
      close() {
        tutup += 1;
      },
    },
  });
  servers.push(s);
  return { s, url: `ws://localhost:${s.port}/`, diterima, tutupan: () => tutup };
}

function buatKlien(url: string, ekstra: Partial<ConstructorParameters<typeof KlienLive>[0]> = {}) {
  const status: StatusKlien[] = [];
  const frames: { seq: number; kotak: unknown[] }[] = [];
  const k = new KlienLive({
    url,
    onStatus: (s) => status.push(s),
    onFrame: (f) => frames.push({ seq: f.seq, kotak: f.kotak }),
    jeda: () => 20,
    ...ekstra,
  });
  klienAktif.push(k);
  return { k, status, frames };
}

describe('KlienLive terhadap server tiruan', () => {
  test('mulai -> status berjalan dengan peringatan FPS dan frame diterima', async () => {
    const sv = buatServer();
    const { k, status, frames } = buatKlien(sv.url);
    k.mulai('klip-uji', 'rekaman');
    expect(k.keadaan.keadaan).toBe('menghubungkan');
    await tunggu(() => frames.length > 0);
    expect(sv.diterima[0]).toEqual({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman' });
    expect(k.keadaan.keadaan).toBe('berjalan');
    expect(k.keadaan.peringatanFps).toBe(true);
    expect(frames[0]?.kotak).toHaveLength(1);
    expect(status.some((s) => s.keadaan === 'menghubungkan')).toBe(true);
  });

  test('henti mengirim pesan henti, menutup soket, status kembali diam', async () => {
    const sv = buatServer();
    const { k, frames } = buatKlien(sv.url);
    k.mulai('klip-uji', 'rekaman');
    await tunggu(() => frames.length > 0);
    k.henti();
    expect(k.keadaan.keadaan).toBe('diam');
    await tunggu(() => sv.tutupan() === 1);
    expect(sv.diterima.some((p) => (p as { t: string }).t === 'henti')).toBe(true);
  });

  test('putus() (komponen dilepas) menutup soket', async () => {
    const sv = buatServer();
    const { k, frames } = buatKlien(sv.url);
    k.mulai('klip-uji', 'rekaman');
    await tunggu(() => frames.length > 0);
    k.putus();
    await tunggu(() => sv.tutupan() === 1);
  });

  test('galat dari server (kamera lain aktif) menjadi status galat tanpa sambung ulang', async () => {
    const sv = buatServer({ galatKamera: 'cam-b' });
    const { k, status } = buatKlien(sv.url);
    k.mulai('cam-b', 'cctv');
    await tunggu(() => k.keadaan.keadaan === 'galat');
    expect(k.keadaan.galat?.kode).toBe('KAMERA_LAIN_AKTIF');
    await Bun.sleep(100);
    expect(status.filter((s) => s.keadaan === 'menyambung-ulang')).toHaveLength(0);
  });

  test('server tak terjangkau -> menyambung ulang ke-N lalu galat', async () => {
    const sv = buatServer();
    const url = sv.url;
    sv.s.stop(true);
    servers.pop();
    const { k, status } = buatKlien(url, { maksPercobaan: 2 });
    k.mulai('klip-uji', 'rekaman');
    await tunggu(() => k.keadaan.keadaan === 'galat', 5000);
    const percobaan = status
      .filter((s) => s.keadaan === 'menyambung-ulang')
      .map((s) => s.percobaanSambung);
    expect(percobaan).toEqual([1, 2]);
    expect(k.keadaan.galat?.kode).toBe('KLIEN_PUTUS');
  });

  test('mode mse: mulai membawa mse:true; video, biner, dan deteksi diteruskan sesuai urutan', async () => {
    const diterima: unknown[] = [];
    const s = Bun.serve({
      port: 0,
      fetch(req, srv) {
        return srv.upgrade(req) ? undefined : new Response('x', { status: 400 });
      },
      websocket: {
        message(ws, m) {
          diterima.push(JSON.parse(String(m)));
          ws.send(
            JSON.stringify({
              t: 'video',
              mode: 'mse',
              mime: 'video/mp4; codecs="avc1.42c01f"',
              lebar: 640,
              tinggi: 360,
            }),
          );
          ws.sendBinary(new Uint8Array([1, 2, 3, 4]));
          ws.send(
            JSON.stringify({
              t: 'deteksi',
              seq: 3,
              pts: 1.25,
              kotak: [],
              hitungan: {
                perKelasDiZona: {},
                totalDiZona: 0,
                masuk: 0,
                keluar: 0,
                menunggu: 0,
                antreanPersen: null,
                adaPenanda: false,
              },
              fps: 4.8,
              latensiMs: 210,
            }),
          );
          ws.sendBinary(new Uint8Array([5, 6]));
        },
      },
    });
    servers.push(s);
    const urut: string[] = [];
    const biner: number[][] = [];
    const k = new KlienLive({
      url: `ws://localhost:${s.port}/`,
      onStatus: () => {},
      onFrame: () => urut.push('frame'),
      onVideo: (v) => urut.push(`video:${v.mode}:${v.lebar}x${v.tinggi}`),
      onDeteksi: (d) => urut.push(`deteksi:${d.seq}:${d.pts}`),
      onBiner: (d) => {
        urut.push('biner');
        biner.push(Array.from(d));
      },
      jeda: () => 20,
    });
    klienAktif.push(k);
    k.mulai('klip-uji', 'rekaman', true);
    await tunggu(() => urut.length >= 4);
    expect(diterima[0]).toEqual({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman', mse: true });
    expect(urut).toEqual(['video:mse:640x360', 'biner', 'deteksi:3:1.25', 'biner']);
    expect(biner).toEqual([
      [1, 2, 3, 4],
      [5, 6],
    ]);
  });

  test('tile simpang: mulai membawa simpangId dan mse:true (tahap 2); tanpa mse tidak membawa mse', async () => {
    const diterima: unknown[] = [];
    const s = Bun.serve({
      port: 0,
      fetch(req, srv) {
        return srv.upgrade(req) ? undefined : new Response('x', { status: 400 });
      },
      websocket: {
        message(_ws, m) {
          diterima.push(JSON.parse(String(m)));
        },
      },
    });
    servers.push(s);
    const buat = () => {
      const k = new KlienLive({
        url: `ws://localhost:${s.port}/`,
        onStatus: () => {},
        onFrame: () => {},
        jeda: () => 20,
      });
      klienAktif.push(k);
      return k;
    };
    buat().mulai('cam-1', 'cctv', true, true, 'simpang-a');
    buat().mulai('cam-2', 'cctv', false, false, 'simpang-a');
    await tunggu(() => diterima.length >= 2);
    const peta = new Map(
      (diterima as Array<{ kameraId: string }>).map((d): [string, unknown] => [d.kameraId, d]),
    );
    expect(peta.get('cam-1')).toEqual({
      t: 'mulai',
      kameraId: 'cam-1',
      sumber: 'cctv',
      mse: true,
      simpangId: 'simpang-a',
    });
    expect(peta.get('cam-2')).toEqual({
      t: 'mulai',
      kameraId: 'cam-2',
      sumber: 'cctv',
      simpangId: 'simpang-a',
    });
  });

  test('pesan rusak diabaikan', async () => {
    const s = Bun.serve({
      port: 0,
      fetch(req, srv) {
        return srv.upgrade(req) ? undefined : new Response('x', { status: 400 });
      },
      websocket: {
        message(ws) {
          ws.send('bukan json');
          ws.send(JSON.stringify(frame(5)));
        },
      },
    });
    servers.push(s);
    const { k, frames } = buatKlien(`ws://localhost:${s.port}/`);
    k.mulai('x', 'cctv');
    await tunggu(() => frames.length > 0);
    expect(frames[0]?.seq).toBe(5);
  });
});
