/**
 * Tap hulu: `SumberFfmpegMse` (proses ffmpeg PALSU) meneruskan init + fragmen fMP4 hulu ke tap tanpa mengganggu
 * alur; tap yang melempar dilepas; `selesai` saat hulu berakhir. Plus rute `pasangTapHuluLive` (live-aktif).
 * Tanpa ffmpeg, jaringan, atau model.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { type ProsesMse, SumberFfmpegMse } from '../../server/deteksi/aliran-mse';
import { pasangTapHuluLive } from '../../server/deteksi/live-aktif';
import {
  type DepPengelola,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
} from '../../server/deteksi/pengelola';
import { AntreanBingkai } from '../../server/deteksi/sumber';
import type { TapHulu } from '../../server/deteksi/tap-hulu';
import { fragmenPalsu, gabung, INIT_PALSU } from '../helpers/fmp4-palsu';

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

/** Proses palsu: stdout terbuka sampai `akhiri()`/`kill()`. */
function prosesTerbuka() {
  let ctl!: ReadableStreamDefaultController<Uint8Array>;
  let selesai!: (k: number) => void;
  const exited = new Promise<number>((r) => {
    selesai = r;
  });
  let tutup = false;
  const akhiri = () => {
    if (tutup) return;
    tutup = true;
    try {
      ctl.close();
    } catch {
      /* sudah tertutup */
    }
    selesai(0);
  };
  const p: ProsesMse = {
    stdin: { write: () => 0, flush: () => 0, end: () => {} },
    stdout: new ReadableStream<Uint8Array>({
      start(c) {
        ctl = c;
      },
    }),
    stderr: new ReadableStream<Uint8Array>({
      start(c) {
        c.close();
      },
    }),
    exited,
    kill: akhiri,
  };
  return { p, kirim: (d: Uint8Array) => ctl.enqueue(d), akhiri };
}

function rakitSumber() {
  const hulu = prosesTerbuka();
  const sumber = new SumberFfmpegMse({
    sumber: 'http://rahasia.invalid/a.m3u8',
    jenis: 'hls',
    label: 'uji',
    fpsMaks: 5,
    filterPrivasi: null,
    sambungUlang: false,
    pemijah: (_b, args) => {
      if (!args.includes('pipe:1'))
        return prosesProbe(`Stream #0:0: Video: h264 (High), yuv420p, ${W}x${H}, 25 fps\n`);
      if (args.includes('copy')) return hulu.p;
      return prosesTerbuka().p; // deteksi: stdout tetap terbuka sampai dibunuh
    },
  });
  return { sumber, hulu };
}

function prosesProbe(stderr: string): ProsesMse {
  return {
    stdin: { write: () => 0, flush: () => 0, end: () => {} },
    stdout: new ReadableStream<Uint8Array>({
      start(c) {
        c.close();
      },
    }),
    stderr: new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(stderr));
        c.close();
      },
    }),
    exited: Promise.resolve(1),
    kill() {},
  };
}

class TapMerekam implements TapHulu {
  kejadian: string[] = [];
  data: Uint8Array[] = [];
  init(d: Uint8Array) {
    this.kejadian.push('init');
    this.data.push(d);
  }
  fragmen(d: Uint8Array) {
    this.kejadian.push('fragmen');
    this.data.push(d);
  }
  selesai() {
    this.kejadian.push('selesai');
  }
}

const sumberAktif: SumberFfmpegMse[] = [];
afterEach(async () => {
  for (const s of sumberAktif.splice(0)) await s.tutup();
});

async function siap() {
  const r = rakitSumber();
  sumberAktif.push(r.sumber);
  await r.sumber.buka();
  return r;
}

describe('SumberFfmpegMse.pasangTapHulu', () => {
  test('null sebelum init hulu diterima; sesudahnya tap menerima init lalu fragmen berurutan', async () => {
    const { sumber, hulu } = await siap();
    const t = new TapMerekam();
    expect(sumber.pasangTapHulu(t)).toBeNull();
    expect(t.kejadian).toEqual([]);

    hulu.kirim(gabung(INIT_PALSU, fragmenPalsu(true, 1)));
    // Menunggu init diterima sumber: pasang diulang sampai berhasil.
    let lepas: (() => void) | null = null;
    await tunggu(() => {
      lepas = sumber.pasangTapHulu(t);
      return lepas !== null;
    });
    expect(t.kejadian[0]).toBe('init');
    expect(t.data[0]).toEqual(INIT_PALSU);

    hulu.kirim(fragmenPalsu(false, 2));
    hulu.kirim(fragmenPalsu(true, 3));
    await tunggu(() => t.kejadian.filter((k) => k === 'fragmen').length >= 2);
    const frag = t.data.slice(1);
    expect(frag[frag.length - 1]).toEqual(fragmenPalsu(true, 3));
    expect(frag[frag.length - 2]).toEqual(fragmenPalsu(false, 2));
  });

  test('pelepas menghentikan pengiriman; sumber tetap berjalan', async () => {
    const { sumber, hulu } = await siap();
    hulu.kirim(INIT_PALSU);
    const t = new TapMerekam();
    let lepas: (() => void) | null = null;
    await tunggu(() => {
      lepas = sumber.pasangTapHulu(t);
      return lepas !== null;
    });
    (lepas as unknown as () => void)();
    hulu.kirim(fragmenPalsu(true, 1));
    await tidur(60);
    expect(t.kejadian).toEqual(['init']);
    expect(sumber.info.status).not.toBe('putus');
  });

  test('tap yang melempar dilepas dan tidak mengganggu tap lain maupun sumber', async () => {
    const { sumber, hulu } = await siap();
    hulu.kirim(INIT_PALSU);
    const buruk: TapHulu = {
      init() {},
      fragmen() {
        throw new Error('tap rusak');
      },
      selesai() {
        throw new Error('tap rusak');
      },
    };
    const baik = new TapMerekam();
    await tunggu(() => sumber.pasangTapHulu(buruk) !== null);
    await tunggu(() => sumber.pasangTapHulu(baik) !== null);
    hulu.kirim(fragmenPalsu(true, 1));
    hulu.kirim(fragmenPalsu(true, 2));
    await tunggu(() => baik.kejadian.filter((k) => k === 'fragmen').length >= 2);
    expect(sumber.jumlahTapGalat).toBe(1);
    hulu.akhiri();
    await tunggu(() => baik.kejadian.includes('selesai'));
  });

  test('hulu berakhir: tap menerima selesai, dan pasang berikutnya null', async () => {
    const { sumber, hulu } = await siap();
    hulu.kirim(INIT_PALSU);
    const t = new TapMerekam();
    await tunggu(() => sumber.pasangTapHulu(t) !== null);
    hulu.akhiri();
    await tunggu(() => t.kejadian.includes('selesai'));
    expect(t.kejadian.filter((k) => k === 'selesai').length).toBe(1);
    expect(sumber.pasangTapHulu(new TapMerekam())).toBeNull();
  });
});

// ------------------------------------------------------------------------------ pengelola + rute live-aktif

class KlienPalsu implements KlienLive {
  kirim() {}
  kirimBiner = () => {};
  tutup() {}
  tersambung() {
    return true;
  }
  sibuk() {
    return false;
  }
}

/** Sumber MSE palsu yang mencatat tap yang dipasang. */
class SumberTapPalsu {
  readonly info = {
    label: 'palsu',
    status: 'baru' as const,
    lebar: W,
    tinggi: H,
    fps: 30,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  readonly terpasang: TapHulu[] = [];
  pasangPenerima() {}
  statistik() {
    return {
      fpsSumber: 30,
      kbpsKlien: 0,
      kodek: 'h264' as const,
      encodeUlang: false,
      fragmenKlien: 0,
    };
  }
  /** false = init belum diterima (menyambung / sambung ulang). */
  siap = true;
  pasangTapHulu(t: TapHulu) {
    if (!this.siap) return null;
    this.terpasang.push(t);
    return () => {};
  }
  async buka() {
    this.info.status = 'berjalan' as never;
  }
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  async *bingkai() {
    const f = await this.antrean.ambil();
    if (f) yield f;
  }
  async tutup() {
    this.antrean.tutup();
  }
}

function depPengelola(sumber: SumberTapPalsu): DepPengelola {
  return {
    periksa: () => {},
    buatSumber: () => ({ sumber: sumber as never, fpsEfektif: () => 10, rahasia: [] }),
    buatSumberMse: () => ({ sumber: sumber as never, fpsEfektif: () => 10, rahasia: [] }),
    fabrikDetektor: () => ({
      muat: async () => {},
      deteksi: async () => ({ dets: [], inferMs: 1 }),
      tutup: async () => {},
    }),
    fabrikPengode: () => ({ kode: async () => new Uint8Array([1]), tutup() {} }),
    muatPenanda: () => null,
    muatPrivasi: () => null,
    muatLatar: async () => null,
  };
}

const konteks: KonteksLive = { actor: { id: 'u1', email: 'a@b.c' }, headers: null };
const pengelolaAktif: PengelolaLive[] = [];
afterEach(async () => {
  for (const p of pengelolaAktif.splice(0)) await p.tutupSemua();
});

describe('PengelolaLive.pasangTapHulu', () => {
  test('hanya sesi cctv mse kamera yang sama; kamera lain, rekaman, dan sesi JPEG null', async () => {
    const s = new SumberTapPalsu();
    const p = new PengelolaLive(depPengelola(s), { fpsMaks: 5, sesiMse: true });
    pengelolaAktif.push(p);
    expect(p.pasangTapHulu('cam-a', new TapMerekam())).toBeNull(); // belum ada sesi
    await p.mulai(new KlienPalsu(), { kameraId: 'cam-a', sumber: 'cctv', mse: true }, konteks);
    const t = new TapMerekam();
    let lepas: unknown = null;
    await tunggu(() => {
      lepas = p.pasangTapHulu('cam-a', t);
      return typeof lepas === 'function';
    });
    expect(s.terpasang).toEqual([t]);
    expect(p.pasangTapHulu('cam-b', new TapMerekam())).toBeNull();
  });

  test('sesi mse ada tetapi init belum diterima: belum-siap (sementara), lalu berhasil', async () => {
    const s = new SumberTapPalsu();
    s.siap = false;
    const p = new PengelolaLive(depPengelola(s), { fpsMaks: 5, sesiMse: true });
    pengelolaAktif.push(p);
    await p.mulai(new KlienPalsu(), { kameraId: 'cam-a', sumber: 'cctv', mse: true }, konteks);
    await tunggu(() => p.pasangTapHulu('cam-a', new TapMerekam()) === 'belum-siap');
    expect(s.terpasang.length).toBe(0);
    s.siap = true;
    expect(typeof p.pasangTapHulu('cam-a', new TapMerekam())).toBe('function');
  });

  test('sesi JPEG (tanpa mse) tidak punya aliran salin', async () => {
    const s = new SumberTapPalsu();
    const p = new PengelolaLive(depPengelola(s), { fpsMaks: 5 });
    pengelolaAktif.push(p);
    await p.mulai(new KlienPalsu(), { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    expect(p.pasangTapHulu('cam-a', new TapMerekam())).toBeNull();
    expect(s.terpasang.length).toBe(0);
  });
});

describe('pasangTapHuluLive', () => {
  type G = typeof globalThis & { __koleksiLive?: unknown };
  const g = globalThis as G;
  const asli = g.__koleksiLive;
  afterEach(() => {
    g.__koleksiLive = asli;
  });

  test('tanpa live simpang: tidak-live (jalur lama)', () => {
    g.__koleksiLive = null;
    expect(pasangTapHuluLive('cam-a', new TapMerekam())).toEqual({
      ok: false,
      sebab: 'tidak-live',
    });
  });

  test('kamera bukan bagian simpang yang live: kamera-lain', () => {
    g.__koleksiLive = {
      aktif: { simpangId: 's1', nama: 'S', kameraIds: ['cam-a'] },
      pengelolaKamera: () => null,
    };
    expect(pasangTapHuluLive('cam-z', new TapMerekam())).toEqual({
      ok: false,
      sebab: 'kamera-lain',
    });
  });

  test('kamera bagian simpang tetapi tanpa aliran salin: tanpa-video; dengan aliran: ok + pelepas', () => {
    let lepasDipanggil = 0;
    let siapAliran = false;
    g.__koleksiLive = {
      aktif: { simpangId: 's1', nama: 'S', kameraIds: ['cam-a'] },
      pengelolaKamera: () => ({
        pasangTapHulu: () =>
          siapAliran
            ? () => {
                lepasDipanggil++;
              }
            : null,
      }),
    };
    expect(pasangTapHuluLive('cam-a', new TapMerekam())).toEqual({
      ok: false,
      sebab: 'tanpa-video',
    });
    // sesi mse sedang menyambung: sementara, bukan tanpa-video
    (g.__koleksiLive as { pengelolaKamera: unknown }).pengelolaKamera = () => ({
      pasangTapHulu: () => 'belum-siap',
    });
    expect(pasangTapHuluLive('cam-a', new TapMerekam())).toEqual({
      ok: false,
      sebab: 'belum-siap',
    });
    (g.__koleksiLive as { pengelolaKamera: unknown }).pengelolaKamera = () => ({
      pasangTapHulu: () =>
        siapAliran
          ? () => {
              lepasDipanggil++;
            }
          : null,
    });
    siapAliran = true;
    const h = pasangTapHuluLive('cam-a', new TapMerekam());
    expect(h.ok).toBe(true);
    if (h.ok) h.lepas();
    expect(lepasDipanggil).toBe(1);
  });
});
