/**
 * Impor sekali kamera berkas -> tabel `cctv`: idempoten, tanpa CSV, id bentrok, penanda, header awal Denpasar, dan
 * tidak ada alamat di log. Berkas sintetis di folder sementara; DB = DB tes sementara (preload), bukan storage/app.db.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { DaftarCctv } from '../../server/cctv/daftar';
import { imporKameraSekali, KUNCI_IMPOR_SELESAI } from '../../server/cctv/impor';
import { gantiLayananCctv, layananCctv } from '../../server/cctv/layanan';
import { sumberCctvDb } from '../../server/cctv/sumber-db';
import { db } from '../../server/db';
import { cctv, cctvMeta } from '../../server/db/schema';

const ATCS = 'https://atcs.denpasarkota.go.id';
const RAHASIA = 'rahasia-impor-42.example.org';
const CSV = [
  'kelompok,lokasi,no,id,nama,format,keterangan,url',
  `Magelang,Magelang,1,mgl-1,Simpang CSV Satu,HLS,ket-1,https://${RAHASIA}/a/index.m3u8?k=KUNCI1`,
  `Denpasar,Denpasar,2,denpasar-atcs-a1,Simpang Denpasar,HLS,,https://${RAHASIA}/b/index.m3u8`,
  `Lain,Lain,3,tak-dipilih,Simpang Tak Dipilih,HLS,,https://${RAHASIA}/c/index.m3u8`,
  `Lain,Lain,4,tanpa-url,Simpang Tanpa Url,HLS,,rusak`,
].join('\n');
const PILIHAN = {
  kamera: [
    { id: 'mgl-1', lokasi: 'Magelang kota', nama: 'Nama Pilihan Menang' },
    { id: 'denpasar-atcs-a1', lokasi: 'Denpasar', nama: 'Simpang Denpasar' },
    { id: 'tanpa-url', lokasi: 'X', nama: 'Simpang Tanpa Url' },
    { id: 'bukan-di-csv', lokasi: 'Y', nama: 'Simpang Bukan Di CSV' },
  ],
};

let dir = '';
const jalur = (n: string) => path.join(dir, n);
const opsi = (log?: (p: string) => void) => ({
  jalurCsv: () => jalur('urlcctv.csv'),
  jalurPilihan: () => jalur('pilihan.json'),
  log,
});
const bersih = () => {
  db.delete(cctv).run();
  db.delete(cctvMeta).run();
};

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'impor-cctv-'));
});
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
  bersih();
});
beforeEach(() => {
  bersih();
  writeFileSync(jalur('urlcctv.csv'), CSV);
  writeFileSync(jalur('pilihan.json'), JSON.stringify(PILIHAN));
});
afterEach(bersih);

const semua = () => db.select().from(cctv).all();

describe('imporKameraSekali', () => {
  test('mengimpor kamera pilihan (bukan seluruh CSV) dengan urutan dan id yang sama', () => {
    const h = imporKameraSekali(opsi());
    expect(h).toMatchObject({ diimpor: 4, bentrokDilewati: 0, sudahSelesai: false });
    const daftar = new DaftarCctv({ ...opsi(), db: sumberCctvDb }).muat();
    expect(daftar.kamera.map((k) => k.id)).toEqual([
      'mgl-1',
      'denpasar-atcs-a1',
      'tanpa-url',
      'bukan-di-csv',
    ]);
    const a = semua().find((r) => r.id === 'mgl-1');
    expect(a?.nama).toBe('Nama Pilihan Menang');
    expect(a?.kelompok).toBe('Magelang');
    expect(a?.keterangan).toBe('ket-1');
    expect(a?.url).toContain('KUNCI1');
    expect(a?.dijaga).toBe(false);
    // alamat bukan http(s) di CSV dan kamera tanpa baris CSV: url kosong
    expect(semua().find((r) => r.id === 'tanpa-url')?.url).toBe('');
    expect(semua().find((r) => r.id === 'bukan-di-csv')?.url).toBe('');
  });

  test('dijalankan dua kali: hasil sama, tanpa duplikat, penanda ada', () => {
    imporKameraSekali(opsi());
    const pertama = semua();
    const h2 = imporKameraSekali(opsi());
    expect(h2).toMatchObject({ sudahSelesai: true, diimpor: 0, bentrokDilewati: 0 });
    expect(semua()).toEqual(pertama);
    expect(
      db.select().from(cctvMeta).where(eq(cctvMeta.kunci, KUNCI_IMPOR_SELESAI)).all(),
    ).toHaveLength(1);
  });

  test('kamera Denpasar: Referer/Origin awal dari kolom; kamera lain kosong', () => {
    imporKameraSekali(opsi());
    const d = new DaftarCctv({ ...opsi(), db: sumberCctvDb });
    expect(d.headerDb('denpasar-atcs-a1')).toEqual({ referer: ATCS, origin: ATCS });
    expect(d.headerDb('mgl-1')).toBeNull();
  });

  test('tanpa CSV, impor kedua tidak mengembalikan kamera berkas yang dihapus dan tidak menghapus kamera ui', () => {
    rmSync(jalur('urlcctv.csv'));
    imporKameraSekali(opsi());
    db.delete(cctv).where(eq(cctv.id, 'bukan-di-csv')).run();
    db.insert(cctv)
      .values({ id: 'mgl-ui', nama: 'Dari UI', url: 'https://u.example.org/a.m3u8', dijaga: true })
      .run();
    // kamera ui yang id-nya sama dengan kamera pilihan: tidak boleh digantikan lagi setelah penanda ada
    db.delete(cctv).where(eq(cctv.id, 'mgl-1')).run();
    db.insert(cctv)
      .values({
        id: 'mgl-1',
        nama: 'Ui Bentrok',
        url: 'https://v.example.org/a.m3u8',
        dijaga: true,
      })
      .run();
    const h2 = imporKameraSekali(opsi());
    expect(h2).toMatchObject({ sudahSelesai: true, diimpor: 0, tambahanDigantikan: 0 });
    const ids = semua().map((r) => r.id);
    expect(ids).not.toContain('bukan-di-csv');
    expect(ids).toContain('mgl-ui');
    const bentrok = semua().find((r) => r.id === 'mgl-1');
    expect(bentrok).toMatchObject({ asalImpor: 'ui', nama: 'Ui Bentrok' });
  });

  test('CSV tidak ada: tetap impor dengan url kosong dan penanda; CSV muncul kemudian mengisi alamat', () => {
    rmSync(jalur('urlcctv.csv'));
    const h = imporKameraSekali(opsi());
    expect(h.diimpor).toBe(4);
    expect(semua().every((r) => r.url === '')).toBe(true);
    expect(db.select().from(cctvMeta).all()).toHaveLength(1);
    const d = new DaftarCctv({ ...opsi(), db: sumberCctvDb });
    expect(d.muat().kamera).toHaveLength(4);
    expect(d.urlUntuk('mgl-1')).toBeNull();

    writeFileSync(jalur('urlcctv.csv'), CSV);
    const h2 = imporKameraSekali(opsi());
    expect(h2.diimpor).toBe(0);
    expect(h2.urlDiisi).toBe(2); // mgl-1 dan denpasar-atcs-a1 (tanpa-url: alamat CSV tidak sah)
    expect(semua()).toHaveLength(4);
    expect(db.select().from(cctvMeta).all()).toHaveLength(1);
    expect(semua().find((r) => r.id === 'mgl-1')?.kelompok).toBe('Magelang');
  });

  test('pilihan tidak ada: tidak ada yang diimpor, tanpa penanda', () => {
    rmSync(jalur('pilihan.json'));
    expect(imporKameraSekali(opsi()).diimpor).toBe(0);
    expect(semua()).toHaveLength(0);
    expect(db.select().from(cctvMeta).all()).toHaveLength(0);
  });

  test('id bentrok dengan kamera tambahan (asal ui dari migrasi): berkas menang; ui lain tetap', () => {
    db.insert(cctv)
      .values([
        {
          id: 'mgl-1',
          nama: 'Tambahan Bentrok',
          url: 'https://x.example.org/a.m3u8',
          dijaga: true,
        },
        { id: 'ui-lain', nama: 'Tambahan Lain', url: 'https://y.example.org/a.m3u8', dijaga: true },
      ])
      .run();
    const h = imporKameraSekali(opsi());
    expect(h.tambahanDigantikan).toBe(1);
    expect(h.diimpor).toBe(4);
    const a = semua().find((r) => r.id === 'mgl-1');
    expect(a?.asalImpor).toBe('csv');
    expect(a?.dijaga).toBe(false);
    expect(a?.nama).toBe('Nama Pilihan Menang');
    const lain = semua().find((r) => r.id === 'ui-lain');
    expect(lain?.asalImpor).toBe('ui');
    // kamera dari UI tampil setelah kamera berkas
    const ids = new DaftarCctv({ ...opsi(), db: sumberCctvDb }).muat().kamera.map((k) => k.id);
    expect(ids.at(-1)).toBe('ui-lain');
    expect(ids).toHaveLength(5);
  });

  test('id sudah ada (bukan ui) dilewati dan dicatat; log tanpa alamat', () => {
    db.insert(cctv).values({ id: 'tanpa-url', nama: 'Sudah Ada', asalImpor: 'pilihan' }).run();
    const log: string[] = [];
    const h = imporKameraSekali(opsi((p) => log.push(p)));
    expect(h.bentrokDilewati).toBe(1);
    expect(semua().find((r) => r.id === 'tanpa-url')?.nama).toBe('Sudah Ada');
    const teks = log.join('\n');
    expect(teks).toContain('1 bentrok dilewati');
    expect(teks).not.toContain(RAHASIA);
    expect(teks).not.toContain('KUNCI1');
  });
});

describe('layananCctv() jalur boot bawaan', () => {
  const ENV = ['CCTV_CSV', 'CCTV_PILIHAN', 'CCTV_SUMBER'] as const;
  const awal = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  afterEach(() => {
    for (const k of ENV) {
      if (awal[k] === undefined) delete process.env[k];
      else process.env[k] = awal[k];
    }
    gantiLayananCctv(null);
  });

  test('impor sekali lalu daftar dari DB: kamera pilihan tampil, alamat terbaca server, tanpa bocor di daftar', () => {
    process.env.CCTV_CSV = jalur('urlcctv.csv');
    process.env.CCTV_PILIHAN = jalur('pilihan.json');
    delete process.env.CCTV_SUMBER;
    gantiLayananCctv(null);
    const l = layananCctv();
    const isi = l.daftar.muat();
    expect(isi.kamera.map((k) => k.id)).toEqual([
      'mgl-1',
      'denpasar-atcs-a1',
      'tanpa-url',
      'bukan-di-csv',
    ]);
    expect(l.daftar.urlUntuk('mgl-1')).toContain('KUNCI1');
    expect(l.daftar.headerDb('denpasar-atcs-a1')).toEqual({ referer: ATCS, origin: ATCS });
    expect(JSON.stringify(isi)).not.toContain(RAHASIA);
    expect(
      db.select().from(cctvMeta).where(eq(cctvMeta.kunci, KUNCI_IMPOR_SELESAI)).all(),
    ).toHaveLength(1);
    expect(layananCctv()).toBe(l); // singleton
  });
});
