/**
 * Sisa temuan review S2 (S4 plan simpang): alamat kamera divalidasi ulang (SSRF) SEBELUM ffmpeg di pembuat latar
 * (sambungan sendiri) dan perekam klip latih. Dep palsu: tanpa ffmpeg, tanpa jaringan. Juga kunci kamera bergrup.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type DepLatar, PembuatLatar } from '../../server/cctv/latar';
import {
  adaKunciGrup,
  ambilKunci,
  bisaAmbilKunci,
  kameraDipegang,
  kameraLiveAktif,
  kameraTerkunci,
  lepasKunci,
  PEMILIK_LIVE,
  setKameraLiveAktif,
} from '../../server/deteksi/kunci-kamera';
import { PerekamKlip, type ProsesRekam } from '../../server/latih/rekam';

const RAHASIA = 'https://rahasia.example/kam/playlist.m3u8?token=abc';
let dir = '';
let envFrame: string | undefined;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'validasi-s4-'));
  envFrame = process.env.FRAME_DIR;
  process.env.FRAME_DIR = join(dir, 'frame');
});
afterAll(() => {
  if (envFrame === undefined) delete process.env.FRAME_DIR;
  else process.env.FRAME_DIR = envFrame;
  rmSync(dir, { recursive: true, force: true });
});
afterEach(() => {
  for (const p of [PEMILIK_LIVE, 'rekam', 'simpang:a', 'simpang:b', 'simpang:c']) lepasKunci(p);
});

describe('PembuatLatar: validasi alamat sebelum sambungan sendiri', () => {
  function depLatar(urutan: string[], dilarang: boolean): DepLatar {
    let kunci: string | null = null;
    return {
      adaKamera: () => true,
      sesiLive: () => null,
      dengarFrame: () => null,
      kunciAktif: () => kunci,
      setKunci: (id) => {
        kunci = id;
      },
      snapshotAktif: () => null,
      async validasiAlamat(id) {
        urutan.push(`validasi:${id}`);
        if (dilarang) throw new Error(`host privat ${RAHASIA}`);
      },
      bukaSumber(id) {
        urutan.push(`buka:${id}`);
        throw new Error('berhenti di sini (uji)');
      },
      privasi: () => null,
    };
  }

  test('dilarang: gagal HOST_DILARANG, ffmpeg (bukaSumber) tidak pernah dipanggil, pesan tanpa alamat', async () => {
    const urutan: string[] = [];
    const p = new PembuatLatar(depLatar(urutan, true), { frame: 3, durasiMs: 10 });
    p.mulai('kam-ui', { id: 'u', nama: 'Uji' }, { actor: { id: 'u' }, headers: null });
    await p.tunggu();
    const st = p.status('kam-ui');
    expect(st?.keadaan).toBe('gagal');
    expect(st?.pesan).toContain('tidak diizinkan');
    expect(JSON.stringify(st)).not.toContain('rahasia');
    expect(urutan).toEqual(['validasi:kam-ui']);
    expect(kameraLiveAktif()).toBeNull();
  });

  test('diizinkan: validasi dipanggil LEBIH DULU, baru bukaSumber', async () => {
    const urutan: string[] = [];
    const p = new PembuatLatar(depLatar(urutan, false), { frame: 3, durasiMs: 10 });
    p.mulai('kam-ui', { id: 'u', nama: 'Uji' }, { actor: { id: 'u' }, headers: null });
    await p.tunggu();
    expect(urutan).toEqual(['validasi:kam-ui', 'buka:kam-ui']);
  });
});

describe('PerekamKlip: validasi alamat sebelum ffmpeg', () => {
  test('dilarang: gagal HOST_DILARANG, ffmpeg tidak dijalankan, kunci rekam dilepas, tanpa alamat di status/log', async () => {
    const dijalankan: string[][] = [];
    const log: string[] = [];
    const validasi: string[] = [];
    const rekamDir = mkdtempSync(join(dir, 'rekam-'));
    const p = new PerekamKlip({
      dir: rekamDir,
      urlUntuk: () => RAHASIA,
      async validasiAlamat(id) {
        validasi.push(id);
        throw new Error(`host privat ${RAHASIA}`);
      },
      lokasi: () => 'magelang',
      privasi: () => null,
      ffmpeg: () => 'ffmpeg-palsu',
      ffprobe: () => 'ffprobe-palsu',
      pemijah: (_b, args): ProsesRekam => {
        dijalankan.push(args);
        throw new Error('tidak boleh dipanggil');
      },
      konfig: () => ({ kuotaByte: 1e9, umurJam: 48, umurGtHari: 14, hapusSetelahFrame: true }),
      terpakaiByte: () => 0,
      snapshotAktif: () => null,
      log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
      durasiMin: 3,
    });
    p.mulai('kam-ui', 60, false, { actor: null });
    expect(kameraLiveAktif()).toBe('kam-ui');
    await p.menunggu();
    const st = p.status();
    expect(st?.keadaan).toBe('gagal');
    expect(st?.kode).toBe('HOST_DILARANG');
    expect(validasi).toEqual(['kam-ui']);
    expect(dijalankan).toEqual([]);
    expect(kameraLiveAktif()).toBeNull();
    expect(JSON.stringify(st) + log.join('\n')).not.toContain('rahasia');
  });
});

describe('PerekamKlip: batal selama validasi, audit setelah validasi', () => {
  function perekam(validasi: () => Promise<void>, audit: string[], dijalankan: string[][]) {
    return new PerekamKlip({
      dir: mkdtempSync(join(dir, 'rekam-')),
      urlUntuk: () => RAHASIA,
      validasiAlamat: validasi,
      lokasi: () => 'magelang',
      privasi: () => null,
      ffmpeg: () => 'ffmpeg-palsu',
      ffprobe: () => 'ffprobe-palsu',
      pemijah: (_b, args): ProsesRekam => {
        dijalankan.push(args);
        throw new Error('tidak boleh dipanggil');
      },
      konfig: () => ({ kuotaByte: 1e9, umurJam: 48, umurGtHari: 14, hapusSetelahFrame: true }),
      terpakaiByte: () => 0,
      snapshotAktif: () => null,
      audit: (e) => audit.push(e.aksi),
      durasiMin: 3,
    });
  }

  test('dibatalkan selagi validasi: ffmpeg tidak dijalankan, status dibatalkan, audit rekam tidak ditulis', async () => {
    let lanjut: () => void = () => {};
    const audit: string[] = [];
    const dijalankan: string[][] = [];
    const p = perekam(
      () =>
        new Promise<void>((r) => {
          lanjut = r;
        }),
      audit,
      dijalankan,
    );
    p.mulai('kam-ui', 60, false, { actor: null });
    expect(p.batal({ actor: null })).toBe(true);
    lanjut();
    await p.menunggu();
    expect(p.status()?.keadaan).toBe('dibatalkan');
    expect(dijalankan).toEqual([]);
    expect(audit).toEqual(['rekam_batal']);
  });

  test('dilarang: audit rekam tidak ditulis', async () => {
    const audit: string[] = [];
    const p = perekam(
      async () => {
        throw new Error('dilarang');
      },
      audit,
      [],
    );
    p.mulai('kam-ui', 60, false, { actor: null });
    await p.menunggu();
    expect(audit).toEqual([]);
  });
});

describe('kunci kamera bergrup (S4)', () => {
  test('satu grup simpang boleh banyak kamera; tanpa grup (satu kamera/rekam) tidak bisa menyela, dan sebaliknya', () => {
    expect(ambilKunci('kam-1', 'simpang:a', 'simpang:x')).toBe(true);
    expect(ambilKunci('kam-2', 'simpang:b', 'simpang:x')).toBe(true);
    expect(kameraTerkunci().sort()).toEqual(['kam-1', 'kam-2']);
    // grup lain ditolak
    expect(bisaAmbilKunci('kam-3', 'simpang:c', 'simpang:y')).toBe(false);
    // tanpa grup ditolak, walau kamera sama
    expect(bisaAmbilKunci('kam-1', PEMILIK_LIVE)).toBe(false);
    expect(ambilKunci('kam-1', 'rekam')).toBe(false);
    lepasKunci('simpang:a');
    lepasKunci('simpang:b');
    // perilaku lama tanpa grup tetap: kamera sama boleh, kamera lain tidak
    expect(ambilKunci('kam-9', 'rekam')).toBe(true);
    expect(ambilKunci('kam-9', PEMILIK_LIVE)).toBe(true);
    expect(ambilKunci('kam-8', 'simpang:a', 'simpang:x')).toBe(false);
    expect(kameraDipegang(PEMILIK_LIVE)).toBe('kam-9');
    setKameraLiveAktif(null);
    expect(kameraDipegang(PEMILIK_LIVE)).toBeNull();
    expect(kameraLiveAktif()).toBe('kam-9');
  });
});

describe('latar dan kunci saat live simpang (S4 review)', () => {
  test('setKameraLiveAktif tidak menimpa selagi ada pemegang bergrup', () => {
    expect(ambilKunci('kam-1', 'simpang:a', 'simpang:x')).toBe(true);
    expect(setKameraLiveAktif('kam-9')).toBe(false);
    expect(kameraDipegang(PEMILIK_LIVE)).toBeNull();
    expect(setKameraLiveAktif('kam-1')).toBe(false);
    lepasKunci('simpang:a');
    expect(setKameraLiveAktif('kam-9')).toBe(true);
    setKameraLiveAktif(null);
  });

  test('pembuatan latar ditolak KAMERA_SIBUK selama kunci live simpang ada (kamera mana pun), tanpa ffmpeg', async () => {
    const urutan: string[] = [];
    const dep: DepLatar = {
      adaKamera: () => true,
      sesiLive: () => null,
      dengarFrame: () => null,
      kunciAktif: () => null, // meniru kunci pertama yang bukan kamera ini
      setKunci: setKameraLiveAktif,
      simpangAktif: adaKunciGrup,
      snapshotAktif: () => null,
      bukaSumber(id) {
        urutan.push(`buka:${id}`);
        throw new Error('tidak boleh');
      },
      privasi: () => null,
    };
    expect(ambilKunci('kam-2', 'simpang:b', 'simpang:x')).toBe(true);
    const p = new PembuatLatar(dep, { frame: 3, durasiMs: 10 });
    let galat: { status?: number; code?: string } | null = null;
    try {
      p.mulai('kam-lain', { id: 'u', nama: 'Uji' }, { actor: { id: 'u' }, headers: null });
    } catch (e) {
      galat = e as { status: number; code: string };
    }
    expect(galat).toMatchObject({ status: 409, code: 'KAMERA_SIBUK' });
    // tanpa penjaga simpangAktif pun, setKunci (setKameraLiveAktif) menolak menimpa kunci grup
    const p2 = new PembuatLatar({ ...dep, simpangAktif: undefined }, { frame: 3, durasiMs: 10 });
    galat = null;
    try {
      p2.mulai('kam-lain', { id: 'u', nama: 'Uji' }, { actor: { id: 'u' }, headers: null });
    } catch (e) {
      galat = e as { status: number; code: string };
    }
    expect(galat).toMatchObject({ status: 409, code: 'KAMERA_SIBUK' });
    expect(urutan).toEqual([]);
    expect(kameraDipegang(PEMILIK_LIVE)).toBeNull();
  });
});
