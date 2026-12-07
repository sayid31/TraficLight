/**
 * Pengelola sesi live, mode video langsung `mse`, dengan sumber/detektor PALSU (tanpa ffmpeg/model/jaringan).
 * Yang diuji: urutan pesan `video` -> biner (init) -> fragmen + `deteksi` (tanpa JPEG), pemilihan mode menurut
 * permintaan klien, filter privasi diteruskan ke sumber (encode ulang), fragmen dilewati saat klien sibuk, dan
 * alamat sintetis tidak muncul di pesan/log.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { turunanRahasia } from '../../server/cctv/penyamaran';
import type { PenerimaMse, SumberMse } from '../../server/deteksi/aliran-mse';
import type { Detektor } from '../../server/deteksi/detektor';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import {
  type DepPengelola,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
} from '../../server/deteksi/pengelola';
import { AntreanBingkai, type InfoSumber } from '../../server/deteksi/sumber';

const W = 64;
const H = 48;
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tunggu(kondisi: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await tidur(5);
  }
}

type Kejadian = { jenis: 'json'; p: PesanServer } | { jenis: 'biner'; data: Uint8Array };

class KlienPalsu implements KlienLive {
  kejadian: Kejadian[] = [];
  sibukDulu = false;
  kirim(p: PesanServer) {
    this.kejadian.push({ jenis: 'json', p });
  }
  kirimBiner?: (d: Uint8Array) => void = (d) => {
    this.kejadian.push({ jenis: 'biner', data: d });
  };
  tutup() {}
  tersambung() {
    return true;
  }
  sibuk() {
    return this.sibukDulu;
  }
  json() {
    return this.kejadian.flatMap((k) => (k.jenis === 'json' ? [k.p] : []));
  }
  biner() {
    return this.kejadian.flatMap((k) => (k.jenis === 'biner' ? [k.data] : []));
  }
}

const info = (): InfoSumber => ({
  label: 'palsu',
  status: 'baru',
  lebar: W,
  tinggi: H,
  fps: 30,
  dibuang: 0,
  sambungUlang: 0,
  tertinggalMs: 0,
  galatTerakhir: null,
});

class SumberMsePalsu implements SumberMse {
  readonly info: InfoSumber = info();
  penerima: PenerimaMse | null = null;
  private ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  constructor(private readonly gagalBuka?: Error) {}
  pasangPenerima(p: PenerimaMse) {
    this.penerima = p;
  }
  statistik() {
    return {
      fpsSumber: 30,
      kbpsKlien: 1000,
      kodek: 'h264' as const,
      encodeUlang: false,
      fragmenKlien: 0,
    };
  }
  async buka() {
    if (this.gagalBuka) throw this.gagalBuka;
    this.info.status = 'berjalan';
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
    void this.produksi();
  }
  private async produksi() {
    for (let i = 0; !this.ditutup; i++) {
      this.penerima?.fragmen(new Uint8Array([9, i % 256]));
      this.antrean.push({
        pts: i * 0.2,
        lebar: W,
        tinggi: H,
        data: new Uint8Array(W * H * 3),
        seq: i,
        diterimaMs: Date.now(),
      });
      await tidur(15);
    }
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

const detektorPalsu: Detektor = {
  muat: async () => {},
  deteksi: async () => ({ dets: [10, 30, 20, 40, 0.9, 3], inferMs: 1 }),
  tutup: async () => {},
};

function rakit(
  o: {
    denganMse?: boolean;
    privasi?: DepPengelola['muatPrivasi'];
    sumberMse?: () => SumberMsePalsu;
    rahasia?: readonly string[];
  } = {},
) {
  const filterMse: Array<string | null> = [];
  const log: string[] = [];
  const dibuatMse: SumberMsePalsu[] = [];
  let jpegDipakai = 0;
  const dep: DepPengelola = {
    periksa: () => {},
    buatSumber: () => {
      throw new Error('jalur JPEG tidak boleh membuka sumber ini di tes');
    },
    ...(o.denganMse === false
      ? {}
      : {
          buatSumberMse: (_k, _s, _f, filter) => {
            filterMse.push(filter);
            const s = o.sumberMse ? o.sumberMse() : new SumberMsePalsu();
            dibuatMse.push(s);
            return { sumber: s, fpsEfektif: () => 10, rahasia: o.rahasia ?? [] };
          },
        }),
    fabrikDetektor: () => detektorPalsu,
    fabrikPengode: () => {
      jpegDipakai++;
      return { kode: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), tutup() {} };
    },
    muatPenanda: () => null,
    muatPrivasi: o.privasi ?? (() => null),
    muatLatar: async () => null,
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
  };
  return { dep, filterMse, log, dibuatMse, jpegDipakai: () => jpegDipakai };
}

const konteks: KonteksLive = { actor: { id: 'u1', email: 'a@b.c' }, headers: null };
const aktif: PengelolaLive[] = [];
function buat(dep: DepPengelola) {
  const p = new PengelolaLive(dep, { jedaStatusMs: 25, fpsMaks: 50 });
  aktif.push(p);
  return p;
}
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
});

describe('PengelolaLive mode mse', () => {
  test('urutan: video -> init biner -> fragmen; deteksi tanpa JPEG dengan pts video', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    await buat(r.dep).mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman', mse: true }, konteks);
    await tunggu(
      () => k.json().filter((p) => p.t === 'deteksi').length >= 2 && k.biner().length >= 3,
    );
    const urut = k.kejadian.map((e) => (e.jenis === 'biner' ? 'biner' : e.p.t));
    const iVideo = urut.indexOf('video');
    expect(iVideo).toBeGreaterThanOrEqual(0);
    expect(urut.indexOf('biner')).toBeGreaterThan(iVideo);
    expect(k.biner()[0]).toEqual(new Uint8Array([1, 2, 3])); // init lebih dulu
    expect(k.biner()[1]?.[0]).toBe(9); // lalu fragmen
    const v = k.json().find((p) => p.t === 'video');
    expect(v).toMatchObject({ t: 'video', mode: 'mse', lebar: W, tinggi: H });
    expect(k.json().some((p) => p.t === 'frame')).toBe(false);
    expect(r.jpegDipakai()).toBe(0);
    const d = k.json().find((p) => p.t === 'deteksi');
    if (d?.t !== 'deteksi') throw new Error('tidak ada deteksi');
    expect(Object.keys(d).sort()).toEqual(
      ['fps', 'hitungan', 'kotak', 'latensiMs', 'pts', 'seq', 't'].sort(),
    );
    expect(d.pts).toBeGreaterThanOrEqual(0);
    expect(d.kotak.length).toBeGreaterThan(0);
    expect(JSON.stringify(d)).not.toContain('jpegBase64');
  });

  test('klien tanpa mse -> mode JPEG (frame), sumber MSE tidak dibuka', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat({
      ...r.dep,
      buatSumber: () => ({ sumber: new SumberMsePalsu(), fpsEfektif: () => 10, rahasia: [] }),
    });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.json().filter((x) => x.t === 'frame').length >= 2);
    expect(r.dibuatMse.length).toBe(0);
    expect(k.biner().length).toBe(0);
    expect(k.json().some((x) => x.t === 'video' || x.t === 'deteksi')).toBe(false);
  });

  test('filter privasi diteruskan ke sumber MSE (video di-encode ulang dengan area ditutup)', async () => {
    const r = rakit({ privasi: () => ({ lingkaran: [{ x: 0.5, y: 0.5, r: 0.1 }], kotak: [] }) });
    const k = new KlienPalsu();
    await buat(r.dep).mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman', mse: true }, konteks);
    await tunggu(() => r.filterMse.length > 0);
    expect(r.filterMse[0]).toContain('drawbox');
  });

  test('fragmen dilewati saat klien sibuk; init tetap terkirim', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    k.sibukDulu = true;
    await buat(r.dep).mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman', mse: true }, konteks);
    await tunggu(
      () => k.json().filter((p) => p.t === 'deteksi').length >= 1 || k.biner().length > 0,
    );
    await tidur(80);
    expect(k.biner().length).toBe(1);
    expect(k.biner()[0]).toEqual(new Uint8Array([1, 2, 3]));
  });

  test('alamat sintetis dari galat sumber tidak muncul di pesan klien maupun log', async () => {
    const url =
      'https://kamera-uji-9f3a1c.invalid:8443/hidup/kunci-rahasia-7788.m3u8?token=abcd1234';
    const r = rakit({
      rahasia: turunanRahasia(url),
      sumberMse: () =>
        new SumberMsePalsu(new Error(`gagal membuka ${url} (kamera-uji-9f3a1c.invalid)`)),
    });
    const k = new KlienPalsu();
    const p = new PengelolaLive(r.dep, {
      jedaStatusMs: 25,
      fpsMaks: 50,
      sambung: { awalMs: 10, maksMs: 20, faktor: 2, maksPercobaan: 100 },
    });
    aktif.push(p);
    await p.mulai(k, { kameraId: 'cam-1', sumber: 'cctv', mse: true }, konteks);
    await tunggu(() => r.log.some((l) => l.includes('sumber gagal')));
    await p.tutupSemua();
    const semua = JSON.stringify(k.json()) + r.log.join('\n');
    for (const bagian of ['kamera-uji-9f3a1c', 'kunci-rahasia-7788', 'abcd1234', 'https://'])
      expect(semua).not.toContain(bagian);
  });
});
