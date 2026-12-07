/**
 * Pengelola sesi live x gambar latar (sumber/detektor/pengode PALSU, tanpa ffmpeg/model/jaringan):
 * `dengarFrame` hanya untuk sesi CCTV kamera yang sama (frame sesi itu, tanpa sambungan kedua), `selesai` saat sesi
 * berhenti, dan `hitungan.latar` (keterangan latar) + antrean % memakai latar yang ukurannya cocok.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { Detektor } from '../../server/deteksi/detektor';
import type { InfoLatarLive, PesanServer } from '../../server/deteksi/kontrak-live';
import { setKameraLiveAktif } from '../../server/deteksi/kunci-kamera';
import { type DepPengelola, type KlienLive, PengelolaLive } from '../../server/deteksi/pengelola';
import {
  AntreanBingkai,
  type FrameMentah,
  type InfoSumber,
  type SumberVideo,
} from '../../server/deteksi/sumber';
import { buatCitra } from '../../server/lalin/citra';
import { dariKonfigPython } from '../../server/lalin/konfig';

const W = 64;
const H = 48;
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function tunggu(k: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!k()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai');
    await tidur(5);
  }
}

class Klien implements KlienLive {
  pesan: PesanServer[] = [];
  kirim(p: PesanServer) {
    this.pesan.push(p);
  }
  tutup() {}
  tersambung() {
    return true;
  }
  frame() {
    return this.pesan.filter((p) => p.t === 'frame');
  }
}

class Sumber implements SumberVideo {
  readonly info: InfoSumber = {
    label: 'palsu',
    status: 'baru',
    lebar: W,
    tinggi: H,
    fps: 30,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  private ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  async buka() {
    this.info.status = 'berjalan';
    void (async () => {
      for (let i = 0; !this.ditutup; i++) {
        const f: FrameMentah = {
          pts: i,
          lebar: W,
          tinggi: H,
          data: new Uint8Array(W * H * 3).fill(i % 200),
          seq: i,
          diterimaMs: Date.now(),
        };
        this.antrean.push(f);
        await tidur(10);
      }
      this.antrean.tutup();
    })();
  }
  async *bingkai() {
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      yield f;
    }
  }
  async tutup() {
    this.ditutup = true;
    this.antrean.tutup();
  }
}

const detektor: Detektor = {
  muat: async () => {},
  deteksi: async () => ({ dets: [], inferMs: 1 }),
  tutup: async () => {},
};

const konfig = () =>
  dariKonfigPython(
    {
      lines: [{ name: 'henti', a: [0, 24], b: [64, 24], from: [32, 40] }],
      zones: [
        {
          name: 'antrean',
          garis_henti: 'henti',
          points: [
            [0, 24],
            [64, 24],
            [64, 48],
            [0, 48],
          ],
        },
      ],
    },
    { kameraId: 'kam-live', ukuran: { lebar: W, tinggi: H } },
  );

function dep(o: {
  latarUkuran?: { lebar: number; tinggi: number };
  info?: InfoLatarLive | null;
}): DepPengelola {
  return {
    periksa: () => {},
    buatSumber: () => ({ sumber: new Sumber(), fpsEfektif: () => 10, rahasia: [] }),
    fabrikDetektor: () => detektor,
    fabrikPengode: () => ({
      kode: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      tutup() {},
    }),
    muatPenanda: () => konfig(),
    muatPrivasi: () => null,
    muatLatar: async (_id, _s, lebar, tinggi) => {
      const u = o.latarUkuran ?? { lebar, tinggi };
      return u.lebar === lebar && u.tinggi === tinggi ? buatCitra(lebar, tinggi, 255) : null;
    },
    infoLatar: () => (o.info === undefined ? null : o.info),
  };
}

const konteks = { actor: { id: 'u1', role: 'super-admin' }, headers: null };
const aktif: PengelolaLive[] = [];
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
  setKameraLiveAktif(null);
});

describe('pengelola x latar', () => {
  test('dengarFrame: frame sesi CCTV kamera yang sama; kamera lain/rekaman = null; selesai saat sesi berhenti', async () => {
    const p = new PengelolaLive(dep({}), { jedaStatusMs: 25, fpsMaks: 50 });
    aktif.push(p);
    expect(p.dengarFrame('kam-live', { frame() {}, selesai() {} })).toBeNull(); // belum ada sesi
    const k = new Klien();
    await p.mulai(k, { kameraId: 'kam-live', sumber: 'cctv' }, konteks);
    expect(p.dengarFrame('kam-lain', { frame() {}, selesai() {} })).toBeNull();
    const diterima: FrameMentah[] = [];
    let selesai = 0;
    const lepas = p.dengarFrame('kam-live', {
      frame: (f) => diterima.push(f),
      selesai: () => selesai++,
    });
    expect(lepas).not.toBeNull();
    await tunggu(() => diterima.length >= 3);
    expect(diterima[0]?.data.length).toBe(W * H * 3);
    await p.tutupSemua();
    expect(selesai).toBe(1);
  });

  test('pelepas menghentikan aliran frame ke pendengar', async () => {
    const p = new PengelolaLive(dep({}), { jedaStatusMs: 25, fpsMaks: 50 });
    aktif.push(p);
    await p.mulai(new Klien(), { kameraId: 'kam-live', sumber: 'cctv' }, konteks);
    let n = 0;
    const lepas = p.dengarFrame('kam-live', { frame: () => n++, selesai() {} });
    await tunggu(() => n >= 2);
    lepas?.();
    const beku = n;
    await tidur(60);
    expect(n).toBe(beku);
  });

  test('latar cocok: antrean % angka dan hitungan.latar dikirim ke klien', async () => {
    const info: InfoLatarLive = {
      ada: true,
      cocok: true,
      ditulis: new Date().toISOString(),
      pesan: null,
    };
    const p = new PengelolaLive(dep({ info }), { jedaStatusMs: 25, fpsMaks: 50 });
    aktif.push(p);
    const k = new Klien();
    await p.mulai(k, { kameraId: 'kam-live', sumber: 'cctv' }, konteks);
    await tunggu(() => k.frame().length >= 2);
    const f = k.frame()[1];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(f.hitungan.latar).toEqual(info);
    expect(typeof f.hitungan.antreanPersen).toBe('number');
  });

  test('ukuran latar tidak cocok: antrean % null + pesan "Gambar latar tidak cocok, buat ulang"', async () => {
    const info: InfoLatarLive = {
      ada: true,
      cocok: false,
      ditulis: new Date().toISOString(),
      pesan: 'Gambar latar tidak cocok, buat ulang.',
    };
    const p = new PengelolaLive(dep({ latarUkuran: { lebar: 32, tinggi: 24 }, info }), {
      jedaStatusMs: 25,
      fpsMaks: 50,
    });
    aktif.push(p);
    const k = new Klien();
    await p.mulai(k, { kameraId: 'kam-live', sumber: 'cctv' }, konteks);
    await tunggu(() => k.frame().length >= 2);
    const f = k.frame()[1];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(f.hitungan.antreanPersen).toBeNull();
    expect(f.hitungan.latar?.pesan).toBe('Gambar latar tidak cocok, buat ulang.');
  });
});
