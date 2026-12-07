// SPIKE 2c: paritas TS vs Python (ONNX yang sama, tanpa pelacak) pada 20 frame fixture. Jalankan: bun run paritas.ts <H>
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Mesin } from './mesin.ts';

const H = Number(process.argv[2] ?? '448');
const akar = resolve(import.meta.dir, '..', '..', '..');
const fx = resolve(akar, 'dashboard', 'storage', 'fixture');
const meta = JSON.parse(readFileSync(resolve(fx, 'meta.json'), 'utf8'));
const py = JSON.parse(
  readFileSync(resolve(import.meta.dir, 'hasil', `paritas-py-${H}.json`), 'utf8'),
) as Record<string, number[][]>;
const m = new Mesin({
  model: resolve(akar, 'dashboard', 'storage', 'model', `yolo26s-${H}x960.onnx`),
  H,
  intra: 8,
});
await m.muat();

function iou(a: number[], b: number[]) {
  const x1 = Math.max(a[0], b[0]),
    y1 = Math.max(a[1], b[1]),
    x2 = Math.min(a[2], b[2]),
    y2 = Math.min(a[3], b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
  return u > 0 ? i / u : 0;
}
let nPy = 0,
  nTs = 0,
  cocok90 = 0,
  cocok50 = 0,
  dalam15 = 0,
  maxSelisihSkor = 0;
const bingkai = meta.bingkai_mentah as { indeks: number; berkas: string }[];
for (const b of bingkai) {
  const buf = readFileSync(resolve(fx, b.berkas));
  const rgb = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const r = await m.deteksi(rgb, meta.lebar, meta.tinggi);
  const ts: number[][] = [];
  for (let i = 0; i < r.dets.length; i += 6) ts.push(r.dets.slice(i, i + 6));
  const p = py[String(b.indeks)];
  nPy += p.length;
  nTs += ts.length;
  if (Math.abs(ts.length - p.length) <= Math.max(2, 0.15 * p.length)) dalam15++;
  for (const k of p) {
    let terbaik = 0;
    let skorT = 0;
    for (const t of ts) {
      if (t[5] !== k[5]) continue;
      const v = iou(k, t);
      if (v > terbaik) {
        terbaik = v;
        skorT = t[4];
      }
    }
    if (terbaik >= 0.9) {
      cocok90++;
      maxSelisihSkor = Math.max(maxSelisihSkor, Math.abs(skorT - k[4]));
    }
    if (terbaik >= 0.5) cocok50++;
  }
}
const ringkas = {
  H,
  frame: bingkai.length,
  kotakPython: nPy,
  kotakTs: nTs,
  frameDalam15Atau2Persen: +((100 * dalam15) / bingkai.length).toFixed(1),
  kotakPythonCocokIoU90Persen: +((100 * cocok90) / nPy).toFixed(1),
  kotakPythonCocokIoU50Persen: +((100 * cocok50) / nPy).toFixed(1),
  selisihSkorMaksPadaPasangan90: +maxSelisihSkor.toFixed(4),
};
writeFileSync(
  resolve(import.meta.dir, 'hasil', `paritas-${H}.json`),
  JSON.stringify(ringkas, null, 1),
);
console.log(JSON.stringify(ringkas));
await m.lepas();
