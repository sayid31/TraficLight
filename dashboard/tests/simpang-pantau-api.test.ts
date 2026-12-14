/**
 * GET /api/app/simpang/:id/pantau (S5): izin, no-store, 404, data nyata dari tabel sampel (sintetis), status live
 * dari koleksi palsu TANPA memperpanjang sewa, data basi saat live mati, dan tanpa alamat CCTV.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { gantiKoleksiApi } from '../server/api/live-simpang';
import { gantiKoordinatorBayanganApi } from '../server/api/simpang';
import { PARAM_BAYANGAN_BAWAAN } from '../server/bayangan/konfig';
import { KoordinatorBayangan } from '../server/bayangan/koordinator';
import { db } from '../server/db';
import { sampelDetik, sampelMenit, simpang, simpangKaki } from '../server/db/schema';
import type { KoleksiLive, StatusKoleksi } from '../server/deteksi/koleksi-live';
import { repoSimpang } from '../server/simpang/bawaan';
import { bersihkanCachePantau } from '../server/simpang/muat-pantau';
import { panggilJson, pasangDaftar, siapkanPengguna } from './helpers/cctv-simpang';

const PENANDA = 'pantau-rahasia-77';
const siap = siapkanPengguna();
let lepas = () => {};
let diperpanjang = 0;
let statusPalsu: StatusKoleksi | null = null;
const KAM = ['pantau-a', 'pantau-b'];

function status(aktif: boolean, hidupA: boolean): StatusKoleksi {
  return {
    aktif,
    simpangId: aktif ? 'sp-pantau' : null,
    nama: null,
    mulai: null,
    sewaSampai: aktif ? '2026-12-10T00:00:00.000Z' : null,
    kameraMaks: 4,
    fpsTotal: 20,
    fpsPerKamera: 5,
    peringatanAnggaran: false,
    kamera: aktif
      ? [
          {
            kameraId: 'pantau-a',
            arah: 'T',
            keadaan: hidupA ? 'berjalan' : 'galat',
            berhenti: !hidupA,
            gagal: !hidupA,
            fps: 4,
            peringatanFps: false,
            percobaanSambung: 0,
            penonton: 0,
            ...(hidupA ? {} : { galat: { kode: 'SUMBER_PUTUS', pesan: 'x' } }),
          },
        ]
      : [],
    dilewati: [],
  };
}
const palsu = {
  get aktif() {
    return statusPalsu?.aktif ? { simpangId: 'sp-pantau', nama: 'x', kameraIds: [] } : null;
  },
  perpanjang() {
    diperpanjang++;
    return true;
  },
  status: (superAdmin = false) => {
    if (!statusPalsu) throw new Error('tak ada');
    return superAdmin ? { ...statusPalsu, provider: 'dml' } : statusPalsu;
  },
};

function isiSampel(kameraId: string, akhir: number, n: number, p: number | null, perJenis = false) {
  db.insert(sampelDetik)
    .values(
      Array.from({ length: n }, (_, i) => ({
        kameraId,
        waktu: akhir - (n - 1 - i) * 1000,
        sumber: 'cctv',
        antreanPersen: null,
        totalDiZona: 4,
        perKelas: { mobil: 1, motor: 3 },
        masuk: i % 5 === 0 ? 1 : 0,
        keluar: i % 10 === 0 ? 1 : 0,
        menunggu: 0,
        fps: 4,
        adaPenanda: true,
        antreanIo: null,
        antreanKotak: p,
        ...(perJenis
          ? {
              masukJenis: (i % 5 === 0 ? { motor: 1 } : {}) as Record<string, number>,
              keluarJenis: (i % 10 === 0 ? { motor: 1 } : {}) as Record<string, number>,
              masukSisi: 0,
            }
          : {}),
      })),
    )
    .run();
}

beforeAll(() => {
  lepas = pasangDaftar(KAM, PENANDA);
  gantiKoleksiApi(() => palsu as unknown as KoleksiLive);
  repoSimpang().buat(
    {
      id: 'sp-pantau',
      nama: 'Simpang Pantau',
      daerah: 'Kota',
      kaki: [
        { kameraId: 'pantau-a', arah: 'T', urutan: 0 },
        { kameraId: 'pantau-b', arah: 'S', urutan: 1 },
      ],
    } as never,
    'tes',
  );
});
afterEach(() => {
  bersihkanCachePantau();
  diperpanjang = 0;
  for (const k of KAM) {
    db.delete(sampelDetik).where(eq(sampelDetik.kameraId, k)).run();
    db.delete(sampelMenit).where(eq(sampelMenit.kameraId, k)).run();
  }
});
afterAll(async () => {
  gantiKoleksiApi(null);
  gantiKoordinatorBayanganApi(null);
  db.delete(simpangKaki).run();
  db.delete(simpang).run();
  lepas();
  await siap.bersihkan();
});

describe('GET /simpang/:id/pantau', () => {
  test('anonim 401; simpang tak ada 404; semua peran 200 dengan no-store', async () => {
    statusPalsu = status(true, true);
    expect((await panggilJson('GET', '/simpang/sp-pantau/pantau')).status).toBe(401);
    const u = await siap.pengguna('user');
    expect((await panggilJson('GET', '/simpang/tidak-ada/pantau', u.cookie)).status).toBe(404);
    for (const peran of ['user', 'admin', 'super'] as const) {
      const p = await siap.pengguna(peran);
      const r = await panggilJson('GET', '/simpang/sp-pantau/pantau', p.cookie);
      expect(r.status).toBe(200);
      expect(r.json.simpangId).toBe('sp-pantau');
      expect(r.json.provider).toBeUndefined();
      bersihkanCachePantau();
    }
  });

  test('data nyata: arus, komposisi, indeks; tidak memperpanjang sewa; tanpa alamat', async () => {
    statusPalsu = status(true, true);
    const u = await siap.pengguna('user');
    const sekarang = Date.now();
    isiSampel('pantau-a', sekarang - 500, 150, 62);
    db.insert(sampelMenit)
      .values(
        Array.from({ length: 6 }, (_, i) => ({
          kameraId: 'pantau-a',
          waktu: Math.floor(sekarang / 60_000) * 60_000 - (5 - i) * 60_000,
          sumber: 'cctv',
          antreanRata: null,
          antreanMaks: null,
          totalRata: 4,
          masuk: 10,
          keluar: 8,
          menungguRata: 0,
          jumlahSampel: 60,
          antreanKotakRata: 62,
        })),
      )
      .run();
    const r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r.status).toBe(200);
    expect(diperpanjang).toBe(0);
    expect(r.json.live.aktif).toBe(true);
    const a = r.json.kaki.find((k: { kameraId: string }) => k.kameraId === 'pantau-a');
    const b = r.json.kaki.find((k: { kameraId: string }) => k.kameraId === 'pantau-b');
    expect(a.basi).toBe(false);
    expect(a.arus.kendaraanPerJam).toBeGreaterThan(0);
    expect(a.arus.totalJamIni).toBeGreaterThan(0);
    expect(a.komposisi.data.bagian.motor).toBe(0.75);
    expect(a.komposisi.masukPerJenis).toBeNull();
    expect(a.indeks.nilai).toBe(62);
    expect(a.indeks.tingkat).toBe('macet');
    expect(a.indeks.lamaMacetMenit).toBeGreaterThanOrEqual(3);
    expect(b.waktuData).toBeNull();
    expect(b.indeks.tingkat).toBeNull();
    expect(r.json.ambang.eksperimental).toBe(true);
    expect(r.json.indeks.tingkat).toBe('macet');
    expect(r.teks).not.toContain(PENANDA);
    expect(r.teks).not.toMatch(/https?:\/\//);
    expect(r.teks).not.toContain('SUMBER_PUTUS');
  });

  test('data per jenis (A1) dibaca dari DB: masukPerJenis terisi, PCU per jenis', async () => {
    statusPalsu = status(true, true);
    const u = await siap.pengguna('user');
    isiSampel('pantau-a', Date.now() - 500, 150, 10, true);
    const r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    const a = r.json.kaki.find((k: { kameraId: string }) => k.kameraId === 'pantau-a');
    expect(a.komposisi.masukPerJenis.jumlah).toEqual({ motor: 30 });
    expect(a.komposisi.masukPerJenis.masukSisi).toBe(0);
    expect(a.komposisi.alasanMasukPerJenis).toBeNull();
    expect(a.arus.sumberPcu).toBe('per-jenis');
    expect(a.arus.pcuPerJam).toBe(Math.round(a.arus.kendaraanPerJam * 0.25));
  });

  test('live mati: data basi dan arus null; kode galat kaki hanya kode', async () => {
    statusPalsu = status(true, false);
    const u = await siap.pengguna('user');
    isiSampel('pantau-a', Date.now() - 500, 150, 10);
    const r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    const a = r.json.kaki.find((k: { kameraId: string }) => k.kameraId === 'pantau-a');
    expect(a.basi).toBe(true);
    expect(a.live.galatKode).toBe('SUMBER_PUTUS');
    expect(a.arus.kendaraanPerJam).toBeNull();
    expect(r.json.basi).toBe(true);
  });

  test('cache 1 detik: waktuServer dan usiaDetik dihitung ulang saat disajikan dari cache', async () => {
    statusPalsu = status(true, true);
    const u = await siap.pengguna('user');
    isiSampel('pantau-a', Date.now() - 500, 100, 10);
    const r1 = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    await new Promise((r) => setTimeout(r, 30));
    const r2 = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r2.json.waktuServer).toBeGreaterThan(r1.json.waktuServer);
    expect(r2.json.kaki[0].waktuData).toBe(r1.json.kaki[0].waktuData);
  });

  test('simpang tidak sedang live: aktif false, data lama basi', async () => {
    statusPalsu = status(false, true);
    const u = await siap.pengguna('user');
    isiSampel('pantau-a', Date.now() - 500, 150, 10);
    const r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r.json.live.aktif).toBe(false);
    expect(r.json.kaki[0].basi).toBe(true);
  });

  test('bayangan (S7): mati tanpa live; aktif = kaki berarah simpang, label simulasi, tanpa alamat', async () => {
    statusPalsu = status(false, true);
    const u = await siap.pengguna('user');
    let r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r.json.bayangan).toMatchObject({
      aktif: false,
      label: 'SIMULASI, bukan lampu sebenarnya',
      kaki: [],
    });
    const k = new KoordinatorBayangan({
      aktif: () => ({ simpangId: 'sp-pantau' }),
      ambilKaki: (id) => repoSimpang().ambil(id)?.kaki ?? null,
      param: () => PARAM_BAYANGAN_BAWAAN,
      sekarang: () => Date.now(),
      jadwal: () => () => {},
    });
    k.catat('pantau-a', Date.now(), { masuk: 2, adaPenanda: true });
    k.tick();
    gantiKoordinatorBayanganApi(() => k);
    bersihkanCachePantau();
    r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r.status).toBe(200);
    expect(r.json.bayangan.aktif).toBe(true);
    expect(r.json.bayangan.kaki.map((x: { arah: string }) => x.arah)).toEqual(['T', 'S']);
    expect(r.json.bayangan.mode).toBe('timer');
    expect(r.json.bayangan.kaki[1]).toMatchObject({ kamera: 'belum', sumber: 'tanpa-data' });
    expect(r.teks).not.toContain(PENANDA);
    expect(r.teks).not.toMatch(/https?:\/\//);
    // galat koordinator: ringkasan tetap tersaji, bayangan mati
    gantiKoordinatorBayanganApi(() => ({
      potret: () => {
        throw new Error('rusak');
      },
    }));
    bersihkanCachePantau();
    r = await panggilJson('GET', '/simpang/sp-pantau/pantau', u.cookie);
    expect(r.status).toBe(200);
    expect(r.json.bayangan.aktif).toBe(false);
    expect(r.json.kaki.length).toBe(2);
    gantiKoordinatorBayanganApi(null);
  });
});
