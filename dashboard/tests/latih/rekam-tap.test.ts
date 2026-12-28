/**
 * Rekam klip mode menumpang (`PerekamKlip` + `TapRekam`) dengan pemijah/tap PALSU: tanpa ffmpeg, CCTV, atau jaringan.
 * Yang diuji: jalur menumpang tidak menyentuh kunci/alamat/snapshot, keyframe awal, terpotong (live berhenti,
 * penulis lambat), kode galat LIVE_*, jalur lama bila tidak ada live atau fitur dimatikan, dan alamat tidak bocor.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GalatCctv } from '../../server/cctv/galat';
import { kameraDipegang, lepasKunci } from '../../server/deteksi/kunci-kamera';
import type { HasilPasangTap, TapHulu } from '../../server/deteksi/tap-hulu';
import { jalurKlip } from '../../server/latih/jalur';
import { buatLayananLatihNyata, menumpangMati } from '../../server/latih/layanan';
import {
  bacaMeta,
  type DepRekam,
  type KonteksRekam,
  PerekamKlip,
  type ProsesRekam,
} from '../../server/latih/rekam';
import { fragmenPalsu, INIT_PALSU } from '../helpers/fmp4-palsu';

const URL_RAHASIA = 'https://kamera-rahasia-7788.invalid:8443/hidup/kunci-9f3a.m3u8?token=abcd1234';
const KONTEKS: KonteksRekam = { actor: null };
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kosong = () =>
  new ReadableStream<Uint8Array>({
    start(c) {
      c.close();
    },
  });

let dir = '';
let log: string[] = [];
let audit: Array<Record<string, unknown>> = [];
let panggilan = { url: 0, validasi: 0, snapshot: 0 };
/** Durasi (detik) yang dilaporkan ffprobe untuk klip hasil. */
let durasiProbe = 10;
/** Proses rekam terakhir (palsu). */
let rekam: {
  args: string[];
  ditulis: Uint8Array[];
  masukanDitutup: boolean;
  keluar(kode: number): void;
  tahanFlush: boolean;
} | null = null;
let argsSemua: string[][] = [];
let tapTerpasang: TapHulu | null = null;
let lepasDipanggil = 0;
let hasilTap: HasilPasangTap = { ok: false, sebab: 'tidak-live' };

function pemijah(_biner: string, args: string[]): ProsesRekam {
  argsSemua.push(args);
  if (args.includes('mpegts')) {
    let selesai!: (k: number) => void;
    const exited = new Promise<number>((r) => {
      selesai = r;
    });
    const ts = args[args.length - 1] as string;
    const r = {
      args,
      ditulis: [] as Uint8Array[],
      masukanDitutup: false,
      tahanFlush: false,
      keluar: (k: number) => selesai(k),
    };
    rekam = r;
    const proses: ProsesRekam = {
      stdout: kosong(),
      stderr: kosong(),
      exited,
      kill: () => selesai(137),
      berhenti: () => selesai(0),
      tulis: (d) => {
        r.ditulis.push(d);
        writeFileSync(ts, Buffer.concat(r.ditulis)); // ts tidak kosong = ada data
        return r.tahanFlush ? new Promise<void>(() => {}) : undefined;
      },
      akhiriMasukan: () => {
        r.masukanDitutup = true;
        selesai(0);
      },
    };
    return proses;
  }
  if (args.includes('+faststart')) {
    writeFileSync(args[args.length - 1] as string, 'mp4-palsu');
    return {
      stdout: kosong(),
      stderr: kosong(),
      exited: Promise.resolve(0),
      kill() {},
      berhenti() {},
    };
  }
  // ffprobe
  return {
    stdout: new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(`${durasiProbe}\n`));
        c.close();
      },
    }),
    stderr: kosong(),
    exited: Promise.resolve(0),
    kill() {},
    berhenti() {},
  };
}

function buat(o: Partial<DepRekam> & { tanpaTap?: boolean } = {}): PerekamKlip {
  const { tanpaTap, ...sisa } = o;
  return new PerekamKlip({
    dir,
    urlUntuk: (id) => {
      panggilan.url++;
      return id === 'cam-a' ? URL_RAHASIA : null;
    },
    validasiAlamat: async () => {
      panggilan.validasi++;
    },
    lokasi: (id) => (id === 'cam-a' || id === 'cam-b' ? 'magelang' : null),
    privasi: () => null,
    ffmpeg: () => 'ffmpeg',
    ffprobe: () => 'ffprobe',
    pemijah,
    konfig: () => ({
      kuotaByte: 1024 ** 3,
      umurJam: 48,
      umurGtHari: 14,
      hapusSetelahFrame: true,
    }),
    terpakaiByte: () => 0,
    snapshotAktif: () => {
      panggilan.snapshot++;
      return null;
    },
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
    audit: (e) => audit.push(e.meta),
    sekarang: () => Date.UTC(2026, 11, 28, 3, 0),
    durasiMin: 3,
    jedaBatalMs: 50,
    ...(tanpaTap
      ? {}
      : {
          pasangTap: (_id: string, tap: TapHulu) => {
            tapTerpasang = tap;
            return hasilTap.ok
              ? {
                  ok: true as const,
                  lepas: () => {
                    lepasDipanggil++;
                    (hasilTap as { lepas?: () => void }).lepas?.();
                  },
                }
              : hasilTap;
          },
        }),
    ...sisa,
  });
}

function menumpangOk() {
  hasilTap = { ok: true, lepas: () => {} };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-rekam-tap-'));
  mkdirSync(dir, { recursive: true });
  log = [];
  audit = [];
  panggilan = { url: 0, validasi: 0, snapshot: 0 };
  durasiProbe = 10;
  rekam = null;
  argsSemua = [];
  tapTerpasang = null;
  lepasDipanggil = 0;
  hasilTap = { ok: false, sebab: 'tidak-live' };
});
afterEach(() => {
  lepasKunci('rekam');
  rmSync(dir, { recursive: true, force: true });
});

const metaDari = (nama: string) => bacaMeta(jalurKlip(dir, nama).json);

describe('rekam menumpang', () => {
  test('tanpa kunci/alamat/snapshot; masukan pipe; keyframe awal; klip utuh = ok', async () => {
    menumpangOk();
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    expect(s.mode).toBe('menumpang');
    expect(kameraDipegang('rekam')).toBeNull();
    expect(tapTerpasang).not.toBeNull();
    expect(rekam?.args).toContain('pipe:0');
    expect(rekam?.args).not.toContain('-protocol_whitelist');
    expect(rekam?.args).not.toContain('-rw_timeout');

    const tap = tapTerpasang as TapHulu;
    const nonKunci = fragmenPalsu(false, 1);
    const kunci = fragmenPalsu(true, 2);
    const berikut = fragmenPalsu(false, 3);
    tap.init(INIT_PALSU);
    tap.fragmen(nonKunci); // dilewati
    tap.fragmen(kunci);
    tap.fragmen(berikut);
    expect(rekam?.ditulis).toEqual([INIT_PALSU, kunci, berikut]);

    rekam?.keluar(0); // batas -t tercapai
    await p.menunggu();
    expect(p.status()).toMatchObject({ keadaan: 'selesai', mode: 'menumpang', kode: null });
    expect(metaDari(s.nama)?.status).toBe('ok');
    expect(lepasDipanggil).toBe(1);

    // jalur lama tidak disentuh
    expect(panggilan).toEqual({ url: 0, validasi: 0, snapshot: 0 });
    expect(audit[0]).toMatchObject({ mode: 'menumpang' });
    const banyakTeks = [
      JSON.stringify(s),
      JSON.stringify(p.status()),
      log.join('\n'),
      JSON.stringify(audit),
    ].join('\n');
    expect(banyakTeks).not.toContain('kamera-rahasia');
    expect(banyakTeks).not.toContain('abcd1234');
    expect(existsSync(jalurKlip(dir, s.nama).mp4)).toBe(true);
  });

  test('live berhenti di tengah: terpotong, diterima bila >= 50% durasi', async () => {
    menumpangOk();
    durasiProbe = 6;
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    const tap = tapTerpasang as TapHulu;
    tap.init(INIT_PALSU);
    tap.fragmen(fragmenPalsu(true, 1));
    tap.selesai(); // live berhenti -> masukan ditutup
    await p.menunggu();
    expect(rekam?.masukanDitutup).toBe(true);
    expect(p.status()).toMatchObject({ keadaan: 'selesai' });
    expect(p.status()?.pesan).toContain('Live berhenti');
    expect(metaDari(s.nama)?.status).toBe('terpotong');
  });

  test('live berhenti terlalu cepat (< 50% durasi): gagal DURASI_PENDEK, tanpa klip', async () => {
    menumpangOk();
    durasiProbe = 4;
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    const tap = tapTerpasang as TapHulu;
    tap.init(INIT_PALSU);
    tap.fragmen(fragmenPalsu(true, 1));
    tap.selesai();
    await p.menunggu();
    expect(p.status()).toMatchObject({
      keadaan: 'gagal',
      kode: 'REKAM_GAGAL',
      alasan: 'DURASI_PENDEK',
    });
    expect(existsSync(jalurKlip(dir, s.nama).mp4)).toBe(false);
  });

  test('init kedua (sambung ulang) mengakhiri masukan: terpotong', async () => {
    menumpangOk();
    durasiProbe = 7;
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    const tap = tapTerpasang as TapHulu;
    tap.init(INIT_PALSU);
    tap.fragmen(fragmenPalsu(true, 1));
    tap.init(INIT_PALSU);
    tap.fragmen(fragmenPalsu(true, 2)); // sesudah dipotong: tidak ditulis
    await p.menunggu();
    expect(rekam?.ditulis.length).toBe(2);
    expect(metaDari(s.nama)?.status).toBe('terpotong');
  });

  test('penulis tertunda berlebih: rekam diakhiri terpotong, potongan tidak dibuang diam-diam', async () => {
    menumpangOk();
    durasiProbe = 6;
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    if (rekam) rekam.tahanFlush = true; // stdin ffmpeg macet: tidak pernah selesai flush
    const tap = tapTerpasang as TapHulu;
    tap.init(INIT_PALSU);
    for (let i = 0; i < 300; i++) tap.fragmen(fragmenPalsu(true, i));
    await p.menunggu();
    expect(rekam?.masukanDitutup).toBe(true);
    // Semua yang diterima sebelum batas ditulis berurutan; setelah batas masukan ditutup (tidak ada yang hilang di tengah).
    const ditulis = rekam?.ditulis ?? [];
    expect(ditulis.length).toBeGreaterThan(100);
    expect(ditulis.length).toBeLessThan(300);
    expect(ditulis[0]).toEqual(INIT_PALSU);
    for (let i = 1; i < ditulis.length; i++) expect(ditulis[i]).toEqual(fragmenPalsu(true, i - 1));
    expect(metaDari(s.nama)?.status).toBe('terpotong');
  });

  test('batal: masukan ditutup (bukan "q" yang akan dibaca sebagai data)', async () => {
    menumpangOk();
    const p = buat();
    p.mulai('cam-a', 10, false, KONTEKS);
    expect(p.batal(KONTEKS)).toBe(true);
    await p.menunggu();
    expect(rekam?.masukanDitutup).toBe(true);
    expect(p.status()?.keadaan).toBe('dibatalkan');
    expect(lepasDipanggil).toBe(1);
  });

  test('privasi: encode dari pipa dengan -threads 2', () => {
    menumpangOk();
    const p = buat({
      privasi: () => ({ kotak: [{ x: 0.1, y: 0.1, lebar: 0.2, tinggi: 0.2 }], lingkaran: [] }),
    });
    p.mulai('cam-a', 10, false, KONTEKS);
    const a = rekam?.args ?? [];
    expect(a).toContain('libx264');
    expect(a.join(' ')).toContain('-threads 2');
    expect(a).toContain('pipe:0');
  });

  test('kamera tidak ada di daftar: 404 tanpa memasang tap', () => {
    menumpangOk();
    const p = buat();
    expect(() => p.mulai('cam-x', 10, false, KONTEKS)).toThrow(GalatCctv);
    expect(tapTerpasang).toBeNull();
  });
});

describe('penolakan dan jalur lama', () => {
  test.each([
    ['kamera-lain', 'LIVE_KAMERA_LAIN'],
    ['belum-siap', 'LIVE_BELUM_SIAP'],
    ['tanpa-video', 'LIVE_TANPA_VIDEO'],
  ] as const)('%s -> 409 %s, tanpa kunci dan tanpa alamat', (sebab, kode) => {
    hasilTap = { ok: false, sebab };
    const p = buat();
    let galat: GalatCctv | null = null;
    try {
      p.mulai('cam-a', 10, false, KONTEKS);
    } catch (e) {
      galat = e as GalatCctv;
    }
    expect(galat).toBeInstanceOf(GalatCctv);
    expect(galat?.status).toBe(409);
    expect(galat?.code).toBe(kode);
    expect(galat?.message).not.toContain('kamera-rahasia');
    expect(p.berjalan).toBe(false);
    expect(kameraDipegang('rekam')).toBeNull();
    expect(panggilan.url).toBe(0);
  });

  test('tidak ada live (tidak-live): jalur lama (alamat, validasi, snapshot, kunci), mode sendiri', async () => {
    const p = buat();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    expect(s.mode).toBe('sendiri');
    expect(kameraDipegang('rekam')).toBe('cam-a');
    expect(panggilan.url).toBe(1);
    expect(panggilan.snapshot).toBe(1);
    await tidur(20);
    expect(panggilan.validasi).toBe(1);
    expect(rekam?.args).toContain(URL_RAHASIA);
    expect(rekam?.args).not.toContain('pipe:0');
    rekam?.keluar(0);
    await p.menunggu();
    expect(kameraDipegang('rekam')).toBeNull();
    expect(lepasDipanggil).toBe(0);
  });

  test('tanpa dep pasangTap (fitur mati): perilaku lama, kamera tak dikenal tetap 404', () => {
    const p = buat({ tanpaTap: true });
    expect(() => p.mulai('cam-b', 10, false, KONTEKS)).toThrow(/tidak ada di daftar/i); // lokasi ada, url null
    expect(tapTerpasang).toBeNull();
    const s = p.mulai('cam-a', 10, false, KONTEKS);
    expect(s.mode).toBe('sendiri');
    expect(panggilan.url).toBe(2);
  });

  test('LIVE_BELUM_SIAP: pesan sementara, tidak menyuruh menghentikan pantau', () => {
    hasilTap = { ok: false, sebab: 'belum-siap' };
    expect(() => buat().mulai('cam-a', 10, false, KONTEKS)).toThrow(
      'Live kamera ini sedang menyambung. Coba lagi beberapa saat.',
    );
  });

  test('filter privasi rusak: melempar sebelum tap/kunci/aktif dipasang (tidak ada yang bocor)', () => {
    menumpangOk();
    const rusak = () => ({ kotak: null, lingkaran: [] }) as never;
    for (const tanpaTap of [false, true]) {
      const p = buat({ privasi: rusak, tanpaTap });
      expect(() => p.mulai('cam-a', 10, false, KONTEKS)).toThrow();
      expect(p.berjalan).toBe(false);
      expect(kameraDipegang('rekam')).toBeNull();
      expect(tapTerpasang).toBeNull();
      expect(lepasDipanggil).toBe(0);
    }
  });

  test('menumpangMati: 0/false/off/no tanpa peka huruf besar-kecil; selain itu hidup', () => {
    for (const v of ['0', 'false', 'FALSE', ' Off ', 'no', 'No'])
      expect(menumpangMati(v)).toBe(true);
    for (const v of [undefined, '', '1', 'true', 'on']) expect(menumpangMati(v)).toBe(false);
  });

  test('LATIH_REKAM_MENUMPANG=0 mematikan pasangTap pada rakitan nyata', () => {
    const lama = { m: process.env.LATIH_REKAM_MENUMPANG, d: process.env.LATIH_DIR };
    process.env.LATIH_DIR = dir;
    try {
      process.env.LATIH_REKAM_MENUMPANG = '0';
      const mati = buatLayananLatihNyata().perekam as unknown as { dep: DepRekam };
      expect(mati.dep.pasangTap).toBeUndefined();
      delete process.env.LATIH_REKAM_MENUMPANG;
      const hidup = buatLayananLatihNyata().perekam as unknown as { dep: DepRekam };
      expect(typeof hidup.dep.pasangTap).toBe('function');
    } finally {
      if (lama.m === undefined) delete process.env.LATIH_REKAM_MENUMPANG;
      else process.env.LATIH_REKAM_MENUMPANG = lama.m;
      if (lama.d === undefined) delete process.env.LATIH_DIR;
      else process.env.LATIH_DIR = lama.d;
    }
  });
});
