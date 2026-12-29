/**
 * Simulasi lampu (bagian G2): API `/api/app/simulasi` dan layanan, dengan skrip palsu (`palsu-simulasi.ts`, dijalankan
 * dengan bun) sebagai pengganti `riset/sumo/simulasi_ui.py`. Proses nyata dijalankan, jadi uji batal membunuh proses sungguhan.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { api } from '../../server/api';
import {
  ambilGerbangBerat,
  gerbangBerat,
  lepasGerbangBerat,
} from '../../server/deteksi/tugas-berat';
import * as rolesMod from '../../server/roles';
import { LayananSimulasi } from '../../server/simulasi/layanan';
import { gantiLayananSimulasi } from '../../server/simulasi/nyata';
import { jalurHasil, sapuSisaSimulasi, simpanHasil } from '../../server/simulasi/simpan';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const PALSU = resolve(import.meta.dir, 'palsu-simulasi.ts');
const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

let dir = '';
let layanan: LayananSimulasi;
let live = false;
const env: Record<string, string | undefined> = {};
let batasMs: ((n: number) => number) | undefined;
let cookie = '';

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'simulasi-api-'));
  layanan = new LayananSimulasi({
    dir,
    python: () => process.execPath,
    skrip: PALSU,
    argsAwal: [],
    env,
    sumoHome: 'C:\\palsu\\sumo',
    liveAktif: () => live,
    pralabelSibuk: () => false,
    latihSibuk: () => false,
    batasMs: (n) => (batasMs ? batasMs(n) : n * 300_000 + 60_000),
    cachePeriksaMs: 0,
  });
  gantiLayananSimulasi(layanan);
  const p = await buatPengguna({ peran: 'user' });
  dibuat.push(p);
  superIds.add(p.id);
  cookie = p.cookie;
});

afterEach(async () => {
  await layanan.tutup();
  lepasGerbangBerat();
  live = false;
  batasMs = undefined;
  for (const k of Object.keys(env)) delete env[k];
});

afterAll(async () => {
  gantiLayananSimulasi(null);
  roleSpy.mockRestore();
  rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

// biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
type Isi = Record<string, any>;
async function panggil(method: string, jalur: string, body?: unknown, ck: string | null = cookie) {
  const r = await api.handle(
    new Request(`http://localhost/api/app/simulasi${jalur}`, {
      method,
      headers: {
        ...(ck ? { cookie: ck } : {}),
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  );
  const teks = await r.text();
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi, teks, header: r.headers };
}

const kaki = () => {
  const k = (m: number) => ({
    arus: { motor: m, mobil: 100, bus: 5, truk: 5 },
    belok: { kiri: 20, lurus: 60, kanan: 20 },
    sumber: 'manual',
  });
  return { U: k(300), T: k(200), S: k(200), B: k(200) };
};

async function tungguSelesai(maks = 15_000): Promise<Isi> {
  const t0 = Date.now();
  for (;;) {
    const { isi } = await panggil('GET', '/tugas');
    if (isi.tugas && isi.tugas.keadaan !== 'berjalan') return isi.tugas;
    if (Date.now() - t0 > maks) throw new Error('tugas tidak selesai');
    await Bun.sleep(50);
  }
}

describe('otorisasi', () => {
  test('anonim 401; user dan admin 403; no-store', async () => {
    const user = await buatPengguna({ peran: 'user' });
    const admin = await buatPengguna({ peran: 'admin' });
    dibuat.push(user, admin);
    const rute: Array<[string, string, unknown?]> = [
      ['GET', '/status'],
      ['GET', '/skenario'],
      ['POST', '/skenario', { nama: 'a', kaki: kaki() }],
      ['PUT', '/skenario/s000000000000', { nama: 'a', kaki: kaki() }],
      ['DELETE', '/skenario/s000000000000'],
      ['POST', '/rencana', { kaki: kaki() }],
      [
        'POST',
        '/jalankan',
        { kaki: kaki(), algoritma: ['waktu_tetap'], jumlahSeed: 1, ukurS: 1800 },
      ],
      ['GET', '/tugas'],
      ['POST', '/tugas/batal'],
      ['GET', '/hasil'],
      ['GET', '/hasil/h000000000000'],
      ['DELETE', '/hasil/h000000000000'],
    ];
    for (const [m, j, b] of rute) {
      expect((await panggil(m, j, b, null)).status).toBe(401);
      for (const p of [user, admin]) {
        const r = await panggil(m, j, b, p.cookie);
        expect(r.status).toBe(403);
        expect(r.isi.code).toBe('FORBIDDEN');
      }
    }
    const ok = await panggil('GET', '/skenario');
    expect(ok.status).toBe(200);
    expect(ok.header.get('cache-control')).toContain('no-store');
  });
});

describe('skenario', () => {
  test('CRUD + validasi', async () => {
    const buat = await panggil('POST', '/skenario', {
      nama: '  Pagi  ',
      catatan: 'uji',
      kaki: kaki(),
    });
    expect(buat.status).toBe(200);
    const s = buat.isi.skenario;
    expect(s.id).toMatch(/^s[0-9a-f]{12}$/);
    expect(s.nama).toBe('Pagi');
    expect(s.kaki.U.arus.motor).toBe(300);
    expect(typeof s.oleh).toBe('string');

    const daftar = await panggil('GET', '/skenario');
    expect(daftar.isi.skenario.some((x: Isi) => x.id === s.id)).toBe(true);

    const k2 = kaki();
    k2.U.arus.motor = 450;
    const ubah = await panggil('PUT', `/skenario/${s.id}`, { nama: 'Siang', kaki: k2 });
    expect(ubah.status).toBe(200);
    expect(ubah.isi.skenario.nama).toBe('Siang');
    expect(ubah.isi.skenario.dibuat).toBe(s.dibuat);
    expect(ubah.isi.skenario.kaki.U.arus.motor).toBe(450);

    expect(
      (await panggil('PUT', '/skenario/s000000000000', { nama: 'x', kaki: kaki() })).isi.code,
    ).toBe('SKENARIO_TIDAK_ADA');
    expect((await panggil('DELETE', '/skenario/..%2Fx')).status).toBe(404);
    expect((await panggil('DELETE', `/skenario/${s.id}`)).status).toBe(200);
    expect((await panggil('DELETE', `/skenario/${s.id}`)).status).toBe(404);
  });

  test('masukan tidak sah ditolak 400', async () => {
    expect((await panggil('POST', '/skenario', { nama: '', kaki: kaki() })).isi.code).toBe(
      'NAMA_TIDAK_VALID',
    );
    expect(
      (await panggil('POST', '/skenario', { nama: 'x'.repeat(81), kaki: kaki() })).isi.code,
    ).toBe('NAMA_TIDAK_VALID');
    const rusak = kaki();
    rusak.T.belok.kiri = 50;
    expect((await panggil('POST', '/skenario', { nama: 'a', kaki: rusak })).isi.code).toBe(
      'MASUKAN_TIDAK_SAH',
    );
    const negatif = kaki();
    negatif.S.arus.mobil = -1;
    expect((await panggil('POST', '/skenario', { nama: 'a', kaki: negatif })).status).toBe(400);
    const nol = kaki();
    for (const k of ['U', 'T', 'S', 'B'] as const)
      for (const j of ['motor', 'mobil', 'bus', 'truk'] as const) nol[k].arus[j] = 0;
    expect((await panggil('POST', '/skenario', { nama: 'a', kaki: nol })).status).toBe(400);
    nol.U.arus.motor = 10; // satu kaki > 0 sah, kaki lain boleh 0
    expect((await panggil('POST', '/skenario', { nama: 'nol', kaki: nol })).status).toBe(200);
    const { B: _b, ...tanpaB } = kaki();
    expect((await panggil('POST', '/skenario', { nama: 'a', kaki: tanpaB })).status).toBe(400);
    const sumber = kaki();
    (sumber.U as Isi).sumber = 'lain';
    expect((await panggil('POST', '/skenario', { nama: 'a', kaki: sumber })).status).toBe(400);
  });
});

describe('status dan rencana', () => {
  test('status siap dari periksa palsu; sumo tidak ada -> tidak siap', async () => {
    const s = await panggil('GET', '/status');
    expect(s.isi).toMatchObject({ siap: true, masalah: null, versiSumo: '1.28.0', tugas: null });
    env.PALSU_MODE = 'tanpa_sumo';
    const t = await panggil('GET', '/status');
    expect(t.isi.siap).toBe(false);
    expect(t.isi.masalah).toContain('SUMO');
  });

  test('rencana ok dan lewat jenuh (422)', async () => {
    const ok = await panggil('POST', '/rencana', { kaki: kaki() });
    expect(ok.status).toBe(200);
    expect(ok.isi).toMatchObject({ yTotal: 0.5, siklusS: 60, dipotong: false });
    expect(ok.isi.hijauS.U).toBe(20);
    env.PALSU_MODE = 'jenuh';
    const j = await panggil('POST', '/rencana', { kaki: kaki() });
    expect(j.status).toBe(422);
    expect(j.isi.code).toBe('LEWAT_JENUH');
    expect(j.isi.rincian).toEqual({ y: { U: 0.6, T: 0.6, S: 0, B: 0 }, yTotal: 1.2 });
    expect((await panggil('POST', '/rencana', { kaki: { U: 1 } })).status).toBe(400);
  });
});

describe('jalankan', () => {
  const badan = (o: Record<string, unknown> = {}) => ({
    nama: 'Uji',
    kaki: kaki(),
    algoritma: ['waktu_tetap', 'max_pressure'],
    jumlahSeed: 2,
    ukurS: 1800,
    ...o,
  });

  test('progres -> selesai -> hasil terbaca camelCase, kerja dibersihkan, tanpa jalur', async () => {
    const r = await panggil('POST', '/jalankan', badan());
    expect(r.status).toBe(202);
    expect(r.isi.tugas).toMatchObject({ keadaan: 'berjalan', totalRun: 4 });
    expect(gerbangBerat()?.jenis).toBe('simulasi');
    const hid = r.isi.tugas.hid as string;
    const akhir = await tungguSelesai();
    expect(akhir).toMatchObject({ keadaan: 'selesai', progres: 1, hid, totalRun: 4 });
    expect(gerbangBerat()).toBeNull();
    expect(existsSync(join(dir, 'kerja', hid))).toBe(false);

    const daftar = await panggil('GET', '/hasil');
    const item = daftar.isi.hasil.find((h: Isi) => h.hid === hid);
    expect(item).toMatchObject({
      nama: 'Uji',
      keadaan: 'selesai',
      algoritma: ['waktu_tetap', 'max_pressure'],
      jumlahSeed: 2,
      ukurS: 1800,
    });

    const d = await panggil('GET', `/hasil/${hid}`);
    expect(d.status).toBe(200);
    expect(d.isi.param).toEqual({
      algoritma: ['waktu_tetap', 'max_pressure'],
      jumlahSeed: 2,
      ukurS: 1800,
      pemanasanS: 600,
    });
    expect(d.isi.skenario.kaki.U.arus.motor).toBe(300);
    const a = d.isi.algoritma.waktu_tetap;
    expect(a.perKaki.U.tundaanRataS).toEqual({ rata: 30, bawah: 29, atas: 31 });
    expect(a.perKaki.T.tungguP95S).toEqual({ rata: 80, bawah: null, atas: null });
    expect(a.perKaki.S.berhentiRata.rata).toBe(1.5);
    expect(a.mutu).toEqual({ teleport: 0, tabrakan: 0, kekekalanSelisih: 0 });
    expect(a.hijauRataPerKakiS.U).toBe(20);
    expect(a.per_kaki).toBeUndefined();

    expect(r.teks.includes(dir)).toBe(false);
    expect(d.teks.includes(dir)).toBe(false);
    expect(d.teks.includes('\\kerja')).toBe(false);

    const hapus = await panggil('DELETE', `/hasil/${hid}`);
    expect(hapus.status).toBe(200);
    expect((await panggil('GET', `/hasil/${hid}`)).isi.code).toBe('HASIL_TIDAK_ADA');
  });

  test('dengan skenarioId: dibekukan; skenario tak ada 404', async () => {
    const s = (await panggil('POST', '/skenario', { nama: 'Beku', kaki: kaki() })).isi.skenario;
    const r = await panggil('POST', '/jalankan', {
      skenarioId: s.id,
      algoritma: ['hibrida'],
      jumlahSeed: 1,
      ukurS: 3600,
    });
    expect(r.status).toBe(202);
    await tungguSelesai();
    await panggil('DELETE', `/skenario/${s.id}`);
    const d = await panggil('GET', `/hasil/${r.isi.tugas.hid}`);
    expect(d.isi.nama).toBe('Beku');
    expect(d.isi.skenario.skenarioId).toBe(s.id);
    expect(d.isi.skenario.kaki.T.arus.motor).toBe(200);
    const x = await panggil('POST', '/jalankan', {
      skenarioId: 's000000000000',
      algoritma: ['hibrida'],
      jumlahSeed: 1,
      ukurS: 1800,
    });
    expect(x.isi.code).toBe('SKENARIO_TIDAK_ADA');
  });

  test('validasi parameter 400', async () => {
    for (const b of [
      badan({ jumlahSeed: 6 }),
      badan({ jumlahSeed: 0 }),
      badan({ ukurS: 900 }),
      badan({ algoritma: [] }),
      badan({ algoritma: ['a', 'a'] }),
      badan({ algoritma: ['Bad Name'] }),
      badan({ algoritma: ['a', 'b', 'c', 'd', 'e'] }),
    ]) {
      const r = await panggil('POST', '/jalankan', b);
      expect(r.status).toBe(400);
      expect(r.isi.code).toBe('MASUKAN_TIDAK_SAH');
    }
    expect(gerbangBerat()).toBeNull();
  });

  describe('deret ringkas', () => {
    const ambil = async (mode: string) => {
      env.PALSU_MODE = mode;
      const r = await panggil(
        'POST',
        '/jalankan',
        badan({ algoritma: ['waktu_tetap'], jumlahSeed: 1 }),
      );
      expect(r.status).toBe(202);
      expect((await tungguSelesai()).keadaan).toBe('selesai');
      return (await panggil('GET', `/hasil/${r.isi.tugas.hid}`)).isi.algoritma.waktu_tetap;
    };

    test('dipetakan camelCase, null dipertahankan', async () => {
      const a = await ambil('ok');
      expect(a.deret.langkahS).toBe(5);
      expect(a.deret.t0).toBe(600);
      expect(a.deret.fase[1]).toEqual({ t: 620, fase: 0, tahap: 'kuning' });
      expect(a.deret.fase[2].tahap).toBe('semua_merah');
      expect(a.deret.antreanM.U).toEqual([0, 3.5, null, 7]);
      expect(a.deret.antreanM.B).toEqual([5, 4, 3, 2]);
      expect(a.deret.antrean_m).toBeUndefined();
      expect(a.deret.terpotong).toBeUndefined();
    });

    test('dipotong maks 2000 titik', async () => {
      const a = await ambil('deret_panjang');
      expect(a.deret.terpotong).toBe(true);
      expect(a.deret.fase).toHaveLength(2000);
      for (const k of ['U', 'T', 'S', 'B']) expect(a.deret.antreanM[k]).toHaveLength(2000);
    });

    test('fase di luar 0-3, tahap tak dikenal, atau bentuk rusak: deret dibuang, hasil tetap', async () => {
      for (const m of [
        'deret_fase_salah',
        'deret_tahap_salah',
        'deret_rusak',
        'deret_t_mundur',
        'deret_panjang_beda',
      ]) {
        const a = await ambil(m);
        expect(a.deret).toBeUndefined();
        expect(a.perKaki.U.tundaanRataS.rata).toBe(30);
      }
    });

    test('hasil lama tanpa deret tetap valid', async () => {
      const a = await ambil('tanpa_deret');
      expect(a.deret).toBeUndefined();
      expect(a.hijauRataPerKakiS.U).toBe(20);
    });
  });

  test('galat dari Python -> gagal dengan kode, jalur dibuang dari pesan', async () => {
    env.PALSU_MODE = 'galat';
    const r = await panggil('POST', '/jalankan', badan());
    expect(r.status).toBe(202);
    const akhir = await tungguSelesai();
    expect(akhir).toMatchObject({ keadaan: 'gagal', kode: 'SUMO_GALAT' });
    expect(akhir.pesan).not.toContain('Rahasia');
    expect(akhir.pesan).not.toContain('rahasia');
    expect(akhir.pesan).toContain('<jalur>');
    const d = await panggil('GET', `/hasil/${r.isi.tugas.hid}`);
    expect(d.isi).toMatchObject({ keadaan: 'gagal', kode: 'SUMO_GALAT' });
    expect(gerbangBerat()).toBeNull();
  });

  test('proses mati tanpa keterangan -> PYTHON_GALAT', async () => {
    env.PALSU_MODE = 'mati';
    await panggil('POST', '/jalankan', badan());
    expect(await tungguSelesai()).toMatchObject({ keadaan: 'gagal', kode: 'PYTHON_GALAT' });
  });

  test('SUMO tidak ada -> 503 dan gerbang dilepas', async () => {
    env.PALSU_MODE = 'tanpa_sumo';
    const r = await panggil('POST', '/jalankan', badan());
    expect(r.status).toBe(503);
    expect(r.isi.code).toBe('SUMO_TIDAK_ADA');
    expect(gerbangBerat()).toBeNull();
  });

  test('Python tidak ada -> 503 PYTHON_TIDAK_ADA', async () => {
    const l = new LayananSimulasi({
      dir,
      python: () => join(dir, 'tidak-ada.exe'),
      skrip: PALSU,
      liveAktif: () => false,
      pralabelSibuk: () => false,
      latihSibuk: () => false,
    });
    gantiLayananSimulasi(l);
    try {
      const r = await panggil('POST', '/jalankan', badan());
      expect(r.status).toBe(503);
      expect(r.isi.code).toBe('PYTHON_TIDAK_ADA');
      expect(r.teks.includes('tidak-ada')).toBe(false);
    } finally {
      gantiLayananSimulasi(layanan);
    }
  });

  test('batal membunuh proses (pid mati) dan keadaan batal', async () => {
    env.PALSU_MODE = 'lama';
    env.PALSU_PID_FILE = join(dir, 'pid.txt');
    const r = await panggil('POST', '/jalankan', badan());
    expect(r.status).toBe(202);
    for (let i = 0; i < 100 && !existsSync(env.PALSU_PID_FILE); i++) await Bun.sleep(50);
    // jalankan menulis pid terakhir (periksa tidak dipanggil karena cache 0 -> sudah lewat); tunggu progres pertama
    for (let i = 0; i < 100; i++) {
      const t = (await panggil('GET', '/tugas')).isi.tugas;
      if (t?.run >= 1) break;
      await Bun.sleep(50);
    }
    const pid = Number(readFileSync(env.PALSU_PID_FILE, 'utf8'));
    expect(pid).toBeGreaterThan(0);
    const b = await panggil('POST', '/tugas/batal');
    expect(b.isi.dibatalkan).toBe(true);
    const akhir = await tungguSelesai();
    expect(akhir.keadaan).toBe('batal');
    await Bun.sleep(300);
    let hidup = true;
    try {
      process.kill(pid, 0);
    } catch {
      hidup = false;
    }
    expect(hidup).toBe(false);
    expect(gerbangBerat()).toBeNull();
    expect((await panggil('GET', `/hasil/${r.isi.tugas.hid}`)).isi.keadaan).toBe('batal');
    expect((await panggil('POST', '/tugas/batal')).isi.dibatalkan).toBe(false);
  });

  test('LEWAT_JENUH saat jalankan: gagal dengan rincian {y, yTotal}', async () => {
    env.PALSU_MODE = 'jenuh';
    const r = await panggil('POST', '/jalankan', badan());
    const akhir = await tungguSelesai();
    expect(akhir).toMatchObject({ keadaan: 'gagal', kode: 'LEWAT_JENUH' });
    expect(akhir.rincian).toEqual({ y: { U: 0.6, T: 0.6, S: 0, B: 0 }, yTotal: 1.2 });
    const d = await panggil('GET', `/hasil/${r.isi.tugas.hid}`);
    expect(d.isi.rincian.yTotal).toBe(1.2);
  });

  test('folder kerja dibersihkan setelah batal (termasuk sisa berkas)', async () => {
    env.PALSU_MODE = 'lama';
    const r = await panggil('POST', '/jalankan', badan());
    const kerja = join(dir, 'kerja', r.isi.tugas.hid);
    const sisa = join(kerja, 'sisa.tmp');
    for (let i = 0; i < 100 && !existsSync(sisa); i++) await Bun.sleep(50);
    expect(existsSync(sisa)).toBe(true);
    await panggil('POST', '/tugas/batal');
    expect((await tungguSelesai()).keadaan).toBe('batal');
    expect(existsSync(kerja)).toBe(false);
  });

  test('simpan hasil gagal: tugas gagal SIMPAN_GAGAL, gerbang lepas, hasil yatim bisa dihapus', async () => {
    env.PALSU_MODE = 'lama';
    const r = await panggil('POST', '/jalankan', badan());
    const hid = r.isi.tugas.hid as string;
    const berkas = jalurHasil(dir, hid);
    const salinan = JSON.parse(readFileSync(berkas, 'utf8'));
    rmSync(berkas, { force: true });
    mkdirSync(join(berkas, 'blok'), { recursive: true }); // rename ke direktori berisi gagal
    await panggil('POST', '/tugas/batal');
    const akhir = await tungguSelesai();
    expect(akhir).toMatchObject({ keadaan: 'gagal', kode: 'SIMPAN_GAGAL' });
    expect(gerbangBerat()).toBeNull();
    rmSync(berkas, { recursive: true, force: true });
    simpanHasil(dir, salinan); // berkas yatim berstatus "berjalan"
    const d = await panggil('GET', `/hasil/${hid}`);
    expect(d.isi).toMatchObject({ keadaan: 'gagal', kode: 'SERVER_BERHENTI' });
    expect((await panggil('DELETE', `/hasil/${hid}`)).status).toBe(200);
  });

  test('batas waktu -> gagal BATAS_WAKTU', async () => {
    env.PALSU_MODE = 'lama';
    batasMs = () => 400;
    await panggil('POST', '/jalankan', badan());
    expect(await tungguSelesai()).toMatchObject({ keadaan: 'gagal', kode: 'BATAS_WAKTU' });
  });

  test('tugas kedua ditolak TUGAS_BERJALAN; hapus hasil berjalan 409', async () => {
    env.PALSU_MODE = 'lama';
    const r = await panggil('POST', '/jalankan', badan());
    const dua = await panggil('POST', '/jalankan', badan());
    expect(dua.status).toBe(409);
    expect(dua.isi.code).toBe('TUGAS_BERJALAN');
    expect((await panggil('DELETE', `/hasil/${r.isi.tugas.hid}`)).status).toBe(409);
    await panggil('POST', '/tugas/batal');
    await tungguSelesai();
  });
});

describe('gerbang', () => {
  const badan = { kaki: kaki(), algoritma: ['waktu_tetap'], jumlahSeed: 1, ukurS: 1800 };

  test('live aktif -> 409 LIVE_AKTIF (gerbang dilepas)', async () => {
    live = true;
    const r = await panggil('POST', '/jalankan', badan);
    expect(r.status).toBe(409);
    expect(r.isi.code).toBe('LIVE_AKTIF');
    expect(gerbangBerat()).toBeNull();
  });

  test('banding/validasi memegang gerbang -> 409 SERVER_SIBUK', async () => {
    expect(ambilGerbangBerat('banding')).toBe(true);
    const r = await panggil('POST', '/jalankan', badan);
    expect(r.status).toBe(409);
    expect(r.isi.code).toBe('SERVER_SIBUK');
    expect(gerbangBerat()?.jenis).toBe('banding');
  });

  test('selama simulasi gerbang dipegang (live baru ditolak SERVER_SIBUK oleh pengelola)', async () => {
    env.PALSU_MODE = 'lama';
    await panggil('POST', '/jalankan', badan);
    expect(gerbangBerat()?.jenis).toBe('simulasi');
    expect(ambilGerbangBerat('validasi')).toBe(false);
    await panggil('POST', '/tugas/batal');
    await tungguSelesai();
    expect(gerbangBerat()).toBeNull();
  });
});

describe('sapu yatim', () => {
  test('kerja/ dikosongkan dan hasil berjalan ditandai gagal', () => {
    const d = mkdtempSync(join(tmpdir(), 'simulasi-sapu-'));
    try {
      mkdirSync(join(d, 'kerja', 'h000000000001'), { recursive: true });
      writeFileSync(join(d, 'kerja', 'h000000000001', 'masukan.json'), '{}');
      simpanHasil(d, {
        hid: 'h000000000001',
        nama: 'yatim',
        dibuat: new Date().toISOString(),
        keadaan: 'berjalan',
        skenario: { nama: 'y', catatan: '', kaki: kaki() as never, skenarioId: null },
        param: { algoritma: ['a'], jumlahSeed: 1, ukurS: 1800, pemanasanS: 600 },
        algoritma: null,
      });
      expect(sapuSisaSimulasi(d)).toBe(2);
      expect(existsSync(join(d, 'kerja', 'h000000000001'))).toBe(false);
      const h = JSON.parse(readFileSync(join(d, 'hasil', 'h000000000001.json'), 'utf8'));
      expect(h).toMatchObject({ keadaan: 'gagal', kode: 'SERVER_BERHENTI' });
      expect(sapuSisaSimulasi(d)).toBe(0);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});
