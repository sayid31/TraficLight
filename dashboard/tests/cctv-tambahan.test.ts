/**
 * CCTV tambahan (/api/app/cctv/tambahan...): izin, CRUD, validasi SSRF lewat API, batas, integrasi daftar kamera,
 * dan TIDAK ADA alamat/host di respons, log, maupun audit. DNS dan fetch palsu; tanpa jaringan.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { buatLayananCctv, gantiLayananCctv, layananCctv } from '../server/cctv/layanan';
import { sumberCctvDb } from '../server/cctv/sumber-db';
import { KAMERA_TAMBAHAN_MAKS, LayananTambahan } from '../server/cctv/tambahan';
import { gantiLayananTambahan, terapkanEfekKamera } from '../server/cctv/tambahan-bawaan';
import type { Penyelesai } from '../server/cctv/validasi-url';
import { db } from '../server/db';
import { auditLog, cctv, simpang, simpangKaki } from '../server/db/schema';
import { panggilJson, siapkanPengguna, tangkapLog } from './helpers/cctv-simpang';

const HOST = 'rahasia-host-91ab.example.org';
const KUNCI = 'KUNCIrahasia77zz';
const URL_UJI = `https://${HOST}/live/index.m3u8?token=${KUNCI}`;
const REFERER_ISIAN = 'https://situs-resmi-3f2a.example.org/halaman';
const PLAYLIST = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg1.ts\n';
const ID_BERKAS = ['cam-berkas', 'cam-lain'];

const log = tangkapLog();
const siap = siapkanPengguna();
const semuaRespons: string[] = [];
let waktu = 1_000_000;
let resolver: Penyelesai = async () => ['93.184.216.34'];
let fetchPalsu: typeof fetch = (async () => new Response(PLAYLIST)) as unknown as typeof fetch;
/** Panggilan efek ke sesi live (pengelola palsu di globalThis; tidak ada sesi nyata). */
const efekLive: Array<[string, boolean]> = [];
type G = typeof globalThis & { __pengelolaLive?: unknown; __koleksiLive?: unknown };

function pasangKameraBerkas() {
  for (const id of ID_BERKAS)
    db.insert(cctv)
      .values({
        id,
        nama: `Kamera ${id}`,
        lokasi: 'Kota',
        url: `https://berkas-rahasia-55.example.org/${id}.m3u8`,
        asalImpor: 'csv',
        dijaga: false,
      })
      .run();
  // Pemeriksa status palsu: tanpa jaringan.
  gantiLayananCctv(
    buatLayananCctv({
      db: sumberCctvDb,
      status: {
        periksa: (async () => ({
          hidup: true,
          alasan: null,
          kodeHttp: 200,
          fakta: null,
        })) as never,
      },
    }),
  );
}

beforeAll(() => {
  db.delete(cctv).run();
  pasangKameraBerkas();
});

afterAll(async () => {
  db.delete(cctv).run();
  gantiLayananCctv(null);
  gantiLayananTambahan(null);
  (globalThis as G).__pengelolaLive = undefined;
  (globalThis as G).__koleksiLive = undefined;
  log.pulihkan();
  await siap.bersihkan();
});

beforeEach(() => {
  waktu += 10 * 60_000; // jendela laju baru tiap tes
  resolver = async () => ['93.184.216.34'];
  fetchPalsu = (async () => new Response(PLAYLIST)) as unknown as typeof fetch;
  efekLive.length = 0;
  (globalThis as G).__pengelolaLive = {
    hentikanKamera: async (id: string, ulang: boolean) => {
      efekLive.push([id, ulang]);
      return true;
    },
  };
  gantiLayananTambahan(
    new LayananTambahan({
      idTerpakai: () =>
        layananCctv()
          .daftar.muat()
          .kamera.map((k) => k.id),
      resolver: (h) => resolver(h),
      fetchFn: ((...a: Parameters<typeof fetch>) => fetchPalsu(...a)) as typeof fetch,
      sekarang: () => waktu,
      saatUbah: terapkanEfekKamera,
    }),
  );
});

afterEach(() => {
  db.delete(simpangKaki).run();
  db.delete(simpang).run();
  db.delete(cctv).where(eq(cctv.asalImpor, 'ui')).run();
  layananCctv().daftar.invalidasi();
});

/** Kamera tambahan baru lewat API (id dari nama). */
async function tambahKamera(cookie: string, nama: string, tambahan: Record<string, unknown> = {}) {
  waktu += 61_000;
  const r = await minta('POST', '/cctv/tambahan', cookie, { nama, url: URL_UJI, ...tambahan });
  expect(r.status).toBe(201);
  return r.json.kamera.id as string;
}

async function minta(
  method: string,
  jalur: string,
  cookie?: string,
  body?: unknown,
  mentah?: string,
) {
  const r = await panggilJson(method, jalur, cookie, body, mentah);
  semuaRespons.push(r.teks);
  return r;
}

describe('izin', () => {
  test('anonim 401; user dan admin 403; super-admin 200', async () => {
    const u = await siap.pengguna('user');
    const a = await siap.pengguna('admin');
    const s = await siap.pengguna('super');
    const jalur: Array<[string, string, unknown?]> = [
      ['GET', '/cctv/tambahan'],
      ['POST', '/cctv/tambahan', { nama: 'X', url: URL_UJI }],
      ['POST', '/cctv/tambahan/uji', { url: URL_UJI }],
      ['PATCH', '/cctv/tambahan/x', { nama: 'Y' }],
      ['DELETE', '/cctv/tambahan/x'],
      ['POST', '/cctv/tambahan/x/uji'],
    ];
    for (const [m, j, b] of jalur) expect((await minta(m, j, undefined, b)).status).toBe(401);
    for (const p of [u, a])
      for (const [m, j, b] of jalur) expect((await minta(m, j, p.cookie, b)).status).toBe(403);
    const r = await minta('GET', '/cctv/tambahan', s.cookie);
    expect(r.status).toBe(200);
    expect(r.json.kamera.map((k: { id: string }) => k.id)).toEqual(ID_BERKAS);
  });
});

describe('tambah, daftar, ubah, hapus', () => {
  test('tambah membuat id dari nama, respons tanpa url; daftar cctv memuatnya (asal ui) tanpa url', async () => {
    const s = await siap.pengguna('super');
    const r = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'Simpang Uji Baru',
      lokasi: 'Kota Uji',
      url: URL_UJI,
    });
    expect(r.status).toBe(201);
    expect(r.json.kamera).toMatchObject({
      id: 'simpang-uji-baru',
      nama: 'Simpang Uji Baru',
      lokasi: 'Kota Uji',
      aktif: true,
      asal: 'ui',
      adaAlamat: true,
      adaReferer: false,
      refererOtomatis: false,
      simpang: null,
    });
    expect('url' in r.json.kamera).toBe(false);
    // kasus 1: muncul di GET daftar kelola (semua kamera, tanpa alamat) dan di DaftarCctv
    const kelola = await minta('GET', '/cctv/tambahan', s.cookie);
    expect(kelola.json.kamera.map((k: { id: string }) => k.id)).toEqual([
      ...ID_BERKAS,
      'simpang-uji-baru',
    ]);
    expect(kelola.json.kamera[0]).toMatchObject({ asal: 'berkas', adaAlamat: true });
    expect(layananCctv().daftar.cari('simpang-uji-baru')).not.toBeNull();

    const daftar = await minta('GET', '/cctv', s.cookie);
    const k = daftar.json.kamera.find((x: { id: string }) => x.id === 'simpang-uji-baru');
    expect(k).toMatchObject({ asal: 'ui', nama: 'Simpang Uji Baru' });
    expect(daftar.json.kamera.find((x: { id: string }) => x.id === 'cam-berkas').asal).toBe(
      'berkas',
    );
    // semua peran login melihat kamera tambahan di daftar, tanpa url
    const u = await siap.pengguna('user');
    const du = await minta('GET', '/cctv', u.cookie);
    expect(du.status).toBe(200);
    expect(du.json.kamera.some((x: { id: string }) => x.id === 'simpang-uji-baru')).toBe(true);

    // alamat hanya lewat daftar server (urlUntuk), dan hanya untuk kamera tambahan yang aktif
    expect(layananCctv().daftar.urlUntuk('simpang-uji-baru')).toBe(new URL(URL_UJI).href);
    expect(layananCctv().daftar.urlUntuk('cam-berkas')).toContain('berkas-rahasia-55');
  });

  test('id sama dari nama sama diberi akhiran; id minta bentrok = 409; id jelek = 400', async () => {
    const s = await siap.pengguna('super');
    const a = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'Kamera Baru',
      url: URL_UJI,
    });
    const b = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'Kamera Baru',
      url: URL_UJI,
    });
    expect([a.json.kamera.id, b.json.kamera.id]).toEqual(['kamera-baru', 'kamera-baru-2']);
    const bentrokTambahan = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'X',
      id: 'kamera-baru',
      url: URL_UJI,
    });
    expect(bentrokTambahan.status).toBe(409);
    expect(bentrokTambahan.json.code).toBe('ID_SUDAH_ADA');
    const bentrokBerkas = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'X',
      id: 'cam-berkas',
      url: URL_UJI,
    });
    expect(bentrokBerkas.status).toBe(409);
    const jelek = await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'X',
      id: 'Id Jelek!',
      url: URL_UJI,
    });
    expect(jelek.status).toBe(400);
    expect(jelek.json.code).toBe('DATA_TIDAK_VALID');
  });

  test('nama kosong/panjang atau tipe salah = 400 DATA_TIDAK_VALID', async () => {
    const s = await siap.pengguna('super');
    for (const b of [
      { nama: '', url: URL_UJI },
      { nama: 'a'.repeat(200), url: URL_UJI },
      { nama: 42, url: URL_UJI },
      { url: URL_UJI },
      [],
      'teks',
    ]) {
      waktu += 61_000;
      const r = await minta('POST', '/cctv/tambahan', s.cookie, b);
      expect(r.status).toBe(400);
      expect(r.json.code).toBe('DATA_TIDAK_VALID');
    }
  });

  test('ubah nama/lokasi/aktif; nonaktif menghilang dari daftar cctv, url tidak terbaca, sesi dihentikan; alamat terlarang ditolak', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera Ubah', url: URL_UJI });
    const r = await minta('PATCH', '/cctv/tambahan/kamera-ubah', s.cookie, {
      nama: 'Nama Baru',
      lokasi: 'Daerah Baru',
      aktif: false,
    });
    expect(r.status).toBe(200);
    expect(r.json.kamera).toMatchObject({
      id: 'kamera-ubah',
      nama: 'Nama Baru',
      lokasi: 'Daerah Baru',
      aktif: false,
    });
    const daftar = await minta('GET', '/cctv', s.cookie);
    expect(daftar.json.kamera.some((x: { id: string }) => x.id === 'kamera-ubah')).toBe(false);
    expect(layananCctv().daftar.urlUntuk('kamera-ubah')).toBeNull();
    expect(efekLive).toEqual([['kamera-ubah', false]]); // nonaktif = sesi berhenti, tanpa mulai ulang
    const terlarang = await minta('PATCH', '/cctv/tambahan/kamera-ubah', s.cookie, {
      url: 'http://127.0.0.1/',
    });
    expect(terlarang.status).toBe(400);
    expect(terlarang.json.code).toBe('HOST_DILARANG');
    expect((await minta('PATCH', '/cctv/tambahan/kamera-ubah', s.cookie, {})).status).toBe(400);
    expect((await minta('PATCH', '/cctv/tambahan/tidak-ada', s.cookie, { nama: 'x' })).status).toBe(
      404,
    );
  });

  test('hapus: 404 bila tak ada; ditolak 409 bila tertaut simpang; lalu bisa setelah dilepas', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera Hapus', url: URL_UJI });
    expect((await minta('DELETE', '/cctv/tambahan/tidak-ada', s.cookie)).status).toBe(404);
    await minta('POST', '/simpang', s.cookie, {
      id: 'simpang-uji',
      nama: 'Simpang Uji',
      daerah: 'Kota',
      kaki: [{ kameraId: 'kamera-hapus', arah: 'U' }],
    });
    const tolak = await minta('DELETE', '/cctv/tambahan/kamera-hapus', s.cookie);
    expect(tolak.status).toBe(409);
    expect(tolak.json.code).toBe('KAMERA_TERTAUT');
    expect(tolak.json.error).toContain('"Simpang Uji"');
    expect(efekLive).toEqual([]); // ditolak: sesi tidak disentuh
    await minta('DELETE', '/simpang/simpang-uji/kaki/kamera-hapus', s.cookie);
    expect((await minta('DELETE', '/cctv/tambahan/kamera-hapus', s.cookie)).status).toBe(200);
    expect(
      (await minta('GET', '/cctv/tambahan', s.cookie)).json.kamera.map((k: { id: string }) => k.id),
    ).toEqual(ID_BERKAS);
    expect(efekLive).toEqual([['kamera-hapus', false]]);
    expect(layananCctv().daftar.cari('kamera-hapus')).toBeNull();
  });

  test('hapus kamera hasil impor (berkas) bebas simpang = 200 dan tidak ikut diimpor ulang', async () => {
    const s = await siap.pengguna('super');
    expect((await minta('DELETE', '/cctv/tambahan/cam-lain', s.cookie)).status).toBe(200);
    expect(db.select().from(cctv).where(eq(cctv.id, 'cam-lain')).get()).toBeUndefined();
    db.insert(cctv)
      .values({
        id: 'cam-lain',
        nama: 'Kamera cam-lain',
        lokasi: 'Kota',
        url: 'https://berkas-rahasia-55.example.org/cam-lain.m3u8',
        asalImpor: 'csv',
      })
      .run();
    layananCctv().daftar.invalidasi();
  });

  test('PATCH alamat kamera live: sesi dimulai ulang, snapshot cache dibuang, kamera dijaga; id tetap', async () => {
    const s = await siap.pengguna('super');
    const id = await tambahKamera(s.cookie, 'Kamera Live');
    const buang: string[] = [];
    const asli = layananCctv().snapshot.buang.bind(layananCctv().snapshot);
    layananCctv().snapshot.buang = (x: string) => {
      buang.push(x);
      asli(x);
    };
    const r = await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, {
      url: `https://alamat-baru-8c1d.example.org/x.m3u8?k=${KUNCI}`,
    });
    expect(r.status).toBe(200);
    expect(r.json.kamera.id).toBe(id);
    expect(efekLive).toEqual([[id, true]]);
    expect(buang).toEqual([id]);
    expect(layananCctv().daftar.urlUntuk(id)).toContain('alamat-baru-8c1d');
    expect(layananCctv().daftar.dijaga(id)).toBe(true);
    // nama/lokasi saja tidak mengganggu sesi
    efekLive.length = 0;
    await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, { nama: 'Nama Lain' });
    expect(efekLive).toEqual([]);
  });

  test('Referer isian disimpan (refererOtomatis=false), nilainya tidak pernah di respons; hapusReferer mengosongkan', async () => {
    const s = await siap.pengguna('super');
    const id = await tambahKamera(s.cookie, 'Kamera Ref');
    db.update(cctv)
      .set({
        referer: 'https://otomatis-77aa.example.org',
        origin: 'https://otomatis-77aa.example.org',
        refererOtomatis: true,
      })
      .where(eq(cctv.id, id))
      .run();
    layananCctv().daftar.invalidasi();
    const awal = (await minta('GET', '/cctv/tambahan', s.cookie)).json.kamera.find(
      (k: { id: string }) => k.id === id,
    );
    expect(awal).toMatchObject({ adaReferer: true, refererOtomatis: true });
    const isi = await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, { referer: REFERER_ISIAN });
    expect(isi.status).toBe(200);
    expect(isi.json.kamera).toMatchObject({ adaReferer: true, refererOtomatis: false });
    const baris = db.select().from(cctv).where(eq(cctv.id, id)).get();
    expect(baris?.referer).toBe(REFERER_ISIAN);
    expect(baris?.origin).toBe('https://situs-resmi-3f2a.example.org');
    expect(layananCctv().daftar.headerDb(id)?.referer).toBe(REFERER_ISIAN);
    expect(efekLive).toEqual([[id, true]]);
    for (const jelek of ['ftp://x.example.org', 'bukan url', 'https://u:p@x.example.org/'])
      expect(
        (await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, { referer: jelek })).status,
      ).toBe(400);
    expect(
      (
        await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, {
          referer: REFERER_ISIAN,
          hapusReferer: true,
        })
      ).status,
    ).toBe(400);
    const hapus = await minta('PATCH', `/cctv/tambahan/${id}`, s.cookie, { hapusReferer: true });
    expect(hapus.json.kamera).toMatchObject({ adaReferer: false, refererOtomatis: false });
    const kosong = db.select().from(cctv).where(eq(cctv.id, id)).get();
    expect(kosong?.referer).toBeNull();
    expect(kosong?.origin).toBeNull();
    const semua = semuaRespons.join('\n');
    for (const nilai of [REFERER_ISIAN, 'otomatis-77aa', 'situs-resmi-3f2a'])
      expect(semua).not.toContain(nilai);
  });

  test('PATCH dan DELETE id tidak ada = 404 KAMERA_TIDAK_ADA', async () => {
    const s = await siap.pengguna('super');
    const p = await minta('PATCH', '/cctv/tambahan/tidak-ada', s.cookie, { hapusReferer: true });
    expect(p.status).toBe(404);
    const d = await minta('DELETE', '/cctv/tambahan/tidak-ada', s.cookie);
    expect(d.status).toBe(404);
    expect(d.json.code).toBe('KAMERA_TIDAK_ADA');
  });

  test('uji alamat dengan Referer form: nilai origin otomatis hanya sebagai boolean', async () => {
    const s = await siap.pengguna('super');
    let dipanggil = 0;
    fetchPalsu = (async (_u: string, init?: RequestInit) => {
      dipanggil++;
      const h = new Headers(init?.headers);
      return h.get('referer') ? new Response(PLAYLIST) : new Response('', { status: 403 });
    }) as unknown as typeof fetch;
    const r = await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    expect(r.json.hasil).toMatchObject({ hidup: true, refererOtomatis: true });
    expect(dipanggil).toBe(2);
    expect(r.teks).not.toContain(HOST);
  });

  test('batas maksimal kamera tambahan', async () => {
    const s = await siap.pengguna('super');
    const layanan = new LayananTambahan({
      idTerpakai: () => [],
      resolver: async () => ['93.184.216.34'],
      sekarang: () => waktu,
      maksKamera: 2,
    });
    gantiLayananTambahan(layanan);
    for (const n of ['a', 'b'])
      expect(
        (await minta('POST', '/cctv/tambahan', s.cookie, { nama: `Kamera ${n}`, url: URL_UJI }))
          .status,
      ).toBe(201);
    const r = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera c', url: URL_UJI });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('BATAS_KAMERA');
    expect(KAMERA_TAMBAHAN_MAKS).toBe(50);
  });

  test('batas 5 permintaan per menit untuk tambah dan uji; pulih setelah semenit', async () => {
    const s = await siap.pengguna('super');
    for (let i = 0; i < 5; i++)
      expect((await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI })).status).toBe(
        200,
      );
    const r = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera', url: URL_UJI });
    expect(r.status).toBe(429);
    expect(r.json.code).toBe('TERLALU_SERING');
    waktu += 61_000;
    expect((await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI })).status).toBe(
      200,
    );
  });
});

describe('SSRF lewat API', () => {
  test('URL terlarang ditolak dengan kode kategori; tidak ada yang tersimpan', async () => {
    const s = await siap.pengguna('super');
    waktu += 0;
    const kasus: Array<[string, string]> = [
      ['http://127.0.0.1/a.m3u8', 'HOST_DILARANG'],
      ['http://2130706433/a.m3u8', 'HOST_DILARANG'],
      ['http://[::ffff:127.0.0.1]/a.m3u8', 'HOST_DILARANG'],
      ['http://169.254.169.254/latest', 'HOST_DILARANG'],
      ['http://intranet/a.m3u8', 'HOST_DILARANG'],
      ['rtsp://cctv.example.org/s', 'URL_TIDAK_VALID'],
      ['http://user:pw@cctv.example.org/a.m3u8', 'URL_TIDAK_VALID'],
    ];
    for (const [u, kode] of kasus) {
      waktu += 61_000;
      const r = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Uji', url: u });
      expect(r.status).toBe(400);
      expect(r.json.code).toBe(kode);
    }
    waktu += 61_000;
    resolver = async () => ['10.0.0.8'];
    const dns = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Uji', url: URL_UJI });
    expect(dns.json.code).toBe('HOST_DILARANG');
    expect(db.select().from(cctv).where(eq(cctv.asalImpor, 'ui')).all()).toHaveLength(0);
  });

  test('probe: hidup mengembalikan angka saja; redirect ke privat ditolak', async () => {
    const s = await siap.pengguna('super');
    const h = await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    expect(h.json.hasil).toMatchObject({
      hidup: true,
      kodeHttp: 200,
      jenis: 'media',
      jumlahSegmen: 1,
    });
    fetchPalsu = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'http://10.0.0.1/x' },
      })) as unknown as typeof fetch;
    const t = await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    expect(t.json.hasil).toMatchObject({ hidup: false, kode: 'HOST_DILARANG' });
  });

  test('probe kamera tersimpan memakai alamat tersimpan; id tak ada = 404', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera Probe', url: URL_UJI });
    let dipanggil = '';
    fetchPalsu = (async (u: string) => {
      dipanggil = String(u);
      return new Response(PLAYLIST);
    }) as unknown as typeof fetch;
    const h = await minta('POST', '/cctv/tambahan/kamera-probe/uji', s.cookie);
    expect(h.json.hasil.hidup).toBe(true);
    expect(dipanggil).toBe(new URL(URL_UJI).href);
    expect((await minta('POST', '/cctv/tambahan/tidak-ada/uji', s.cookie)).status).toBe(404);
  });

  test('uji kamera tersimpan: 403 lalu 200 dengan Referer otomatis -> kolom terisi, API hanya boolean', async () => {
    const s = await siap.pengguna('super');
    const id = await tambahKamera(s.cookie, 'Kamera Ref Otomatis');
    fetchPalsu = (async (_u: string, init?: RequestInit) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      return h.referer ? new Response(PLAYLIST) : new Response('no', { status: 403 });
    }) as unknown as typeof fetch;
    const r = await minta('POST', `/cctv/tambahan/${id}/uji`, s.cookie);
    expect(r.status).toBe(200);
    expect(r.json.hasil).toMatchObject({ hidup: true, refererOtomatis: true });
    const asal = new URL(URL_UJI).origin;
    expect(db.select().from(cctv).where(eq(cctv.id, id)).get()).toMatchObject({
      referer: asal,
      origin: asal,
      refererOtomatis: true,
    });
    expect(r.teks).not.toContain(HOST);
    expect(efekLive).toEqual([[id, true]]); // sumber berubah: sesi dimulai ulang dengan Referer baru
    const daftar = await minta('GET', '/cctv/tambahan', s.cookie);
    const k = daftar.json.kamera.find((x: { id: string }) => x.id === id);
    expect(k).toMatchObject({ adaReferer: true, refererOtomatis: true });
    expect(daftar.teks).not.toContain(HOST);
  });
});

describe('tanpa kebocoran', () => {
  test('badan JSON rusak dan galat tak terduga tidak memantulkan alamat', async () => {
    const s = await siap.pengguna('super');
    const rusak = await minta(
      'POST',
      '/cctv/tambahan',
      s.cookie,
      undefined,
      `{"url":"${URL_UJI}", rusak`,
    );
    expect(rusak.status).toBeGreaterThanOrEqual(400);
    fetchPalsu = (async () => {
      throw new Error(`gagal ke ${URL_UJI}`);
    }) as unknown as typeof fetch;
    await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
  });

  test('tidak ada host, kunci, atau url di respons, log, dan audit', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera Bocor', url: URL_UJI });
    await minta('POST', '/cctv/tambahan/kamera-bocor/uji', s.cookie);
    await minta('PATCH', '/cctv/tambahan/kamera-bocor', s.cookie, { nama: 'Bocor 2' });
    await minta('GET', '/cctv/tambahan', s.cookie);
    await minta('GET', '/cctv', s.cookie);
    await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'Z',
      url: `http://${HOST}:22/x?token=${KUNCI}`,
    });
    await minta('POST', '/cctv/tambahan', s.cookie, {
      nama: 'Z',
      url: `rtsp://${HOST}/x?token=${KUNCI}`,
    });
    await minta('DELETE', '/cctv/tambahan/kamera-bocor', s.cookie);
    await new Promise((r) => setTimeout(r, 50)); // audit best-effort tak ditunggu
    const audit = JSON.stringify(
      db
        .select()
        .from(auditLog)
        .all()
        .filter((r) => r.action.startsWith('cctv.')),
    );
    const semua = [...semuaRespons, ...log.semua, audit].join('\n');
    for (const rahasia of [HOST, KUNCI, 'berkas-rahasia-55', 'index.m3u8'])
      expect(semua).not.toContain(rahasia);
    expect(audit).toContain('cctv.tambah');
    expect(audit).toContain('cctv.hapus');
  });
});

describe('perbaikan review', () => {
  test('id cadangan (tambahan, uji) ditolak; nama "Tambahan" mendapat id lain', async () => {
    const s = await siap.pengguna('super');
    for (const id of ['tambahan', 'uji']) {
      waktu += 61_000;
      const r = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'X', id, url: URL_UJI });
      expect(r.status).toBe(400);
      expect(r.json.code).toBe('DATA_TIDAK_VALID');
    }
    waktu += 61_000;
    const g = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Tambahan', url: URL_UJI });
    expect(g.json.kamera.id).toBe('tambahan-2');
    waktu += 61_000;
    const u = await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Uji', url: URL_UJI });
    expect(u.json.kamera.id).toBe('uji-2');
  });

  test('aktif:false pada kamera tertaut simpang ditolak KAMERA_TERTAUT; nama tetap bisa diubah', async () => {
    const s = await siap.pengguna('super');
    await minta('POST', '/cctv/tambahan', s.cookie, { nama: 'Kamera Taut', url: URL_UJI });
    await minta('POST', '/simpang', s.cookie, {
      id: 'simpang-taut',
      nama: 'S',
      daerah: 'K',
      kaki: [{ kameraId: 'kamera-taut', arah: 'U' }],
    });
    const r = await minta('PATCH', '/cctv/tambahan/kamera-taut', s.cookie, { aktif: false });
    expect(r.status).toBe(409);
    expect(r.json.code).toBe('KAMERA_TERTAUT');
    expect(
      (await minta('PATCH', '/cctv/tambahan/kamera-taut', s.cookie, { nama: 'Baru' })).status,
    ).toBe(200);
    expect(
      (await minta('PATCH', '/cctv/tambahan/kamera-taut', s.cookie, { aktif: true })).status,
    ).toBe(200);
  });

  test('maksimal 2 probe bersamaan; ketiga = 429 TERLALU_SERING; slot dilepas setelah selesai', async () => {
    const s = await siap.pengguna('super');
    const lepas: Array<() => void> = [];
    fetchPalsu = (() =>
      new Promise<Response>((res) => {
        lepas.push(() => res(new Response(PLAYLIST)));
      })) as unknown as typeof fetch;
    const p1 = minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    const p2 = minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    await new Promise((r) => setTimeout(r, 50));
    const p3 = await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI });
    expect(p3.status).toBe(429);
    expect(p3.json.code).toBe('TERLALU_SERING');
    for (const l of lepas) l();
    expect((await p1).status).toBe(200);
    expect((await p2).status).toBe(200);
    fetchPalsu = (async () => new Response(PLAYLIST)) as unknown as typeof fetch;
    expect((await minta('POST', '/cctv/tambahan/uji', s.cookie, { url: URL_UJI })).status).toBe(
      200,
    );
  });
});
