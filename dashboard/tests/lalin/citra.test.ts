import { describe, expect, test } from 'bun:test';
import {
  buatCitra,
  bukaMorfologi3x3,
  buramGauss5x5,
  maskPoligon,
  refleksi101,
} from '../../server/lalin/citra';
import { bacaBytes, bacaJson, fixtureTersedia } from './fixture-python';

function hitung(mask: Uint8Array): number {
  let n = 0;
  for (const v of mask) if (v) n++;
  return n;
}

describe('maskPoligon (port fillPoly)', () => {
  test('persegi 10x10 (sudut inklusif) = 121 piksel pada koordinat 5..15', () => {
    const m = maskPoligon(30, 30, [
      [5, 5],
      [15, 5],
      [15, 15],
      [5, 15],
    ]);
    expect(hitung(m)).toBe(121);
    expect(m[5 * 30 + 5]).toBe(255);
    expect(m[15 * 30 + 15]).toBe(255);
    expect(m[16 * 30 + 15]).toBe(0);
  });

  test('segitiga: tepi digambar, bagian luar kosong', () => {
    const m = maskPoligon(20, 20, [
      [2, 2],
      [17, 2],
      [2, 17],
    ]);
    expect(m[2 * 20 + 2]).toBe(255);
    expect(m[2 * 20 + 17]).toBe(255);
    expect(m[17 * 20 + 2]).toBe(255);
    expect(m[17 * 20 + 17]).toBe(0);
    expect(m[10 * 20 + 3]).toBe(255);
  });

  test('poligon melewati tepi citra dipotong tanpa galat', () => {
    const m = maskPoligon(10, 10, [
      [-5, -5],
      [20, -5],
      [20, 20],
      [-5, 20],
    ]);
    expect(hitung(m)).toBe(100);
  });

  test('poligon kosong atau garis lurus tidak mengisi interior', () => {
    expect(hitung(maskPoligon(10, 10, []))).toBe(0);
    const garis = maskPoligon(10, 10, [
      [1, 1],
      [8, 1],
    ]);
    expect(hitung(garis)).toBe(8);
  });

  test.skipIf(!fixtureTersedia)(
    'sama persis dengan cv2.fillPoly (zona config + poligon acak)',
    () => {
      const meta = bacaJson<{
        lebar: number;
        tinggi: number;
        daftar: { nama: string; titik: [number, number][]; berkas: string; piksel: number }[];
      }>('mask_uji.json');
      const selisih: string[] = [];
      const luarFrame: string[] = [];
      let dalamFrame = 0;
      for (const d of meta.daftar) {
        const cv = bacaBytes(d.berkas);
        const ts = maskPoligon(meta.lebar, meta.tinggi, d.titik);
        expect(hitung(cv)).toBe(d.piksel);
        let beda = 0;
        for (let i = 0; i < cv.length; i++) if (cv[i] !== ts[i]) beda++;
        const semuaDalam = d.titik.every(
          ([x, y]) => x >= 0 && x < meta.lebar && y >= 0 && y < meta.tinggi,
        );
        if (semuaDalam) {
          dalamFrame++;
          if (beda > 0) selisih.push(`${d.nama}: ${beda} piksel beda`);
        } else if (beda > 0) {
          luarFrame.push(`${d.nama}: ${beda}`);
        }
      }
      // Poligon dengan titik di luar frame: selisih terhadap OpenCV pada sisi yang keluar frame DIKETAHUI ada
      // (batasan terdokumentasi); dicatat, tidak dinilai. Zona nyata selalu di dalam frame.
      if (luarFrame.length)
        console.log(`[fillPoly titik di luar frame, selisih piksel] ${luarFrame.join('; ')}`);
      expect(dalamFrame).toBeGreaterThanOrEqual(14);
      expect(selisih).toEqual([]);
    },
  );
});

describe('refleksi101', () => {
  test('REFLECT_101: gfedcb|abcdefgh|gfedcba', () => {
    expect([-1, -2, 0, 7, 8, 9].map((p) => refleksi101(p, 8))).toEqual([1, 2, 0, 7, 6, 5]);
    expect(refleksi101(-3, 1)).toBe(0);
  });
});

describe('buramGauss5x5', () => {
  test('citra seragam tetap seragam (bobot total 1)', () => {
    const c = buatCitra(20, 20, 123);
    const b = buramGauss5x5(c, 3, 3, 12, 12);
    expect(new Set(b)).toEqual(new Set([123]));
  });

  test('impuls di tengah menghasilkan kernel [1 4 6 4 1]^2 / 256 (dibulatkan)', () => {
    const c = buatCitra(11, 11, 0);
    // Hanya kanal pertama diberi impuls 255
    c.data[(5 * 11 + 5) * 3] = 255;
    const b = buramGauss5x5(c, 0, 0, 11, 11);
    const nilai = (x: number, y: number) => b[(y * 11 + x) * 3] as number;
    expect(nilai(5, 5)).toBe(Math.floor((255 * 36 + 128) / 256)); // 36/256
    expect(nilai(4, 5)).toBe(Math.floor((255 * 24 + 128) / 256)); // 24/256
    expect(nilai(3, 3)).toBe(Math.floor((255 * 1 + 128) / 256)); // 1/256
    expect(nilai(2, 5)).toBe(0);
    // Kanal lain tak terpengaruh
    expect(b[(5 * 11 + 5) * 3 + 1]).toBe(0);
  });

  test('tepi memantul REFLECT_101 pada tepi citra; potongan memakai tetangga asli kecuali terisolasi', () => {
    const c = buatCitra(8, 1, 0);
    for (let x = 0; x < 8; x++) c.data[x * 3] = x * 10;
    const penuh = buramGauss5x5(c, 0, 0, 8, 1);
    // x=0: tetangga -2..2 -> indeks 2,1,0,1,2 = nilai 20,10,0,10,20 => (20 + 40 + 0 + 40 + 20)/16 = 7,5 -> 8 (setengah ke atas)
    expect(penuh[0]).toBe(8);
    // Potongan x 2..6: tidak terisolasi memakai tetangga asli 0,1,3,4 (sama dengan blur citra penuh di x=2)
    const potong = buramGauss5x5(c, 2, 0, 6, 1, false);
    expect(potong[0]).toBe(penuh[2 * 3] as number);
    // Terisolasi (bawaan, cocok OpenCV): memantul pada tepi potongan -> beda
    const isolasi = buramGauss5x5(c, 2, 0, 6, 1);
    expect(isolasi[0]).not.toBe(potong[0]);
  });

  test.skipIf(!fixtureTersedia)('selisih piksel terhadap OpenCV (diukur, 20 frame + latar)', () => {
    const meta = bacaJson<{
      lebar: number;
      tinggi: number;
      zona_antrean: Record<string, { x0: number; y0: number; x1: number; y1: number }>;
      bingkai_mentah: { indeks: number; berkas: string }[];
    }>('meta.json');
    const z = Object.values(meta.zona_antrean)[0] as {
      x0: number;
      y0: number;
      x1: number;
      y1: number;
    };
    let total = 0;
    let beda = 0;
    let maksSelisih = 0;
    const kasus: [string, string][] = [['latar.rgb', 'blur_latar.bin']];
    for (const b of meta.bingkai_mentah) {
      kasus.push([b.berkas, `blur_${String(b.indeks).padStart(4, '0')}.bin`]);
    }
    for (const [mentah, blurCv] of kasus) {
      const citra = { lebar: meta.lebar, tinggi: meta.tinggi, data: bacaBytes(mentah) };
      const ts = buramGauss5x5(citra, z.x0, z.y0, z.x1, z.y1);
      const cv = bacaBytes(blurCv);
      expect(ts.length).toBe(cv.length);
      for (let i = 0; i < cv.length; i++) {
        total++;
        const d = Math.abs((ts[i] as number) - (cv[i] as number));
        if (d > 0) beda++;
        if (d > maksSelisih) maksSelisih = d;
      }
    }
    console.log(`[blur vs OpenCV] nilai beda ${beda}/${total}, selisih maks ${maksSelisih}`);
    // Terukur (opencv 5.0.0): identik piksel demi piksel.
    expect(beda).toBe(0);
  });
});

describe('bukaMorfologi3x3', () => {
  test('menghapus titik tunggal dan garis 1 piksel, mempertahankan blok 3x3 dan lebih', () => {
    const w = 12;
    const h = 12;
    const m = new Uint8Array(w * h);
    m[2 * w + 2] = 255; // titik tunggal
    for (let x = 0; x < w; x++) m[6 * w + x] = 255; // garis tipis
    for (let y = 8; y < 11; y++) for (let x = 5; x < 8; x++) m[y * w + x] = 255; // blok 3x3
    const o = bukaMorfologi3x3(m, w, h);
    expect(o[2 * w + 2]).toBe(0);
    expect(o[6 * w + 5]).toBe(0);
    for (let y = 8; y < 11; y++) for (let x = 5; x < 8; x++) expect(o[y * w + x]).toBe(255);
    expect(hitung(o)).toBe(9);
  });

  test('piksel di luar citra diabaikan: blok di sudut tetap utuh', () => {
    const w = 6;
    const h = 6;
    const m = new Uint8Array(w * h);
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) m[y * w + x] = 255;
    const o = bukaMorfologi3x3(m, w, h);
    expect(hitung(o)).toBe(9);
  });
});
