/**
 * Mode tile Layar pantau simpang (S6): JPEG kecil (lebar <= 480, ±2 FPS) dari frame yang sudah didekode untuk
 * deteksi, pengode terpisah (privasi lalu skala), kotak diskalakan, tanpa menambah deteksi; `KoleksiLive.tonton`
 * hanya bergabung (tidak memulai), penonton tile tidak memperpanjang sewa; gerbang WebSocket merutekan `simpangId`.
 * Sumber/detektor/pengode PALSU (tanpa ffmpeg, ONNX, CCTV).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { PenerimaMse, SumberMse } from '../../server/deteksi/aliran-mse';
import type { Detektor } from '../../server/deteksi/detektor';
import {
  type PenontonSimpang,
  parsePesanKlien,
  SambunganLive,
} from '../../server/deteksi/gerbang-live';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import { lepasKunci, PEMILIK_LIVE } from '../../server/deteksi/kunci-kamera';
import {
  type DepPengelola,
  filterTile,
  GalatLive,
  type KlienLive,
  type KonteksLive,
  LEBAR_TILE,
  PengelolaLive,
  ukuranTile,
} from '../../server/deteksi/pengelola';
import type { OpsiPengode } from '../../server/deteksi/pengode-jpeg';
import { AntreanBingkai, type InfoSumber, type SumberVideo } from '../../server/deteksi/sumber';
import {
  dibuat,
  type G,
  KlienPalsu,
  KONTEKS_USER,
  lepasSemuaKunciUji,
  rakit,
  tidur,
  tunggu,
} from '../helpers/koleksi-palsu';

const W = 960;
const H = 432;

class SumberBesar implements SumberVideo {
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
      const data = new Uint8Array(W * H * 3);
      for (let i = 0; !this.ditutup; i++) {
        this.antrean.push({
          pts: i / 30,
          lebar: W,
          tinggi: H,
          data,
          seq: i,
          diterimaMs: Date.now(),
        });
        await tidur(5);
      }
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
    this.info.status = 'ditutup';
    this.antrean.tutup();
  }
}

const aktif: PengelolaLive[] = [];
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
  for (const k of dibuat.splice(0)) await k.henti(undefined, 'tutup-server').catch(() => false);
  lepasSemuaKunciUji();
  (globalThis as G).__koleksiLive = null;
  lepasKunci(PEMILIK_LIVE);
});

function rakitBesar(privasi = false, o: { gagalTile?: boolean; mse?: boolean } = {}) {
  const pengode: OpsiPengode[] = [];
  const log: string[] = [];
  let tileDitutup = 0;
  let deteksi = 0;
  const detektor: Detektor = {
    muat: async () => {},
    deteksi: async () => {
      deteksi++;
      return { dets: [100, 40, 300, 240, 0.9, 2], inferMs: 1 };
    },
    tutup: async () => {},
  };
  const dep: DepPengelola = {
    periksa() {},
    buatSumber: () => ({ sumber: new SumberBesar(), fpsEfektif: () => 20, rahasia: [] }),
    fabrikDetektor: () => detektor,
    fabrikPengode: (op) => {
      pengode.push(op);
      const tile = op.kualitas === 7;
      return {
        kode: async () => {
          if (tile && o.gagalTile) throw new Error('ffmpeg mati http://rahasia.example/x');
          return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
        },
        tutup() {
          if (tile) tileDitutup++;
        },
      };
    },
    ...(o.mse
      ? {
          buatSumberMse: () => ({
            sumber: new SumberMseBesar(),
            fpsEfektif: () => 20,
            rahasia: ['rahasia.example'],
          }),
        }
      : {}),
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
    muatPenanda: () => null,
    muatPrivasi: () =>
      privasi ? { kotak: [{ x: 0, y: 0, lebar: 0.1, tinggi: 0.1 }], lingkaran: [] } : null,
    muatLatar: async () => null,
  };
  const p = new PengelolaLive(dep, { fpsMaks: 20, jedaStatusMs: 25 });
  aktif.push(p);
  return { p, pengode, log, deteksi: () => deteksi, tileDitutup: () => tileDitutup };
}

/** Sumber mse palsu 960x432: pesan video + init, fragmen (biner) dan frame rgb untuk deteksi. */
class SumberMseBesar extends SumberBesar implements SumberMse {
  penerima: PenerimaMse | null = null;
  pasangPenerima(p: PenerimaMse) {
    this.penerima = p;
  }
  statistik() {
    return {
      fpsSumber: 30,
      kbpsKlien: 1,
      kodek: 'h264' as const,
      encodeUlang: false,
      fragmenKlien: 0,
    };
  }
  override async buka() {
    this.penerima?.video(
      {
        mime: 'video/mp4; codecs="avc1.42c01f"',
        lebar: W,
        tinggi: H,
        kodek: 'h264',
        encodeUlang: false,
      },
      new Uint8Array([1, 2, 3]),
    );
    await super.buka();
    void (async () => {
      for (let i = 0; this.info.status === 'berjalan' && i < 1000; i++) {
        this.penerima?.fragmen(new Uint8Array([0, 0, 0, 8, 0x6d, 0x64, 0x61, 0x74, i & 0xff]));
        await tidur(20);
      }
    })();
  }
}

/** Klien palsu yang mencatat pesan biner (fMP4). */
class KlienBiner extends KlienPalsu {
  biner = 0;
  kirimBiner = (_d: Uint8Array) => {
    this.biner++;
  };
}

class KlienSibuk extends KlienPalsu {
  sibuk() {
    return true;
  }
}

const frame = (k: KlienPalsu) =>
  k.pesan.filter((x): x is Extract<PesanServer, { t: 'frame' }> => x.t === 'frame');

describe('ukuran dan filter tile', () => {
  test('lebar dibatasi 480, rasio dipertahankan, tinggi genap; frame kecil tidak diperbesar', () => {
    expect(ukuranTile(960, 432)).toEqual({ lebar: 480, tinggi: 216 });
    expect(ukuranTile(1280, 574)).toEqual({ lebar: 480, tinggi: 216 });
    expect(ukuranTile(1920, 1080)).toEqual({ lebar: 480, tinggi: 270 });
    expect(ukuranTile(320, 240)).toEqual({ lebar: 320, tinggi: 240 });
    expect(LEBAR_TILE).toBe(480);
  });
  test('privasi diterapkan dulu (resolusi asli), lalu skala', () => {
    expect(filterTile('drawbox=a', 960, 432)).toBe('drawbox=a,scale=480:216');
    expect(filterTile(null, 960, 432)).toBe('scale=480:216');
    expect(filterTile(null, 320, 240)).toBeNull();
    expect(filterTile('drawbox=a', 320, 240)).toBe('drawbox=a');
  });
});

describe('pengelola: penonton tile', () => {
  test('JPEG kecil ±2 FPS, kotak diskalakan, pengode tile terpisah, deteksi tidak bertambah', async () => {
    const r = rakitBesar(true);
    const jangkar = new KlienSibuk(); // seperti penonton jangkar koleksi: tanpa gambar
    await r.p.mulai(jangkar, { kameraId: 'cam', sumber: 'cctv' }, KONTEKS_USER);
    await tunggu(() => r.p.keadaan === 'berjalan');
    const d0 = r.deteksi();
    await tidur(400);
    const lajuTanpaTile = (r.deteksi() - d0) / 0.4;
    expect(r.pengode).toHaveLength(0); // tanpa penonton gambar: tidak ada encode sama sekali

    const tile = new KlienPalsu();
    expect(r.p.tambahPenonton(tile, KONTEKS_USER, { tile: true })).toBe(true);
    const d1 = r.deteksi();
    await tunggu(() => frame(tile).length >= 1);
    await tidur(1500);
    const lajuDenganTile = (r.deteksi() - d1) / 1.5;
    const f = frame(tile);
    // ±2 FPS: dalam ±1,6 detik paling banyak 5 gambar (deteksi berjalan jauh lebih cepat)
    expect(f.length).toBeGreaterThanOrEqual(2);
    expect(f.length).toBeLessThanOrEqual(5);
    expect(lajuDenganTile).toBeGreaterThan(f.length);
    expect(lajuDenganTile).toBeGreaterThan(lajuTanpaTile * 0.4); // tile tidak memperlambat/menambah deteksi
    const satu = f[0] as Extract<PesanServer, { t: 'frame' }>;
    expect([satu.lebar, satu.tinggi]).toEqual([480, 216]);
    expect(satu.kotak[0]).toMatchObject({ x1: 50, y1: 20, x2: 150, y2: 120 });
    // satu pengode saja (tile), dengan privasi lalu skala, kualitas lebih rendah; tanpa URL
    expect(r.pengode).toHaveLength(1);
    expect(r.pengode[0]?.filter).toMatch(/^drawbox=.*,scale=480:216$/);
    expect(r.pengode[0]?.kualitas).toBe(7);
    expect(r.pengode[0]?.lebar).toBe(W);
    expect(JSON.stringify(tile.pesan)).not.toMatch(/https?:/);
    // jangkar (sibuk) tidak menerima gambar
    expect(frame(jangkar)).toHaveLength(0);
  });

  test('penonton biasa dan tile: masing-masing menerima ukurannya sendiri', async () => {
    const r = rakitBesar();
    const biasa = new KlienPalsu();
    await r.p.mulai(biasa, { kameraId: 'cam', sumber: 'cctv' }, KONTEKS_USER);
    const tile = new KlienPalsu();
    r.p.tambahPenonton(tile, KONTEKS_USER, { tile: true });
    await tunggu(() => frame(tile).length >= 1 && frame(biasa).length >= 3);
    expect(frame(biasa).every((x) => x.lebar === W)).toBe(true);
    expect(frame(tile).every((x) => x.lebar === 480)).toBe(true);
    expect(frame(tile).length).toBeLessThan(frame(biasa).length);
  });
});

describe('KoleksiLive.tonton', () => {
  test('hanya bergabung: simpang tidak aktif / kamera di luar simpang ditolak; tidak memulai apa pun', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    expect(() => r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER)).toThrow(GalatLive);
    try {
      r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER);
    } catch (e) {
      expect((e as GalatLive).kode).toBe('SIMPANG_TIDAK_AKTIF');
    }
    expect(r.pengelola.size).toBe(0);
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const kode = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return (e as GalatLive).kode;
      }
      return null;
    };
    expect(kode(() => r.koleksi.tonton('lain', 'lain-u', k, KONTEKS_USER))).toBe(
      'SIMPANG_TIDAK_AKTIF',
    );
    expect(kode(() => r.koleksi.tonton('cacaban', 'cac-ptz', k, KONTEKS_USER))).toBe(
      'KAMERA_BUKAN_SIMPANG',
    );
    const t = r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER);
    expect(t.pengelola).toBe(r.pengelola.get('cac-timur') as PengelolaLive);
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    const fr = k.pesan.find((p) => p.t === 'frame') as Extract<PesanServer, { t: 'frame' }>;
    expect(fr.lebar).toBeLessThanOrEqual(480);
    // penonton tile terhitung penonton nyata di status koleksi
    await tunggu(
      () => r.koleksi.status().kamera.find((x) => x.kameraId === 'cac-timur')?.penonton === 1,
    );
  });

  test('penonton tile TIDAK memperpanjang sewa: tanpa GET status, live simpang tetap berhenti sendiri', async () => {
    const r = rakit({ sewaMs: 60, batasTanpaKlienMs: 40 });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    const k = new KlienPalsu();
    r.koleksi.tonton('lain', 'lain-u', k, KONTEKS_USER);
    await tunggu(() => r.koleksi.aktif === null, 3000);
    expect(k.tersambung()).toBe(true); // sambungan asli tetap hidup; hanya keanggotaan sesi yang dilepas
  });
});

describe('gerbang WebSocket: penonton tile', () => {
  test('parsePesanKlien: simpangId hanya untuk cctv, panjang dibatasi, ganti dibuang, mse diteruskan', () => {
    expect(
      parsePesanKlien(
        JSON.stringify({
          t: 'mulai',
          kameraId: 'a',
          sumber: 'cctv',
          simpangId: 's1',
          mse: true,
          ganti: true,
        }),
      ),
    ).toEqual({ t: 'mulai', kameraId: 'a', sumber: 'cctv', simpangId: 's1', mse: true });
    expect(
      parsePesanKlien(
        JSON.stringify({ t: 'mulai', kameraId: 'a', sumber: 'cctv', simpangId: 's1', mse: 'ya' }),
      ),
    ).toEqual({ t: 'mulai', kameraId: 'a', sumber: 'cctv', simpangId: 's1' });
    expect(
      parsePesanKlien(
        JSON.stringify({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman', simpangId: 's1' }),
      ),
    ).toBeNull();
    expect(
      parsePesanKlien(
        JSON.stringify({ t: 'mulai', kameraId: 'a', sumber: 'cctv', simpangId: 'x'.repeat(65) }),
      ),
    ).toBeNull();
    expect(
      parsePesanKlien(JSON.stringify({ t: 'mulai', kameraId: 'a', sumber: 'cctv', simpangId: 5 })),
    ).toBeNull();
  });

  test('SambunganLive: simpangId ke koleksi (bukan pengelola satu kamera); henti/tutup = lepas, galat diteruskan', async () => {
    const panggil: string[] = [];
    const pengelolaTile = {
      lepas: (k: KlienLive) => panggil.push(`lepas:${k === pembungkus}`),
      henti: () => panggil.push('henti-tile'),
    } as unknown as PengelolaLive;
    const pembungkus = new KlienPalsu();
    const satu = {
      lepas: () => panggil.push('lepas-satu'),
      henti: () => panggil.push('henti-satu'),
      mulai: async () => {
        panggil.push('mulai-satu');
      },
    } as unknown as PengelolaLive;
    let tolak: GalatLive | null = null;
    const koleksi: PenontonSimpang = {
      tonton: (simpangId, kameraId) => {
        panggil.push(`tonton:${simpangId}:${kameraId}`);
        if (tolak) throw tolak;
        return { pengelola: pengelolaTile, klien: pembungkus };
      },
    };
    const klien = new KlienPalsu();
    const kx: KonteksLive = KONTEKS_USER;
    const s = new SambunganLive(klien, kx, satu, () => koleksi);
    await s.pesan(JSON.stringify({ t: 'mulai', kameraId: 'c1', sumber: 'cctv', simpangId: 's1' }));
    expect(panggil).toEqual(['lepas-satu', 'tonton:s1:c1']);
    await s.pesan('{"t":"henti"}');
    expect(panggil.at(-1)).toBe('lepas:true');
    expect(panggil).not.toContain('henti-tile');
    tolak = new GalatLive('SIMPANG_TIDAK_AKTIF', 'Live simpang ini belum dimulai.');
    await s.pesan(JSON.stringify({ t: 'mulai', kameraId: 'c1', sumber: 'cctv', simpangId: 's1' }));
    expect(klien.pesan.at(-1)).toMatchObject({ t: 'galat', kode: 'SIMPANG_TIDAK_AKTIF' });
    // tanpa koleksi (mis. adaptor lama): ditolak rapi
    const tanpa = new SambunganLive(new KlienPalsu(), kx, satu);
    const k2 = new KlienPalsu();
    const s2 = new SambunganLive(k2, kx, satu);
    await s2.pesan(JSON.stringify({ t: 'mulai', kameraId: 'c1', sumber: 'cctv', simpangId: 's1' }));
    expect(k2.pesan.at(-1)).toMatchObject({ t: 'galat', kode: 'SIMPANG_TIDAK_AKTIF' });
    tanpa.tutup();
  });
});

describe('S6 review: ketahanan tile', () => {
  test('encode tile gagal: sesi tetap berjalan, deteksi lanjut, log aman, pengode tile ditutup dan tidak dibuat ulang', async () => {
    const r = rakitBesar(false, { gagalTile: true });
    const biasa = new KlienPalsu();
    await r.p.mulai(biasa, { kameraId: 'cam', sumber: 'cctv' }, KONTEKS_USER);
    const tile = new KlienPalsu();
    r.p.tambahPenonton(tile, KONTEKS_USER, { tile: true });
    await tunggu(() => r.log.some((l) => l.includes('pengode tile gagal')));
    const d = r.deteksi();
    await tidur(700);
    expect(r.deteksi()).toBeGreaterThan(d + 3);
    expect(r.p.keadaan).toBe('berjalan');
    expect(frame(biasa).length).toBeGreaterThan(3);
    expect(frame(tile)).toHaveLength(0);
    expect(r.tileDitutup()).toBe(1);
    expect(r.pengode.filter((o) => o.kualitas === 7)).toHaveLength(1); // tidak dicoba tiap frame
    expect(r.log.join('\n')).not.toContain('rahasia.example');
  });

  test('penonton tile terakhir pergi: ffmpeg tile ditutup; penonton tile baru = dibuat lagi', async () => {
    const r = rakitBesar();
    const jangkar = new KlienSibuk();
    await r.p.mulai(jangkar, { kameraId: 'cam', sumber: 'cctv' }, KONTEKS_USER);
    const t1 = new KlienPalsu();
    r.p.tambahPenonton(t1, KONTEKS_USER, { tile: true });
    await tunggu(() => frame(t1).length >= 1);
    r.p.lepas(t1);
    await tunggu(() => r.tileDitutup() === 1);
    const t2 = new KlienPalsu();
    r.p.tambahPenonton(t2, KONTEKS_USER, { tile: true });
    await tunggu(() => frame(t2).length >= 1);
    expect(r.pengode.filter((o) => o.kualitas === 7)).toHaveLength(2);
  });

  test('mse + penonton penuh + tile: tile tidak pernah menerima video/biner/deteksi atau frame penuh', async () => {
    const r = rakitBesar(false, { mse: true });
    const mse = new KlienBiner();
    await r.p.mulai(mse, { kameraId: 'cam', sumber: 'cctv', mse: true }, KONTEKS_USER);
    const penuh = new KlienPalsu();
    await r.p.mulai(penuh, { kameraId: 'cam', sumber: 'cctv' }, KONTEKS_USER);
    const tile = new KlienBiner();
    r.p.tambahPenonton(tile, KONTEKS_USER, { tile: true });
    await tunggu(() => frame(tile).length >= 2 && mse.biner > 3 && frame(penuh).length > 3);
    expect(tile.biner).toBe(0);
    expect(tile.pesan.some((p) => p.t === 'video' || p.t === 'deteksi')).toBe(false);
    expect(frame(tile).every((f) => f.lebar === 480 && f.tinggi === 216)).toBe(true);
    expect(frame(penuh).every((f) => f.lebar === W)).toBe(true);
    expect(mse.pesan.some((p) => p.t === 'deteksi')).toBe(true);
    expect(frame(mse)).toHaveLength(0);
  });
});

describe('S6 review: sewa dan pergantian model', () => {
  const kodeDari = (f: () => unknown) => {
    try {
      f();
    } catch (e) {
      return (e as GalatLive).kode;
    }
    return null;
  };

  test('ekor sewa: tonton ditolak, tile yang dilepas menerima status diam; setelah perpanjang bisa bergabung lagi', async () => {
    const r = rakit({ sewaMs: 400, batasTanpaKlienMs: 5000 });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    const k = new KlienPalsu();
    r.koleksi.tonton('lain', 'lain-u', k, KONTEKS_USER);
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    // sewa habis: tile dilepas (status diam), sesi masih berjalan (batas tanpa klien 5 dtk)
    await tunggu(
      () =>
        k.status().at(-1)?.t === 'status' &&
        (k.status().at(-1) as { keadaan: string }).keadaan === 'diam',
    );
    expect(r.koleksi.aktif).not.toBeNull();
    const k2 = new KlienPalsu();
    expect(kodeDari(() => r.koleksi.tonton('lain', 'lain-u', k2, KONTEKS_USER))).toBe(
      'SIMPANG_TIDAK_AKTIF',
    );
    // tab terlihat lagi: GET status memperpanjang, tile menyambung ulang
    expect(r.koleksi.perpanjang('lain')).toBe(true);
    r.koleksi.tonton('lain', 'lain-u', k2, KONTEKS_USER);
    await tunggu(() => k2.pesan.some((p) => p.t === 'frame'), 350);
  });

  test('model diganti (mulaiUlang): tile menerima status diam, lalu bisa bergabung ke sesi baru', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const k = new KlienPalsu();
    r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER);
    await tunggu(() => k.pesan.some((p) => p.t === 'frame'));
    const lama = r.pengelola.get('cac-timur');
    expect(await r.koleksi.mulaiUlang()).toBe(true);
    expect(k.status().some((p) => (p as { keadaan: string }).keadaan === 'diam')).toBe(true);
    const baru = r.pengelola.get('cac-timur') as PengelolaLive;
    expect(baru).not.toBe(lama);
    const n = k.pesan.length;
    const t = r.koleksi.tonton('cacaban', 'cac-timur', k, KONTEKS_USER);
    expect(t.pengelola).toBe(baru);
    await tunggu(() => k.pesan.slice(n).some((p) => p.t === 'frame'));
  });
});

describe('S6 review: urutan pesan SambunganLive', () => {
  function rakitSambungan() {
    const panggil: string[] = [];
    let lepasSatu: (() => void) | null = null;
    const satu = {
      lepas: () => panggil.push('lepas-satu'),
      henti: () => panggil.push('henti-satu'),
      mulai: () =>
        new Promise<void>((res) => {
          panggil.push('mulai-satu');
          lepasSatu = res;
        }),
    } as unknown as PengelolaLive;
    const pTile = { lepas: () => panggil.push('lepas-tile') } as unknown as PengelolaLive;
    const koleksi: PenontonSimpang = {
      tonton: () => {
        panggil.push('tonton');
        return { pengelola: pTile, klien: new KlienPalsu() };
      },
    };
    const klien = new KlienPalsu();
    const s = new SambunganLive(klien, KONTEKS_USER, satu, () => koleksi);
    return { s, panggil, klien, selesai: () => (lepasSatu as unknown as () => void)() };
  }
  const SATU = JSON.stringify({ t: 'mulai', kameraId: 'c1', sumber: 'cctv' });
  const TILE = JSON.stringify({ t: 'mulai', kameraId: 'c1', sumber: 'cctv', simpangId: 's1' });

  test('mulai satu kamera tertunda lalu tile: hasil lama dibuang (dilepas), soket hanya di sesi tile', async () => {
    const r = rakitSambungan();
    const tertunda = r.s.pesan(SATU);
    await r.s.pesan(TILE);
    r.selesai();
    await tertunda;
    expect(r.panggil).toEqual(['mulai-satu', 'lepas-satu', 'tonton', 'lepas-satu']);
  });

  test('mulai tertunda lalu henti atau tutup: dilepas setelah selesai', async () => {
    const r = rakitSambungan();
    const tertunda = r.s.pesan(SATU);
    r.s.tutup();
    r.selesai();
    await tertunda;
    expect(r.panggil.at(-1)).toBe('lepas-satu');
  });

  test('dua mulai satu kamera berturut-turut: yang terbaru menentukan, tidak dilepas', async () => {
    const r = rakitSambungan();
    const a = r.s.pesan(SATU);
    r.selesai();
    const b = r.s.pesan(SATU);
    r.selesai();
    await Promise.all([a, b]);
    expect(r.panggil).toEqual(['mulai-satu', 'mulai-satu']);
  });
});
