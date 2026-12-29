import { describe, expect, test } from 'bun:test';
import {
  ByteTrack,
  type Deteksi,
  iou,
  KONFIG_BYTETRACK_PADAT,
} from '../../../server/lalin/pelacak/bytetrack';
import { cocokkan, penugasanOptimal } from '../../../server/lalin/pelacak/hungarian';
import { keadaanKotak, koreksi, mulai, prediksi } from '../../../server/lalin/pelacak/kalman';

function det(cx: number, cy: number, skor = 0.9, w = 40, h = 80, kelas = 'mobil'): Deteksi {
  return { kotak: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], skor, kelas };
}

/** PRNG deterministik untuk data uji. */
function acak(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function bruteForce(c: number[][]): number {
  const n = c.length;
  const m = c[0]?.length ?? 0;
  let terbaik = Number.POSITIVE_INFINITY;
  const pakai = new Array<boolean>(m).fill(false);
  const rec = (i: number, total: number, terpasang: number) => {
    const wajib = Math.min(n, m);
    if (i === n) {
      if (terpasang === wajib) terbaik = Math.min(terbaik, total);
      return;
    }
    // baris i tidak dipasangkan (hanya bila n > m)
    if (n > m) rec(i + 1, total, terpasang);
    for (let j = 0; j < m; j++) {
      if (pakai[j]) continue;
      pakai[j] = true;
      rec(i + 1, total + (c[i]?.[j] as number), terpasang + 1);
      pakai[j] = false;
    }
  };
  rec(0, 0, 0);
  return terbaik;
}

describe('penugasanOptimal', () => {
  test('sama dengan brute force pada matriks kecil acak (persegi dan persegi panjang)', () => {
    const r = acak(7);
    for (let kasus = 0; kasus < 200; kasus++) {
      const n = 1 + Math.floor(r() * 6);
      const m = 1 + Math.floor(r() * 6);
      const c = Array.from({ length: n }, () =>
        Array.from({ length: m }, () => Math.floor(r() * 20) / 4),
      );
      const p = penugasanOptimal(c);
      expect(p.length).toBe(Math.min(n, m));
      expect(new Set(p.map((x) => x[0])).size).toBe(p.length);
      expect(new Set(p.map((x) => x[1])).size).toBe(p.length);
      const total = p.reduce((s, [i, j]) => s + (c[i]?.[j] as number), 0);
      expect(total).toBeCloseTo(bruteForce(c), 9);
    }
  });

  test('kasus kosong', () => {
    expect(penugasanOptimal([])).toEqual([]);
    expect(penugasanOptimal([[]])).toEqual([]);
  });

  test('cocokkan menghormati ambang dan melaporkan sisa', () => {
    const r = cocokkan(
      [
        [0.1, 0.95],
        [0.95, 0.95],
      ],
      0.9,
    );
    expect(r.pasangan).toEqual([[0, 0]]);
    expect(r.barisTakCocok).toEqual([1]);
    expect(r.kolomTakCocok).toEqual([1]);
    const kosong = cocokkan([], 0.9, 0, 3);
    expect(kosong.kolomTakCocok).toEqual([0, 1, 2]);
  });

  test('cocokkan setara lap.lapjv(cost_limit): satu pasangan bagus mengalahkan dua pasangan pas-pasan', () => {
    // Diperiksa dengan lap 0.5.14: lapjv([[0.1,0.85],[0.2,0.95]], extend_cost=True, cost_limit=0.9) -> x=[0,-1]
    expect(
      cocokkan(
        [
          [0.1, 0.85],
          [0.2, 0.95],
        ],
        0.9,
      ).pasangan,
    ).toEqual([[0, 0]]);
    // lapjv([[0.1,0.85,0.3]], ..., 0.9) -> x=[0]
    expect(cocokkan([[0.1, 0.85, 0.3]], 0.9).pasangan).toEqual([[0, 0]]);
    // dua pasangan sah yang jumlah (ambang - biaya)-nya lebih besar tetap dipilih
    expect(
      cocokkan(
        [
          [0.1, 0.3],
          [0.2, 0.95],
        ],
        0.9,
      ).pasangan,
    ).toEqual([
      [0, 1],
      [1, 0],
    ]);
  });

  test('cocokkan sama dengan brute force tujuan lapjv pada matriks acak', () => {
    const r = acak(11);
    for (let kasus = 0; kasus < 200; kasus++) {
      const n = 1 + Math.floor(r() * 5);
      const m = 1 + Math.floor(r() * 5);
      const c = Array.from({ length: n }, () => Array.from({ length: m }, () => r()));
      const ambang = 0.6;
      // brute force: maksimalkan jumlah (ambang - biaya) atas pencocokan parsial sah
      let terbaik = 0;
      const pakai = new Array<boolean>(m).fill(false);
      const rec = (i: number, nilai: number) => {
        if (i === n) {
          terbaik = Math.max(terbaik, nilai);
          return;
        }
        rec(i + 1, nilai);
        for (let j = 0; j < m; j++) {
          const v = c[i]?.[j] as number;
          if (pakai[j] || v > ambang) continue;
          pakai[j] = true;
          rec(i + 1, nilai + ambang - v);
          pakai[j] = false;
        }
      };
      rec(0, 0);
      const h = cocokkan(c, ambang);
      const nilai = h.pasangan.reduce((s, [i, j]) => s + ambang - (c[i]?.[j] as number), 0);
      expect(nilai).toBeCloseTo(terbaik, 9);
      expect(h.pasangan.every(([i, j]) => (c[i]?.[j] as number) <= ambang)).toBe(true);
    }
  });
});

describe('Kalman', () => {
  test('kecepatan dipelajari dan prediksi mengikuti gerak', () => {
    let s = mulai(det(100, 100).kotak);
    for (let i = 1; i <= 15; i++) {
      s = prediksi(s);
      s = koreksi(s, det(100 + 5 * i, 100).kotak);
    }
    const p = keadaanKotak(prediksi(s));
    const cx = (p[0] + p[2]) / 2;
    expect(Math.abs(cx - (100 + 5 * 16))).toBeLessThan(2);
    expect(s.rerata[4]).toBeGreaterThan(3);
  });
});

describe('ByteTrack', () => {
  test('nilai bawaan sama dengan riset/asset/bytetrack_padat.yaml', () => {
    expect(KONFIG_BYTETRACK_PADAT).toMatchObject({
      trackHighThresh: 0.1,
      trackLowThresh: 0.05,
      newTrackThresh: 0.1,
      trackBuffer: 30,
      matchThresh: 0.9,
      fuseScore: false,
    });
  });

  test('objek lurus mempertahankan ID', () => {
    const t = new ByteTrack();
    const ids = new Set<number>();
    for (let f = 0; f < 40; f++) {
      const out = t.perbarui([det(100 + 6 * f, 200)]);
      expect(out.length).toBe(1);
      ids.add(out[0]?.id as number);
      expect(out[0]?.umur).toBe(f + 1);
    }
    expect(ids.size).toBe(1);
  });

  test('dua objek bersilangan tidak bertukar ID', () => {
    const t = new ByteTrack();
    let idA = 0;
    let idB = 0;
    for (let f = 0; f < 40; f++) {
      // A: kiri ke kanan; B: kanan ke kiri, beda y sedikit; berpapasan di f=20.
      const a = det(100 + 10 * f, 200 + 0.5 * f, 0.9, 40, 80);
      const b = det(500 - 10 * f, 230 - 0.5 * f, 0.9, 40, 80);
      const out = t.perbarui([a, b]);
      expect(out.length).toBe(2);
      expect(new Set(out.map((o) => o.id)).size).toBe(2);
      if (f === 0) {
        idA = out[0]?.id as number;
        idB = out[1]?.id as number;
      }
      const cxA = (out.find((o) => o.id === idA)?.kotak[0] as number) + 20;
      const cxB = (out.find((o) => o.id === idB)?.kotak[0] as number) + 20;
      expect(Math.abs(cxA - a.kotak[0] - 20)).toBeLessThan(15);
      expect(Math.abs(cxB - b.kotak[0] - 20)).toBeLessThan(15);
    }
  });

  test('oklusi singkat dalam buffer: ID tetap', () => {
    const t = new ByteTrack();
    let id = 0;
    for (let f = 0; f < 10; f++) id = t.perbarui([det(100 + 4 * f, 200)])[0]?.id as number;
    for (let f = 10; f < 20; f++) expect(t.perbarui([])).toEqual([]);
    const out = t.perbarui([det(100 + 4 * 20, 200)]);
    expect(out.length).toBe(1);
    expect(out[0]?.id).toBe(id);
  });

  test('hilang lebih lama dari buffer: ID baru dan track lama dihapus', () => {
    const t = new ByteTrack();
    let id = 0;
    for (let f = 0; f < 5; f++) id = t.perbarui([det(100, 200)])[0]?.id as number;
    // frame ke-31 tanpa deteksi: ditandai dihapus, tetapi (seperti ByteTrack asli) baru dibuang frame berikutnya
    for (let f = 0; f < 31; f++) t.perbarui([]);
    expect(t.jumlahTrackTersimpan).toBe(1);
    t.perbarui([]);
    expect(t.jumlahTrackTersimpan).toBe(0);
    // muncul lagi: lahir sebagai 'baru', baru keluar setelah cocok di frame berikutnya.
    expect(t.perbarui([det(100, 200)])).toEqual([]);
    const out = t.perbarui([det(100, 200)]);
    expect(out.length).toBe(1);
    expect(out[0]?.id).not.toBe(id);
  });

  test('track yang baru ditandai dihapus masih bisa hidup lagi SATU frame; bila hilang lagi langsung dibuang', () => {
    const t = new ByteTrack();
    let id = 0;
    for (let f = 0; f < 5; f++) id = t.perbarui([det(100, 200)])[0]?.id as number;
    for (let f = 0; f < 31; f++) t.perbarui([]);
    const out = t.perbarui([det(100, 200)]);
    expect(out.map((o) => o.id)).toEqual([id]);
    t.perbarui([]); // hilang lagi: pernah ditandai dihapus -> dibuang (seperti sub_stracks(lost, removed))
    expect(t.jumlahTrackTersimpan).toBe(0);
  });

  test('duplikat terlacak vs hilang (IoU > 0,85): yang lebih muda dibuang', () => {
    // Ambang tahap 1 dibuat ketat supaya deteksi yang bergeser 3 px (IoU 0,86) tidak cocok dengan track lama.
    const u = new ByteTrack({ matchThresh: 0.01 });
    for (let f = 0; f < 6; f++) u.perbarui([det(100, 200)]);
    u.perbarui([]); // id 1 hilang (umur 5)
    // track baru (umur 0) lahir hampir berimpit dengan id 1 yang hilang -> duplikat, yang muda dibuang
    expect(u.perbarui([det(103, 200)])).toEqual([]);
    expect(u.jumlahTrackTersimpan).toBe(1);
    // tanpa track hilang di dekatnya, track baru tetap disimpan
    u.perbarui([det(600, 200)]);
    expect(u.jumlahTrackTersimpan).toBe(2);
  });

  test('deteksi berlebar/tinggi nol diabaikan', () => {
    const t = new ByteTrack();
    expect(t.perbarui([{ kotak: [10, 10, 10, 50], skor: 0.9, kelas: 'motor' }])).toEqual([]);
    expect(t.jumlahTrackTersimpan).toBe(0);
  });

  test('batas buffer diskalakan frameRate', () => {
    expect(new ByteTrack({ frameRate: 15 }).batasHilang).toBe(15);
    expect(new ByteTrack().batasHilang).toBe(30);
  });

  test('deteksi skor rendah menyelamatkan track (tahap kedua)', () => {
    const t = new ByteTrack({ trackHighThresh: 0.5, newTrackThresh: 0.5, trackLowThresh: 0.1 });
    let id = 0;
    for (let f = 0; f < 8; f++) id = t.perbarui([det(100 + 3 * f, 200, 0.9)])[0]?.id as number;
    for (let f = 8; f < 14; f++) {
      const out = t.perbarui([det(100 + 3 * f, 200, 0.3)]);
      expect(out.length).toBe(1);
      expect(out[0]?.id).toBe(id);
      expect(out[0]?.skor).toBe(0.3);
    }
    // tanpa tahap kedua (skor di bawah low) track tidak ikut
    expect(t.perbarui([det(100 + 3 * 14, 200, 0.05)])).toEqual([]);
  });

  test('track baru hanya dari skor >= new_track_thresh', () => {
    const t = new ByteTrack({ trackHighThresh: 0.1, newTrackThresh: 0.4 });
    for (let f = 0; f < 5; f++) expect(t.perbarui([det(100, 200, 0.3)])).toEqual([]);
    expect(t.jumlahTrackTersimpan).toBe(0);
    // skor di bawah low tidak pernah ikut
    const u = new ByteTrack();
    expect(u.perbarui([det(100, 200, 0.04)])).toEqual([]);
    expect(u.jumlahTrackTersimpan).toBe(0);
  });

  test('track dari frame bukan-pertama butuh konfirmasi; yang tak terulang dibuang', () => {
    const t = new ByteTrack();
    t.perbarui([det(100, 100)]);
    expect(t.perbarui([det(100, 100), det(400, 300)]).map((o) => o.id)).toEqual([1]);
    expect(t.perbarui([det(100, 100)]).map((o) => o.id)).toEqual([1]); // 'baru' (id 2) dibuang
    expect(t.jumlahTrackTersimpan).toBe(1);
    const t2 = new ByteTrack();
    t2.perbarui([det(100, 100)]);
    t2.perbarui([det(100, 100), det(400, 300)]);
    expect(t2.perbarui([det(100, 100), det(400, 300)]).map((o) => o.id)).toEqual([1, 2]);
  });

  test('tidak ada ID ganda dalam satu frame (banyak objek acak)', () => {
    const r = acak(3);
    const t = new ByteTrack();
    const objek = Array.from({ length: 30 }, () => ({
      x: r() * 1200,
      y: r() * 500,
      vx: r() * 6 - 3,
      vy: r() * 4 - 2,
    }));
    for (let f = 0; f < 60; f++) {
      const ds = objek.map((o) => det(o.x + o.vx * f, o.y + o.vy * f, 0.2 + r() * 0.7, 30, 30));
      const out = t.perbarui(ds);
      expect(new Set(out.map((o) => o.id)).size).toBe(out.length);
    }
  });

  test('determinisme: dua kali jalan memberi hasil sama', () => {
    const jalankan = () => {
      const r = acak(11);
      const t = new ByteTrack();
      const log: unknown[] = [];
      for (let f = 0; f < 50; f++) {
        const ds: Deteksi[] = [];
        for (let i = 0; i < 12; i++) {
          if (r() < 0.9)
            ds.push(det(60 * i + 4 * f + r() * 3, 100 + 10 * i + r() * 3, 0.05 + r() * 0.9));
        }
        log.push(t.perbarui(ds, f * 3));
      }
      return JSON.stringify(log);
    };
    expect(jalankan()).toBe(jalankan());
  });

  test('seq yang melompat dipakai untuk menghitung lama hilang', () => {
    const t = new ByteTrack();
    t.perbarui([det(100, 200)], 0);
    t.perbarui([det(100, 200)], 1);
    t.perbarui([], 2);
    t.perbarui([], 40); // > buffer: ditandai dihapus (dibuang pada pembukuan frame berikutnya)
    expect(t.jumlahTrackTersimpan).toBe(1);
    t.perbarui([], 41);
    expect(t.jumlahTrackTersimpan).toBe(0);
  });

  test('IoU dasar', () => {
    expect(iou([0, 0, 10, 10], [0, 0, 10, 10])).toBe(1);
    expect(iou([0, 0, 10, 10], [20, 20, 30, 30])).toBe(0);
    expect(iou([0, 0, 10, 10], [5, 0, 15, 10])).toBeCloseTo(1 / 3, 9);
  });

  test('kinerja: 100 frame x 50 deteksi', () => {
    const r = acak(5);
    const objek = Array.from({ length: 50 }, () => ({
      x: r() * 1200,
      y: r() * 500,
      vx: r() * 4 - 2,
      vy: r() * 2 - 1,
    }));
    const t = new ByteTrack();
    const mulaiMs = performance.now();
    for (let f = 0; f < 100; f++) {
      t.perbarui(objek.map((o) => det(o.x + o.vx * f, o.y + o.vy * f, 0.1 + r() * 0.8, 30, 30)));
    }
    const msPerFrame = (performance.now() - mulaiMs) / 100;
    console.log(`[kinerja] ByteTrack: ${msPerFrame.toFixed(3)} ms/frame (50 deteksi)`);
    expect(msPerFrame).toBeLessThan(20);
  });
});
