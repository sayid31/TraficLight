/**
 * Uji kesetaraan 3e tingkat 2 (ujung ke ujung) + penguraian sumber selisih (plan 2026-11-25 C(3)).
 *
 * HANYA `riset/asset/clip_60s.mp4` (stride 3), `riset/asset/config.json`, `riset/asset/latar.png` (semua hanya dibaca). Pembanding =
 * fixture Python `storage/fixture/keluaran_python.jsonl` (yolo26s.pt, conf 0,1, bytetrack_padat.yaml). Ini
 * kesetaraan TS vs Python, BUKAN akurasi (tidak ada hitungan manual).
 *
 * Langkah (hasil antara disimpan di `storage/kesetaraan/`, di-ignore git; dipakai ulang kecuali `--ulang`):
 *   1. Jalur TS: ffmpeg (BerkasVideo, stride 3) -> ONNX 448x960 (MesinOrt, conf 0,1) -> `mentah_onnx.jsonl`;
 *      antrean piksel TS (MesinLalin + latar.png) per frame -> `antrean_ts.jsonl`.
 *   2. Python (bila `.venv` ada, kecuali `--tanpa-python`): `tools/python/kesetaraan_3e.py mentah` (deteksi `.pt`
 *      sebelum pelacak + pelacak Ultralytics) dan `lacak` (pelacak Ultralytics pada deteksi ONNX).
 *   3. Varian pelacakan -> `MesinLalin` (penanda = konversi riset/asset/config.json seperti alat impor C(2)):
 *        A  fixture (pt + pelacak Python)            = tingkat 1, harus sama persis
 *        B  pt + pelacak TS                           -> efek pelacak
 *        C  onnx + pelacak Python                     -> efek detektor
 *        D  onnx + pelacak TS (jalur TS penuh)        -> tingkat 2 (dinilai dengan toleransi)
 *        E  pt bebas-NMS (`nms=False`, kepala sama dengan ONNX) + pelacak Python -> efek pilihan kepala model;
 *           D vs E = kesetaraan TS dengan Python berkepala sama.
 *      Fixture Python memakai `.pt` dengan NMS luar (kepala one2many, bawaan Ultralytics 8.4.210). Kepala ONNX
 *      dipilih dengan `--kepala nms|e2e` (bawaan env DETEKSI_KEPALA, lalu `nms`): `nms` = `yolo26s-448x960-nms.onnx`
 *      (kepala mentah + NMS TS, setara `.pt`); `e2e` = model bebas-NMS lama (kepala one2one, perbedaan model).
 *      Berkas hasil kepala nms berakhiran `_nms` (mis. `ringkasan-3e_nms.json`); hasil e2e memakai nama lama.
 *   4. Ringkasan JSON `storage/kesetaraan/ringkasan-3e[_nms].json` + tabel singkat di konsol.
 *   Env DETEKSI_DEDUP (bawaan nyala seperti pengelola live): nyala = varian D memakai lapisan anti-kotak-ganda
 *   (`server/lalin/dedup.ts`) + varian D0 tanpa dedup, ringkasan `ringkasan-3e-dedup[_nms].json`; `0` = perilaku
 *   lama (harus setara Python).
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/kesetaraan-3e.ts [--ulang] [--tanpa-python] [--intra 8]
 *            [--kepala nms|e2e]
 * Butuh FFMPEG_PATH (atau ffmpeg di PATH). Toleransi (plan deteksi 3e): hitungan +-10% atau +-2 kendaraan; jumlah
 * rata-rata di zona +-15%; antrean rata-rata +-2 poin persen (dan per frame +-1 pita dicatat).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BerkasVideo } from '../server/deteksi/berkas';
import { jalurFfmpeg } from '../server/deteksi/ffmpeg';
import { KELAS_NAMA, MesinOrt } from '../server/deteksi/mesin-ort';
import { jalurModelKepala, type Kepala, kepalaDariEnv } from '../server/deteksi/nms';
import { keDeteksi, putarUlang, RantaiLacak } from '../server/deteksi/putar-ulang';
import { type Citra, citraDariBytes } from '../server/lalin/citra';
import { dedupDariEnv } from '../server/lalin/dedup';
import { type KonfigKamera, type KonfigPython, keKonfigPython } from '../server/lalin/konfig';
import { MesinLalin } from '../server/lalin/mesin';
import { iou } from '../server/lalin/pelacak/bytetrack';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
const KLIP = path.join(ROOT, 'riset', 'asset', 'clip_60s.mp4');
const LATAR = path.join(ROOT, 'riset', 'asset', 'latar.png');
const CONFIG = path.join(ROOT, 'riset', 'asset', 'config.json');
const MODEL_E2E = path.join(DIR, 'storage', 'model', 'yolo26s-448x960.onnx');
/** Nama berkas hasil per kepala: e2e memakai nama lama, nms berakhiran `_nms` (hasil e2e tidak tertimpa). */
const berkasKepala = (nama: string, kepala: Kepala) =>
  kepala === 'e2e' ? nama : nama.replace(/(\.[a-z]+)$/, '_nms$1');
const FX = path.join(DIR, 'storage', 'fixture');
const OUT = path.join(DIR, 'storage', 'kesetaraan');
const PY = path.join(ROOT, '.venv', 'Scripts', 'python.exe');
const PY_SKRIP = path.join(DIR, 'tools', 'python', 'kesetaraan_3e.py');
const STRIDE = 3;

/** [x1, y1, x2, y2, skor, kelas] sebelum pelacak. */
export type DetMentah = [number, number, number, number, number, string];
/** [id, x1, y1, x2, y2, kelas] setelah pelacak (format fixture `deteksi.jsonl`). */
export type DetLacak = [number, number, number, number, number, string];
export interface BarisKeluaranPy {
  i: number;
  zona: Record<string, { n: number; menunggu: number; antrean?: number; pita?: number }>;
  zona_kelas: Record<string, Record<string, number>>;
  total: Record<string, { masuk: Record<string, number>; keluar: Record<string, number> }>;
}

// ---------------------------------------------------------------------------------------------------------
// Logika murni (diuji di tests/tools/kesetaraan-3e.test.ts)
// ---------------------------------------------------------------------------------------------------------

/** Toleransi hitungan: +-10% atau +-2 kendaraan (mana yang lebih longgar). */
export function okHitungan(py: number, ts: number): boolean {
  return Math.abs(ts - py) <= Math.max(2, 0.1 * Math.abs(py));
}

/** Toleransi jumlah rata-rata di zona: +-15% dari Python. */
export function okZona(py: number, ts: number): boolean {
  return Math.abs(ts - py) <= 0.15 * Math.abs(py) + 1e-9;
}

/** Toleransi antrean rata-rata: +-2 poin persen. */
export function okAntrean(py: number, ts: number): boolean {
  return Math.abs(ts - py) <= 2 + 1e-9;
}

const rata = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

export interface MetrikMesin {
  total: Record<string, { masuk: Record<string, number>; keluar: Record<string, number> }>;
  /** per frame: zona -> n, menunggu, per kelas. */
  zona: Record<string, { n: number[]; menunggu: number[]; perKelas: Record<string, number[]> }>;
}

/** Jalankan `MesinLalin` (tanpa latar) pada urutan deteksi berpelacak. */
export function jalankanMesin(
  cfg: Pick<KonfigPython, 'lines' | 'zones'>,
  opsi: ConstructorParameters<typeof MesinLalin>[1],
  frame: readonly (readonly DetLacak[])[],
  kelasSemua: readonly string[],
): MetrikMesin {
  const m = new MesinLalin(cfg, { ...opsi, latar: undefined });
  const zona: MetrikMesin['zona'] = {};
  for (const z of cfg.zones)
    zona[z.name] = {
      n: [],
      menunggu: [],
      perKelas: Object.fromEntries(kelasSemua.map((k) => [k, [] as number[]])),
    };
  for (const dets of frame) {
    const h = m.perbarui(
      dets.map(([id, x1, y1, x2, y2, kelas]) => ({ id, kotak: [x1, y1, x2, y2] as const, kelas })),
    );
    for (const [nama, s] of Object.entries(h.zona)) {
      const z = zona[nama];
      if (!z) continue;
      z.n.push(s.n);
      z.menunggu.push(s.menunggu);
      for (const k of kelasSemua) z.perKelas[k]?.push(s.perKelas[k] ?? 0);
    }
  }
  const total: MetrikMesin['total'] = {};
  for (const [g, r] of Object.entries(m.ringkasan()))
    total[g] = { masuk: { ...r.masuk.perKelas }, keluar: { ...r.keluar.perKelas } };
  return { total, zona };
}

/** Metrik yang sama dari keluaran Python. */
export function metrikPython(baris: readonly BarisKeluaranPy[], kelasSemua: readonly string[]) {
  const zona: MetrikMesin['zona'] = {};
  for (const b of baris) {
    for (const [nama, s] of Object.entries(b.zona)) {
      zona[nama] ??= {
        n: [],
        menunggu: [],
        perKelas: Object.fromEntries(kelasSemua.map((k) => [k, [] as number[]])),
      };
      const z = zona[nama];
      z.n.push(s.n);
      z.menunggu.push(s.menunggu);
      for (const k of kelasSemua) z.perKelas[k]?.push(b.zona_kelas[nama]?.[k] ?? 0);
    }
  }
  const akhir = baris.at(-1);
  return { total: akhir?.total ?? {}, zona } satisfies MetrikMesin;
}

/** Pencocokan rakus per frame (IoU >= ambang, kelas sama tidak disyaratkan). */
export function cocokkanKotak(
  a: readonly (readonly [number, number, number, number])[],
  b: readonly (readonly [number, number, number, number])[],
  ambang = 0.5,
): { cocok: number; iou: number[] } {
  const pasangan: [number, number, number][] = [];
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const v = iou(a[i] as never, b[j] as never);
      if (v >= ambang) pasangan.push([v, i, j]);
    }
  pasangan.sort((x, y) => y[0] - x[0]);
  const pa = new Set<number>();
  const pb = new Set<number>();
  const nilai: number[] = [];
  for (const [v, i, j] of pasangan) {
    if (pa.has(i) || pb.has(j)) continue;
    pa.add(i);
    pb.add(j);
    nilai.push(v);
  }
  return { cocok: nilai.length, iou: nilai };
}

/** Bandingkan dua urutan kotak per frame (detektor vs detektor, atau pelacak vs pelacak). */
export function bandingKotak(
  a: readonly (readonly (readonly [number, number, number, number])[])[],
  b: readonly (readonly (readonly [number, number, number, number])[])[],
) {
  let cocok = 0;
  let nA = 0;
  let nB = 0;
  let identik = 0;
  const semuaIou: number[] = [];
  const n = Math.min(a.length, b.length);
  for (let f = 0; f < n; f++) {
    const fa = a[f] ?? [];
    const fb = b[f] ?? [];
    const h = cocokkanKotak(fa, fb);
    cocok += h.cocok;
    nA += fa.length;
    nB += fb.length;
    semuaIou.push(...h.iou);
    if (fa.length === fb.length && h.cocok === fa.length && h.iou.every((v) => v > 0.999))
      identik++;
  }
  return {
    frame: n,
    kotakRataA: r2(nA / Math.max(1, n)),
    kotakRataB: r2(nB / Math.max(1, n)),
    persenACocok: r1((100 * cocok) / Math.max(1, nA)),
    persenBCocok: r1((100 * cocok) / Math.max(1, nB)),
    iouRataCocok: r3(rata(semuaIou)),
    frameIdentik: identik,
  };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface BarisTabel {
  ukuran: string;
  python: number;
  ts: number;
  selisih: number;
  ok: boolean | null;
}

/** Tabel perbandingan satu varian terhadap Python. `ok` null = info (tanpa toleransi). */
export function tabelBanding(
  py: MetrikMesin,
  ts: MetrikMesin,
  kelasSemua: readonly string[],
): BarisTabel[] {
  const t: BarisTabel[] = [];
  const tambah = (ukuran: string, p: number, s: number, ok: boolean | null) =>
    t.push({ ukuran, python: r2(p), ts: r2(s), selisih: r2(s - p), ok });
  const jml = (o: Record<string, number> | undefined) =>
    Object.values(o ?? {}).reduce((a, b) => a + b, 0);
  for (const g of Object.keys(py.total)) {
    for (const arah of ['masuk', 'keluar'] as const) {
      const p = py.total[g]?.[arah] ?? {};
      const s = ts.total[g]?.[arah] ?? {};
      tambah(`${arah} ${g} (total)`, jml(p), jml(s), okHitungan(jml(p), jml(s)));
      for (const k of kelasSemua) {
        if (!(p[k] ?? 0) && !(s[k] ?? 0)) continue;
        tambah(`${arah} ${g} ${k}`, p[k] ?? 0, s[k] ?? 0, okHitungan(p[k] ?? 0, s[k] ?? 0));
      }
    }
  }
  for (const [nama, zp] of Object.entries(py.zona)) {
    const zt = ts.zona[nama];
    if (!zt) continue;
    tambah(`zona ${nama} rata n`, rata(zp.n), rata(zt.n), okZona(rata(zp.n), rata(zt.n)));
    const mae = rata(zp.n.map((v, i) => Math.abs((zt.n[i] ?? 0) - v)));
    tambah(`zona ${nama} selisih abs/frame n`, 0, mae, null);
    for (const k of kelasSemua) {
      const p = rata(zp.perKelas[k] ?? []);
      const s = rata(zt.perKelas[k] ?? []);
      tambah(`zona ${nama} ${k} rata`, p, s, okZona(p, s));
    }
    tambah(
      `zona ${nama} menunggu rata`,
      rata(zp.menunggu),
      rata(zt.menunggu),
      okZona(rata(zp.menunggu), rata(zt.menunggu)),
    );
  }
  const totalP = Object.values(py.zona).map((z) => z.n);
  const totalT = Object.values(ts.zona).map((z) => z.n);
  const jumlahFrame = (z: number[][]) =>
    (z[0] ?? []).map((_v, i) => z.reduce((a, arr) => a + (arr[i] ?? 0), 0));
  const tp = rata(jumlahFrame(totalP));
  const tt = rata(jumlahFrame(totalT));
  tambah('total di zona rata', tp, tt, okZona(tp, tt));
  return t;
}

// ---------------------------------------------------------------------------------------------------------
// Berkas dan proses
// ---------------------------------------------------------------------------------------------------------

function bacaJsonl<T>(jalur: string): T[] {
  return readFileSync(jalur, 'utf8')
    .split('\n')
    .filter((s) => s.trim() !== '')
    .map((s) => JSON.parse(s) as T);
}

function tulisJsonl(jalur: string, baris: readonly unknown[]): void {
  writeFileSync(jalur, `${baris.map((b) => JSON.stringify(b)).join('\n')}\n`);
}

async function muatLatar(lebar: number, tinggi: number): Promise<Citra> {
  const p = Bun.spawn(
    [
      jalurFfmpeg(),
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-i',
      LATAR,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
  );
  const data = new Uint8Array(await new Response(p.stdout as ReadableStream).arrayBuffer());
  await p.exited;
  return citraDariBytes(data, lebar, tinggi);
}

function opsiMesin(konfig: KonfigKamera, lebar: number, tinggi: number, fpsEfektif: number) {
  const p = konfig.parameter;
  return {
    lebar,
    tinggi,
    fpsEfektif,
    anchor: p.anchor,
    stillSec: p.menunggu.stillSec,
    stillFrac: p.menunggu.stillFrac,
    opsiAntrean: {
      diffThresh: p.antrean.diffThresh,
      stripThresh: p.antrean.stripThresh,
      nStrips: p.antrean.nStrips,
      gapStrips: p.antrean.gapStrips,
    },
  };
}

/** Langkah 1: decode + ONNX + antrean TS. */
async function langkahDeteksiTs(
  konfig: KonfigKamera,
  intra: number,
  kepala: Kepala,
): Promise<{ detik: number; frame: number; lebar: number; tinggi: number; fps: number }> {
  const t0 = performance.now();
  const sumber = BerkasVideo({ jalur: KLIP, stride: STRIDE, label: 'klip-uji' });
  await sumber.buka();
  const { lebar, tinggi } = sumber.info;
  const fps = sumber.info.fps ?? 30;
  const latar = await muatLatar(lebar, tinggi);
  const cfg = keKonfigPython(konfig, { lebar, tinggi });
  const mAntrean = new MesinLalin(cfg, {
    ...opsiMesin(konfig, lebar, tinggi, fps / STRIDE),
    latar,
  });
  const ort = new MesinOrt({
    model: jalurModelKepala(MODEL_E2E, kepala),
    H: 448,
    W: 960,
    intra,
    conf: 0.1,
    kepala,
  });
  await ort.muat();
  const mentah: { i: number; dets: DetMentah[] }[] = [];
  const antrean: { i: number; persen: number; pita: number }[] = [];
  let i = 0;
  try {
    // Dekode + deteksi lewat fungsi putar ulang bersama (`server/deteksi/putar-ulang.ts`).
    await putarUlang({
      sumber,
      detektor: [async (rgb, w, h) => ({ dets: (await ort.deteksi(rgb, w, h)).dets, inferMs: 0 })],
      perFrame(_i, f, hasil) {
        const dets: DetMentah[] = keDeteksi(hasil[0]?.dets ?? []).map((d) => [
          d.kotak[0],
          d.kotak[1],
          d.kotak[2],
          d.kotak[3],
          d.skor,
          d.kelas,
        ]);
        mentah.push({ i, dets });
        const h = mAntrean.perbarui([], citraDariBytes(f.data, f.lebar, f.tinggi));
        const za = Object.values(h.zona).find((z) => z.antrean);
        antrean.push({ i, persen: za?.antrean?.persen ?? 0, pita: za?.antrean?.pita ?? 0 });
        i++;
        if (i % 100 === 0) console.log(`  frame ${i}`);
      },
    });
  } finally {
    await ort.lepas();
  }
  tulisJsonl(path.join(OUT, berkasKepala('mentah_onnx.jsonl', kepala)), mentah);
  tulisJsonl(path.join(OUT, 'antrean_ts.jsonl'), antrean);
  const info = { detik: r1((performance.now() - t0) / 1000), frame: i, lebar, tinggi, fps };
  writeFileSync(path.join(OUT, berkasKepala('info_ts.json', kepala)), JSON.stringify(info));
  return info;
}

async function jalankanPython(args: string[], log: string): Promise<number> {
  const t0 = performance.now();
  const p = Bun.spawn([PY, '-I', '-B', PY_SKRIP, ...args], {
    cwd: ROOT,
    stdin: 'ignore',
    stdout: Bun.file(path.join(OUT, log)),
    stderr: Bun.file(path.join(OUT, `${log}.err`)),
  });
  const kode = await p.exited;
  if (kode !== 0) throw new Error(`python ${args[0]} gagal (kode ${kode}); lihat ${log}.err`);
  return r1((performance.now() - t0) / 1000);
}

/**
 * ByteTrack TS seperti di pengelola (seq = nomor frame). Keluaran dipotong ke frame hanya supaya diagnostik kotak
 * sebanding dengan keluaran Ultralytics (`Results.update`); `MesinLalin` sendiri juga memotong.
 */
function lacakTs(
  mentah: readonly { dets: DetMentah[] }[],
  lebar: number,
  tinggi: number,
  dedup = false,
): DetLacak[][] {
  const rantai = new RantaiLacak(dedup);
  const kl = (v: number, mx: number) => Math.min(Math.max(v, 0), mx);
  return mentah.map((b, seq) => {
    const dets = b.dets.map(([x1, y1, x2, y2, skor, kelas]) => ({
      kotak: [x1, y1, x2, y2] as [number, number, number, number],
      skor,
      kelas,
    }));
    return rantai
      .perbarui(dets, seq)
      .map(
        (x) =>
          [
            x.id,
            kl(x.kotak[0], lebar),
            kl(x.kotak[1], tinggi),
            kl(x.kotak[2], lebar),
            kl(x.kotak[3], tinggi),
            x.kelas,
          ] as DetLacak,
      );
  });
}

const kotakLacak = (f: readonly DetLacak[]) =>
  f.map((d) => [d[1], d[2], d[3], d[4]] as [number, number, number, number]);
const kotakMentah = (f: readonly DetMentah[]) =>
  f.map((d) => [d[0], d[1], d[2], d[3]] as [number, number, number, number]);

async function utama(args: string[]): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  const ulang = args.includes('--ulang');
  const iIntra = args.indexOf('--intra');
  const intra = iIntra >= 0 ? Number(args[iIntra + 1]) : 8;
  const iKepala = args.indexOf('--kepala');
  const kepala = kepalaDariEnv(iKepala >= 0 ? args[iKepala + 1] : process.env.DETEKSI_KEPALA);
  const bk = (nama: string) => berkasKepala(nama, kepala);
  // DETEKSI_DEDUP (bawaan nyala, seperti pengelola): varian D memakai lapisan anti-kotak-ganda; 0 = setara Python.
  const dedup = dedupDariEnv(process.env.DETEKSI_DEDUP);
  console.log(`Kepala detektor: ${kepala} (${path.basename(jalurModelKepala(MODEL_E2E, kepala))})`);
  console.log(`Dedup (DETEKSI_DEDUP): ${dedup ? 'nyala' : 'mati'}`);
  const waktu: Record<string, number> = {};
  const tMulai = performance.now();

  const konfig = bangunKonfigKlipUji(readFileSync(CONFIG, 'utf8'));
  const meta = JSON.parse(readFileSync(path.join(FX, 'meta.json'), 'utf8')) as {
    lebar: number;
    tinggi: number;
    fps_efektif: number;
  };

  // 1. Jalur TS (decode + ONNX + antrean)
  const jalurInfo = path.join(OUT, bk('info_ts.json'));
  let info: { detik: number; frame: number; lebar: number; tinggi: number; fps: number };
  if (ulang || !existsSync(jalurInfo) || !existsSync(path.join(OUT, bk('mentah_onnx.jsonl')))) {
    console.log(`Langkah 1: ffmpeg + ONNX 448x960 (kepala ${kepala}) + antrean TS ...`);
    info = await langkahDeteksiTs(konfig, intra, kepala);
    waktu.deteksiTsDetik = info.detik;
  } else {
    info = JSON.parse(readFileSync(jalurInfo, 'utf8'));
    console.log('Langkah 1: pakai hasil tersimpan (--ulang untuk mengulang).');
  }
  const { lebar, tinggi } = info;
  if (lebar !== meta.lebar || tinggi !== meta.tinggi)
    throw new Error(`Ukuran klip ${lebar}x${tinggi} tidak sama dengan fixture`);
  const fpsEfektif = info.fps / STRIDE;

  // 2. Python (berurutan, tidak bersamaan dengan langkah 1)
  const adaPython = existsSync(PY) && !args.includes('--tanpa-python');
  if (adaPython) {
    if (ulang || !existsSync(path.join(OUT, 'mentah_pt.jsonl'))) {
      console.log('Langkah 2a: Python yolo26s.pt (NMS, seperti fixture) + pelacak Ultralytics ...');
      waktu.pythonMentahDetik = await jalankanPython(['mentah', '--out', OUT], 'python-mentah.log');
    }
    if (ulang || !existsSync(path.join(OUT, 'mentah_pt_e2e.jsonl'))) {
      console.log(
        'Langkah 2a: Python yolo26s.pt bebas-NMS (seperti ONNX) + pelacak Ultralytics ...',
      );
      waktu.pythonMentahE2eDetik = await jalankanPython(
        ['mentah', '--nms-bebas', '--out', OUT],
        'python-mentah-e2e.log',
      );
    }
    console.log('Langkah 2b: pelacak Ultralytics pada deteksi ONNX ...');
    waktu.pythonLacakOnnxDetik = await jalankanPython(
      [
        'lacak',
        '--masuk',
        path.join(OUT, bk('mentah_onnx.jsonl')),
        '--keluar',
        path.join(OUT, bk('lacak_py_onnx.jsonl')),
        '--lebar',
        String(lebar),
        '--tinggi',
        String(tinggi),
      ],
      'python-lacak.log',
    );
  }

  // 3. Varian
  const kelasSemua = Object.values(KELAS_NAMA);
  const cfg = keKonfigPython(konfig, { lebar, tinggi });
  const om = opsiMesin(konfig, lebar, tinggi, fpsEfektif);
  const keluaranPy = bacaJsonl<BarisKeluaranPy>(path.join(FX, 'keluaran_python.jsonl'));
  const py = metrikPython(keluaranPy, kelasSemua);
  const fixtureLacak = bacaJsonl<{ dets: DetLacak[] }>(path.join(FX, 'deteksi.jsonl')).map(
    (b) => b.dets,
  );
  const mentahOnnx = bacaJsonl<{ dets: DetMentah[] }>(path.join(OUT, bk('mentah_onnx.jsonl')));
  const ada = (n: string) => existsSync(path.join(OUT, n));
  const mentahPt = ada('mentah_pt.jsonl')
    ? bacaJsonl<{ dets: DetMentah[] }>(path.join(OUT, 'mentah_pt.jsonl'))
    : null;
  const lacakPyPt = ada('lacak_py_pt.jsonl')
    ? bacaJsonl<{ dets: DetLacak[] }>(path.join(OUT, 'lacak_py_pt.jsonl')).map((b) => b.dets)
    : null;
  const lacakPyOnnx =
    adaPython && ada(bk('lacak_py_onnx.jsonl'))
      ? bacaJsonl<{ dets: DetLacak[] }>(path.join(OUT, bk('lacak_py_onnx.jsonl'))).map(
          (b) => b.dets,
        )
      : null;
  const mentahPtE2e = ada('mentah_pt_e2e.jsonl')
    ? bacaJsonl<{ dets: DetMentah[] }>(path.join(OUT, 'mentah_pt_e2e.jsonl'))
    : null;
  const lacakPyPtE2e = ada('lacak_py_pt_e2e.jsonl')
    ? bacaJsonl<{ dets: DetLacak[] }>(path.join(OUT, 'lacak_py_pt_e2e.jsonl')).map((b) => b.dets)
    : null;

  const D = dedup
    ? 'D onnx+dedup+pelacak-TS (jalur TS, dedup nyala)'
    : 'D onnx+pelacak-TS (jalur TS)';
  const E = 'E pt-bebasNMS+pelacak-py';
  const varian: Record<string, DetLacak[][] | null> = {
    'A pt+pelacak-py (fixture)': fixtureLacak,
    'B pt+pelacak-TS': mentahPt ? lacakTs(mentahPt, lebar, tinggi) : null,
    'C onnx+pelacak-py': lacakPyOnnx,
    [D]: lacakTs(mentahOnnx, lebar, tinggi, dedup),
    ...(dedup ? { 'D0 onnx+pelacak-TS (dedup mati)': lacakTs(mentahOnnx, lebar, tinggi) } : {}),
    [E]: lacakPyPtE2e,
  };
  const hasilVarian: Record<string, BarisTabel[]> = {};
  const metrikVarian: Record<string, MetrikMesin> = {};
  for (const [nama, urutan] of Object.entries(varian)) {
    if (!urutan) continue;
    metrikVarian[nama] = jalankanMesin(cfg, om, urutan, kelasSemua);
    hasilVarian[nama] = tabelBanding(py, metrikVarian[nama], kelasSemua);
  }
  // Pembanding Python dengan kepala SAMA (bebas-NMS) seperti ONNX: D vs E.
  const dVsE =
    metrikVarian[E] && metrikVarian[D]
      ? tabelBanding(metrikVarian[E], metrikVarian[D], kelasSemua)
      : null;

  // Diagnostik kotak: detektor (.pt vs ONNX, sebelum pelacak) dan pelacak (TS vs Python, deteksi sama)
  const diagnostik: Record<string, unknown> = {};
  if (mentahPt) {
    diagnostik['detektor: pt (A) vs onnx (B), sebelum pelacak'] = bandingKotak(
      mentahPt.map((b) => kotakMentah(b.dets)),
      mentahOnnx.map((b) => kotakMentah(b.dets)),
    );
    const skor = (m: { dets: DetMentah[] }[], ambang: number) =>
      r2(rata(m.map((b) => b.dets.filter((d) => d[4] >= ambang).length)));
    diagnostik['deteksi per frame skor>=0,1 / >=0,25 (pt | onnx | pt-bebasNMS)'] = [
      skor(mentahPt, 0.1),
      skor(mentahPt, 0.25),
      skor(mentahOnnx, 0.1),
      skor(mentahOnnx, 0.25),
      ...(mentahPtE2e ? [skor(mentahPtE2e, 0.1), skor(mentahPtE2e, 0.25)] : []),
    ];
  }
  if (mentahPtE2e) {
    diagnostik['detektor: pt-bebasNMS (A) vs onnx (B), sebelum pelacak'] = bandingKotak(
      mentahPtE2e.map((b) => kotakMentah(b.dets)),
      mentahOnnx.map((b) => kotakMentah(b.dets)),
    );
    if (mentahPt)
      diagnostik['detektor: pt NMS (A) vs pt-bebasNMS (B), sebelum pelacak'] = bandingKotak(
        mentahPt.map((b) => kotakMentah(b.dets)),
        mentahPtE2e.map((b) => kotakMentah(b.dets)),
      );
  }
  if (lacakPyPt) {
    diagnostik['pelacak-py ulang vs fixture (harus identik)'] = bandingKotak(
      lacakPyPt.map(kotakLacak),
      fixtureLacak.map(kotakLacak),
    );
  }
  if (mentahPt && lacakPyPt) {
    diagnostik['pelacak: py (A) vs TS (B), deteksi pt sama'] = bandingKotak(
      lacakPyPt.map(kotakLacak),
      (varian['B pt+pelacak-TS'] ?? []).map(kotakLacak),
    );
  }
  if (lacakPyOnnx) {
    diagnostik['pelacak: py (A) vs TS (B), deteksi onnx sama'] = bandingKotak(
      lacakPyOnnx.map(kotakLacak),
      (varian[dedup ? 'D0 onnx+pelacak-TS (dedup mati)' : D] ?? []).map(kotakLacak),
    );
  }

  // Antrean (tidak bergantung pada deteksi): TS (ffmpeg decode) vs Python (OpenCV decode)
  const antreanTs = bacaJsonl<{ persen: number; pita: number }>(path.join(OUT, 'antrean_ts.jsonl'));
  const antreanPy = keluaranPy.map((b) => {
    const z = Object.values(b.zona).find((x) => x.antrean !== undefined);
    return { persen: z?.antrean ?? 0, pita: z?.pita ?? 0 };
  });
  const nA = Math.min(antreanTs.length, antreanPy.length);
  const selisihPita = Array.from({ length: nA }, (_v, i) =>
    Math.abs((antreanTs[i]?.pita ?? 0) - (antreanPy[i]?.pita ?? 0)),
  );
  const aPy = rata(antreanPy.slice(0, nA).map((a) => a.persen));
  const aTs = rata(antreanTs.slice(0, nA).map((a) => a.persen));
  const antrean = {
    pythonRataPersen: r2(aPy),
    tsRataPersen: r2(aTs),
    selisih: r2(aTs - aPy),
    dalamToleransi2Poin: okAntrean(aPy, aTs),
    persenFrameDalam1Pita: r1((100 * selisihPita.filter((d) => d <= 1).length) / Math.max(1, nA)),
    selisihPitaMaks: Math.max(0, ...selisihPita),
    frame: nA,
  };

  waktu.totalDetik = r1((performance.now() - tMulai) / 1000);
  const ringkasan = {
    dibuat: new Date().toISOString(),
    catatan:
      'Kesetaraan TS vs Python (yolo26s.pt, conf 0,1, bytetrack_padat), BUKAN akurasi. clip_60s.mp4 stride 3.',
    frame: { ts: info.frame, python: keluaranPy.length },
    toleransi: {
      hitungan: '+-10% atau +-2',
      zonaRata: '+-15%',
      antreanRata: '+-2 poin',
      menunggu: '+-15% (sama dengan zona)',
    },
    varian: hasilVarian,
    'D vs E (Python dengan kepala bebas-NMS seperti ONNX)': dVsE,
    antrean,
    diagnostik,
    waktu,
  };
  writeFileSync(
    path.join(OUT, bk(dedup ? 'ringkasan-3e-dedup.json' : 'ringkasan-3e.json')),
    JSON.stringify(ringkasan, null, 2),
  );

  // Tabel singkat: varian D lengkap (baris berlabel toleransi), lalu ringkasan varian lain.
  console.log('\nTingkat 2 (D: ONNX + pelacak TS + mesin TS) vs Python (fixture):');
  console.log('ukuran | Python | TS | selisih | toleransi');
  for (const b of hasilVarian[D] ?? [])
    console.log(
      `${b.ukuran} | ${b.python} | ${b.ts} | ${b.selisih} | ${b.ok === null ? 'info' : b.ok ? 'ya' : 'TIDAK'}`,
    );
  console.log(
    `antrean % rata | ${antrean.pythonRataPersen} | ${antrean.tsRataPersen} | ${antrean.selisih} | ${antrean.dalamToleransi2Poin ? 'ya' : 'TIDAK'} (frame dalam 1 pita ${antrean.persenFrameDalam1Pita}%)`,
  );
  console.log('\nPenguraian (baris di luar toleransi per varian):');
  for (const [nama, t] of Object.entries(hasilVarian)) {
    const gagal = t.filter((b) => b.ok === false);
    console.log(
      `${nama}: ${gagal.length} di luar toleransi${gagal.length ? ` -> ${gagal.map((b) => `${b.ukuran} ${b.python}/${b.ts}`).join('; ')}` : ''}`,
    );
  }
  if (dVsE) {
    const gagal = dVsE.filter((b) => b.ok === false);
    console.log(
      `D vs E (Python bebas-NMS): ${gagal.length} di luar toleransi${gagal.length ? ` -> ${gagal.map((b) => `${b.ukuran} ${b.python}/${b.ts}`).join('; ')}` : ''}`,
    );
  }
  for (const [k, v] of Object.entries(diagnostik)) console.log(`${k}: ${JSON.stringify(v)}`);
  console.log(`\nWaktu: ${JSON.stringify(waktu)}`);
  console.log(
    `Ringkasan: ${path.relative(DIR, path.join(OUT, bk(dedup ? 'ringkasan-3e-dedup.json' : 'ringkasan-3e.json')))}`,
  );
}

if (import.meta.main) {
  utama(process.argv.slice(2)).catch((e) => {
    console.error(`kesetaraan-3e gagal: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
