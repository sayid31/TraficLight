import { afterEach, describe, expect, test } from 'bun:test';
import { AntreanBingkai, type FrameMentah } from '../../server/deteksi/sumber';
import {
  aturUkurUntukTes,
  formatBarisGlobal,
  formatBarisKamera,
  idAman,
  PenghitungKamera,
  PengukurGlobal,
  RegistriUkur,
  ringkasDurasi,
  ringkasSelang,
  ukurDiminta,
  ukurKamera,
} from '../../server/deteksi/ukur';

afterEach(() => aturUkurUntukTes({ aktif: null }));

describe('ukur: saklar', () => {
  test('hanya 1/true yang menyalakan', () => {
    expect(ukurDiminta({})).toBe(false);
    expect(ukurDiminta({ DETEKSI_UKUR: '0' })).toBe(false);
    expect(ukurDiminta({ DETEKSI_UKUR: '1' })).toBe(true);
    expect(ukurDiminta({ DETEKSI_UKUR: 'TRUE' })).toBe(true);
  });
  test('mati: tidak ada penghitung dan tidak ada log', () => {
    const baris: string[] = [];
    aturUkurUntukTes({ aktif: false, registri: new RegistriUkur((b) => baris.push(b)) });
    expect(ukurKamera('k1')).toBeNull();
    expect(baris).toEqual([]);
  });
  test('menyala: penghitung ada', () => {
    const reg = new RegistriUkur(() => {});
    aturUkurUntukTes({ aktif: true, registri: reg });
    expect(ukurKamera('k1')).not.toBeNull();
    reg.hentikanTimer();
  });
});

describe('ukur: jendela dan p95', () => {
  test('ringkas kosong dan p95', () => {
    expect(ringkasDurasi([])).toEqual({ n: 0, rata: 0, p95: 0 });
    const r = ringkasDurasi(Array.from({ length: 100 }, (_, i) => i + 1));
    expect(r.n).toBe(100);
    expect(r.rata).toBe(50.5);
    expect(r.p95).toBe(95);
  });
  test('jendela 10 dtk: counter per detik, lalu direset', () => {
    let t = 1000;
    const p = new PenghitungKamera('k1', () => t);
    p.tambah('deteksi', 30);
    p.catatDurasi('infer', 40);
    p.catatDurasi('infer', 60);
    p.setel('provider', 'dml');
    t += 10_000;
    const r = p.ambilRingkas();
    expect(r.detik).toBe(10);
    expect(r.hitung.deteksi).toBe(30);
    expect(r.durasi.infer?.rata).toBe(50);
    expect(r.label.provider).toBe('dml');
    t += 5000;
    const r2 = p.ambilRingkas();
    expect(r2.hitung.deteksi).toBeUndefined();
    expect(r2.durasi.infer).toBeUndefined();
    expect(r2.detik).toBe(5);
  });
  test('nilai tak sah diabaikan', () => {
    const p = new PenghitungKamera('k1', () => 0);
    p.catatDurasi('x', Number.NaN);
    p.catatDurasi('x', -1);
    p.tambah('y', 0);
    const r = p.ambilRingkas();
    expect(r.durasi.x).toBeUndefined();
    expect(r.hitung.y).toBeUndefined();
  });
});

describe('ukur: format', () => {
  test('baris kamera memuat angka dan id saja', () => {
    let t = 0;
    const p = new PenghitungKamera('cctv-1', () => t);
    p.tambah('sumber', 50);
    p.tambah('deteksi', 40);
    p.tambah('dibuangSumber', 3);
    p.catatDurasi('antre', 20);
    p.catatDurasi('panjang', 2);
    p.catatDurasi('infer', 100);
    p.catatDurasi('lacak', 4);
    p.setel('res', '1280x720');
    p.setel('provider', 'dml');
    p.setel('anggaran', '5');
    t = 10_000;
    const b = formatBarisKamera(p.ambilRingkas());
    expect(b).toContain('[ukur] kamera=cctv-1');
    expect(b).toContain('fpsSumber=5');
    expect(b).toContain('res=1280x720');
    expect(b).toContain('deteksi/s=4');
    expect(b).toContain('antreKolam=20ms(n=2)');
    expect(b).toContain('infer=100ms(p95 100)');
    expect(b).toContain('dibuang=3/0');
    expect(b).toContain('provider=dml');
    expect(b).toContain('anggaran=5');
    expect(b).not.toContain('\n');
  });
  test('tidak ada URL/kredensial: label disaring, id disamarkan', () => {
    const p = new PenghitungKamera('rtsp://admin:rahasia@10.0.0.1/s', () => 0);
    p.setel('provider', 'http://x?token=abc');
    p.setel('res', 'rtsp://u:p@h');
    const b = formatBarisKamera(p.ambilRingkas());
    expect(b).not.toContain('://');
    expect(b).not.toContain('@');
    expect(b).not.toContain('?');
    expect(idAman('a/b c')).toBe('a_b_c');
  });
  test('baris global', () => {
    const b = formatBarisGlobal({
      lagRataMs: 1.234,
      lagMaksMs: 20,
      cpuPersen: 12.5,
      cpuInti: 100,
      kameraBersesi: 4,
    });
    expect(b).toBe('[ukur] global lagLoop=1.2ms(maks 20) cpu=12.5%(inti 100%) kameraBersesi=4');
    expect(
      formatBarisGlobal({
        lagRataMs: 1.2,
        lagMaksMs: 20,
        cpuPersen: 12.5,
        cpuInti: 100,
        kameraBersesi: 4,
        mseKbpsTotal: 3600,
      }),
    ).toBe(
      '[ukur] global lagLoop=1.2ms(maks 20) cpu=12.5%(inti 100%) kameraBersesi=4 mseKbpsTotal=3600',
    );
  });
});

describe('ukur: registri dan global', () => {
  test('cetak: satu baris per kamera + satu global; lepas menghapus', () => {
    const baris: string[] = [];
    const reg = new RegistriUkur((b) => baris.push(b), Date.now, 3_600_000);
    reg.untuk('a').tambah('deteksi');
    reg.untuk('b');
    reg.setelGlobal('kameraBersesi', 2);
    reg.cetak();
    expect(baris.length).toBe(3);
    expect(baris[2]).toContain('[ukur] global');
    expect(baris[2]).toContain('kameraBersesi=2');
    reg.lepas('a');
    baris.length = 0;
    reg.cetak();
    expect(baris.length).toBe(2);
    reg.lepas('b');
    reg.hentikanTimer();
  });
  test('pengukur global menghasilkan angka terbatas', async () => {
    const g = new PengukurGlobal();
    g.mulai();
    const t0 = performance.now();
    while (performance.now() - t0 < 250) await new Promise((r) => setTimeout(r, 10));
    const r = g.ambil(null);
    g.berhenti();
    expect(Number.isFinite(r.lagRataMs)).toBe(true);
    expect(r.lagMaksMs).toBeGreaterThanOrEqual(0);
    expect(r.cpuInti).toBeGreaterThanOrEqual(0);
  });
});

describe('ukur: kedatangan frame sumber (Tahap 0b)', () => {
  test('frame rata 100 ms: tidak ada selang kecil dan tidak ada gelombang', () => {
    const p = new PenghitungKamera('k1', () => 0);
    for (let i = 0; i < 20; i++) p.catatFrameMasuk(1000 + i * 100);
    const r = p.ambilRingkas();
    expect(r.selang).toEqual({ n: 19, kecil10: 0, besar500: 0, maks: 100, median: 100 });
    expect(r.gelombang).toEqual({ n: 0, rata: 0, maks: 0 });
  });
  test('berombongan: 3 gelombang (40, 20, 10) dengan jeda 2 dtk', () => {
    const p = new PenghitungKamera('k1', () => 0);
    let t = 0;
    for (const ukuran of [40, 20, 10]) {
      for (let i = 0; i < ukuran; i++) {
        p.catatFrameMasuk(t);
        t += 2; // 2 ms antar frame dalam rombongan
      }
      t += 2000;
    }
    const r = p.ambilRingkas();
    expect(r.gelombang?.n).toBe(3);
    expect(r.gelombang?.maks).toBe(40);
    expect(r.gelombang?.rata).toBeCloseTo(70 / 3, 5);
    expect(r.selang?.kecil10).toBe(70 - 3);
    expect(r.selang?.besar500).toBe(2);
    expect(r.selang?.maks).toBeGreaterThan(2000);
    expect(r.selang?.median).toBe(2);
  });
  test('jendela direset; selang menyambung antar jendela', () => {
    const p = new PenghitungKamera('k1', () => 0);
    p.catatFrameMasuk(0);
    p.catatFrameMasuk(100);
    expect(p.ambilRingkas().selang?.n).toBe(1);
    p.catatFrameMasuk(300);
    const r2 = p.ambilRingkas();
    expect(r2.selang?.n).toBe(1);
    expect(r2.selang?.maks).toBe(200);
  });
  test('median genap dan p95 selang lewat durasi', () => {
    expect(ringkasSelang([10, 20, 30, 40]).median).toBe(25);
    expect(ringkasSelang([]).n).toBe(0);
    const p = new PenghitungKamera('k1', () => 0);
    for (let i = 1; i <= 100; i++) p.catatDurasi('tungguFrame', i);
    expect(p.ambilRingkas().durasi.tungguFrame?.p95).toBe(95);
  });
  test('format: kolom baru ada, satu baris, tanpa URL', () => {
    let t = 0;
    const p = new PenghitungKamera('cctv-1', () => t);
    for (let i = 0; i < 10; i++) p.catatFrameMasuk(i * 2);
    p.catatFrameMasuk(3000);
    p.catatDurasi('tungguFrame', 870);
    p.catatDurasi('tungguFrame', 1900);
    p.catatDurasi('tidur', 0);
    p.catatDurasi('putaran', 1000);
    p.catatDurasi('semuaDeteksi', 105);
    p.catatDurasi('rttWorker', 22);
    p.catatDurasi('umurFrame', 5);
    t = 10_000;
    const b = formatBarisKamera(p.ambilRingkas());
    expect(b).toContain('selang<10ms=9');
    expect(b).toContain('selang>500ms=1');
    expect(b).toContain('selangMax=2982ms');
    expect(b).toContain('gelombang=1(rata 10,maks 10)');
    expect(b).toContain('tungguFrame=1385ms(p95 1900)');
    expect(b).toContain('tidur=0ms');
    expect(b).toContain('putaran=1000ms(p95 1000)');
    expect(b).toContain('semuaDeteksi=105ms');
    expect(b).toContain('rttWorker=22ms');
    expect(b).toContain('umurFrame=5ms(p95 5)');
    expect(b).not.toContain('\n');
    expect(b).not.toContain('://');
  });
  test('tanpa data: kolom baru berisi "-"', () => {
    const b = formatBarisKamera(new PenghitungKamera('k', () => 0).ambilRingkas());
    expect(b).toContain('selang<10ms=- ');
    expect(b).toContain('gelombang=- ');
    expect(b).toContain('rttWorker=-');
  });
  test('saklar mati: tidak ada penghitung, jadi tidak ada yang mencatat', () => {
    aturUkurUntukTes({ aktif: false });
    expect(ukurKamera('k1')).toBeNull();
  });
});

describe('ukur: antrean memantau frame sebelum membuang', () => {
  test('frame yang dibuang tetap dihitung; tanpa pantau tidak ada panggilan', () => {
    const a = new AntreanBingkai(1, 'terbaru');
    const lihat: number[] = [];
    a.pantauMasuk = (ms) => lihat.push(ms);
    const fr = (seq: number): FrameMentah => ({
      pts: 0,
      lebar: 2,
      tinggi: 2,
      data: new Uint8Array(12),
      seq,
      diterimaMs: 1000 + seq,
    });
    for (let i = 0; i < 5; i++) a.push(fr(i));
    expect(a.dibuang).toBe(4);
    expect(lihat).toEqual([1000, 1001, 1002, 1003, 1004]);
    a.pantauMasuk = null;
    a.push(fr(9));
    expect(lihat.length).toBe(5);
  });
});
