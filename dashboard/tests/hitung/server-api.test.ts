/**
 * API hitung manual (`/api/app/latih/gt/...`, plan 2026-12-01 bagian D): otorisasi, daftar/info/video (Range),
 * sesi (revisi optimistis, batas 2 MB, sewa kunci), CSV, banding latar (gerbang tugas berat). Layanan disuntik
 * dependensi palsu (tanpa ffmpeg/ONNX); klip GT = berkas byte acak di folder sementara.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../../server/api';
import {
  ambilGerbangBerat,
  gerbangBerat,
  klipTerkunci,
  lepasGerbangBerat,
} from '../../server/deteksi/tugas-berat';
import { gantiLayananHitung, LayananHitung } from '../../server/hitung/layanan';
import type { HasilUkurKlip } from '../../server/hitung/ukur-klip';
import { ringkasMenit } from '../../server/hitung/ukur-logika';
import type { InfoKlip } from '../../server/latih/layanan';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const GT = 'magelang_20261204-1000';
const BIASA = 'magelang_20261204-1100';
const UKURAN = 1000;
const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
let dir = '';
let cookie = '';
let live = false;
let modeUkur: 'ok' | 'galat' | 'tahan' = 'ok';
let lepasTahan: () => void = () => {};
const klipDaftar: InfoKlip[] = [];

const info = (nama: string, gt: boolean): InfoKlip => ({
  nama,
  ukuranByte: UKURAN,
  mulai: '2026-12-04T03:00:00.000Z',
  durasiDetik: 150,
  kameraId: 'lt-a',
  gt,
  privasi: true,
  frameDiambil: false,
  terpotong: false,
  sisaUmurJam: 300,
  dikelola: true,
});

const hasilPalsu = (): HasilUkurKlip => ({
  frame: 5,
  info: {} as never,
  stride: 3,
  fpsVideo: 30,
  fpsEfektif: 10,
  durasiKlipDetik: 150,
  durasiProsesDetik: 0.1,
  dibatalkan: false,
  varian: [
    {
      nama: 'sisi-nyala',
      masukSisi: true,
      tabel: ringkasMenit(
        [{ detik: 10, menit: 0, arah: 'masuk', via: 'garis', jenis: 'motor', id: 1, zona: 'z' }],
        new Map(),
        150,
      ),
      kejadian: [
        { detik: 10.5, menit: 0, arah: 'masuk', via: 'garis', jenis: 'motor', id: 1, zona: 'z' },
      ],
      total: { masukGaris: 1, masukSisi: 0, masukTepi: 0, keluar: 0 },
      antreAkhir: {},
    },
  ],
});

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'hitung-api-'));
  mkdirSync(join(dir, 'rekaman'), { recursive: true });
  const isi = new Uint8Array(UKURAN).map((_, i) => i % 251);
  writeFileSync(join(dir, 'rekaman', `${GT}.mp4`), isi);
  writeFileSync(join(dir, 'rekaman', `${BIASA}.mp4`), isi);
  klipDaftar.push(info(GT, true), info(BIASA, false));
  gantiLayananHitung(
    new LayananHitung({
      dir,
      daftarKlip: () => klipDaftar,
      probe: async () => ({ codec: 'h264', fps: 30, lebar: 1280, tinggi: 574, durasi: 150 }),
      penanda: () => ({ nomor: 2, konfig: {} as never }),
      ukur: async (m) => {
        if (modeUkur === 'galat') throw new Error('rahasia /jalur/dalam.mp4 gagal');
        m.progres(3);
        if (modeUkur === 'tahan')
          await new Promise<void>((r) => {
            lepasTahan = r;
          });
        return { ...hasilPalsu(), dibatalkan: m.batal() };
      },
      liveAktif: () => live,
      pralabelSibuk: () => false,
      latihSibuk: () => false,
    }),
  );
});

afterEach(() => {
  live = false;
  modeUkur = 'ok';
  lepasTahan();
  if (gerbangBerat()?.jenis !== 'hitung') lepasGerbangBerat();
});

afterAll(async () => {
  gantiLayananHitung(null);
  roleSpy.mockRestore();
  rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

const panggil = async (
  method: string,
  jalur: string,
  opsi: { cookie?: string; body?: unknown; mentah?: string; header?: Record<string, string> } = {},
) => {
  const c = opsi.cookie ?? cookie;
  const r = await api.handle(
    new Request(`http://localhost/api/app/latih/gt${jalur}`, {
      method,
      headers: {
        ...(c ? { cookie: c } : {}),
        ...(opsi.body !== undefined || opsi.mentah !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
        ...(opsi.header ?? {}),
      },
      body: opsi.mentah ?? (opsi.body !== undefined ? JSON.stringify(opsi.body) : undefined),
    }),
  );
  return r;
};
const json = async (r: Response) => {
  const teks = await r.text();
  // biome-ignore lint/suspicious/noExplicitAny: isi JSON bebas bentuk di tes
  return (teks ? JSON.parse(teks) : {}) as Record<string, any>;
};

async function tunggu<T>(f: () => Promise<T>, ok: (v: T) => boolean, maksMs = 5000): Promise<T> {
  const t0 = Date.now();
  let v = await f();
  while (!ok(v) && Date.now() - t0 < maksMs) {
    await new Promise((r) => setTimeout(r, 20));
    v = await f();
  }
  return v;
}

test('persiapan super-admin', async () => {
  cookie = (await pengguna('super')).cookie;
  expect(cookie).toBeTruthy();
});

describe('otorisasi', () => {
  test('anonim 401; user dan admin 403 di semua rute gt', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const rute: Array<[string, string, unknown?]> = [
      ['GET', '/klip'],
      ['GET', '/tugas'],
      ['POST', '/tugas/batal'],
      ['GET', `/${GT}/info`],
      ['GET', `/${GT}/video`],
      ['GET', `/${GT}/sesi`],
      ['POST', `/${GT}/sesi`, { jenis: 'utama' }],
      ['GET', `/${GT}/sesi/s20261204-101500-ab12`],
      ['PUT', `/${GT}/sesi/s20261204-101500-ab12`, {}],
      ['POST', `/${GT}/sesi/s20261204-101500-ab12/selesai`, {}],
      ['DELETE', `/${GT}/sesi/s20261204-101500-ab12`],
      ['GET', `/${GT}/sesi/s20261204-101500-ab12/csv`],
      ['POST', `/${GT}/sesi/s20261204-101500-ab12/banding`, {}],
      ['GET', `/${GT}/sesi/s20261204-101500-ab12/banding`],
    ];
    for (const [m, j, b] of rute) {
      const a = await panggil(m, j, { cookie: '', body: b });
      expect([m, j, a.status]).toEqual([m, j, 401]);
      for (const c of [user.cookie, admin.cookie]) {
        const r = await panggil(m, j, { cookie: c, body: b });
        expect([m, j, r.status]).toEqual([m, j, 403]);
        expect(await json(r)).toMatchObject({ code: 'FORBIDDEN' });
      }
    }
  });
});

describe('daftar, info, video', () => {
  test('GET /klip hanya klip GT dengan codec', async () => {
    const r = await panggil('GET', '/klip');
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('no-store');
    const j = await json(r);
    expect(j.klip).toHaveLength(1);
    expect(j.klip[0]).toEqual({
      nama: GT,
      durasiDetik: 150,
      kameraId: 'lt-a',
      sisaUmurJam: 300,
      jumlahSesi: 0,
      codec: 'h264',
      terkunci: false,
    });
  });

  test('info dan penolakan nama/klip', async () => {
    expect(await json(await panggil('GET', `/${GT}/info`))).toEqual({
      fps: 30,
      lebar: 1280,
      tinggi: 574,
      durasi: 150,
      penanda: { kameraId: 'lt-a', nomor: 2 },
    });
    const bukan = await panggil('GET', `/${BIASA}/info`);
    expect(bukan.status).toBe(404);
    expect(await json(bukan)).toMatchObject({ code: 'BUKAN_KLIP_GT' });
    expect(await json(await panggil('GET', '/tidak-ada_20261204-1200/info'))).toMatchObject({
      code: 'KLIP_TIDAK_ADA',
    });
    const jelek = await panggil('GET', '/..%2Fx/info');
    expect([400, 404]).toContain(jelek.status);
    expect(await json(await panggil('GET', '/Salah/info'))).toMatchObject({
      code: 'NAMA_TIDAK_VALID',
    });
    expect((await panggil('GET', `/${BIASA}/video`)).status).toBe(404);
  });

  test('video: 200 penuh, 206 satu rentang, 416 ganda dan di luar rentang', async () => {
    const asli = new Uint8Array(UKURAN).map((_, i) => i % 251);
    const penuh = await panggil('GET', `/${GT}/video`);
    expect(penuh.status).toBe(200);
    expect(penuh.headers.get('accept-ranges')).toBe('bytes');
    expect(penuh.headers.get('content-type')).toBe('video/mp4');
    expect(penuh.headers.get('x-content-type-options')).toBe('nosniff');
    expect(penuh.headers.get('content-length')).toBe(String(UKURAN));
    expect(new Uint8Array(await penuh.arrayBuffer())).toEqual(asli);

    const sebagian = await panggil('GET', `/${GT}/video`, { header: { range: 'bytes=10-19' } });
    expect(sebagian.status).toBe(206);
    expect(sebagian.headers.get('content-range')).toBe(`bytes 10-19/${UKURAN}`);
    expect(sebagian.headers.get('content-length')).toBe('10');
    expect(new Uint8Array(await sebagian.arrayBuffer())).toEqual(asli.slice(10, 20));

    const ekor = await panggil('GET', `/${GT}/video`, { header: { range: 'bytes=-5' } });
    expect(ekor.status).toBe(206);
    expect(new Uint8Array(await ekor.arrayBuffer())).toEqual(asli.slice(UKURAN - 5));

    for (const rg of ['bytes=0-1,5-6', `bytes=${UKURAN}-`, 'bytes=9-2']) {
      const r = await panggil('GET', `/${GT}/video`, { header: { range: rg } });
      expect([rg, r.status]).toEqual([rg, 416]);
      expect(r.headers.get('content-range')).toBe(`bytes */${UKURAN}`);
    }
  });
});

describe('sesi', () => {
  let sid = '';
  const logKirim = (rev: number, ekstra: Record<string, unknown> = {}) => ({
    versi: 1,
    klip: GT,
    sid,
    jenis: 'utama',
    revisi: rev,
    sumberWaktu: 'rvfc',
    klipInfo: { fps: 30, lebar: 1280, tinggi: 574, durasi: 150 },
    penanda: { kameraId: 'lt-a', nomor: 2 },
    kejadian: [
      { n: 0, t: 10.2, jenis: 'motor', tipe: 'masuk', kecepatan: 1 },
      { n: 1, t: 70, jenis: 'mobil', tipe: 'keluar', kecepatan: 0.5, catatan: 'ragu' },
    ],
    sampelAntre: [
      {
        menit: 0,
        t: 30,
        perJenis: { motor: 3, mobil: 0, bus: 0, truk: 0, sepeda: 0, becak: 0, bentor: 0 },
      },
    ],
    catatanKlip: 'uji',
    ...ekstra,
  });

  test('buat sesi: 201, log awal, kunci retensi terpasang', async () => {
    const r = await panggil('POST', `/${GT}/sesi`, { body: { jenis: 'utama' } });
    expect(r.status).toBe(201);
    const { sesi } = await json(r);
    sid = sesi.sid;
    expect(sid).toMatch(/^s\d{8}-\d{6}-[0-9a-f]{4}$/);
    expect(sesi).toMatchObject({
      versi: 1,
      klip: GT,
      jenis: 'utama',
      revisi: 0,
      selesai: false,
      kejadian: [],
      sampelAntre: [],
      penanda: { kameraId: 'lt-a', nomor: 2 },
      klipInfo: { fps: 30, lebar: 1280, tinggi: 574, durasi: 150 },
    });
    expect(klipTerkunci(GT)).toBe(true);
    expect((await json(await panggil('GET', '/klip'))).klip[0]).toMatchObject({
      jumlahSesi: 1,
      terkunci: true,
    });
    expect((await panggil('POST', `/${GT}/sesi`, { body: { jenis: 'salah' } })).status).toBe(422);
    expect((await panggil('POST', `/${BIASA}/sesi`, { body: { jenis: 'utama' } })).status).toBe(
      404,
    );
  });

  test('daftar sesi dan baca satu sesi', async () => {
    const d = await json(await panggil('GET', `/${GT}/sesi`));
    expect(d.sesi).toHaveLength(1);
    expect(d.sesi[0]).toMatchObject({
      sid,
      jenis: 'utama',
      revisi: 0,
      selesai: false,
      jumlahKejadian: 0,
    });
    expect(typeof d.sesi[0].diubah).toBe('string');
    expect((await json(await panggil('GET', `/${GT}/sesi/${sid}`))).sesi.sid).toBe(sid);
    expect((await panggil('GET', `/${GT}/sesi/s20261204-101500-ffff`)).status).toBe(404);
    expect(await json(await panggil('GET', `/${GT}/sesi/salah`))).toMatchObject({
      code: 'SID_TIDAK_VALID',
    });
  });

  test('PUT: revisi naik, revisi basi 409, validasi, batas ukuran', async () => {
    const a = await panggil('PUT', `/${GT}/sesi/${sid}`, { body: logKirim(0) });
    expect(a.status).toBe(200);
    const ja = await json(a);
    expect(ja.revisi).toBe(1);
    expect(typeof ja.diubah).toBe('string');

    const basi = await panggil('PUT', `/${GT}/sesi/${sid}`, { body: logKirim(0) });
    expect(basi.status).toBe(409);
    expect(await json(basi)).toMatchObject({ code: 'REVISI_BASI', revisiServer: 1 });

    const b = await json(
      await panggil('PUT', `/${GT}/sesi/${sid}`, { body: logKirim(1, { catatanKlip: 'dua' }) }),
    );
    expect(b.revisi).toBe(2);
    const s = (await json(await panggil('GET', `/${GT}/sesi/${sid}`))).sesi;
    expect(s).toMatchObject({ revisi: 2, catatanKlip: 'dua', jenis: 'utama' });
    expect(s.kejadian).toHaveLength(2);

    expect(
      await json(await panggil('PUT', `/${GT}/sesi/${sid}`, { mentah: '{bukan json' })),
    ).toMatchObject({ code: 'JSON_TIDAK_VALID' });
    const bad = await panggil('PUT', `/${GT}/sesi/${sid}`, {
      body: logKirim(2, { sid: 's20261204-101500-ffff' }),
    });
    expect(bad.status).toBe(400);
    expect(await json(bad)).toMatchObject({ code: 'LOG_TIDAK_VALID' });
    const besar = await panggil('PUT', `/${GT}/sesi/${sid}`, {
      mentah: JSON.stringify({ x: 'a'.repeat(2 * 1024 * 1024 + 10) }),
    });
    expect(besar.status).toBe(413);
    expect(await json(besar)).toMatchObject({ code: 'LOG_TERLALU_BESAR' });
    expect((await json(await panggil('GET', `/${GT}/sesi/${sid}`))).sesi.revisi).toBe(2); // tidak berubah
  });

  test('PUT chunked tanpa Content-Length: dihentikan di 2 MB tanpa membaca semuanya', async () => {
    let terkirim = 0;
    const potong = new Uint8Array(256 * 1024).fill(97);
    const badan = new ReadableStream<Uint8Array>({
      pull(c) {
        if (terkirim >= 64) return c.close();
        terkirim++;
        c.enqueue(potong);
      },
    });
    const r = await api.handle(
      new Request(`http://localhost/api/app/latih/gt/${GT}/sesi/${sid}`, {
        method: 'PUT',
        headers: { cookie, 'content-type': 'application/json' },
        body: badan,
        // @ts-expect-error opsi Bun/undici untuk badan stream
        duplex: 'half',
      }),
    );
    expect(r.status).toBe(413);
    expect(await json(r)).toMatchObject({ code: 'LOG_TERLALU_BESAR' });
    expect(terkirim).toBeLessThan(64);
  });

  test('CSV: unduhan dengan kolom PANDUAN B', async () => {
    const r = await panggil('GET', `/${GT}/sesi/${sid}/csv`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/csv');
    expect(r.headers.get('content-disposition')).toContain(`ground_truth_${GT}_${sid}.csv`);
    const baris = (await r.text()).trim().split('\n');
    expect(baris[0]).toBe('klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan');
    expect(baris).toHaveLength(1 + 3 * 7);
    expect(baris[1]).toContain(`${GT},0,motor,1,0,0,3,`);
  });

  test('selesai melepas kunci; PUT sesudah selesai tidak memasang kunci; log bertahan walau video terhapus', async () => {
    const r = await panggil('POST', `/${GT}/sesi/${sid}/selesai`, { body: {} });
    expect(r.status).toBe(200);
    expect((await json(r)).sesi).toMatchObject({ sid, selesai: true, jumlahKejadian: 2 });
    expect(klipTerkunci(GT)).toBe(false);
    const rev = (await json(await panggil('GET', `/${GT}/sesi/${sid}`))).sesi.revisi;
    expect((await panggil('PUT', `/${GT}/sesi/${sid}`, { body: logKirim(rev) })).status).toBe(200);
    expect(klipTerkunci(GT)).toBe(false);

    const idx = klipDaftar.findIndex((k) => k.nama === GT);
    const [dihapus] = klipDaftar.splice(idx, 1);
    try {
      rmSync(join(dir, 'rekaman', `${GT}.mp4`));
      expect((await panggil('GET', `/${GT}/sesi`)).status).toBe(200);
      expect((await panggil('GET', `/${GT}/sesi/${sid}/csv`)).status).toBe(200);
      expect((await panggil('GET', `/${GT}/video`)).status).toBe(404);
    } finally {
      writeFileSync(
        join(dir, 'rekaman', `${GT}.mp4`),
        new Uint8Array(UKURAN).map((_, i) => i % 251),
      );
      klipDaftar.splice(idx, 0, dihapus as InfoKlip);
    }
  });

  test('hapus sesi', async () => {
    const baru = (await json(await panggil('POST', `/${GT}/sesi`, { body: { jenis: 'ulang' } })))
      .sesi.sid as string;
    expect(klipTerkunci(GT)).toBe(true);
    const r = await panggil('DELETE', `/${GT}/sesi/${baru}`);
    expect(r.status).toBe(200);
    expect(await json(r)).toEqual({ dihapus: baru });
    expect(klipTerkunci(GT)).toBe(false);
    expect((await panggil('GET', `/${GT}/sesi/${baru}`)).status).toBe(404);
    expect((await panggil('DELETE', `/${GT}/sesi/${baru}`)).status).toBe(404);
  });

  test('banding: sesi kosong 422; hasil 404 sebelum dijalankan', async () => {
    const kosong = (await json(await panggil('POST', `/${GT}/sesi`, { body: { jenis: 'ulang' } })))
      .sesi.sid as string;
    const r = await panggil('POST', `/${GT}/sesi/${kosong}/banding`, { body: {} });
    expect(r.status).toBe(422);
    expect(await json(r)).toMatchObject({ code: 'SESI_KOSONG' });
    expect(gerbangBerat()).toBeNull(); // gerbang dilepas bila ditolak
    expect(klipTerkunci(GT)).toBe(true); // hanya sewa sesi
    await panggil('DELETE', `/${GT}/sesi/${kosong}`);
    const tanpa = await panggil('GET', `/${GT}/sesi/${sid}/banding`);
    expect(tanpa.status).toBe(404);
    expect(await json(tanpa)).toMatchObject({ code: 'BANDING_TIDAK_ADA' });
  });

  test('banding: ditolak SERVER_SIBUK saat live/gerbang lain; sukses 202 -> selesai dan hasil di disk', async () => {
    live = true;
    let r = await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} });
    expect(r.status).toBe(409);
    expect(await json(r)).toMatchObject({ code: 'SERVER_SIBUK' });
    expect(gerbangBerat()).toBeNull();
    live = false;

    for (const jenis of ['simulasi', 'banding', 'validasi'] as const) {
      expect(ambilGerbangBerat(jenis)).toBe(true);
      r = await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} });
      expect([jenis, r.status]).toEqual([jenis, 409]);
      expect(await json(r)).toMatchObject({ code: 'SERVER_SIBUK' });
      expect(gerbangBerat()?.jenis).toBe(jenis); // gerbang milik tugas lain tidak dilepas
      lepasGerbangBerat();
    }

    modeUkur = 'tahan';
    r = await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} });
    expect(r.status).toBe(202);
    expect((await json(r)).tugas).toMatchObject({
      jenis: 'hitung',
      klip: GT,
      sid,
      keadaan: 'berjalan',
    });
    expect(gerbangBerat()?.jenis).toBe('hitung');
    expect(klipTerkunci(GT)).toBe(true);
    const jalan = await json(await panggil('GET', `/${GT}/sesi/${sid}/banding`));
    expect(jalan).toMatchObject({ keadaan: 'berjalan' });
    expect((await json(await panggil('GET', '/tugas'))).tugas).toMatchObject({
      keadaan: 'berjalan',
      sid,
    });
    // tugas kedua ditolak
    expect((await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} })).status).toBe(409);
    // live baru ditolak lewat gerbang (dicek pengelola live; di sini cukup gerbang terpegang)
    lepasTahan();
    const sel = await tunggu(
      async () => json(await panggil('GET', `/${GT}/sesi/${sid}/banding`)),
      (v) => v.keadaan !== 'berjalan',
    );
    expect(sel.keadaan).toBe('selesai');
    expect(sel.tabel).toHaveLength(3 * 7 * 3);
    expect(
      sel.tabel.find(
        (x: { menit: number; jenis: string; tipe: string }) =>
          x.menit === 0 && x.jenis === 'motor' && x.tipe === 'masuk',
      ),
    ).toMatchObject({ gt: 1, mesin: 1 });
    expect(sel.kejadian.some((k: { kategori: string }) => k.kategori === 'cocok')).toBe(true);
    expect(sel.medianSelisih).toBe(0.3);
    expect(sel.stride).toBe(3);
    expect(gerbangBerat()).toBeNull();
    expect((await json(await panggil('GET', '/tugas'))).tugas).toMatchObject({
      keadaan: 'selesai',
      progres: 1,
    });
    // sesi dihapus -> hasil banding ikut hilang
  });

  test('banding gagal: status gagal tanpa jalur, gerbang dilepas; batal -> dibatalkan', async () => {
    modeUkur = 'galat';
    let r = await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} });
    expect(r.status).toBe(202);
    let h = await tunggu(
      async () => json(await panggil('GET', `/${GT}/sesi/${sid}/banding`)),
      (v) => v.keadaan !== 'berjalan',
    );
    expect(h.keadaan).toBe('gagal');
    expect(JSON.stringify(h)).not.toContain('/jalur/');
    expect(gerbangBerat()).toBeNull();

    modeUkur = 'tahan';
    r = await panggil('POST', `/${GT}/sesi/${sid}/banding`, { body: {} });
    expect(r.status).toBe(202);
    expect((await json(await panggil('POST', '/tugas/batal', { body: {} }))).dibatalkan).toBe(true);
    lepasTahan();
    h = await tunggu(
      async () => json(await panggil('GET', `/${GT}/sesi/${sid}/banding`)),
      (v) => v.keadaan !== 'berjalan',
    );
    expect(h.keadaan).toBe('dibatalkan');
    expect(gerbangBerat()).toBeNull();
    expect((await json(await panggil('POST', '/tugas/batal', { body: {} }))).dibatalkan).toBe(
      false,
    );
    // hapus sesi menghapus berkas banding
    expect((await panggil('DELETE', `/${GT}/sesi/${sid}`)).status).toBe(200);
    expect((await panggil('GET', `/${GT}/sesi/${sid}/banding`)).status).toBe(404);
  });
});
