import { describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type BarisKeputusan, keCsv } from '../../server/bayangan/log-keputusan';
import {
  GalatRingkas,
  jalankanCli,
  mdKriteria3,
  mdKriteria4,
  ringkasKriteria3,
  ringkasKriteria4,
  uraiCsv,
} from '../../tools/ringkas-uji-mvp';

const T0 = Date.UTC(2026, 11, 26, 8, 0, 0);

function baris(
  i: number,
  jenis: BarisKeputusan['jenis'],
  dipilih: string,
  tekanan: Record<string, number>,
  mpm = 12,
): BarisKeputusan {
  return {
    simpangId: 's1',
    waktu: T0 + i * 60_000,
    detikSimulasi: 100 + i * 30,
    mode: 'max-pressure',
    jenis,
    fasePrev: 'U',
    faseDipilih: dipilih,
    lamaHijauS: 20,
    tekanan,
    masukan: Object.fromEntries(
      Object.entries(tekanan).map(([a, v]) => [
        a,
        { masukTotal: 10, masukPerMenit: mpm, antrean: v },
      ]),
    ),
    alasan: 'uji, dengan koma',
  };
}

const logSintetis = keCsv([
  baris(0, 'tekanan', 'T', { U: 1, T: 6, S: 2, B: 0 }),
  baris(1, 'tekanan', 'S', { U: 1, T: 2, S: 5, B: 0 }),
  baris(2, 'pengaman-tunggu', 'B', { U: 3, T: 4, S: 2, B: 0 }),
  baris(3, 'tekanan', 'U', { U: 7, T: 6, S: 2, B: 0 }),
  baris(4, 'tekanan', 'T', { U: 1, T: 5, S: 9, B: 0 }),
]);

const iso = (i: number) => new Date(T0 + i * 60_000).toISOString();
const penilaian = (r: string[][]) =>
  [
    'waktu,kaki_dipilih,kaki_terpadat_menurut_pemilik,cocok,catatan',
    ...r.map((x) => x.join(',')),
  ].join('\r\n');

describe('uraiCsv', () => {
  test('kutip, koma di dalam sel, CRLF, dan baris kosong', () => {
    const r = uraiCsv('a,b\r\n"x, y","q""r"\r\n\r\n');
    expect(r).toEqual([
      ['a', 'b'],
      ['x, y', 'q"r'],
    ]);
  });
  test('kutip tidak tertutup -> galat Indonesia', () => {
    expect(() => uraiCsv('a,"b')).toThrow(/kutip/);
  });
});

describe('kriteria3', () => {
  test('persen cocok dan rincian per jenis', () => {
    const p = penilaian([
      [iso(0), 'T', 'T', 'ya', ''],
      [iso(1), 'S', 'T', 'tidak', 'motor tidak terdeteksi'],
      [iso(2), 'B', 'T', 'tidak', ''],
      [iso(3), 'U', 'U', 'YA', ''],
    ]);
    const h = ringkasKriteria3(logSintetis, p);
    expect(h.titik).toBe(4);
    expect(h.cocokYa).toBe(2);
    expect(h.persenCocok).toBe(50);
    expect(h.dilampauiTarget).toBe(false);
    expect(h.tidakDitemukanDiLog).toBe(0);
    expect(h.perJenis.tekanan.jumlah).toBe(3);
    expect(h.perJenis.tekanan.cocokYa).toBe(2);
    expect(h.perJenis['pengaman-tunggu'].jumlah).toBe(1);
    // pengaman tunggu memilih B (0) padahal terbesar T (4): tidak cocok dengan tekanan terbesar.
    expect(h.perJenis['pengaman-tunggu'].terbesar).toBe(0);
    // tekanan: T terbesar (ya), S terbesar... (S=5 > T=2: ya), U 7 terbesar (ya)
    expect(h.perJenis.tekanan.persenTerbesar).toBe(100);
    // seluruh log: 4 tekanan (kecuali baris 4 T dengan S=9: tidak terbesar), 1 pengaman
    expect(h.seluruhLog.jumlah).toBe(5);
    expect(h.seluruhLog.perJenis.tekanan.terbesar).toBe(3);
    expect(mdKriteria3(h)).toContain('bukan klaim akurasi');
  });

  test('titik tidak ketemu di log dan kaki beda dihitung', () => {
    const h = ringkasKriteria3(
      logSintetis,
      penilaian([
        [iso(0), 'U', 'T', 'ya', ''],
        ['2030-01-01T00:00:00Z', 'U', 'T', 'ya', ''],
      ]),
    );
    expect(h.tidakDitemukanDiLog).toBe(1);
    expect(h.kakiBedaDenganLog).toBe(1);
  });

  test('titik koma dari Excel dan waktu_ms diterima', () => {
    const p = [
      'waktu;kaki_dipilih;kaki_terpadat_menurut_pemilik;cocok;catatan',
      `${T0};T;T;ya;`,
    ].join('\n');
    expect(ringkasKriteria3(logSintetis, p).persenCocok).toBe(100);
  });

  test('CSV rusak atau kosong -> pesan Indonesia', () => {
    expect(() => ringkasKriteria3(logSintetis, '')).toThrow('kosong');
    expect(() => ringkasKriteria3(logSintetis, 'waktu,cocok\n1,ya')).toThrow(
      /tidak punya kolom: kaki_dipilih/,
    );
    expect(() =>
      ringkasKriteria3(logSintetis, penilaian([[iso(0), 'T', 'T', 'mungkin', '']])),
    ).toThrow(/harus "ya" atau "tidak"/);
    expect(() =>
      ringkasKriteria3(logSintetis, 'waktu,kaki_dipilih,kaki_terpadat_menurut_pemilik,cocok\n\n\n'),
    ).toThrow(/tidak berisi baris data/);
    expect(() => ringkasKriteria3('bukan,log\n1,2', penilaian([]))).toThrow(GalatRingkas);
  });
});

describe('kriteria4', () => {
  test('deterministik dan memuat label model', () => {
    const a = ringkasKriteria4(logSintetis);
    const b = ringkasKriteria4(logSintetis);
    expect(b).toEqual(a);
    expect(a.kaki).toEqual(['U', 'T', 'S', 'B']);
    expect(a.durasiS).toBe(120);
    expect(a.titikLog).toBe(5);
    expect(a.pemakaianPengamanTungguDiLog).toBe(1);
    // 12 kend/menit x 4 kaki x 120 dtk dari model kosong: antrean >= 0, selisih terdefinisi.
    expect(a.maxPressure.rataTotal).toBeGreaterThanOrEqual(0);
    expect(a.waktuTetap.rataTotal).toBeGreaterThan(0);
    expect(a.maxPressure.p95Total).toBeGreaterThanOrEqual(a.maxPressure.rataTotal);
    expect(a.waktuTetap.pengamanTunggu).toBe(0);
    const md = mdKriteria4(a);
    expect(md).toContain('arus jenuh 5100 kend/jam asumsi');
    expect(md).toContain('bukan lalu lintas nyata');
  });

  test('tanpa kedatangan: semua nol dan selisih null', () => {
    const csv = keCsv([
      baris(0, 'tekanan', 'T', { U: 0, T: 0 }, 0),
      baris(1, 'tekanan', 'U', { U: 0, T: 0 }, 0),
    ]);
    const h = ringkasKriteria4(csv);
    expect(h.maxPressure.rataTotal).toBe(0);
    expect(h.selisihPersen.total).toBeNull();
  });

  test('log kurang dari 2 baris atau detik tidak naik -> galat Indonesia', () => {
    expect(() => ringkasKriteria4(keCsv([baris(0, 'tekanan', 'T', { U: 1, T: 2 })]))).toThrow(
      /minimal 2 baris/,
    );
    const mundur = keCsv([
      baris(3, 'tekanan', 'T', { U: 1, T: 2 }),
      baris(1, 'tekanan', 'U', { U: 1, T: 2 }),
    ]);
    expect(() => ringkasKriteria4(mundur)).toThrow(/restart/);
  });
});

describe('CLI', () => {
  test('berkas nyata: keluaran json dan md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ringkas-uji-'));
    try {
      const log = join(dir, 'log.csv');
      writeFileSync(log, logSintetis);
      const j = JSON.parse(jalankanCli(['kriteria4', '--log', log, '--format', 'json']));
      expect(j.kaki).toEqual(['U', 'T', 'S', 'B']);
      expect(jalankanCli(['kriteria4', '--log', log])).toContain('# Ringkasan kriteria 4');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('opsi salah -> galat', () => {
    expect(() => jalankanCli([])).toThrow(/Pemakaian/);
    expect(() => jalankanCli(['kriteria4', '--format', 'xml', '--log', 'x'])).toThrow(/--format/);
    expect(() => jalankanCli(['kriteria4', '--log', '/tidak/ada.csv'])).toThrow(
      /tidak bisa dibaca/,
    );
    expect(() => jalankanCli(['kriteria3', '--log', '/tidak/ada.csv'])).toThrow(
      /--penilaian wajib/,
    );
  });
});
