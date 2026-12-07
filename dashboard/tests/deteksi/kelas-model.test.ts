/** Pemetaan kelas model (COCO 80 vs kelas sendiri) dan pascaolah keluaran [1,4+nc,N] palsu. Tanpa model nyata. */
import { describe, expect, test } from 'bun:test';
import {
  bacaMetadataOnnx,
  kelasDariEnv,
  PETA_COCO,
  tentukanPeta,
  uraiNamaMetadata,
} from '../../server/deteksi/kelas-model';
import { hitungLetterbox, pascaolahKeluaran } from '../../server/deteksi/mesin-ort';

/** [1, 4+nc, N]: anchor {cx,cy,w,h, skor per indeks kelas}. */
function keluaran(nc: number, anchor: { b: number[]; s: Record<number, number> }[], n = 20) {
  const out = new Float32Array((4 + nc) * n);
  anchor.forEach((a, i) => {
    a.b.forEach((v, c) => {
      out[c * n + i] = v;
    });
    for (const [k, v] of Object.entries(a.s)) out[(4 + Number(k)) * n + i] = v;
  });
  return { out, dims: [1, 4 + nc, n] as const };
}
const lb = hitungLetterbox(960, 448, 448, 960); // identitas
const A = { b: [100, 100, 20, 20], s: {} as Record<number, number> };

describe('pascaolah kelas sendiri', () => {
  test('[1,8,N] (4 kelas rencana): kotak + id internal benar, urut skor', () => {
    const { out, dims } = keluaran(4, [
      { ...A, s: { 0: 0.9 } }, // motor
      { b: [300, 200, 40, 40], s: { 1: 0.8 } }, // mobil
      { b: [500, 200, 60, 60], s: { 3: 0.7 } }, // truk
    ]);
    const d = pascaolahKeluaran(out, dims, lb, 960, 448, { conf: 0.1, peta: tentukanPeta(4).peta });
    expect(d).toHaveLength(18);
    expect(d.slice(0, 6)).toEqual([90, 90, 110, 110, Math.fround(0.9), 3]);
    expect(d[11]).toBe(2);
    expect(d[17]).toBe(7);
  });

  test('[1,11,N] (7 kelas): sepeda/becak/bentor dipetakan ke id baru', () => {
    const { out, dims } = keluaran(7, [
      { ...A, s: { 4: 0.9 } },
      { b: [300, 200, 40, 40], s: { 5: 0.8 } },
      { b: [500, 200, 60, 60], s: { 6: 0.7 } },
    ]);
    const d = pascaolahKeluaran(out, dims, lb, 960, 448, { conf: 0.1, peta: tentukanPeta(7).peta });
    expect([d[5], d[11], d[17]]).toEqual([1, 100, 101]);
  });

  test('kelas tak dikenal dibuang; daftar nama dilaporkan', () => {
    const h = tentukanPeta(3, { env: ['motor', 'orang', 'truk'] });
    expect(h.takDikenal).toEqual(['orang']);
    const { out, dims } = keluaran(3, [
      { ...A, s: { 1: 0.9 } },
      { b: [300, 200, 40, 40], s: { 2: 0.8 } },
    ]);
    const d = pascaolahKeluaran(out, dims, lb, 960, 448, { conf: 0.1, peta: h.peta });
    expect(d).toHaveLength(6);
    expect(d[5]).toBe(7);
  });

  test('84 saluran: sama seperti COCO lama (hanya 2/3/5/7, id tidak berubah, tanpa peta)', () => {
    const { out, dims } = keluaran(80, [
      { ...A, s: { 2: 0.9 } },
      { b: [300, 200, 40, 40], s: { 1: 0.95 } }, // sepeda COCO: tetap dibuang
      { b: [500, 200, 60, 60], s: { 7: 0.7 } },
      { b: [700, 200, 60, 60], s: { 0: 0.9 } }, // orang
    ]);
    const lama = pascaolahKeluaran(out, dims, lb, 960, 448, { conf: 0.1 });
    const baru = pascaolahKeluaran(out, dims, lb, 960, 448, {
      conf: 0.1,
      peta: tentukanPeta(80, { env: ['x'] }).peta,
    });
    expect(lama.filter((_, i) => i % 6 === 5)).toEqual([2, 7]);
    expect(baru).toEqual(lama);
    expect(tentukanPeta(80).peta).toBe(PETA_COCO);
  });
});

describe('tentukanPeta / metadata', () => {
  test('prioritas metadata > env > rencana; galat bila nama tak ada atau jumlah beda', () => {
    expect(
      tentukanPeta(4, { metadata: ['mobil', 'motor', 'bus', 'truk'], env: ['x'] }).peta.get(0),
    ).toBe(2);
    expect(tentukanPeta(4, { env: ['truk', 'bus', 'motor', 'mobil'] }).sumber).toBe('env');
    expect(tentukanPeta(4).sumber).toBe('rencana');
    expect(() => tentukanPeta(5)).toThrow(/DETEKSI_KELAS/);
    expect(() => tentukanPeta(4, { env: ['motor'] })).toThrow(/tidak sama/);
    expect(() => tentukanPeta(2, { env: ['a', 'b'] })).toThrow(/tidak ada kelas/);
  });

  test('kelasDariEnv dan alias nama COCO', () => {
    expect(kelasDariEnv(' motor, mobil ')).toEqual(['motor', 'mobil']);
    expect(kelasDariEnv('')).toBeNull();
    expect(tentukanPeta(2, { env: ['Car', 'bicycle'] }).peta.get(1)).toBe(1);
  });

  test('uraiNamaMetadata membaca repr dict Ultralytics', () => {
    expect(uraiNamaMetadata("{0: 'motor', 1: 'mobil', 2: 'bus'}")).toEqual([
      'motor',
      'mobil',
      'bus',
    ]);
    expect(uraiNamaMetadata('{}')).toBeNull();
    expect(uraiNamaMetadata("{0: 'a', 2: 'c'}")).toBeNull(); // berlubang
  });

  test('bacaMetadataOnnx: metadata_props (field 14) dari protobuf ModelProto', () => {
    const enc = new TextEncoder();
    const ent = (k: string, v: string) => {
      const kb = enc.encode(k);
      const vb = enc.encode(v);
      return [0x0a, kb.length, ...kb, 0x12, vb.length, ...vb];
    };
    const e1 = ent('names', "{0: 'motor', 1: 'mobil'}");
    const e2 = ent('imgsz', '[448, 960]');
    const graf = [0x3a, 3, 1, 2, 3]; // field 7 (graph), panjang 3: harus dilewati
    const data = new Uint8Array([
      0x08,
      0x08, // ir_version = 8
      ...graf,
      0x72,
      e1.length,
      ...e1, // field 14, wire 2
      0x72,
      e2.length,
      ...e2,
    ]);
    const m = bacaMetadataOnnx(data);
    expect(m.names).toBe("{0: 'motor', 1: 'mobil'}");
    expect(uraiNamaMetadata(m.names as string)).toEqual(['motor', 'mobil']);
    expect(bacaMetadataOnnx(new Uint8Array([0xff, 0xff]))).toEqual({});
  });
});
