/**
 * Ketahanan layanan hitung manual (hasil review): jalur berspasi tidak bocor, hapus sesi saat banding menyiapkan,
 * dua POST sesi paralel di batas 30, watchdog gerbang, sewa kunci dan video, probe gagal tidak menyisakan gerbang.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gerbangBerat, klipTerkunci, lepasGerbangBerat } from '../../server/deteksi/tugas-berat';
import { LayananHitung, pesanAman } from '../../server/hitung/layanan';
import { jalurBanding } from '../../server/hitung/log';
import type { HasilUkurKlip } from '../../server/hitung/ukur-klip';
import { ringkasMenit } from '../../server/hitung/ukur-logika';
import type { InfoKlip } from '../../server/latih/layanan';

const GT = 'tahan_20261204-1000';
const PROBE = { codec: 'h264', fps: 30, lebar: 64, tinggi: 36, durasi: 60 };
let dir = '';
const dibuat: LayananHitung[] = [];

const info = (nama: string): InfoKlip => ({
  nama,
  ukuranByte: 100,
  mulai: '2026-12-04T03:00:00.000Z',
  durasiDetik: 60,
  kameraId: 'lt-a',
  gt: true,
  privasi: true,
  frameDiambil: false,
  terpotong: false,
  sisaUmurJam: 300,
  dikelola: true,
});
const hasil = (): HasilUkurKlip => ({
  frame: 1,
  info: {} as never,
  stride: 3,
  fpsVideo: 30,
  fpsEfektif: 10,
  durasiKlipDetik: 60,
  durasiProsesDetik: 0,
  dibatalkan: false,
  varian: [
    {
      nama: 'v',
      masukSisi: true,
      tabel: ringkasMenit([], new Map(), 60),
      kejadian: [],
      total: { masukGaris: 0, masukSisi: 0, masukTepi: 0, keluar: 0 },
      antreAkhir: {},
    },
  ],
});
const isiSesi = (l: LayananHitung, sid: string, klip = GT) => {
  const s = l.bacaSesi(klip, sid);
  l.simpanSesi(klip, sid, {
    ...s,
    kejadian: [{ n: 0, t: 5, jenis: 'motor', tipe: 'masuk', kecepatan: 1 }],
  });
};

function buat(o: Partial<ConstructorParameters<typeof LayananHitung>[0]> = {}, klip = [GT]) {
  for (const k of klip) writeFileSync(join(dir, 'rekaman', `${k}.mp4`), new Uint8Array(100));
  const logs: string[] = [];
  const l = new LayananHitung({
    dir,
    daftarKlip: () => klip.map(info),
    probe: async () => PROBE,
    penanda: () => ({ nomor: 1, konfig: { kaki: [{ garisMasuk: {} }] } as never }),
    ukur: async () => hasil(),
    liveAktif: () => false,
    pralabelSibuk: () => false,
    latihSibuk: () => false,
    log: (p, m) => logs.push(`${p} ${JSON.stringify(m ?? {})}`),
    ...o,
  });
  dibuat.push(l);
  return { l, logs };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'hitung tahan spasi-'));
  mkdirSync(join(dir, 'rekaman'), { recursive: true });
});
afterEach(() => {
  for (const l of dibuat.splice(0)) l.lepasSemuaSewa();
  lepasGerbangBerat();
  rmSync(dir, { recursive: true, force: true });
});

describe('simpanSesi: awalZona', () => {
  test('dipertahankan bila tak dikirim, diganti bila objek, dihapus bila null', async () => {
    const { l } = buat();
    const sesi = await l.buatSesi(GT, 'utama');
    const awal = { perJenis: { motor: 5 }, dilewati: false };
    let s = l.bacaSesi(GT, sesi.sid);
    expect(s.awalZona).toBeUndefined();
    l.simpanSesi(GT, sesi.sid, { ...s, awalZona: awal });
    s = l.bacaSesi(GT, sesi.sid);
    expect(s.awalZona?.perJenis.motor).toBe(5);
    // klien lama: tanpa kunci awalZona -> dipertahankan
    const { awalZona: _a, ...tanpa } = s;
    l.simpanSesi(GT, sesi.sid, tanpa);
    s = l.bacaSesi(GT, sesi.sid);
    expect(s.awalZona?.perJenis.motor).toBe(5);
    l.simpanSesi(GT, sesi.sid, { ...s, awalZona: null });
    s = l.bacaSesi(GT, sesi.sid);
    expect(s.awalZona).toBeUndefined();
    expect('awalZona' in s).toBe(false);
  });
  test('awalZona salah bentuk ditolak', async () => {
    const { l } = buat();
    const sesi = await l.buatSesi(GT, 'utama');
    const s = l.bacaSesi(GT, sesi.sid);
    expect(() => l.simpanSesi(GT, sesi.sid, { ...s, awalZona: 'x' })).toThrow();
  });
});

describe('jalur berspasi', () => {
  test('pesanAman membuang folder literal dan jalur Windows berspasi', () => {
    const t = pesanAman(
      `gagal ${dir}/rekaman/x.mp4 dan C:\\Users\\Muhamad Sayid\\Documents\\x.mp4 selesai`,
      [dir],
    );
    expect(t).not.toContain('Sayid');
    expect(t).not.toContain('spasi-');
    expect(t).not.toContain('Documents');
  });

  test('status, hasil, dan log banding gagal tidak memuat jalur', async () => {
    const { l, logs } = buat({
      ukur: async () => {
        throw new Error(
          `tidak bisa buka ${dir}/rekaman/${GT}.mp4 di C:\\Users\\Muhamad Sayid\\Documents\\x.mp4`,
        );
      },
    });
    const sesi = await l.buatSesi(GT, 'utama');
    isiSesi(l, sesi.sid);
    await l.mulaiBanding(GT, sesi.sid);
    await l.tunggu();
    const semua = JSON.stringify([l.status(), l.bacaBanding(GT, sesi.sid), logs]);
    expect(l.bacaBanding(GT, sesi.sid).keadaan).toBe('gagal');
    for (const bocor of ['Sayid', 'Documents', 'spasi-']) expect(semua).not.toContain(bocor);
  });
});

describe('hapus sesi saat banding menyiapkan', () => {
  test('hapusSesi ditolak selagi probe menunggu; tidak ada banding.json yatim', async () => {
    let lepasProbe: (v: typeof PROBE) => void = () => {};
    const { l } = buat();
    const sesi = await l.buatSesi(GT, 'utama');
    isiSesi(l, sesi.sid);
    const l2 = new LayananHitung({
      dir,
      daftarKlip: () => [info(GT)],
      probe: () =>
        new Promise((r) => {
          lepasProbe = r;
        }),
      penanda: () => ({ nomor: 1, konfig: { kaki: [{ garisMasuk: {} }] } as never }),
      ukur: async () => hasil(),
      liveAktif: () => false,
      pralabelSibuk: () => false,
      latihSibuk: () => false,
    });
    dibuat.push(l2);
    const mulai = l2.mulaiBanding(GT, sesi.sid);
    expect(() => l2.hapusSesi(GT, sesi.sid)).toThrow(/sedang dibandingkan/);
    lepasProbe(PROBE);
    await mulai;
    await l2.tunggu();
    expect(existsSync(jalurBanding(dir, GT, sesi.sid))).toBe(true);
    expect(gerbangBerat()).toBeNull();
  });

  test('probe gagal: tugas dan gerbang dibersihkan, banding berikutnya bisa mulai', async () => {
    let ok = false;
    const { l } = buat({ probe: async () => (ok ? PROBE : null) });
    ok = true;
    const sesi = await l.buatSesi(GT, 'utama');
    isiSesi(l, sesi.sid);
    ok = false;
    l.lepasSemuaSewa();
    const { l: l2 } = buat({ probe: async () => null });
    await expect(l2.mulaiBanding(GT, sesi.sid)).rejects.toMatchObject({ code: 'KLIP_TIDAK_VALID' });
    expect(gerbangBerat()).toBeNull();
    expect(l2.status()).toBeNull();
    expect(klipTerkunci(GT)).toBe(false);
  });
});

describe('batas sesi', () => {
  test('dua POST paralel di sesi ke-30: satu lolos, satu 409', async () => {
    const { l } = buat();
    for (let i = 0; i < 29; i++) await l.buatSesi(GT, 'ulang');
    const r = await Promise.allSettled([l.buatSesi(GT, 'utama'), l.buatSesi(GT, 'utama')]);
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect(r.find((x) => x.status === 'rejected')).toMatchObject({
      reason: { code: 'BATAS_SESI' },
    });
    expect(l.daftarSesi(GT)).toHaveLength(30);
  });
});

describe('watchdog gerbang', () => {
  test('ukur menggantung: tenggat melepas gerbang dengan kode TENGGAT', async () => {
    const { l } = buat({ ukur: () => new Promise(() => {}), tenggatMs: 30, graceMs: 20 });
    const sesi = await l.buatSesi(GT, 'utama');
    isiSesi(l, sesi.sid);
    await l.mulaiBanding(GT, sesi.sid);
    expect(gerbangBerat()?.jenis).toBe('hitung');
    await l.tunggu();
    expect(gerbangBerat()).toBeNull();
    expect(l.bacaBanding(GT, sesi.sid)).toMatchObject({ keadaan: 'gagal', kode: 'TENGGAT' });
    expect(l.status()).toMatchObject({ keadaan: 'gagal', kode: 'TENGGAT' });
  });

  test('batal saat ukur menggantung: dibatalkan dan gerbang dilepas setelah masa tenggang', async () => {
    const { l } = buat({ ukur: () => new Promise(() => {}), tenggatMs: 60_000, graceMs: 20 });
    const sesi = await l.buatSesi(GT, 'utama');
    isiSesi(l, sesi.sid);
    await l.mulaiBanding(GT, sesi.sid);
    expect(l.batal()).toBe(true);
    await l.tunggu();
    expect(gerbangBerat()).toBeNull();
    expect(l.bacaBanding(GT, sesi.sid).keadaan).toBe('dibatalkan');
  });
});

describe('sewa kunci', () => {
  test('memutar video memperpanjang sewa sesi yang belum selesai', async () => {
    const { l } = buat({ umurSewaMs: 80 });
    await l.buatSesi(GT, 'utama');
    await Bun.sleep(50);
    l.jalurVideo(GT);
    await Bun.sleep(50);
    expect(klipTerkunci(GT)).toBe(true);
    await Bun.sleep(120);
    expect(klipTerkunci(GT)).toBe(false);
  });

  test('bacaSesi tidak memasang sewa bila video sudah terhapus', async () => {
    const { l } = buat({ umurSewaMs: 5000 });
    const sesi = await l.buatSesi(GT, 'utama');
    l.lepasSemuaSewa();
    expect(klipTerkunci(GT)).toBe(false);
    rmSync(join(dir, 'rekaman', `${GT}.mp4`));
    l.bacaSesi(GT, sesi.sid);
    expect(klipTerkunci(GT)).toBe(false);
  });
});
