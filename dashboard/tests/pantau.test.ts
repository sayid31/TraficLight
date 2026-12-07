/**
 * Layar pantau: GET /api/app/pantau per peran (tanpa URL), angka terakhir + usia data / tidak terkini, jendela
 * masuk/keluar 5 menit, cadangan per menit, dan urutan bergilir (hanya kamera berdata).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import { idBerikutnya, kameraBergilir, kameraTampil, teksUsia } from '../app/lib/pantau';
import { api } from '../server/api';
import { bacaRingkasanPantau } from '../server/api/pantau';
import { buatLayananCctv, gantiLayananCctv } from '../server/cctv/layanan';
import { db } from '../server/db';
import { sampelDetik, sampelMenit } from '../server/db/schema';
import * as rolesMod from '../server/roles';
import type { BarisSampel } from '../server/sampel/penulis';
import { simpanBatch } from '../server/sampel/penyimpanan';
import { type KameraPantau, susunRingkasan } from '../server/sampel/ringkasan';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const tag = crypto.randomUUID().slice(0, 6);
const ID_SEGAR = `pantau-segar-${tag}`;
const ID_LAMA = `pantau-lama-${tag}`;
const ID_KOSONG = `pantau-kosong-${tag}`;
const ID_MENIT = `pantau-menit-${tag}`;
const SEMUA = [ID_SEGAR, ID_LAMA, ID_KOSONG, ID_MENIT];
const KUNCI_ENV = ['CCTV_CSV', 'CCTV_PILIHAN'];
const envAsli: Record<string, string | undefined> = {};
let dir = '';

const baris = (kameraId: string, waktu: number, o: Partial<BarisSampel> = {}): BarisSampel => ({
  kameraId,
  waktu,
  sumber: 'cctv',
  antreanPersen: 30,
  totalDiZona: 5,
  perKelas: { mobil: 5 },
  masuk: 1,
  keluar: 0,
  menunggu: 2,
  fps: 5,
  adaPenanda: true,
  ...o,
});

beforeAll(() => {
  for (const k of KUNCI_ENV) envAsli[k] = process.env[k];
  dir = mkdtempSync(join(tmpdir(), 'pantau-'));
  const ids = [ID_SEGAR, ID_LAMA, ID_KOSONG];
  writeFileSync(
    join(dir, 'urlcctv.csv'),
    `kelompok,lokasi,no,id,nama,format,keterangan,url\n${ids
      .map(
        (id, i) =>
          `ATCS,Kota Uji,${i + 1},${id},Kamera ${i},HLS,,https://rahasia.contoh/${id}.m3u8`,
      )
      .join('\n')}\n`,
  );
  writeFileSync(
    join(dir, 'cctv-pilihan.json'),
    JSON.stringify({
      kamera: ids.map((id, i) => ({ id, lokasi: 'Kota Uji', nama: `Kamera ${i}` })),
    }),
  );
  process.env.CCTV_CSV = join(dir, 'urlcctv.csv');
  process.env.CCTV_PILIHAN = join(dir, 'cctv-pilihan.json');
  // Pemeriksaan status palsu: tanpa jaringan.
  gantiLayananCctv(
    buatLayananCctv({
      status: {
        periksa: async () => ({ hidup: true, alasan: null, kodeHttp: 200, fakta: null }),
      },
    }),
  );
  const t = Date.now();
  simpanBatch([
    // Sampel lama di luar jendela 5 menit dari sampel terakhir: tidak ikut dijumlah.
    baris(ID_SEGAR, t - 7 * 60_000, { masuk: 50, keluar: 50 }),
    baris(ID_SEGAR, t - 4 * 60_000, { masuk: 2, keluar: 1 }),
    baris(ID_SEGAR, t - 5_000, { masuk: 1, keluar: 3, antreanPersen: null, totalDiZona: 7 }),
    baris(ID_LAMA, t - 10 * 60_000, { antreanPersen: 55 }),
  ]);
  // Hanya agregat per menit (per detik sudah dibersihkan).
  db.insert(sampelMenit)
    .values({
      kameraId: ID_MENIT,
      waktu: Math.floor((t - 3 * 3600_000) / 60_000) * 60_000,
      sumber: 'rekaman',
      antreanRata: 12.5,
      antreanMaks: 20,
      totalRata: 3.5,
      masuk: 4,
      keluar: 2,
      menungguRata: 1.5,
      jumlahSampel: 60,
    })
    .run();
});

afterAll(() => {
  db.delete(sampelDetik).where(inArray(sampelDetik.kameraId, SEMUA)).run();
  db.delete(sampelMenit).where(inArray(sampelMenit.kameraId, SEMUA)).run();
  for (const k of KUNCI_ENV) {
    if (envAsli[k] === undefined) delete process.env[k];
    else process.env[k] = envAsli[k];
  }
  gantiLayananCctv(null);
  rmSync(dir, { recursive: true, force: true });
});

describe('susunRingkasan', () => {
  test('angka terakhir, usia, tidak terkini, jendela 5 menit, cadangan per menit', () => {
    const t = Date.now();
    const r = susunRingkasan(
      SEMUA.map((id) => ({
        id,
        nama: id,
        lokasi: 'x',
        jenis: 'cctv' as const,
        status: 'hidup' as const,
      })),
      { sesiAktif: ID_SEGAR, adaPenanda: (id) => id === ID_LAMA, sekarang: t },
    );
    const [segar, lama, kosong, menit] = r as [
      KameraPantau,
      KameraPantau,
      KameraPantau,
      KameraPantau,
    ];
    expect(segar.terkini).toBe(true);
    expect(segar.sesiAktif).toBe(true);
    expect(segar.usiaDetik).toBeGreaterThanOrEqual(4);
    expect(segar.usiaDetik).toBeLessThan(60);
    expect(segar.terakhir).toMatchObject({
      resolusi: 'detik',
      antreanPersen: null,
      totalDiZona: 7,
      masuk5Menit: 3,
      keluar5Menit: 4,
    });
    expect(lama.terkini).toBe(false);
    expect(lama.adaPenanda).toBe(true);
    expect(lama.sesiAktif).toBe(false);
    expect(lama.usiaDetik).toBeGreaterThanOrEqual(600);
    expect(lama.terakhir?.antreanPersen).toBe(55);
    expect(kosong.terakhir).toBeNull();
    expect(kosong.usiaDetik).toBeNull();
    expect(kosong.terkini).toBe(false);
    expect(menit.terakhir).toMatchObject({
      resolusi: 'menit',
      sumber: 'rekaman',
      antreanPersen: 12.5,
      masuk5Menit: 4,
      keluar5Menit: 2,
    });
    expect(menit.terkini).toBe(false);
  });

  test('daftar CCTV + klip-uji selalu ada', () => {
    const r = bacaRingkasanPantau();
    expect(r.ambangTerkiniDetik).toBe(120);
    expect(r.daftarGagal).toBe(false);
    expect(r.kamera.map((k) => k.id)).toEqual([ID_SEGAR, ID_LAMA, ID_KOSONG, 'klip-uji']);
    const klip = r.kamera.at(-1) as KameraPantau;
    expect(klip.jenis).toBe('rekaman');
    expect(klip.status).toBeNull();
  });
});

describe('urutan bergilir', () => {
  const k = (id: string, ada: boolean) =>
    ({ id, terakhir: ada ? { waktu: 1 } : null }) as unknown as KameraPantau;
  const daftar = [k('a', true), k('b', false), k('c', true), k('d', true)];

  test('hanya kamera berdata, urutan dipertahankan, berputar', () => {
    const g = kameraBergilir(daftar);
    expect(g.map((x) => x.id)).toEqual(['a', 'c', 'd']);
    expect(idBerikutnya(g, null)).toBe('c'); // tampil awal = pertama, berikutnya kedua
    expect(idBerikutnya(g, 'a')).toBe('c');
    expect(idBerikutnya(g, 'c')).toBe('d');
    expect(idBerikutnya(g, 'd')).toBe('a');
    expect(idBerikutnya(g, 'b')).toBe('c'); // id tanpa data: yang tampil kamera pertama
    expect(idBerikutnya([k('a', true)], 'a')).toBe('a');
    expect(idBerikutnya([], 'a')).toBeNull();
    expect(kameraTampil(g, 'd')?.id).toBe('d');
    expect(kameraTampil(g, 'b')?.id).toBe('a');
    expect(kameraTampil([], null)).toBeNull();
  });

  test('teks usia', () => {
    expect(teksUsia(null)).toBe('Belum ada data');
    expect(teksUsia(12)).toBe('diperbarui 12 detik lalu');
    expect(teksUsia(150)).toBe('diperbarui 2 menit lalu');
    expect(teksUsia(7200)).toBe('diperbarui 2 jam lalu');
    expect(teksUsia(3 * 86_400)).toBe('diperbarui 3 hari lalu');
  });
});

describe('GET /api/app/pantau', () => {
  const dibuat: PenggunaUji[] = [];
  const superIds = new Set<string>();
  const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
    id: string;
    role?: string | null;
  }) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
  afterAll(async () => {
    roleSpy.mockRestore();
    for (const p of dibuat) await hapusPengguna(p);
  });
  const panggil = (cookie?: string) =>
    api.handle(
      new Request('http://localhost/api/app/pantau', { headers: cookie ? { cookie } : {} }),
    );

  test('401 tanpa sesi; semua peran 200; tanpa URL; no-store', async () => {
    expect((await panggil()).status).toBe(401);
    for (const peran of ['user', 'admin', 'super'] as const) {
      const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
      dibuat.push(p);
      if (peran === 'super') superIds.add(p.id);
      const r = await panggil(p.cookie);
      expect(r.status).toBe(200);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const teks = await r.text();
      expect(teks).not.toMatch(/https?:|m3u8|rtsp|rahasia/i);
      const d = JSON.parse(teks);
      const segar = d.kamera.find((x: KameraPantau) => x.id === ID_SEGAR);
      expect(segar.terkini).toBe(true);
      expect(segar.terakhir.masuk5Menit).toBe(3);
      expect(d.kamera.find((x: KameraPantau) => x.id === ID_KOSONG).terakhir).toBeNull();
    }
    // Pastikan tidak ada baris sampel yang ditulis oleh endpoint (hanya baca).
    expect(db.select().from(sampelDetik).where(eq(sampelDetik.kameraId, ID_KOSONG)).all()).toEqual(
      [],
    );
  });
});
