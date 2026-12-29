/**
 * Perekam klip latih (`server/latih/rekam.ts`, `layanan.ts`) dengan sumber SUNTIKAN: berkas `riset/asset/clip_60s.mp4`
 * diperlakukan sebagai alamat RAHASIA (tanpa CCTV, tanpa jaringan). Diperiksa: jalur rahasia tidak muncul di
 * status, galat, log, isi `.json`, maupun byte MP4; nama + akhiran tabrakan; kunci satu-kamera; kuota; privasi;
 * batal; retensi dan pembersih dengan jam palsu. Butuh ffmpeg (FFMPEG_PATH/PATH); bila tidak ada, bagian itu dilewati.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { jalurFfmpeg } from '../../server/deteksi/ffmpeg';
import {
  kameraLiveAktif,
  lepasKunci,
  PEMILIK_LIVE,
  setKameraLiveAktif,
} from '../../server/deteksi/kunci-kamera';
import { dirRekaman, dirSementara } from '../../server/latih/jalur';
import { jalurFfprobe, LayananLatih } from '../../server/latih/layanan';
import {
  type KonteksRekam,
  PROTOKOL_JARINGAN,
  type ProsesRekam,
  pemijahRekamBun,
} from '../../server/latih/rekam';
import type { KonfigLatih } from '../../server/latih/retensi';

const ffmpeg = jalurFfmpeg();
const ada = Boolean(Bun.which(ffmpeg) || existsSync(ffmpeg));
const KLIP = resolve(import.meta.dir, '../../../riset/asset/clip_60s.mp4');
const adaKlip = existsSync(KLIP);
const jalan = ada && adaKlip ? describe : describe.skip;
if (!ada) console.log('[latih/rekam] dilewati: ffmpeg tidak ada');
if (!adaKlip) console.log('[latih/rekam] dilewati: riset/asset/clip_60s.mp4 tidak ada');

const JAM_PALSU = Date.UTC(2026, 11, 1, 10, 15); // 17:15 WIB
const KONTEKS: KonteksRekam = { actor: null };
const KONFIG: KonfigLatih = {
  kuotaByte: 2 * 1024 * 1024 * 1024,
  umurJam: 48,
  umurGtHari: 14,
  hapusSetelahFrame: true,
};

let dir = '';
let log: string[] = [];
let jam = JAM_PALSU;
let konfig = KONFIG;
let sumber = KLIP;
/** Salinan H.264 dari klip (CCTV nyata = H.264; sumber mpeg4 tidak bisa di-remux tanpa encode ulang). */
let SUMBER_H264 = '';
let privasi: {
  kotak: Array<{ x: number; y: number; lebar: number; tinggi: number }>;
  lingkaran: [];
} | null = null;
let gerbang: Promise<void> | null = null;
let argsTerakhir: string[][] = [];
const hapusOtomatis: Array<{ nama: string; alasan: string }> = [];

function pemijahUji(biner: string, args: string[]): ProsesRekam {
  argsTerakhir.push(args);
  const p = pemijahRekamBun(biner, args);
  // Tahan `exited` rekam utama sampai gerbang dibuka (supaya keadaan "sedang merekam" bisa diperiksa).
  if (gerbang && args.includes('mpegts')) return { ...p, exited: gerbang.then(() => p.exited) };
  return p;
}

function buatLayanan(): LayananLatih {
  return new LayananLatih({
    dir,
    urlUntuk: (id) => (id === 'cam-a' || id === 'cam-b' ? sumber : null),
    lokasi: (id) => (id === 'cam-a' || id === 'cam-b' ? 'magelang' : null),
    privasi: () => privasi,
    ffmpeg: jalurFfmpeg,
    ffprobe: () => jalurFfprobe(),
    pemijah: pemijahUji,
    protokol: `file,${PROTOKOL_JARINGAN}`,
    konfig: () => konfig,
    snapshotAktif: () => null,
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
    sekarang: () => jam,
    durasiMin: 3,
    jedaBatalMs: 3000,
    auditHapus: (e) => {
      if (!e.konteks) hapusOtomatis.push({ nama: e.nama, alasan: e.alasan });
    },
  });
}

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'latih-rekam-'));
  if (ada && adaKlip) {
    const bahan = mkdtempSync(join(tmpdir(), 'RAHASIA-bahan-'));
    SUMBER_H264 = join(bahan, 'RAHASIA-sumber-h264.mp4');
    Bun.spawnSync([
      ffmpeg,
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      KLIP,
      '-t',
      '10',
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-y',
      SUMBER_H264,
    ]);
    sumber = SUMBER_H264;
  }
});
afterEach(() => {
  lepasKunci('rekam');
  lepasKunci(PEMILIK_LIVE);
  gerbang = null;
  privasi = null;
  konfig = KONFIG;
  sumber = SUMBER_H264;
  jam = JAM_PALSU;
  log = [];
  argsTerakhir = [];
  hapusOtomatis.length = 0;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  if (SUMBER_H264) rmSync(join(SUMBER_H264, '..'), { recursive: true, force: true });
});

jalan('rekam dari sumber suntikan', () => {
  test('klip jadi; jalur rahasia tidak ada di status, log, json, atau byte MP4', async () => {
    const l = buatLayanan();
    const awal = l.perekam.mulai('cam-a', 4, true, KONTEKS);
    expect(awal).toMatchObject({
      keadaan: 'menyambung',
      nama: 'magelang_20261201-1715',
      durasiDetik: 4,
    });
    expect(kameraLiveAktif()).toBe('cam-a'); // kunci dipegang selama merekam
    await l.perekam.menunggu();
    const s = l.status();
    expect(s).toMatchObject({ keadaan: 'selesai', kode: null, sisaDetik: null });
    expect(kameraLiveAktif()).toBeNull(); // kunci dilepas
    expect(readdirSync(dirRekaman(dir)).sort()).toEqual([
      '.sementara',
      'magelang_20261201-1715.json',
      'magelang_20261201-1715.mp4',
    ]);
    expect(readdirSync(dirSementara(dir))).toEqual([]);
    expect(existsSync(join(dir, '.gitignore'))).toBe(true);

    const json = readFileSync(join(dirRekaman(dir), 'magelang_20261201-1715.json'), 'utf8');
    const meta = JSON.parse(json);
    expect(meta).toMatchObject({
      kameraId: 'cam-a',
      nama: 'magelang_20261201-1715',
      privasi: false,
      gt: true,
      status: 'ok',
      frameDiambil: null,
    });
    expect(meta.durasiDetik > 2).toBe(true);
    expect(meta.ukuranByte > 1000).toBe(true);

    const mp4 = readFileSync(join(dirRekaman(dir), 'magelang_20261201-1715.mp4'));
    const banyakTeks = [
      JSON.stringify(awal),
      JSON.stringify(s),
      json,
      log.join('\n'),
      mp4.toString('latin1'),
    ].join('\n');
    for (const rahasia of [SUMBER_H264, KLIP, 'RAHASIA-sumber-h264', 'clip_60s'])
      expect(banyakTeks).not.toContain(rahasia);
    // klip bisa diputar: ffprobe membaca durasinya
    const probe = Bun.spawnSync([
      jalurFfprobe(),
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'csv=p=0',
      join(dirRekaman(dir), 'magelang_20261201-1715.mp4'),
    ]);
    expect(Number(probe.stdout.toString().trim())).toBeGreaterThan(2);
  });

  test('nama bentrok diberi akhiran -2, -3', async () => {
    const l = buatLayanan();
    const nama: string[] = [];
    for (let i = 0; i < 3; i++) {
      nama.push(l.perekam.mulai('cam-a', 3, false, KONTEKS).nama);
      await l.perekam.menunggu();
    }
    expect(nama).toEqual([
      'magelang_20261201-1715',
      'magelang_20261201-1715-2',
      'magelang_20261201-1715-3',
    ]);
    expect(
      l
        .daftarKlip()
        .map((k) => k.nama)
        .sort(),
    ).toEqual([...nama].sort());
  });

  test('privasi: drawbox + libx264 dipakai dan klip bertanda privasi', async () => {
    privasi = { kotak: [{ x: 0.1, y: 0.1, lebar: 0.3, tinggi: 0.3 }], lingkaran: [] };
    sumber = KLIP; // sumber asli (jalur klip ini rahasia di tes ini)
    const l = buatLayanan();
    l.perekam.mulai('cam-a', 3, false, KONTEKS);
    await l.perekam.menunggu();
    expect(l.status()?.keadaan).toBe('selesai');
    const rekam = argsTerakhir.find((a) => a.includes('mpegts')) as string[];
    expect(rekam[rekam.indexOf('-vf') + 1]).toContain('drawbox');
    expect(rekam).toContain('libx264');
    expect(l.daftarKlip()[0]?.privasi).toBe(true);
    const probe = Bun.spawnSync([
      jalurFfprobe(),
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name',
      '-of',
      'csv=p=0',
      join(dirRekaman(dir), 'magelang_20261201-1715.mp4'),
    ]);
    expect(probe.stdout.toString().trim()).toBe('h264');
    const byte = readFileSync(join(dirRekaman(dir), 'magelang_20261201-1715.mp4')).toString(
      'latin1',
    );
    expect(`${log.join('\n')}\n${byte}\n${JSON.stringify(l.status())}`).not.toContain(KLIP);
  });

  test('sumber rusak: gagal generik, rahasia tidak bocor ke status/log, sisa dibersihkan', async () => {
    sumber = join(tmpdir(), 'RAHASIA-sumber-tidak-ada-77.mp4');
    const l = buatLayanan();
    l.perekam.mulai('cam-a', 3, false, KONTEKS);
    await l.perekam.menunggu();
    const s = l.status();
    expect(s).toMatchObject({ keadaan: 'gagal', kode: 'REKAM_GAGAL' });
    const semua = `${JSON.stringify(s)}\n${log.join('\n')}`;
    expect(semua).not.toContain(sumber);
    expect(semua).not.toContain('RAHASIA-sumber');
    expect(readdirSync(dirRekaman(dir)).filter((f) => f !== '.sementara')).toEqual([]);
    expect(readdirSync(dirSementara(dir))).toEqual([]);
    expect(kameraLiveAktif()).toBeNull();
  });

  test('batal: berhenti, tidak ada klip, kunci lepas', async () => {
    gerbang = new Promise((r) => setTimeout(r, 300));
    const l = buatLayanan();
    l.perekam.mulai('cam-a', 5, false, KONTEKS);
    expect(l.perekam.batal(KONTEKS)).toBe(true);
    expect(l.perekam.batal(KONTEKS)).toBe(false);
    await l.perekam.menunggu();
    expect(l.status()).toMatchObject({ keadaan: 'dibatalkan' });
    expect(l.daftarKlip()).toEqual([]);
    expect(readdirSync(dirSementara(dir))).toEqual([]);
    expect(kameraLiveAktif()).toBeNull();
  });

  test('kunci: kamera lain ditolak saat rekam; live selesai tidak melepas kunci rekaman', async () => {
    let buka: () => void = () => {};
    gerbang = new Promise((r) => {
      buka = r;
    });
    const l = buatLayanan();
    l.perekam.mulai('cam-a', 3, false, KONTEKS);
    // tugas kedua ditolak (satu tugas sekaligus), baik kamera sama maupun lain
    expect(() => l.perekam.mulai('cam-b', 3, false, KONTEKS)).toThrow(/Masih ada tugas/);
    // live kamera yang sama memegang lalu selesai: kunci rekaman tetap
    setKameraLiveAktif('cam-a');
    setKameraLiveAktif(null);
    expect(kameraLiveAktif()).toBe('cam-a');
    buka();
    await l.perekam.menunggu();
    expect(kameraLiveAktif()).toBeNull();
  });

  test('kamera lain 409 bila live memegang kamera berbeda; kamera yang sama boleh (rekam saat live)', async () => {
    const l = buatLayanan();
    setKameraLiveAktif('cam-b');
    let galat: unknown;
    try {
      l.perekam.mulai('cam-a', 3, false, KONTEKS);
    } catch (e) {
      galat = e;
    }
    expect(galat).toMatchObject({ status: 409, code: 'KAMERA_SIBUK' });
    expect(l.status()).toBeNull();
    expect(existsSync(dirRekaman(dir))).toBe(false); // ditolak sebelum menyentuh disk
    // kamera yang sama: boleh, dan kunci live tidak terlepas saat rekaman selesai
    l.perekam.mulai('cam-b', 3, false, KONTEKS);
    await l.perekam.menunggu();
    expect(l.status()?.keadaan).toBe('selesai');
    expect(kameraLiveAktif()).toBe('cam-b');
  });

  test('validasi: durasi, kamera tidak ada, kuota penuh (507)', () => {
    const l = buatLayanan();
    expect(() => l.perekam.mulai('cam-a', 2, false, KONTEKS)).toThrow(/Durasi/);
    expect(() => l.perekam.mulai('cam-a', 3.5, false, KONTEKS)).toThrow(/Durasi/);
    expect(() => l.perekam.mulai('cam-a', 601, false, KONTEKS)).toThrow(/Durasi/);
    expect(() => l.perekam.mulai('tidak-ada', 3, false, KONTEKS)).toThrow(/tidak ada/);
    konfig = { ...KONFIG, kuotaByte: 100 };
    mkdirSync(dirRekaman(dir), { recursive: true });
    writeFileSync(join(dirRekaman(dir), 'manual_20260101-0000.mp4'), Buffer.alloc(500));
    let galat: unknown;
    try {
      l.perekam.mulai('cam-a', 3, false, KONTEKS);
    } catch (e) {
      galat = e;
    }
    expect(galat).toMatchObject({ status: 507, code: 'KUOTA_PENUH' });
    expect(kameraLiveAktif()).toBeNull();
  });

  test('hapusKlip: hapus mp4+json; 404 bila tak ada; nama tidak sah ditolak; tidak menyentuh luar rekaman/', async () => {
    const l = buatLayanan();
    const nama = l.perekam.mulai('cam-a', 3, false, KONTEKS).nama;
    await l.perekam.menunggu();
    const luar = join(dir, 'luar.mp4');
    writeFileSync(luar, 'x');
    expect(() => l.hapusKlip('../luar', KONTEKS)).toThrow();
    expect(existsSync(luar)).toBe(true);
    expect(() => l.hapusKlip('magelang_20200101-0000', KONTEKS)).toThrow(/tidak ditemukan/);
    expect(l.hapusKlip(nama, KONTEKS).nama).toBe(nama);
    expect(l.daftarKlip()).toEqual([]);
    expect(readdirSync(dirRekaman(dir)).filter((f) => f !== '.sementara')).toEqual([]);
  });
});

describe('retensi dan pembersih (jam palsu, tanpa ffmpeg)', () => {
  function taruh(nama: string, meta: Record<string, unknown> | null, mulaiMs: number) {
    mkdirSync(dirRekaman(dir), { recursive: true });
    writeFileSync(join(dirRekaman(dir), `${nama}.mp4`), Buffer.alloc(100));
    if (meta)
      writeFileSync(
        join(dirRekaman(dir), `${nama}.json`),
        JSON.stringify({
          kameraId: 'cam-a',
          nama,
          mulai: new Date(mulaiMs).toISOString(),
          durasiDetik: 60,
          ukuranByte: 100,
          privasi: false,
          gt: false,
          status: 'ok',
          frameDiambil: null,
          ...meta,
        }),
      );
  }
  const jam_ = (n: number) => n * 3_600_000;

  test('hapus sesuai aturan; klip manual (tanpa json) tidak disentuh; audit otomatis dicatat', () => {
    jam = JAM_PALSU;
    taruh('a_20261201-0001', {}, jam - jam_(47)); // tanpa frame, 47 jam: simpan
    taruh('b_20261201-0001', {}, jam - jam_(49)); // 49 jam: hapus
    taruh('c_20261201-0001', { gt: true }, jam - jam_(24 * 13)); // GT 13 hari: simpan
    taruh('d_20261201-0001', { gt: true }, jam - jam_(24 * 15)); // GT 15 hari: hapus
    taruh('e_20261201-0001', { frameDiambil: '2026-12-01T00:00:00Z' }, jam - jam_(1)); // setelah frame: hapus
    taruh('f_20261201-0001', { gt: true, frameDiambil: '2026-12-01T00:00:00Z' }, jam - jam_(1)); // GT: simpan
    taruh('manual_20200101-0000', null, jam - jam_(24 * 900)); // manual: jangan sentuh
    const l = buatLayanan();
    const r = l.bersihkan();
    expect(r.dihapus.map((d) => d.nama).sort()).toEqual([
      'b_20261201-0001',
      'd_20261201-0001',
      'e_20261201-0001',
    ]);
    expect(hapusOtomatis.sort((x, y) => x.nama.localeCompare(y.nama))).toEqual([
      { nama: 'b_20261201-0001', alasan: 'umur_tanpa_frame' },
      { nama: 'd_20261201-0001', alasan: 'umur_gt' },
      { nama: 'e_20261201-0001', alasan: 'setelah_frame' },
    ]);
    expect(
      l
        .daftarKlip()
        .map((k) => k.nama)
        .sort(),
    ).toEqual(['a_20261201-0001', 'c_20261201-0001', 'f_20261201-0001', 'manual_20200101-0000']);
    const manual = l.daftarKlip().find((k) => k.nama === 'manual_20200101-0000');
    expect(manual).toMatchObject({ dikelola: false, sisaUmurJam: null, gt: null });
    // jam maju 2 jam: a (47 jam) kini lewat 48 jam
    jam += jam_(2);
    expect(l.bersihkan().dihapus.map((d) => d.nama)).toEqual(['a_20261201-0001']);
  });

  test('hapusSetelahFrame mati: klip berframe ikut umur 48 jam', () => {
    konfig = { ...KONFIG, hapusSetelahFrame: false };
    taruh('g_20261201-0001', { frameDiambil: '2026-12-01T00:00:00Z' }, jam - jam_(1));
    const l = buatLayanan();
    expect(l.bersihkan().dihapus).toEqual([]);
  });

  test('berkas sementara yatim > 6 jam dibersihkan, yang baru dibiarkan', () => {
    mkdirSync(dirSementara(dir), { recursive: true });
    const lama = join(dirSementara(dir), 'x_20261201-0001.ts');
    const baru = join(dirSementara(dir), 'y_20261201-0002.ts');
    writeFileSync(lama, 'a');
    writeFileSync(baru, 'b');
    const sekarangDetik = Date.now() / 1000;
    utimesSync(lama, sekarangDetik - 7 * 3600, sekarangDetik - 7 * 3600);
    jam = Date.now();
    const l = buatLayanan();
    expect(l.bersihkan().sementara).toBe(1);
    expect(existsSync(lama)).toBe(false);
    expect(existsSync(baru)).toBe(true);
  });

  test('kuota: terpakai dihitung dari semua berkas rekaman/, termasuk klip manual', () => {
    taruh('h_20261201-0001', {}, jam);
    taruh('manual_20200101-0000', null, jam);
    const l = buatLayanan();
    expect(l.terpakaiByte()).toBeGreaterThanOrEqual(200);
    const terpakai = l.terpakaiByte();
    konfig = { ...KONFIG, kuotaByte: terpakai + 1 };
    expect(l.kuota()).toMatchObject({ penuh: false, sisaByte: 1 });
    konfig = { ...KONFIG, kuotaByte: terpakai };
    expect(l.kuota()).toMatchObject({ penuh: true, sisaByte: 0 });
  });
});
