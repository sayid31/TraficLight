/**
 * Banding resolusi masukan model (30 Nov 2026, plan 2026-11-30-matangkan-satu-kaki langkah 2).
 *
 * `riset/asset/clip_60s.mp4` stride 3 (600 frame; hanya dibaca, tidak ditampilkan), `riset/asset/config.json` (penanda "klip-uji"
 * lewat konversi seperti alat impor C(2)). Per model: ffmpeg -> MesinOrt (conf 0,1, intra thread) -> dedup ->
 * ByteTrack -> PenyambungTrack -> MesinLalin (jalur sama dengan pengelola live). Dicatat per model: kotak per frame
 * (pasca-NMS, pasca-dedup), di zona antrean, kotak kecil (luas < persentil 25 kotak model PEMBANDING PERTAMA, ambang
 * piksel sama untuk semua model), per kelas, track unik, lintas masuk/keluar, ms/frame (pra+infer+pasca) dan FPS,
 * serta kotak yang tidak punya pasangan (IoU < 0,3) di model pembanding pertama dan sebaliknya.
 * Lebih banyak kotak BUKAN bukti lebih akurat (tidak ada hitungan manual): semua angka bukti tidak langsung.
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/banding-resolusi.ts [--model <berkas.onnx> ...]
 *            [--frame <N>] [--intra 8]
 * Bawaan model: 448x960, 576x960, 576x1280, 640x1280 (varian -nms di storage/model). Keluaran ringkas di konsol dan
 * `storage/resolusi/banding.json`. Butuh FFMPEG_PATH atau ffmpeg di PATH.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BerkasVideo } from '../server/deteksi/berkas';
import { KELAS_NAMA, MesinOrt } from '../server/deteksi/mesin-ort';
import { ukuranMasukan } from '../server/deteksi/pengelola-bawaan';
import { dedupDeteksi, iouDua, PenyambungTrack } from '../server/lalin/dedup';
import { type Titik, titikAcuan, titikDalamPoligon } from '../server/lalin/geometri';
import { keKonfigPython } from '../server/lalin/konfig';
import { MesinLalin } from '../server/lalin/mesin';
import { ByteTrack, KONFIG_BYTETRACK_PADAT } from '../server/lalin/pelacak/bytetrack';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
const KLIP = path.join(ROOT, 'riset', 'asset', 'clip_60s.mp4');
const MODEL_DIR = path.join(DIR, 'storage', 'model');
const STRIDE = 3;
const FPS_EFEKTIF = 10;
const r2 = (v: number) => Math.round(v * 100) / 100;
const rata = (a: readonly number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const median = (a: readonly number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s[Math.floor(s.length / 2)] as number) : 0;
};
export const luas = (k: readonly number[]) =>
  (k[2] as number) - (k[0] as number) > 0
    ? ((k[2] as number) - (k[0] as number)) * ((k[3] as number) - (k[1] as number))
    : 0;

type Kotak = [number, number, number, number];
export interface Det {
  kotak: Kotak;
  skor: number;
  kelas: string;
}

function argumen(nama: string): string[] {
  const a = process.argv.slice(2);
  const hasil: string[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] === nama && a[i + 1]) hasil.push(a[++i] as string);
  return hasil;
}

/** Satu jalur ukur untuk satu model: ONNX -> dedup -> ByteTrack -> PenyambungTrack -> MesinLalin, dengan statistik. */
export class JalurUkur {
  private readonly H: number;
  private readonly W: number;
  private readonly ort: MesinOrt;
  private readonly mesin: MesinLalin;
  private readonly pelacak = new ByteTrack(KONFIG_BYTETRACK_PADAT);
  private readonly sambung = new PenyambungTrack();
  private readonly poligon: Titik[];
  readonly msFrame: number[] = [];
  readonly perFrame: Det[][] = [];
  private readonly mentahN: number[] = [];
  private readonly diZonaN: number[] = [];
  private readonly kelasTotal: Record<string, number> = {};
  private readonly kelasZona: Record<string, number> = {};
  private readonly id = new Set<number>();

  constructor(
    private readonly model: string,
    cfg: ReturnType<typeof keKonfigPython>,
    lebar: number,
    tinggi: number,
    intra: number,
  ) {
    ({ tinggi: this.H, lebar: this.W } = ukuranMasukan(model));
    this.mesin = new MesinLalin(cfg, { lebar, tinggi, fpsEfektif: FPS_EFEKTIF });
    const zona = cfg.zones.find((z) => /antrean/i.test(z.name)) ?? cfg.zones[0];
    if (!zona) throw new Error('konfigurasi tanpa zona');
    this.poligon = zona.points.map((p) => [p[0], p[1]] as Titik);
    this.ort = new MesinOrt({ model, H: this.H, W: this.W, intra, conf: 0.1 });
  }

  muat() {
    return this.ort.muat();
  }
  lepas() {
    return this.ort.lepas();
  }

  async proses(rgb: Uint8Array, w: number, h: number): Promise<void> {
    const n = this.perFrame.length;
    const r = await this.ort.deteksi(rgb, w, h);
    this.msFrame.push(r.pra + r.infer + r.pasca);
    const dets: Det[] = [];
    for (let k = 0; k + 5 < r.dets.length; k += 6) {
      const kelas = KELAS_NAMA[r.dets[k + 5] as number];
      if (!kelas) continue;
      dets.push({
        kotak: [r.dets[k], r.dets[k + 1], r.dets[k + 2], r.dets[k + 3]] as Kotak,
        skor: r.dets[k + 4] as number,
        kelas,
      });
    }
    this.mentahN.push(dets.length);
    const simpan = dedupDeteksi(dets).simpan as Det[];
    this.perFrame.push(simpan);
    let z = 0;
    for (const d of simpan) {
      this.kelasTotal[d.kelas] = (this.kelasTotal[d.kelas] ?? 0) + 1;
      if (titikDalamPoligon(this.poligon, titikAcuan(d.kotak, 'bottom'))) {
        z++;
        this.kelasZona[d.kelas] = (this.kelasZona[d.kelas] ?? 0) + 1;
      }
    }
    this.diZonaN.push(z);
    const lacak = this.sambung.perbarui(this.pelacak.perbarui(simpan, n), n);
    for (const t of lacak) this.id.add(t.id);
    this.mesin.perbarui(lacak.map((t) => ({ id: t.id, kotak: t.kotak, kelas: t.kelas })));
  }

  /** Persentil 25 luas kotak (piksel^2) dari semua kotak jalur ini. */
  persentilKecil(): number {
    const l = this.perFrame.flatMap((p) => p.map((d) => luas(d.kotak))).sort((a, b) => a - b);
    return l[Math.floor(l.length * 0.25)] ?? 0;
  }

  ringkas(ambang: number) {
    const n = this.perFrame.length;
    const kecil = this.perFrame.reduce(
      (t, p) => t + p.filter((d) => luas(d.kotak) < ambang).length,
      0,
    );
    const jumlah = (m: Record<string, number>) => Object.values(m).reduce((a, b) => a + b, 0);
    const garis = Object.fromEntries(
      Object.entries(this.mesin.ringkasan()).map(([g, v]) => [
        g,
        { masuk: jumlah(v.masuk.perKelas), keluar: jumlah(v.keluar.perKelas) },
      ]),
    );
    const stabil = this.msFrame.slice(3); // buang pemanasan
    const ms = rata(stabil);
    const perFr = (m: Record<string, number>) =>
      Object.fromEntries(Object.entries(m).map(([k, v]) => [k, r2(v / Math.max(1, n))]));
    return {
      model: path.basename(this.model),
      masukan: `${this.H}x${this.W}`,
      frame: n,
      kotakMentahPerFrame: r2(rata(this.mentahN)),
      kotakPerFrame: r2(rata(this.perFrame.map((p) => p.length))),
      kotakDiZonaPerFrame: r2(rata(this.diZonaN)),
      kotakKecilPerFrame: r2(kecil / Math.max(1, n)),
      ambangKecilPiksel2: Math.round(ambang),
      perKelasPerFrame: perFr(this.kelasTotal),
      perKelasDiZonaPerFrame: perFr(this.kelasZona),
      trackUnik: this.id.size,
      lintasGaris: garis,
      msPerFrameRata: r2(ms),
      msPerFrameMedian: r2(median(stabil)),
      fps: r2(1000 / Math.max(ms, 0.001)),
    };
  }
}

async function jalan(model: string, intra: number, batas: number, ambangKecil: number | null) {
  const sumber = BerkasVideo({ jalur: KLIP, stride: STRIDE, label: 'klip-uji' });
  await sumber.buka();
  const { lebar, tinggi } = sumber.info;
  const konfig = bangunKonfigKlipUji(
    readFileSync(path.join(ROOT, 'riset', 'asset', 'config.json'), 'utf8'),
  );
  const j = new JalurUkur(model, keKonfigPython(konfig, { lebar, tinggi }), lebar, tinggi, intra);
  await j.muat();
  let n = 0;
  try {
    for await (const f of sumber.bingkai()) {
      if (n++ >= batas) break;
      await j.proses(f.data, f.lebar, f.tinggi);
    }
  } finally {
    await sumber.tutup();
    await j.lepas();
  }
  const ambang = ambangKecil ?? j.persentilKecil();
  return { hasil: j.ringkas(ambang), perFrame: j.perFrame, ambang };
}

/** Rata-rata per frame: kotak di `a` tanpa pasangan di `b` (IoU < 0,3). */
export function tanpaPasangan(a: readonly Det[][], b: readonly Det[][]): number {
  let t = 0;
  a.forEach((fa, i) => {
    const fb = b[i] ?? [];
    for (const d of fa) if (!fb.some((e) => iouDua(d.kotak, e.kotak) >= 0.3)) t++;
  });
  return r2(t / Math.max(1, a.length));
}

if (import.meta.main) {
  const dipilih = argumen('--model');
  const model = dipilih.length
    ? dipilih
    : ['448x960', '576x960', '576x1280', '640x1280'].map((u) =>
        path.join(MODEL_DIR, `yolo26s-${u}-nms.onnx`),
      );
  const batas = Number(argumen('--frame')[0] ?? Number.POSITIVE_INFINITY);
  const intra = Number(argumen('--intra')[0] ?? 8);
  for (const m of model)
    if (!existsSync(m)) throw new Error(`model tidak ada: ${path.basename(m)}`);
  if (!existsSync(KLIP)) throw new Error('riset/asset/clip_60s.mp4 tidak ada');
  const semua: Awaited<ReturnType<typeof jalan>>[] = [];
  let ambang: number | null = null;
  for (const m of model) {
    console.log(`jalan ${path.basename(m)} ...`);
    const h = await jalan(m, intra, batas, ambang);
    ambang ??= h.ambang;
    semua.push(h);
    console.log(JSON.stringify(h.hasil));
  }
  const acuan = semua[0];
  const ringkas = semua.map((h) => ({
    ...h.hasil,
    ...(acuan && h !== acuan
      ? {
          tanpaPasanganDiAcuanPerFrame: tanpaPasangan(h.perFrame, acuan.perFrame),
          acuanTanpaPasanganDiIniPerFrame: tanpaPasangan(acuan.perFrame, h.perFrame),
        }
      : {}),
  }));
  mkdirSync(path.join(DIR, 'storage', 'resolusi'), { recursive: true });
  writeFileSync(
    path.join(DIR, 'storage', 'resolusi', 'banding.json'),
    JSON.stringify(
      { dibuat: new Date().toISOString(), intra, stride: STRIDE, hasil: ringkas },
      null,
      2,
    ),
  );
  console.log('selesai: storage/resolusi/banding.json');
}
