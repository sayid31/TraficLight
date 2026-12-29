/**
 * Live satu kamera bersamaan dengan live simpang (plan 2026-12-28-live-kamera-bersamaan-simpang, tahap 1 server):
 * kunci ringan, sesi "video saja" (`tanpaDeteksi`) tanpa detektor, `periksaAwal` perakitan bawaan, gerbang (kamera
 * simpang = tile, kamera lain = sesi satu kamera), simpang tidak ditunda sesi video-saja, dan pengalihan sesi
 * video-saja yang kameranya sama dengan kamera simpang. Sumber/detektor PALSU (tanpa ffmpeg/ONNX/CCTV).
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { SambunganLive } from '../../server/deteksi/gerbang-live';
import {
  ambilKunci,
  bisaAmbilKunci,
  kameraTerkunci,
  lepasKunci,
  lepasKunciGrup,
  PEMILIK_LIVE,
} from '../../server/deteksi/kunci-kamera';
import { GalatLive, type KonteksLive, PengelolaLive } from '../../server/deteksi/pengelola';
import {
  dibuat,
  type G,
  galat,
  KlienPalsu,
  KONTEKS_SA,
  KONTEKS_USER,
  lepasSemuaKunciUji,
  rakit,
  SumberMsePalsu,
  tidur,
  tunggu,
  WorkerPalsu,
} from '../helpers/koleksi-palsu';

class KlienMse extends KlienPalsu {
  biner: Uint8Array[] = [];
  kirimBiner(d: Uint8Array) {
    this.biner.push(d);
  }
}

/** Klien palsu dengan kait `saatDialihkan` (diisi `SambunganLive`). */
class KlienAlih extends KlienPalsu {
  saatDialihkan?: (t: { pengelola: PengelolaLive; klien: KlienPalsu }) => void;
}

const ENV_BERSAMA = process.env.DETEKSI_LIVE_SATU_BERSAMA;

beforeEach(() => {
  delete process.env.DETEKSI_LIVE_SATU_BERSAMA;
});

afterEach(async () => {
  for (const k of dibuat.splice(0)) await k.henti(undefined, 'tutup-server').catch(() => false);
  lepasSemuaKunciUji();
  (globalThis as G).__koleksiLive = null;
  lepasKunci(PEMILIK_LIVE);
  lepasKunciGrup('g1');
  lepasKunci('a');
  lepasKunci('b');
  if (ENV_BERSAMA === undefined) delete process.env.DETEKSI_LIVE_SATU_BERSAMA;
  else process.env.DETEKSI_LIVE_SATU_BERSAMA = ENV_BERSAMA;
});

describe('kunci ringan', () => {
  test('peminta ringan lolos terhadap pemegang bergrup kamera LAIN; kamera yang sama ditolak', () => {
    expect(ambilKunci('cam-a', 'a', 'g1')).toBe(true);
    expect(ambilKunci('cam-b', 'b', 'g1')).toBe(true);
    expect(bisaAmbilKunci('cam-y', PEMILIK_LIVE, null, true)).toBe(true);
    expect(bisaAmbilKunci('cam-a', PEMILIK_LIVE, null, true)).toBe(false);
    // tanpa `ringan`, aturan lama: sesi satu kamera menyela simpang ditolak
    expect(bisaAmbilKunci('cam-y', PEMILIK_LIVE, null, false)).toBe(false);
    expect(ambilKunci('cam-y', PEMILIK_LIVE, null, true)).toBe(true);
    expect(kameraTerkunci().sort()).toEqual(['cam-a', 'cam-b', 'cam-y']);
  });

  test('pemegang ringan tidak menghalangi simpang pada kamera lain, tetapi pada kamera yang sama ya', () => {
    expect(ambilKunci('cam-y', PEMILIK_LIVE, null, true)).toBe(true);
    expect(bisaAmbilKunci('cam-a', 'a', 'g1')).toBe(true);
    expect(bisaAmbilKunci('cam-y', 'a', 'g1')).toBe(false);
  });

  test('pemegang tanpa grup biasa tetap menolak simpang (aturan lama utuh)', () => {
    expect(ambilKunci('cam-y', PEMILIK_LIVE)).toBe(true);
    expect(bisaAmbilKunci('cam-a', 'a', 'g1')).toBe(false);
  });
});

describe('sesi tanpaDeteksi (video saja)', () => {
  function rakitSesi(opsi: { mse?: boolean } = {}) {
    const r = rakit();
    let detektorDibuat = 0;
    let sumberMse: SumberMsePalsu | null = null;
    let tanpaFrame: boolean | undefined;
    const dep = {
      ...r.depPengelola('cam-y'),
      periksaAwal: () => ({ tanpaDeteksi: true as const }),
      fabrikDetektor: () => {
        detektorDibuat++;
        return new WorkerPalsu('cpu');
      },
      ...(opsi.mse === false
        ? {}
        : {
            buatSumberMse: (
              _id: string,
              _s: string,
              _fps: number,
              _f: string | null,
              o?: { tanpaFrame?: boolean },
            ) => {
              tanpaFrame = o?.tanpaFrame;
              sumberMse = new SumberMsePalsu(8);
              return { sumber: sumberMse, fpsEfektif: () => 8, rahasia: [] };
            },
          }),
    };
    const p = new PengelolaLive(dep, { jedaStatusMs: 10 });
    return {
      p,
      detektorDibuat: () => detektorDibuat,
      sumber: () => sumberMse,
      tanpaFrame: () => tanpaFrame,
    };
  }

  test('mse: berjalan setelah init video, FPS 0, tanpa detektor, status memuat tanpaDeteksi, kunci ringan', async () => {
    const t = rakitSesi();
    ambilKunci('cam-a', 'a', 'g1'); // simpang lain memegang kamera berbeda
    const k = new KlienMse();
    await t.p.mulai(k, { kameraId: 'cam-y', sumber: 'cctv', mse: true }, KONTEKS_USER);
    await tunggu(() => t.p.keadaan === 'berjalan');
    const st = k.status().at(-1);
    expect(st).toMatchObject({ keadaan: 'berjalan', fps: 0, tanpaDeteksi: true });
    expect(k.biner.length).toBeGreaterThan(0);
    expect(t.detektorDibuat()).toBe(0);
    expect(t.tanpaFrame()).toBe(true);
    expect(t.p.tanpaDeteksi).toBe(true);
    expect(kameraTerkunci()).toContain('cam-y');
    await t.p.tutupSemua();
    expect(kameraTerkunci()).not.toContain('cam-y');
  });

  test('tanpa mse (JPEG) atau server tanpa MSE: VIDEO_BUTUH_MSE dan kunci tidak bocor', async () => {
    const t = rakitSesi();
    const jpeg = new KlienPalsu();
    const g1 = await galat(
      t.p.mulai(jpeg, { kameraId: 'cam-y', sumber: 'cctv', mse: true }, KONTEKS_USER),
    );
    expect(g1.kode).toBe('VIDEO_BUTUH_MSE'); // klien tanpa kirimBiner
    const t2 = rakitSesi({ mse: false });
    const g2 = await galat(
      t2.p.mulai(new KlienMse(), { kameraId: 'cam-y', sumber: 'cctv', mse: true }, KONTEKS_USER),
    );
    expect(g2.kode).toBe('VIDEO_BUTUH_MSE');
    const g3 = await galat(
      t.p.mulai(new KlienMse(), { kameraId: 'cam-y', sumber: 'cctv' }, KONTEKS_USER),
    );
    expect(g3.kode).toBe('VIDEO_BUTUH_MSE'); // tidak meminta mse
    expect(kameraTerkunci()).not.toContain('cam-y');
    expect(t.p.aktif).toBeNull();
  });

  test('penonton kedua tanpa mse ditolak VIDEO_BUTUH_MSE; yang mse bergabung', async () => {
    const t = rakitSesi();
    await t.p.mulai(new KlienMse(), { kameraId: 'cam-y', sumber: 'cctv', mse: true }, KONTEKS_USER);
    const g1 = await galat(
      t.p.mulai(new KlienPalsu(), { kameraId: 'cam-y', sumber: 'cctv' }, KONTEKS_USER),
    );
    expect(g1.kode).toBe('VIDEO_BUTUH_MSE');
    await t.p.mulai(new KlienMse(), { kameraId: 'cam-y', sumber: 'cctv', mse: true }, KONTEKS_USER);
    expect(t.p.jumlahPenonton).toBe(2);
    await t.p.tutupSemua();
  });
});

describe('periksaAwal perakitan bawaan', () => {
  test('kamera simpang, rekaman, dan env =0 ditolak SIMPANG_AKTIF; kamera lain = tanpaDeteksi', async () => {
    const { buatDepBawaan } = await import('../../server/deteksi/pengelola-bawaan');
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    (globalThis as G).__koleksiLive = r.koleksi;
    const dep = buatDepBawaan();
    expect(dep.periksaAwal?.('kam-luar', 'cctv')).toEqual({ tanpaDeteksi: true });
    for (const [id, sumber] of [
      ['cac-timur', 'cctv'],
      ['klip-uji', 'rekaman'],
    ] as const) {
      try {
        dep.periksaAwal?.(id, sumber);
        throw new Error('tidak melempar');
      } catch (e) {
        expect((e as GalatLive).kode).toBe('SIMPANG_AKTIF');
      }
    }
    process.env.DETEKSI_LIVE_SATU_BERSAMA = '0';
    expect(() => dep.periksaAwal?.('kam-luar', 'cctv')).toThrow(GalatLive);
    delete process.env.DETEKSI_LIVE_SATU_BERSAMA;
    await r.koleksi.henti();
    expect(dep.periksaAwal?.('kam-luar', 'cctv')).toBeUndefined();
  });
});

describe('koleksi dengan sesi video-saja', () => {
  const satuVideoSaja = (kameraId: string) => ({ kameraId, nama: null, tanpaDeteksi: true });

  test('simpang menyala (juga dari supervisor) saat ada sesi video-saja kamera lain; sesi biasa tetap menolak', async () => {
    const r = rakit();
    r.satu.aktif = satuVideoSaja('kam-luar') as never;
    const st = await r.koleksi.mulai('cacaban', { actor: null, headers: null });
    expect(st.aktif).toBe(true);
    await r.koleksi.henti();
    r.satu.aktif = { kameraId: 'kam-luar', nama: null };
    const g1 = await galat(r.koleksi.mulai('cacaban', KONTEKS_USER));
    expect(g1.kode).toBe('LIVE_KAMERA_AKTIF');
  });

  test('kamera sama dengan kamera simpang: sesi video-saja dialihkan jadi penonton tile (status berisi simpang)', async () => {
    const r = rakit();
    const luar = rakit(); // dep sesi video-saja untuk kamera simpang
    const dep = {
      ...luar.depPengelola('cac-timur'),
      periksaAwal: () => ({ tanpaDeteksi: true as const }),
      buatSumberMse: () => ({
        sumber: new SumberMsePalsu(8),
        fpsEfektif: () => 8,
        rahasia: [],
      }),
    };
    const satu = new PengelolaLive(dep, { jedaStatusMs: 10 });
    const klien = new KlienMse();
    await satu.mulai(klien, { kameraId: 'cac-timur', sumber: 'cctv', mse: true }, KONTEKS_USER);
    await tunggu(() => satu.keadaan === 'berjalan');
    const gerbang = new SambunganLive(klien, KONTEKS_USER, satu);
    // simpang menyala; sesi satu kamera pada kamera simpang dicabut lalu penontonnya dipasang sebagai tile
    (
      r.koleksi as unknown as { dep: { liveSatuAktif: unknown; pengelolaSatu: unknown } }
    ).dep.pengelolaSatu = () => satu;
    r.satu.aktif = satuVideoSaja('cac-timur') as never;
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(satu.aktif).toBeNull();
    const tile = r.pengelola.get('cac-timur');
    expect(tile?.jumlahPenonton).toBeGreaterThanOrEqual(2); // jangkar + klien dialihkan
    const terakhir = klien.status().at(-1);
    expect(terakhir).toMatchObject({ simpang: { id: 'cacaban', nama: 'Simpang Cacaban' } });
    expect(terakhir).not.toHaveProperty('tanpaDeteksi');
    // gerbang mencatat tile baru: `henti` melepas dari sesi simpang
    await gerbang.pesan('{"t":"henti"}');
    expect(r.koleksi.status().kamera.find((k) => k.kameraId === 'cac-timur')?.penonton).toBe(0);
    expect(kameraTerkunci()).toContain('cac-timur');
  });

  async function mulaiSatuDiKameraSimpang(r: ReturnType<typeof rakit>) {
    const luar = rakit();
    const satu = new PengelolaLive(
      {
        ...luar.depPengelola('cac-timur'),
        periksaAwal: () => ({ tanpaDeteksi: true as const }),
        buatSumberMse: () => ({ sumber: new SumberMsePalsu(8), fpsEfektif: () => 8, rahasia: [] }),
      },
      { jedaStatusMs: 10 },
    );
    const klien = new KlienMse();
    await satu.mulai(klien, { kameraId: 'cac-timur', sumber: 'cctv', mse: true }, KONTEKS_USER);
    await tunggu(() => satu.keadaan === 'berjalan');
    (r.koleksi as unknown as { dep: { pengelolaSatu: unknown } }).dep.pengelolaSatu = () => satu;
    r.satu.aktif = satuVideoSaja('cac-timur') as never;
    return { satu, klien };
  }

  test('simpang gagal SETELAH sesi video-saja dicabut: penonton menerima galat + status diam (tidak menggantung)', async () => {
    const r = rakit();
    ambilKunci('cac-selatan', 'x', 'simpang:lain'); // kamera kedua simpang ditolak SESI_SIBUK
    const { satu, klien } = await mulaiSatuDiKameraSimpang(r);
    const g = await galat(r.koleksi.mulai('cacaban', KONTEKS_USER));
    expect(g.kode).toBe('SESI_SIBUK');
    lepasKunci('x');
    expect(satu.aktif).toBeNull();
    expect(klien.pesan.some((p) => p.t === 'galat' && p.kode === 'LIVE_DIALIHKAN_GAGAL')).toBe(
      true,
    );
    expect(klien.status().at(-1)).toMatchObject({ keadaan: 'diam' });
    expect(r.koleksi.aktif).toBeNull();
  });

  test('pembatalan (operasi lewat batas waktu) setelah cabut: penonton tetap menerima status diam', async () => {
    const r = rakit({ tutupMacet: ['lain-u'], batasOperasiMs: 80, batasHentiMs: 200 });
    await r.koleksi.mulai('lain', KONTEKS_SA);
    const { klien } = await mulaiSatuDiKameraSimpang(r);
    // `ganti`: henti grup lama macet melewati batas operasi -> LIVE_SIBUK, token batal setelah cabut
    const g = await galat(r.koleksi.mulai('cacaban', KONTEKS_SA, { ganti: true }));
    expect(g.kode).toBe('LIVE_SIBUK');
    await tunggu(() => klien.status().at(-1)?.keadaan === 'diam');
    expect(klien.pesan.some((p) => p.t === 'galat' && p.kode === 'LIVE_DIALIHKAN_GAGAL')).toBe(
      true,
    );
  });

  test('jendela menyalakan simpang: sesi satu kamera penuh baru ditolak SIMPANG_AKTIF (kamera simpang baru), kamera lain = video saja', async () => {
    const { buatDepBawaan } = await import('../../server/deteksi/pengelola-bawaan');
    const r = rakit({ tutupMacet: ['cac-timur'], batasHentiMs: 400 });
    (globalThis as G).__koleksiLive = r.koleksi;
    await r.koleksi.mulai('cacaban', KONTEKS_SA);
    const dep = buatDepBawaan();
    // super-admin mengganti: henti grup lama macet (await terkontrol), simpang baru belum punya sesi kamera
    const ganti = r.koleksi.mulai('lain', KONTEKS_SA, { ganti: true });
    await tidur(50);
    expect(() => dep.periksaAwal?.('lain-u', 'cctv')).toThrow(GalatLive);
    expect(dep.periksaAwal?.('kam-luar', 'cctv')).toEqual({ tanpaDeteksi: true });
    await ganti;
    expect(r.koleksi.aktif?.simpangId).toBe('lain');
  });

  test('getter tanpaDeteksi tetap true selama sesi sedang berhenti', async () => {
    const { satu } = await mulaiSatuDiKameraSimpang(rakit());
    const henti = satu.tutupSemua();
    expect(satu.tanpaDeteksi).toBe(true);
    await henti;
    expect(satu.tanpaDeteksi).toBe(false);
  });

  test('koneksi henti/tutup di tengah pengalihan: tile tidak dipasang (dilepas), pengalihan kalah', async () => {
    const lepas: string[] = [];
    const tile = { lepas: () => lepas.push('lepas') } as unknown as PengelolaLive;
    const satu = { lepas() {}, henti() {} } as unknown as PengelolaLive;
    const tutup = new KlienAlih();
    const g1 = new SambunganLive(tutup, KONTEKS_USER, satu);
    g1.tutup();
    tutup.saatDialihkan?.({ pengelola: tile, klien: new KlienPalsu() });
    expect(lepas.length).toBe(1);
    const henti = new KlienAlih();
    const g2 = new SambunganLive(henti, KONTEKS_USER, satu);
    await g2.pesan('{"t":"henti"}');
    henti.saatDialihkan?.({ pengelola: tile, klien: new KlienPalsu() });
    expect(lepas.length).toBe(2);
    // sambungan yang masih menonton: tile dicatat (tidak dilepas), lalu `henti` melepasnya
    const hidup = new KlienAlih();
    const g3 = new SambunganLive(hidup, KONTEKS_USER, satu);
    hidup.saatDialihkan?.({ pengelola: tile, klien: new KlienPalsu() });
    expect(lepas.length).toBe(2);
    await g3.pesan('{"t":"henti"}');
    expect(lepas.length).toBe(3);
  });

  test('simpangDenganKamera: baca-saja; hanya untuk kamera simpang dengan sesi berjalan', async () => {
    const r = rakit();
    expect(r.koleksi.simpangDenganKamera('cac-timur')).toBeNull();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(r.koleksi.simpangDenganKamera('cac-timur')).toEqual({
      id: 'cacaban',
      nama: 'Simpang Cacaban',
    });
    expect(r.koleksi.simpangDenganKamera('kam-luar')).toBeNull();
  });

  test('status.simpang hanya lewat penonton tile, bukan penonton sesi satu kamera biasa', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const tileKlien = new KlienPalsu();
    r.koleksi.tonton('cacaban', 'cac-timur', tileKlien, KONTEKS_USER);
    await tunggu(() => tileKlien.status().length > 0);
    expect(
      tileKlien.status().every((s) => (s as { simpang?: unknown }).simpang !== undefined),
    ).toBe(true);
    await r.koleksi.henti();
    const biasa = rakit();
    const p = new PengelolaLive(biasa.depPengelola('kam-a'), { jedaStatusMs: 10 });
    const k = new KlienPalsu();
    await p.mulai(k, { kameraId: 'kam-a', sumber: 'cctv' }, KONTEKS_USER);
    expect(k.status().some((s) => 'simpang' in s)).toBe(false);
    await p.tutupSemua();
  });
});

describe('gerbang: mulai tanpa simpangId', () => {
  const buat = (simpang: { id: string; nama: string } | null) => {
    const panggil: string[] = [];
    const tile = {
      lepas: () => panggil.push('lepas-tile'),
      henti: () => {},
    } as unknown as PengelolaLive;
    const satu = {
      lepas: () => {},
      henti: () => {},
      mulai: async (_k: unknown, p: { kameraId: string }) => {
        panggil.push(`mulai-satu:${p.kameraId}`);
      },
    } as unknown as PengelolaLive;
    const koleksi = {
      tonton: (s: string, k: string) => {
        panggil.push(`tonton:${s}:${k}`);
        return { pengelola: tile, klien: new KlienPalsu() };
      },
      simpangDenganKamera: (k: string) => (k === 'cac-timur' ? simpang : null),
    };
    const kx: KonteksLive = KONTEKS_USER;
    return { panggil, sambungan: new SambunganLive(new KlienPalsu(), kx, satu, () => koleksi) };
  };

  test('kamera simpang jadi tile; kamera lain jadi sesi satu kamera', async () => {
    const { panggil, sambungan } = buat({ id: 'cacaban', nama: 'Simpang Cacaban' });
    await sambungan.pesan(JSON.stringify({ t: 'mulai', kameraId: 'cac-timur', sumber: 'cctv' }));
    await sambungan.pesan(JSON.stringify({ t: 'mulai', kameraId: 'kam-luar', sumber: 'cctv' }));
    // pindah ke kamera lain melepas tile lebih dulu
    expect(panggil).toEqual(['tonton:cacaban:cac-timur', 'lepas-tile', 'mulai-satu:kam-luar']);
  });

  test('env =0: kamera simpang tetap ke sesi satu kamera (perilaku lama)', async () => {
    process.env.DETEKSI_LIVE_SATU_BERSAMA = '0';
    const { panggil, sambungan } = buat({ id: 'cacaban', nama: 'Simpang Cacaban' });
    await sambungan.pesan(JSON.stringify({ t: 'mulai', kameraId: 'cac-timur', sumber: 'cctv' }));
    expect(panggil).toEqual(['mulai-satu:cac-timur']);
  });
});
