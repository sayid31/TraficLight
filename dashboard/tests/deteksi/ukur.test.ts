import { afterEach, describe, expect, test } from 'bun:test';
import {
  aturUkurUntukTes,
  formatBarisGlobal,
  formatBarisKamera,
  idAman,
  PenghitungKamera,
  PengukurGlobal,
  RegistriUkur,
  ringkasDurasi,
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
