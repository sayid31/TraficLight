/**
 * Banding resolusi pada SATU sesi live pendek (maks 40 dtk) kamera CCTV (30 Nov 2026, plan matangkan-satu-kaki).
 * Frame yang SAMA diberikan ke semua model (satu per satu), jadi kotak per frame bisa dibandingkan langsung. Frame
 * hanya ada di memori: tidak disimpan ke disk, tidak ditampilkan. Keluaran hanya angka; alamat CCTV tidak pernah
 * dicetak. Karena frame dijarangkan (fpsMaks) dan 4 model jalan berurutan, statistik pelacakan (track unik, lintas)
 * TIDAK bermakna dan tidak dilaporkan.
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/banding-resolusi-live.ts [--kamera <id>] [--detik 40]
 *            [--fps 1] [--model <berkas.onnx> ...]
 * Penanda dari penanda aktif kamera di SQLite (hanya dibaca); tanpa penanda: zona = seluruh frame.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DaftarCctv } from '../server/cctv/daftar';
import { Hls } from '../server/deteksi/hls';
import { SAMBUNG_LIVE } from '../server/deteksi/pengelola';
import { keKonfigPython } from '../server/lalin/konfig';
import { versiAktif } from '../server/penanda/layanan';
import { type Det, JalurUkur, tanpaPasangan } from './banding-resolusi';

const DIR = path.resolve(import.meta.dir, '..');
const arg = (nama: string): string[] => {
  const a = process.argv.slice(2);
  const h: string[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] === nama && a[i + 1]) h.push(a[++i] as string);
  return h;
};

const kameraId = arg('--kamera')[0] ?? 'magelang-atcs-cctv-simpang-cacaban-timur';
const detik = Math.min(40, Number(arg('--detik')[0] ?? 40));
const fps = Number(arg('--fps')[0] ?? 1);
const intra = Number(arg('--intra')[0] ?? 8);
const model = arg('--model').length
  ? arg('--model')
  : ['448x960', '576x960', '576x1280', '640x1280'].map((u) =>
      path.join(DIR, 'storage', 'model', `yolo26s-${u}-nms.onnx`),
    );

const daftar = new DaftarCctv({
  jalurCsv: () => process.env.CCTV_CSV?.trim() || path.resolve(DIR, '../urlcctv.csv'),
  jalurPilihan: () => path.resolve(DIR, 'storage/cctv-pilihan.json'),
});
const url = daftar.urlUntuk(kameraId);
if (!url) {
  console.error('kamera tidak ada atau alamat belum tersedia');
  process.exit(1);
}
const sumber = Hls({
  url,
  label: kameraId,
  fpsMaks: fps,
  kapasitas: 1,
  kebijakan: 'terbaru',
  sambung: SAMBUNG_LIVE,
});
const penanda = (() => {
  try {
    return versiAktif(kameraId)?.konfig ?? null;
  } catch {
    return null;
  }
})();

try {
  await sumber.buka();
  const { lebar, tinggi } = sumber.info;
  console.log(
    `sumber ${lebar}x${tinggi}, penanda ${penanda ? 'ada' : 'tidak ada'}, ${detik} dtk, fps ${fps}`,
  );
  const cfg = penanda
    ? keKonfigPython(penanda, { lebar, tinggi })
    : {
        lines: [],
        zones: [
          {
            name: 'seluruh frame antrean',
            points: [
              [0, 0],
              [lebar, 0],
              [lebar, tinggi],
              [0, tinggi],
            ],
          },
        ],
      };
  const jalur = model.map((m) => new JalurUkur(m, cfg as never, lebar, tinggi, intra));
  for (const j of jalur) await j.muat();
  const mulai = Date.now();
  try {
    for await (const f of sumber.bingkai()) {
      for (const j of jalur) await j.proses(f.data, f.lebar, f.tinggi);
      if (Date.now() - mulai > detik * 1000) break;
    }
  } finally {
    await sumber.tutup();
    for (const j of jalur) await j.lepas();
  }
  const acuan = jalur[0];
  if (!acuan) throw new Error('tanpa model');
  const ambang = acuan.persentilKecil();
  const hasil = jalur.map((j) => {
    const { trackUnik: _t, lintasGaris: _l, ...r } = j.ringkas(ambang);
    return {
      ...r,
      ...(j !== acuan
        ? {
            tanpaPasanganDiAcuanPerFrame: tanpaPasangan(
              j.perFrame as Det[][],
              acuan.perFrame as Det[][],
            ),
            acuanTanpaPasanganDiIniPerFrame: tanpaPasangan(
              acuan.perFrame as Det[][],
              j.perFrame as Det[][],
            ),
          }
        : {}),
    };
  });
  mkdirSync(path.join(DIR, 'storage', 'resolusi'), { recursive: true });
  writeFileSync(
    path.join(DIR, 'storage', 'resolusi', 'banding-live.json'),
    JSON.stringify(
      { dibuat: new Date().toISOString(), kamera: kameraId, sumber: `${lebar}x${tinggi}`, hasil },
      null,
      2,
    ),
  );
  for (const h of hasil) console.log(JSON.stringify(h));
} finally {
  await sumber.tutup().catch(() => {});
}
process.exit(0);
