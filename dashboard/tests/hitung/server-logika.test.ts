/**
 * Logika murni server "Hitung manual" (plan 2026-12-01 bagian D): gtKeCsv, cocokkanKejadian, validasi log,
 * uraian Range, sewa kunci, susunan hasil banding. Tanpa ffmpeg/ONNX/HTTP.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { uraiRange } from '../../server/api/latih';
import type { InfoSumber, SumberVideo } from '../../server/deteksi/sumber';
import { klipTerkunci } from '../../server/deteksi/tugas-berat';
import { cocokkanKejadian } from '../../server/hitung/cocok';
import { gtKeCsv, jepitWaktu } from '../../server/hitung/csv';
import { susunBanding } from '../../server/hitung/layanan';
import { buatSid, RE_SID, sapuSisaGt, validasiLog } from '../../server/hitung/log';
import { uraiProbeJson } from '../../server/hitung/probe';
import { PengelolaSewa } from '../../server/hitung/sewa';
import type { LogGt } from '../../server/hitung/tipe';
import type { HasilUkurKlip } from '../../server/hitung/ukur-klip';
import { ukurKlip } from '../../server/hitung/ukur-klip';
import { type Kejadian, parseGt, ringkasMenit } from '../../server/hitung/ukur-logika';
import { bangunKonfigKlipUji } from '../../tools/impor-penanda-klip-uji';

const SID = 's20261204-101500-ab12';
const KLIP = 'magelang_20261201-1715';
const perJenis = (o: Partial<Record<string, number>> = {}) => ({
  motor: 0,
  mobil: 0,
  bus: 0,
  truk: 0,
  sepeda: 0,
  becak: 0,
  bentor: 0,
  ...o,
});
const logDasar = (o: Partial<LogGt> = {}): LogGt => ({
  versi: 1,
  klip: KLIP,
  sid: SID,
  jenis: 'utama',
  revisi: 3,
  sumberWaktu: 'rvfc',
  klipInfo: { fps: 30, lebar: 1280, tinggi: 574, durasi: 150 },
  penanda: { kameraId: 'lt-a', nomor: 2 },
  kejadian: [],
  sampelAntre: [],
  catatanKlip: '',
  ...o,
});
const kej = (n: number, t: number, jenis: string, tipe: string) => ({
  n,
  t,
  jenis,
  tipe,
  kecepatan: 1,
});

describe('gtKeCsv', () => {
  test('7 jenis x tiap menit dengan nol eksplisit, kolom sesuai PANDUAN B, dapat dibaca parseGt', () => {
    const log = logDasar({
      kejadian: [
        kej(0, 5, 'motor', 'masuk'),
        kej(1, 6, 'motor', 'masuk'),
        kej(2, 7, 'mobil', 'masuk_sisi'),
        kej(3, 61, 'motor', 'keluar'),
        kej(4, 59.99, 'bus', 'keluar'),
      ] as never,
      sampelAntre: [
        { menit: 0, t: 30, perJenis: perJenis({ motor: 4, mobil: 1 }), catatan: 'ramai, hujan' },
      ],
      catatanKlip: 'klip uji',
    });
    const csv = gtKeCsv(log);
    const baris = csv.trim().split('\n');
    expect(baris[0]).toBe('klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan');
    expect(baris).toHaveLength(1 + 3 * 7); // 150 dtk = 3 menit
    const g = parseGt(csv);
    expect(g.adaMasukSisi).toBe(true);
    const sel = (m: number, j: string) => g.baris.find((b) => b.menit === m && b.jenis === j);
    expect(sel(0, 'motor')).toMatchObject({ masuk: 2, masukSisi: 0, keluar: 0, antre: 4 });
    expect(sel(0, 'mobil')).toMatchObject({ masuk: 0, masukSisi: 1, antre: 1 });
    expect(sel(0, 'bus')).toMatchObject({ keluar: 1, antre: 0 });
    expect(sel(1, 'motor')).toMatchObject({ keluar: 1, antre: null });
    expect(sel(2, 'sepeda')).toMatchObject({ masuk: 0, masukSisi: 0, keluar: 0 });
    expect(sel(0, 'motor')?.catatan).toContain('klip: klip uji');
    expect(sel(0, 'motor')?.catatan).toContain('antre: ramai, hujan');
    expect(sel(2, 'motor')?.catatan).toContain('menit parsial'); // 120..150 dtk
    expect(sel(0, 'motor')?.catatan).not.toContain('parsial');
  });

  test('t dijepit ke [0, durasi): kejadian di durasi masuk menit terakhir', () => {
    const log = logDasar({
      klipInfo: { fps: 30, lebar: 1, tinggi: 1, durasi: 60 },
      kejadian: [kej(0, 60, 'motor', 'masuk'), kej(1, -3, 'motor', 'masuk')] as never,
    });
    expect(jepitWaktu(60, 60)).toBeLessThan(60);
    const g = parseGt(gtKeCsv(log));
    expect(g.baris).toHaveLength(7);
    expect(g.baris.find((b) => b.jenis === 'motor')?.masuk).toBe(2);
  });

  test('sampel antre menit di luar durasi memperpanjang menit; catatan dikutip', () => {
    const log = logDasar({
      klipInfo: { fps: 30, lebar: 1, tinggi: 1, durasi: 60 },
      sampelAntre: [{ menit: 1, t: 90, perJenis: perJenis({ motor: 2 }), catatan: 'a "b", c' }],
    });
    const csv = gtKeCsv(log);
    expect(csv.trim().split('\n')).toHaveLength(1 + 2 * 7);
    expect(parseGt(csv).baris.find((b) => b.menit === 1 && b.jenis === 'motor')?.catatan).toContain(
      'a "b", c',
    );
  });
});

describe('cocokkanKejadian', () => {
  const e = (t: number, jenis: string, tipe = 'masuk') => ({ t, jenis, tipe }) as never;
  test('cocok, hilang, lebih, salah_jenis dan median selisih', () => {
    const gt = [e(10, 'motor'), e(20, 'motor'), e(30, 'mobil'), e(40, 'bus', 'keluar')];
    const mesin = [e(10.5, 'motor'), e(31, 'truk'), e(50, 'motor'), e(99, 'sepeda', 'keluar')];
    const h = cocokkanKejadian(gt, mesin);
    expect(h.jumlah).toEqual({ cocok: 1, hilang: 2, lebih: 2, salah_jenis: 1 });
    const sj = h.kejadian.find((k) => k.kategori === 'salah_jenis');
    expect(sj).toMatchObject({ jenis: 'mobil', jenisMesin: 'truk', tipe: 'masuk' });
    expect(h.medianSelisih).toBe(0.5);
    expect(h.kejadian.every((k, i, a) => i === 0 || (a[i - 1] as { t: number }).t <= k.t)).toBe(
      true,
    );
  });

  test('toleransi tepat 2 dtk cocok, 2,1 dtk tidak; satu mesin tidak dipakai dua GT', () => {
    expect(cocokkanKejadian([e(10, 'motor')], [e(12, 'motor')]).jumlah.cocok).toBe(1);
    expect(cocokkanKejadian([e(10, 'motor')], [e(12.1, 'motor')]).jumlah.cocok).toBe(0);
    const h = cocokkanKejadian([e(10, 'motor'), e(11, 'motor')], [e(10.6, 'motor')]);
    expect(h.jumlah).toMatchObject({ cocok: 1, hilang: 1, lebih: 0 });
    // pasangan terdekat didahulukan: mesin 10.6 lebih dekat ke GT 11 (0.4) daripada GT 10 (0.6)
    expect(h.kejadian.find((k) => k.kategori === 'cocok')?.t).toBe(11);
  });

  test('tipe berbeda tidak dipasangkan; kosong aman', () => {
    expect(cocokkanKejadian([e(10, 'motor', 'masuk')], [e(10, 'motor', 'keluar')]).jumlah).toEqual({
      cocok: 0,
      hilang: 1,
      lebih: 1,
      salah_jenis: 0,
    });
    const k = cocokkanKejadian([], []);
    expect(k.kejadian).toEqual([]);
    expect(k.medianSelisih).toBeNull();
  });
});

describe('validasiLog', () => {
  const sah = () =>
    JSON.parse(JSON.stringify(logDasar({ kejadian: [kej(0, 5, 'motor', 'masuk')] as never })));
  test('log sah lolos dan field tak dikenal dibuang', () => {
    const m = { ...sah(), aneh: 1 };
    const v = validasiLog(m, KLIP, SID);
    expect(v.kejadian).toHaveLength(1);
    expect('aneh' in v).toBe(false);
  });
  test.each([
    [
      'versi',
      (m: Record<string, unknown>) => {
        m.versi = 2;
      },
    ],
    [
      'klip',
      (m: Record<string, unknown>) => {
        m.klip = 'lain_20261201-1715';
      },
    ],
    [
      'sid',
      (m: Record<string, unknown>) => {
        m.sid = 's20261204-101500-ffff';
      },
    ],
    [
      'jenis',
      (m: Record<string, unknown>) => {
        m.jenis = 'x';
      },
    ],
    [
      'sumberWaktu',
      (m: Record<string, unknown>) => {
        m.sumberWaktu = 'x';
      },
    ],
    [
      'n ganda',
      (m: Record<string, unknown>) => {
        (m.kejadian as unknown[]).push(kej(0, 6, 'motor', 'masuk'));
      },
    ],
    [
      'jenis kejadian',
      (m: Record<string, unknown>) => {
        Object.assign((m.kejadian as Array<Record<string, unknown>>)[0] ?? {}, { jenis: 'pikap' });
      },
    ],
    [
      'tipe',
      (m: Record<string, unknown>) => {
        Object.assign((m.kejadian as Array<Record<string, unknown>>)[0] ?? {}, { tipe: 'x' });
      },
    ],
    [
      't NaN',
      (m: Record<string, unknown>) => {
        Object.assign((m.kejadian as Array<Record<string, unknown>>)[0] ?? {}, { t: Number.NaN });
      },
    ],
    [
      't negatif',
      (m: Record<string, unknown>) => {
        Object.assign((m.kejadian as Array<Record<string, unknown>>)[0] ?? {}, { t: -1 });
      },
    ],
    [
      'durasi',
      (m: Record<string, unknown>) => {
        (m.klipInfo as Record<string, unknown>).durasi = 0;
      },
    ],
    [
      'sampel pecahan',
      (m: Record<string, unknown>) => {
        m.sampelAntre = [{ menit: 0, t: 30, perJenis: { motor: 1.5 } }];
      },
    ],
    [
      'kejadian bukan larik',
      (m: Record<string, unknown>) => {
        m.kejadian = {};
      },
    ],
  ])('menolak %s', (_n, ubah) => {
    const m = sah();
    ubah(m);
    expect(() => validasiLog(m, KLIP, SID)).toThrow(/Log tidak valid/);
  });
  test('sampel tanpa jenis tertentu dianggap 0', () => {
    const m = sah();
    m.sampelAntre = [{ menit: 0, t: 30, perJenis: { motor: 2 } }];
    expect(validasiLog(m, KLIP, SID).sampelAntre[0]?.perJenis).toEqual(perJenis({ motor: 2 }));
  });
});

describe('validasiLog: awalZona dan otomatis (opsional)', () => {
  const sah = () => JSON.parse(JSON.stringify(logDasar()));
  test('log lama tanpa awalZona tetap valid dan hasilnya tanpa kunci awalZona', () => {
    const v = validasiLog(sah(), KLIP, SID);
    expect('awalZona' in v).toBe(false);
  });
  test('awalZona sah dipertahankan; jenis kosong dianggap 0; null = tidak ada', () => {
    const m = sah();
    m.awalZona = { perJenis: { motor: 4 }, dilewati: true };
    expect(validasiLog(m, KLIP, SID).awalZona).toEqual({
      perJenis: perJenis({ motor: 4 }),
      dilewati: true,
    });
    m.awalZona = null;
    expect('awalZona' in validasiLog(m, KLIP, SID)).toBe(false);
  });
  test('sampel otomatis true dipertahankan', () => {
    const m = sah();
    m.sampelAntre = [{ menit: 0, t: 30, perJenis: { motor: 1 }, otomatis: true }];
    expect(validasiLog(m, KLIP, SID).sampelAntre[0]?.otomatis).toBe(true);
  });
  test.each([
    ['awalZona bukan objek', (m: Record<string, unknown>) => (m.awalZona = 5)],
    [
      'awalZona.perJenis negatif',
      (m: Record<string, unknown>) => (m.awalZona = { perJenis: { motor: -1 } }),
    ],
    [
      'awalZona.perJenis pecahan',
      (m: Record<string, unknown>) => (m.awalZona = { perJenis: { motor: 1.5 } }),
    ],
    ['awalZona tanpa perJenis', (m: Record<string, unknown>) => (m.awalZona = {})],
    [
      'awalZona.dilewati bukan boolean',
      (m: Record<string, unknown>) => (m.awalZona = { perJenis: {}, dilewati: 'ya' }),
    ],
    [
      'otomatis bukan boolean',
      (m: Record<string, unknown>) =>
        (m.sampelAntre = [{ menit: 0, t: 30, perJenis: {}, otomatis: 'ya' }]),
    ],
  ])('menolak %s', (_n, ubah) => {
    const m = sah();
    ubah(m);
    expect(() => validasiLog(m, KLIP, SID)).toThrow(/Log tidak valid/);
  });
  test('CSV: sampel otomatis ikut sebagai antre detik ke-30 (aturan lama tetap)', () => {
    const log = logDasar({
      sampelAntre: [{ menit: 0, t: 30, perJenis: perJenis({ motor: 3 }), otomatis: true }],
      awalZona: { perJenis: perJenis() },
    });
    const baris = gtKeCsv(log).split('\n');
    expect(baris[1]).toContain(',3,');
  });
});

describe('sid dan Range', () => {
  test('buatSid cocok regex', () => {
    expect(RE_SID.test(buatSid(Date.UTC(2026, 11, 4, 10, 15, 0)))).toBe(true);
    expect(buatSid(Date.UTC(2026, 11, 4, 10, 15, 0)).startsWith('s20261204-101500-')).toBe(true);
  });
  test('uraiRange', () => {
    expect(uraiRange(null, 100)).toBeNull();
    expect(uraiRange('items=0-1', 100)).toBeNull();
    expect(uraiRange('bytes=0-9', 100)).toEqual({ awal: 0, akhir: 9 });
    expect(uraiRange('bytes=90-', 100)).toEqual({ awal: 90, akhir: 99 });
    expect(uraiRange('bytes=90-500', 100)).toEqual({ awal: 90, akhir: 99 });
    expect(uraiRange('bytes=-10', 100)).toEqual({ awal: 90, akhir: 99 });
    expect(uraiRange('bytes=-500', 100)).toEqual({ awal: 0, akhir: 99 });
    expect(uraiRange('bytes=100-', 100)).toBe('tidak-sah');
    expect(uraiRange('bytes=0-1,5-6', 100)).toBe('tidak-sah');
    expect(uraiRange('bytes=5-2', 100)).toBe('tidak-sah');
    expect(uraiRange('bytes=-', 100)).toBe('tidak-sah');
    expect(uraiRange('bytes=a-b', 100)).toBe('tidak-sah');
  });
});

describe('PengelolaSewa', () => {
  const sewa: PengelolaSewa[] = [];
  afterEach(() => {
    for (const s of sewa.splice(0)) s.lepasSemua();
  });
  test('pasang mengunci klip, lepas membuka, kedaluwarsa melepas, perpanjang menunda', async () => {
    const s = new PengelolaSewa(60);
    sewa.push(s);
    const k = 'sewa-uji_20261204-1015';
    s.pasang(k, SID);
    expect(klipTerkunci(k)).toBe(true);
    expect(s.ada(k)).toBe(true);
    await Bun.sleep(40);
    s.pasang(k, SID); // perpanjang, tetap satu kunci
    await Bun.sleep(40);
    expect(klipTerkunci(k)).toBe(true);
    s.lepas(SID);
    expect(klipTerkunci(k)).toBe(false);
    s.pasang(k, SID);
    await Bun.sleep(120);
    expect(klipTerkunci(k)).toBe(false);
    expect(s.ada(k)).toBe(false);
  });
});

describe('uraiProbeJson', () => {
  test('membaca codec, ukuran, fps, durasi', () => {
    const h = uraiProbeJson(
      JSON.stringify({
        streams: [
          {
            codec_name: 'h264',
            width: 1280,
            height: 574,
            avg_frame_rate: '30000/1001',
            duration: '60.0',
          },
        ],
        format: { duration: '60.1' },
      }),
    );
    expect(h).toMatchObject({ codec: 'h264', lebar: 1280, tinggi: 574, durasi: 60 });
    expect(h?.fps).toBeCloseTo(29.97, 2);
    expect(uraiProbeJson('bukan json')).toBeNull();
    expect(uraiProbeJson('{"streams":[]}')).toBeNull();
  });
});

describe('susunBanding', () => {
  const mk = (
    kejadian: Kejadian[],
    sampel: Map<number, Record<string, number>>,
    dur: number,
  ): HasilUkurKlip => ({
    frame: 10,
    info: {} as never,
    stride: 3,
    fpsVideo: 30,
    fpsEfektif: 10,
    durasiKlipDetik: dur,
    durasiProsesDetik: 1,
    dibatalkan: false,
    varian: [
      {
        nama: 'sisi-nyala',
        masukSisi: true,
        tabel: ringkasMenit(kejadian, sampel, dur),
        kejadian,
        total: { masukGaris: 0, masukSisi: 0, masukTepi: 0, keluar: 0 },
        antreAkhir: {},
      },
    ],
  });
  const m = (
    detik: number,
    arah: 'masuk' | 'keluar',
    via: 'garis' | 'sisi' | 'tepi',
    jenis: string,
  ): Kejadian => ({
    detik,
    menit: Math.floor(detik / 60),
    arah,
    via,
    jenis,
    id: 1,
    zona: 'z',
  });
  test('tabel grid penuh, antre, kategori, jenis di luar 7 jenis dihitung terpisah', () => {
    const log = logDasar({
      klipInfo: { fps: 30, lebar: 1, tinggi: 1, durasi: 120 },
      kejadian: [
        kej(0, 10, 'motor', 'masuk'),
        kej(1, 70, 'mobil', 'keluar'),
        kej(2, 80, 'bus', 'masuk_sisi'),
      ] as never,
      sampelAntre: [{ menit: 0, t: 30, perJenis: perJenis({ motor: 3 }) }],
    });
    const h = susunBanding(
      log,
      mk(
        [
          m(10.4, 'masuk', 'garis', 'motor'),
          m(70.2, 'keluar', 'garis', 'mobil'),
          m(81, 'masuk', 'sisi', 'bus'),
          m(90, 'masuk', 'garis', 'lainnya'),
          m(100, 'masuk', 'tepi', 'pikap'),
        ],
        new Map([[0, { motor: 2 }]]),
        120,
      ),
      Date.UTC(2026, 11, 4),
    );
    expect(h.keadaan).toBe('selesai');
    expect(h.tabel).toHaveLength(2 * 7 * 3);
    const sel = (mn: number, j: string, t: string) =>
      h.tabel.find((x) => x.menit === mn && x.jenis === j && x.tipe === t);
    expect(sel(0, 'motor', 'masuk')).toMatchObject({ gt: 1, mesin: 1 });
    expect(sel(1, 'bus', 'masuk_sisi')).toMatchObject({ gt: 1, mesin: 1 });
    expect(sel(1, 'mobil', 'masuk_sisi')).toMatchObject({ gt: 0, mesin: 1 }); // pikap via tepi -> mobil, masuk_sisi
    expect(h.diluarJenis).toBe(1);
    expect(h.antre?.find((a) => a.menit === 0 && a.jenis === 'motor')).toMatchObject({
      gt: 3,
      mesin: 2,
    });
    expect(h.antre).toHaveLength(7);
    expect(h.kejadian.filter((k) => k.kategori === 'cocok')).toHaveLength(3);
    expect(h.kejadian.filter((k) => k.kategori === 'lebih')).toHaveLength(1);
    expect(h.revisiLog).toBe(3);
    expect(h.stride).toBe(3);
    expect(h.catatan).toContain('Indikatif');
  });
});

describe('sapuSisaGt', () => {
  test('hanya menghapus *.tmp di gt/<klip>/', () => {
    const d = mkdtempSync(join(tmpdir(), 'gt-sapu-'));
    try {
      mkdirSync(join(d, 'gt', KLIP), { recursive: true });
      writeFileSync(join(d, 'gt', KLIP, `${SID}.json`), '{}');
      writeFileSync(join(d, 'gt', KLIP, `${SID}.json.1.abc.tmp`), '{');
      expect(sapuSisaGt(d)).toBe(1);
      expect(readdirSync(join(d, 'gt', KLIP))).toEqual([`${SID}.json`]);
      expect(sapuSisaGt(join(d, 'tidak-ada'))).toBe(0);
    } finally {
      rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('ukurKlip (sumber dan detektor palsu)', () => {
  test('mengembalikan dua varian, frame terhitung, batal menghentikan', async () => {
    const konfig = bangunKonfigKlipUji(
      readFileSync(join(import.meta.dir, '../../../riset/asset/config.json'), 'utf8'),
    );
    const buatSumber = (n: number): SumberVideo => {
      const info = {
        label: 'x',
        status: 'baru',
        lebar: 64,
        tinggi: 36,
        fps: 30,
        dibuang: 0,
        sambungUlang: 0,
        tertinggalMs: 0,
        galatTerakhir: null,
      } as InfoSumber;
      return {
        info,
        async buka() {
          info.status = 'berjalan';
        },
        async *bingkai() {
          for (let i = 0; i < n; i++)
            yield {
              pts: i / 10,
              lebar: 64,
              tinggi: 36,
              data: new Uint8Array(64 * 36 * 3),
              seq: i,
              diterimaMs: 0,
            };
        },
        async tutup() {
          info.status = 'ditutup';
        },
      };
    };
    const hasil = await ukurKlip({
      sumber: buatSumber(5),
      stride: 3,
      fpsVideo: 30,
      deteksi: async () => ({ dets: [], inferMs: 0 }),
      konfig,
      latar: async () => null,
      dedup: true,
    });
    expect(hasil.frame).toBe(5);
    expect(hasil.fpsEfektif).toBe(10);
    expect(hasil.varian.map((v) => v.nama)).toEqual(['sisi-nyala', 'sisi-mati']);
    expect(hasil.varian[0]?.kejadian).toEqual([]);
    expect(hasil.dibatalkan).toBe(false);
    const n = { v: 0 };
    const b = await ukurKlip({
      sumber: buatSumber(50),
      stride: 3,
      fpsVideo: 30,
      deteksi: async () => ({ dets: [], inferMs: 0 }),
      konfig,
      latar: async () => null,
      dedup: true,
      varian: [true],
      batal: () => n.v >= 3,
      progres: (f) => {
        n.v = f;
      },
    });
    expect(b.frame).toBeLessThan(10);
    expect(b.dibatalkan).toBe(true);
    expect(b.varian).toHaveLength(1);
  });
});
