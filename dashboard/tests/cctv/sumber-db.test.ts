/**
 * Kamera dari DB: DaftarCctv sumber tunggal, header per kamera dari kolom, percobaan ulang 403 (sekali, jeda 30
 * menit per kamera), pengisian Referer otomatis, dan alamat/Referer tidak bocor ke log atau keadaan status.
 * DB = DB tes sementara; fetch dan DNS palsu.
 */
import { Database } from 'bun:sqlite';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { DaftarCctv } from '../../server/cctv/daftar';
import { headerSumber, pasangPembacaHeader } from '../../server/cctv/header-sumber';
import { buatLayananCctv } from '../../server/cctv/layanan';
import { JEDA_COBA_403_MS, PemantauStatus } from '../../server/cctv/status';
import { sumberCctvDb } from '../../server/cctv/sumber-db';
import { periksaDaftarPutarAman, probeDaftarPutar } from '../../server/cctv/validasi-url';
import { db } from '../../server/db';
import { cctv } from '../../server/db/schema';
import { periksaDaftarPutar } from '../../tools/pilih-cctv';

const HOST = 'rahasia-db-77.example.org';
const URL_A = `https://${HOST}/live/index.m3u8?token=KUNCIDB9`;
const ASAL = `https://${HOST}`;
const PLAYLIST = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg1.ts\n';
const resolver = async () => ['93.184.216.34'];
const jalurMati = { jalurCsv: () => '/tidak/ada.csv', jalurPilihan: () => '/tidak/ada.json' };

/** fetch palsu: 403 bila tanpa header referer, selain itu daftar putar (atau selalu 403). */
function fetchPalsu(opsi: { selalu403?: boolean } = {}) {
  const panggilan: Array<Record<string, string>> = [];
  const fn = (async (_u: unknown, init?: RequestInit) => {
    const h = (init?.headers ?? {}) as Record<string, string>;
    panggilan.push(h);
    if (opsi.selalu403 || !h.referer) return new Response('no', { status: 403 });
    return new Response(PLAYLIST);
  }) as unknown as typeof fetch;
  return { fn, panggilan };
}

const bersih = () => db.delete(cctv).run();
beforeEach(() => {
  bersih();
  pasangPembacaHeader(null);
});
afterEach(() => {
  bersih();
  pasangPembacaHeader(null);
  delete process.env.CCTV_HEADER_SUMBER;
});

describe('migrasi 0009', () => {
  test('menyalin cctv_tambahan sebagai ui+dijaga dan mengisi Referer kamera Denpasar', () => {
    const sql = readFileSync(
      path.join(import.meta.dir, '../../server/db/migrations/0009_blushing_moon_knight.sql'),
      'utf8',
    );
    const m = new Database(':memory:');
    m.run(
      'CREATE TABLE cctv_tambahan (id text primary key, nama text not null, lokasi text not null default "", url text not null, aktif integer not null default 1, dibuat_oleh text, dibuat_pada integer not null)',
    );
    m.run(
      "INSERT INTO cctv_tambahan (id,nama,url,dibuat_pada) VALUES ('denpasar-atcs-z','D','http://a/x',5),('lain','L','http://b/y',6)",
    );
    for (const s of sql.split('--> statement-breakpoint')) m.run(s);
    m.run(sql.split('--> statement-breakpoint').at(-2) ?? ''); // ulang INSERT/UPDATE: tetap idempoten
    const baris = m
      .query('SELECT id, asal_impor, dijaga, referer, origin, dibuat_pada FROM cctv ORDER BY id')
      .all() as Array<Record<string, unknown>>;
    expect(baris).toHaveLength(2);
    expect(baris[0]).toMatchObject({
      id: 'denpasar-atcs-z',
      asal_impor: 'ui',
      dijaga: 1,
      dibuat_pada: 5,
    });
    expect(baris[0].referer).toBe('https://atcs.denpasarkota.go.id');
    expect(baris[1].referer).toBeNull();
  });
});

describe('DaftarCctv dari DB', () => {
  test('daftar tanpa alamat, kamera nonaktif tersembunyi, cache sampai invalidasi, pendengar dipanggil', () => {
    db.insert(cctv)
      .values([
        { id: 'a', nama: 'A', url: URL_A, asalImpor: 'pilihan' },
        { id: 'b', nama: 'B', url: URL_A, aktif: false, asalImpor: 'pilihan' },
        { id: 'u', nama: 'U', url: URL_A, dijaga: true },
      ])
      .run();
    const d = new DaftarCctv({ ...jalurMati, db: sumberCctvDb });
    const isi = d.muat();
    expect(isi.kamera.map((k) => [k.id, k.asal])).toEqual([
      ['a', 'berkas'],
      ['u', 'ui'],
    ]);
    expect(JSON.stringify(isi)).not.toContain(HOST);
    expect(d.urlUntuk('a')).toBe(URL_A);
    expect(d.urlUntuk('b')).toBeNull();
    expect(d.dijaga('u')).toBe(true);
    expect(d.dijaga('a')).toBe(false);

    db.insert(cctv).values({ id: 'c', nama: 'C', asalImpor: 'pilihan' }).run();
    expect(d.muat().kamera.map((k) => k.id)).not.toContain('c'); // masih cache
    const diberi: Array<string | undefined> = [];
    const lepas = d.saatBerubah((id) => diberi.push(id));
    d.invalidasi('c');
    expect(diberi).toEqual(['c']);
    expect(d.muat().kamera.map((k) => k.id)).toContain('c');
    lepas();
    d.invalidasi();
    expect(diberi).toEqual(['c']);
  });
});

describe('header per kamera dari kolom DB', () => {
  test('kolom DB dipakai (bukan awalan id); env awalan menang lebih dulu', () => {
    db.insert(cctv)
      .values([
        {
          id: 'kota-x-1',
          nama: 'X',
          referer: 'https://situs.example.org',
          origin: 'https://situs.example.org',
          userAgent: 'UA/9',
        },
        { id: 'denpasar-atcs-polos', nama: 'D' },
      ])
      .run();
    const d = new DaftarCctv({ ...jalurMati, db: sumberCctvDb });
    pasangPembacaHeader((id) => d.headerDb(id));
    expect(headerSumber('kota-x-1')).toEqual({
      referer: 'https://situs.example.org',
      origin: 'https://situs.example.org',
      userAgent: 'UA/9',
    });
    expect(headerSumber('denpasar-atcs-polos')).toEqual({}); // awalan id tidak lagi menentukan
    expect(headerSumber('tidak-ada')).toEqual({});
    process.env.CCTV_HEADER_SUMBER = JSON.stringify({
      'kota-x-': { referer: 'https://env.example.org' },
    });
    expect(headerSumber('kota-x-1')).toEqual({ referer: 'https://env.example.org' });
  });
});

describe('percobaan ulang 403', () => {
  test('probe: 403 diulang SEKALI dengan Referer/Origin = origin alamat; berhasil ditandai', async () => {
    const f = fetchPalsu();
    const h = await probeDaftarPutar(URL_A, { fetchFn: f.fn, resolver });
    expect(f.panggilan).toHaveLength(2);
    expect(f.panggilan[0].referer).toBeUndefined();
    expect(f.panggilan[1]).toMatchObject({ referer: ASAL, origin: ASAL });
    expect(h).toMatchObject({ hidup: true, cobaReferer: true, refererOtomatis: ASAL });
  });

  test('probe: tetap 403 -> tepat dua GET, tanpa nilai Referer di hasil', async () => {
    const f = fetchPalsu({ selalu403: true });
    const h = await probeDaftarPutar(URL_A, { fetchFn: f.fn, resolver });
    expect(f.panggilan).toHaveLength(2);
    expect(h).toMatchObject({ hidup: false, kodeHttp: 403, cobaReferer: true });
    expect(h.refererOtomatis).toBeUndefined();
  });

  test('probe: sudah ada Referer, cobaReferer=false, atau bukan 403 -> tidak diulang', async () => {
    const a = fetchPalsu({ selalu403: true });
    await probeDaftarPutar(URL_A, {
      fetchFn: a.fn,
      resolver,
      header: { referer: 'https://o.example.org' },
    });
    expect(a.panggilan).toHaveLength(1);
    const b = fetchPalsu();
    await probeDaftarPutar(URL_A, { fetchFn: b.fn, resolver, cobaReferer: false });
    expect(b.panggilan).toHaveLength(1);
    const c = fetchPalsu();
    const hidup = await probeDaftarPutar(URL_A, {
      fetchFn: c.fn,
      resolver,
      header: { referer: ASAL },
    });
    expect(c.panggilan).toHaveLength(1);
    expect(hidup.cobaReferer).toBeUndefined();
  });

  test('periksaDaftarPutarAman dan periksaDaftarPutar meneruskan penanda', async () => {
    const f1 = fetchPalsu();
    const aman = await periksaDaftarPutarAman(URL_A, { fetchFn: f1.fn, resolver });
    expect(aman).toMatchObject({ hidup: true, cobaReferer: true, refererOtomatis: ASAL });
    const f2 = fetchPalsu();
    const lama = await periksaDaftarPutar(URL_A, { fetchFn: f2.fn });
    expect(f2.panggilan).toHaveLength(2);
    expect(lama).toMatchObject({ hidup: true, cobaReferer: true, refererOtomatis: ASAL });
    const f3 = fetchPalsu({ selalu403: true });
    const mati = await periksaDaftarPutar(URL_A, { fetchFn: f3.fn });
    expect(f3.panggilan).toHaveLength(2);
    expect(mati).toMatchObject({ hidup: false, alasan: 'http-403', cobaReferer: true });
  });
});

describe('status: jeda 30 menit per kamera', () => {
  test('percobaan ulang paling banyak sekali per JEDA_COBA_403_MS; callback hanya saat berhasil', async () => {
    let waktu = 1_000_000;
    const argumen: boolean[] = [];
    const disimpan: string[] = [];
    const s = new PemantauStatus({
      urlUntuk: () => URL_A,
      sekarang: () => waktu,
      periksa: async (_u, _id, op) => {
        argumen.push(op.cobaReferer);
        return { hidup: false, alasan: 'http-403', kodeHttp: 403, fakta: null, cobaReferer: true };
      },
      saatRefererOtomatis: (id) => disimpan.push(id),
    });
    await s.periksaSekarang('k', false);
    waktu += 60_000;
    await s.periksaSekarang('k', false);
    waktu += JEDA_COBA_403_MS;
    await s.periksaSekarang('k', false);
    expect(argumen).toEqual([true, false, true]);
    expect(disimpan).toEqual([]);

    const s2 = new PemantauStatus({
      urlUntuk: () => URL_A,
      periksa: async () => ({
        hidup: true,
        alasan: null,
        kodeHttp: 200,
        fakta: null,
        cobaReferer: true,
        refererOtomatis: ASAL,
      }),
      saatRefererOtomatis: (id, o) => disimpan.push(`${id}|${o}`),
    });
    const keadaan = await s2.periksaSekarang('k2', false);
    expect(disimpan).toEqual([`k2|${ASAL}`]);
    expect(JSON.stringify(keadaan)).not.toContain(HOST);
  });
});

describe('status: alamat berubah selama probe', () => {
  test('Referer otomatis dari alamat lama dibuang; tanpa perubahan alamat tetap disimpan', async () => {
    let urlKini = URL_A;
    let lepas: () => void = () => {};
    const tahan = new Promise<void>((r) => {
      lepas = r;
    });
    const disimpan: string[] = [];
    const s = new PemantauStatus({
      urlUntuk: () => urlKini,
      periksa: async () => {
        await tahan;
        return {
          hidup: true,
          alasan: null,
          kodeHttp: 200,
          fakta: null,
          cobaReferer: true,
          refererOtomatis: ASAL,
        };
      },
      saatRefererOtomatis: (id) => disimpan.push(id),
    });
    const p = s.periksaSekarang('k', false);
    await new Promise((r) => setTimeout(r, 5)); // probe sudah mulai dengan alamat lama
    urlKini = 'https://alamat-baru.example.org/live.m3u8'; // diubah selagi probe berjalan
    lepas();
    expect((await p).status).toBe('hidup');
    expect(disimpan).toEqual([]);

    const s2 = new PemantauStatus({
      urlUntuk: () => URL_A,
      periksa: async () => ({
        hidup: true,
        alasan: null,
        kodeHttp: 200,
        fakta: null,
        cobaReferer: true,
        refererOtomatis: ASAL,
      }),
      saatRefererOtomatis: (id) => disimpan.push(id),
    });
    await s2.periksaSekarang('k2', false);
    expect(disimpan).toEqual(['k2']);
  });

  test('isiRefererOtomatis dengan urlProbe: alamat kini beda = tidak mengisi', async () => {
    const { isiRefererOtomatis } = await import('../../server/cctv/sumber-db');
    db.insert(cctv).values({ id: 'r', nama: 'R', url: URL_A }).run();
    expect(isiRefererOtomatis('r', ASAL, 'https://lama.example.org/x.m3u8')).toBe(false);
    expect(db.select().from(cctv).where(eq(cctv.id, 'r')).get()?.referer).toBeNull();
    expect(isiRefererOtomatis('r', ASAL, URL_A)).toBe(true);
    expect(db.select().from(cctv).where(eq(cctv.id, 'r')).get()).toMatchObject({
      referer: ASAL,
      refererOtomatis: true,
    });
  });
});

describe('layanan dengan DB: Referer otomatis tersimpan tanpa bocor', () => {
  test('403 -> berhasil: kolom terisi, referer_otomatis=1, log tanpa alamat/Referer; nilai tidak ditimpa', async () => {
    db.insert(cctv).values({ id: 'kota-y-1', nama: 'Y', url: URL_A, dijaga: true }).run();
    const log: string[] = [];
    const f = fetchPalsu();
    const l = buatLayananCctv({
      ...jalurMati,
      db: sumberCctvDb,
      // pemeriksa memakai fetch/DNS palsu; callback penyimpan tetap bawaan layanan
      status: {
        log: (_id, pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
        periksa: (u, id, op) =>
          periksaDaftarPutarAman(u, {
            kameraId: id,
            cobaReferer: op.cobaReferer,
            fetchFn: f.fn,
            resolver,
          }),
      },
    });
    const keadaan = await l.status.periksaSekarang('kota-y-1', false);
    expect(f.panggilan).toHaveLength(2);
    expect(keadaan.status).toBe('hidup');
    const r = db.select().from(cctv).where(eq(cctv.id, 'kota-y-1')).get();
    expect(r).toMatchObject({ referer: ASAL, origin: ASAL, refererOtomatis: true });
    expect(l.daftar.headerDb('kota-y-1')).toEqual({ referer: ASAL, origin: ASAL });
    const semuaTeks = `${log.join('\n')}${JSON.stringify(keadaan)}${JSON.stringify(l.daftar.muat())}`;
    expect(semuaTeks).not.toContain(HOST);
    expect(semuaTeks).not.toContain('KUNCIDB9');
    expect(log.some((x) => x.includes('Referer terisi otomatis'))).toBe(true);
  });
});

describe('kolom Referer otomatis', () => {
  test('isiRefererOtomatis hanya mengisi bila Referer kosong', async () => {
    const { isiRefererOtomatis } = await import('../../server/cctv/sumber-db');
    db.insert(cctv)
      .values([
        { id: 'p', nama: 'P' },
        { id: 'q', nama: 'Q', referer: 'https://milik.example.org' },
      ])
      .run();
    expect(isiRefererOtomatis('p', ASAL)).toBe(true);
    expect(isiRefererOtomatis('q', ASAL)).toBe(false);
    expect(isiRefererOtomatis('tidak-ada', ASAL)).toBe(false);
    const p = db.select().from(cctv).where(eq(cctv.id, 'p')).get();
    expect(p).toMatchObject({ referer: ASAL, origin: ASAL, refererOtomatis: true });
    expect(db.select().from(cctv).where(eq(cctv.id, 'q')).get()?.referer).toBe(
      'https://milik.example.org',
    );
  });
});
