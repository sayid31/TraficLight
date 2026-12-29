// SPIKE 2c: harness ukur. Pemakaian (dari root repo, perintah polos):
//   bun run --cwd <...>\dashboard\tools\spike-onnx ukur.ts --skenario bun --H 576 --intra 8 --label bun-576-i8
// Opsi: --skenario bun|node  --H 448|576  --intra N  --inter N  --mode sequential|parallel  --opt all|basic|...
//       --frames 600  --durasi <detik> (uji stabilitas: putar ulang)  --inflight 2  --label nama
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BerkasVideo } from '../../server/deteksi/berkas.ts';
import type { OpsiMesin } from './mesin.ts';
import { KELAS_NAMA } from './mesin.ts';

const akar = resolve(import.meta.dir, '..', '..', '..');
const VIDEO = resolve(akar, 'riset', 'asset', 'clip_60s.mp4');
const FIXTURE = resolve(akar, 'dashboard', 'storage', 'fixture', 'deteksi.jsonl');
const MODEL = (H: number) =>
  resolve(akar, 'dashboard', 'storage', 'model', `yolo26s-${H}x960.onnx`);
// ffmpeg tidak ada di PATH mesin ini; jalur WinGet dipakai bila FFMPEG_PATH kosong (khusus spike).
const FFMPEG =
  process.env.FFMPEG_PATH?.trim() ||
  'C:\\Users\\Muhamad Sayid\\AppData\\Local\\Microsoft\\WinGet\\Packages\\Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe\\ffmpeg-9.0.2-full_build\\bin\\ffmpeg.exe';

function arg(nama: string, bawaan?: string): string | undefined {
  const i = process.argv.indexOf(`--${nama}`);
  return i >= 0 ? process.argv[i + 1] : bawaan;
}
const skenario = arg('skenario', 'bun') as 'bun' | 'node';
const H = Number(arg('H', '448'));
const intra = Number(arg('intra', '0'));
const inter = Number(arg('inter', '0'));
const mode = arg('mode') as OpsiMesin['mode'];
const opt = arg('opt') as OpsiMesin['opt'];
const maxFrame = Number(arg('frames', '600'));
const durasi = Number(arg('durasi', '0')); // detik; >0 = mode stabilitas
const inflight = Number(arg('inflight', '2'));
const label = arg('label', `${skenario}-${H}`)!;
const dirHasil = resolve(import.meta.dir, 'hasil');
mkdirSync(dirHasil, { recursive: true });
const logMenit = resolve(dirHasil, `${label}.menit.log`);

// ---------- pekerja ----------
interface Balasan {
  t: string;
  seq?: number;
  dets?: number[];
  pra?: number;
  infer?: number;
  pasca?: number;
  rssMb?: number;
  pesan?: string;
  msMuat?: number;
  runtime?: string;
}
interface Pekerja {
  init(o: OpsiMesin): Promise<Balasan>;
  kirim(seq: number, w: number, h: number, data: Uint8Array): Promise<Balasan>;
  tutup(): Promise<{ msTerminate: number; catatan: string }>;
}

class PekerjaBun implements Pekerja {
  private w: Worker;
  private menunggu = new Map<number, (b: Balasan) => void>();
  private siap: ((b: Balasan) => void) | null = null;
  private tutupAnda: (() => void) | null = null;
  galat: string[] = [];
  constructor() {
    this.w = new Worker(new URL('./worker-ort.ts', import.meta.url).href);
    this.w.onmessage = (e: MessageEvent) => {
      const b = e.data as Balasan;
      if (b.t === 'siap') this.siap?.(b);
      else if (b.t === 'tutup') this.tutupAnda?.();
      else if (b.t === 'hasil' || (b.t === 'galat' && b.seq !== undefined && b.seq >= 0)) {
        this.menunggu.get(b.seq!)?.(b);
        this.menunggu.delete(b.seq!);
      } else if (b.t === 'galat') {
        this.galat.push(b.pesan ?? '?');
        this.siap?.(b);
      }
    };
    this.w.onerror = (e: ErrorEvent) => {
      this.galat.push(`onerror: ${e.message}`);
      this.siap?.({ t: 'galat', pesan: e.message });
      for (const [, f] of this.menunggu) f({ t: 'galat', pesan: `worker error: ${e.message}` });
      this.menunggu.clear();
    };
  }
  init(o: OpsiMesin) {
    return new Promise<Balasan>((r) => {
      this.siap = r;
      this.w.postMessage({ t: 'init', opsi: o });
    });
  }
  kirim(seq: number, w: number, h: number, data: Uint8Array) {
    const ab =
      data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
        ? (data.buffer as ArrayBuffer)
        : (data.slice().buffer as ArrayBuffer);
    return new Promise<Balasan>((r) => {
      this.menunggu.set(seq, r);
      this.w.postMessage({ t: 'frame', seq, w, h, data: ab }, [ab]);
    });
  }
  async tutup() {
    await new Promise<void>((r) => {
      this.tutupAnda = r;
      this.w.postMessage({ t: 'tutup' });
      setTimeout(r, 5000);
    });
    const t0 = performance.now();
    const hasil = this.w.terminate() as unknown;
    if (hasil && typeof (hasil as Promise<void>).then === 'function')
      await (hasil as Promise<void>);
    return { msTerminate: performance.now() - t0, catatan: 'worker.terminate()' };
  }
}

class PekerjaNode implements Pekerja {
  private p: ReturnType<typeof Bun.spawn>;
  private menunggu = new Map<number, (b: Balasan) => void>();
  private siap: ((b: Balasan) => void) | null = null;
  private tutupAnda: (() => void) | null = null;
  stderrTeks = '';
  constructor() {
    this.p = Bun.spawn(['node', resolve(import.meta.dir, 'node-proses.ts')], {
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    });
    void this.bacaStdout();
    void (async () => {
      for await (const c of this.p.stderr as ReadableStream<Uint8Array>)
        if (this.stderrTeks.length < 4000) this.stderrTeks += new TextDecoder().decode(c);
    })();
  }
  private async bacaStdout() {
    let sisa = Buffer.alloc(0);
    for await (const c of this.p.stdout as ReadableStream<Uint8Array>) {
      sisa = Buffer.concat([sisa, c]);
      while (sisa.length >= 4) {
        const n = sisa.readUInt32LE(0);
        if (sisa.length < 4 + n) break;
        const b = JSON.parse(sisa.subarray(4, 4 + n).toString('utf8')) as Balasan;
        sisa = sisa.subarray(4 + n);
        if (b.t === 'siap') this.siap?.(b);
        else if (b.t === 'tutup') this.tutupAnda?.();
        else if (b.seq !== undefined && b.seq >= 0) {
          this.menunggu.get(b.seq)?.(b);
          this.menunggu.delete(b.seq);
        } else if (b.t === 'galat') this.siap?.(b);
      }
    }
  }
  private tulis(jenis: number, isi: Uint8Array | Buffer) {
    const kepala = Buffer.alloc(5);
    kepala.writeUInt32LE(1 + isi.length, 0);
    kepala[4] = jenis;
    const stdin = this.p.stdin as import('bun').FileSink;
    stdin.write(kepala);
    stdin.write(isi);
    stdin.flush();
  }
  init(o: OpsiMesin) {
    return new Promise<Balasan>((r) => {
      this.siap = r;
      this.tulis(0, Buffer.from(JSON.stringify({ t: 'init', opsi: o })));
    });
  }
  kirim(seq: number, w: number, h: number, data: Uint8Array) {
    const kep = Buffer.alloc(12);
    kep.writeUInt32LE(seq, 0);
    kep.writeUInt32LE(w, 4);
    kep.writeUInt32LE(h, 8);
    return new Promise<Balasan>((r) => {
      this.menunggu.set(seq, r);
      this.tulis(1, Buffer.concat([kep, data]));
    });
  }
  async tutup() {
    const t0 = performance.now();
    await new Promise<void>((r) => {
      this.tutupAnda = r;
      this.tulis(0, Buffer.from(JSON.stringify({ t: 'tutup' })));
      setTimeout(r, 5000);
    });
    const batas = new Promise<string>((r) => setTimeout(() => r('timeout'), 5000));
    const s = await Promise.race([this.p.exited.then((k) => `kode ${k}`), batas]);
    if (s === 'timeout') this.p.kill();
    return { msTerminate: performance.now() - t0, catatan: `proses node ${s}` };
  }
}

// ---------- pembanding Python ----------
function bacaFixture(): { n: number; kotak: number[][] }[] {
  const baris = readFileSync(FIXTURE, 'utf8').split('\n').filter(Boolean);
  return baris.map((b) => {
    const o = JSON.parse(b) as {
      i: number;
      dets: [number, number, number, number, number, string][];
    };
    const k = o.dets.map((d) => [
      d[1],
      d[2],
      d[3],
      d[4],
      d[5] === 'mobil' ? 2 : d[5] === 'motor' ? 3 : d[5] === 'bus' ? 5 : 7,
    ]);
    return { n: o.dets.length, kotak: k };
  });
}
function iou(a: number[], b: number[]): number {
  const x1 = Math.max(a[0], b[0]);
  const y1 = Math.max(a[1], b[1]);
  const x2 = Math.min(a[2], b[2]);
  const y2 = Math.min(a[3], b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i;
  return u > 0 ? i / u : 0;
}

const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0;
};
const rata = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);

// ---------- utama ----------
async function utama() {
  const opsi: OpsiMesin = {
    model: MODEL(H),
    H,
    intra: intra || undefined,
    inter: inter || undefined,
    mode,
    opt,
  };
  const rssAwal = process.memoryUsage().rss / 1048576;
  let rssPuncak = rssAwal;
  let rssAnakPuncak = 0;
  const sampler = setInterval(() => {
    rssPuncak = Math.max(rssPuncak, process.memoryUsage().rss / 1048576);
  }, 250);

  const pek: Pekerja = skenario === 'bun' ? new PekerjaBun() : new PekerjaNode();
  const siap = await pek.init(opsi);
  if (siap.t !== 'siap') {
    console.log(`GAGAL init: ${(siap.pesan ?? '').slice(0, 300)}`);
    writeFileSync(
      resolve(dirHasil, `${label}.json`),
      JSON.stringify({ label, skenario, H, gagal: 'init', pesan: siap.pesan }, null, 1),
    );
    clearInterval(sampler);
    await pek.tutup();
    return;
  }

  const pembanding = bacaFixture();
  // statistik
  const infer: number[] = [];
  const pra: number[] = [];
  const pasca: number[] = [];
  const latensi: number[] = [];
  const jedaHasil: number[] = [];
  let selesai = 0;
  let galatFrame = 0;
  let stallLebih5 = 0;
  let terakhirHasil = performance.now();
  const cocok15: boolean[] = [];
  const selisih: number[] = [];
  const selisihAbs: number[] = [];
  let iouMatch = 0;
  let iouTotal = 0;
  let iouMatch50 = 0;
  const sampelDets: { n: number }[] = [];

  // pemantau macet + log per menit (mode stabilitas)
  const tMulaiMs = performance.now();
  let menitKe = 0;
  let selesaiMenitLalu = 0;
  const inferMenit: number[] = [];
  let gapMaksMenit = 0;
  const pemantau = setInterval(() => {
    const kini = performance.now();
    if (kini - terakhirHasil > 5000 && selesai > 0) {
      stallLebih5++;
      terakhirHasil = kini; // hitung sekali per 5 detik
    }
    if (durasi > 0 && kini - tMulaiMs >= (menitKe + 1) * 60_000) {
      menitKe++;
      const baris = {
        menit: menitKe,
        frameTotal: selesai,
        fpsMenit: +((selesai - selesaiMenitLalu) / 60).toFixed(2),
        inferMs: +rata(inferMenit).toFixed(1),
        gapMaksMs: +gapMaksMenit.toFixed(0),
        rssUtamaMb: +(process.memoryUsage().rss / 1048576).toFixed(0),
        rssAnakMb: +rssAnakPuncak.toFixed(0),
        stall5s: stallLebih5,
        galat: galatFrame,
      };
      appendFileSync(logMenit, `${JSON.stringify(baris)}\n`);
      selesaiMenitLalu = selesai;
      inferMenit.length = 0;
      gapMaksMenit = 0;
    }
  }, 1000);

  async function proses(
    seq: number,
    f: { lebar: number; tinggi: number; data: Uint8Array },
    hitung: boolean,
  ) {
    const t0 = performance.now();
    const b = await pek.kirim(seq, f.lebar, f.tinggi, f.data);
    const kini = performance.now();
    if (!hitung) return b;
    if (b.t !== 'hasil') {
      galatFrame++;
      if (galatFrame <= 3)
        appendFileSync(logMenit, `galat seq=${seq}: ${(b.pesan ?? '').slice(0, 300)}\n`);
      return b;
    }
    selesai++;
    const gap = kini - terakhirHasil;
    jedaHasil.push(gap);
    gapMaksMenit = Math.max(gapMaksMenit, gap);
    terakhirHasil = kini;
    infer.push(b.infer!);
    pra.push(b.pra!);
    pasca.push(b.pasca!);
    inferMenit.push(b.infer!);
    latensi.push(kini - t0);
    if (skenario === 'node') rssAnakPuncak = Math.max(rssAnakPuncak, b.rssMb ?? 0);
    // pembanding hanya putaran pertama
    const idx = seq % maxFrame;
    if (seq < maxFrame && pembanding[idx]) {
      const py = pembanding[idx];
      const n = (b.dets!.length / 6) | 0;
      const d = n - py.n;
      selisih.push(d);
      selisihAbs.push(Math.abs(d));
      cocok15.push(Math.abs(d) <= Math.max(2, 0.15 * py.n));
      sampelDets.push({ n });
      // IoU >= 0.9: tiap kotak Python dicari pasangan terbaik (kelas sama) di keluaran ONNX
      for (const k of py.kotak) {
        let terbaik = 0;
        for (let j = 0; j < n; j++) {
          const o = j * 6;
          if (b.dets![o + 5] !== k[4]) continue;
          const v = iou(k, [b.dets![o], b.dets![o + 1], b.dets![o + 2], b.dets![o + 3]]);
          if (v > terbaik) terbaik = v;
        }
        iouTotal++;
        if (terbaik >= 0.9) iouMatch++;
        if (terbaik >= 0.5) iouMatch50++;
      }
    }
    return b;
  }

  // jalankan: putaran(-putaran) video
  let seqGlobal = 0;
  let tMulaiE2E = 0;
  let tMulaiBaca = performance.now();
  let putaran = 0;
  let pemanasan = false;
  const tAkhirDurasi = durasi > 0 ? performance.now() + durasi * 1000 : 0;
  let selesaiKarena = 'frame habis';
  const dalamPenerbangan = new Set<Promise<unknown>>();
  let frameTerbaca = 0;

  while (true) {
    const sumber = BerkasVideo({
      jalur: VIDEO,
      stride: 3,
      ffmpeg: FFMPEG,
      lebar: 1280,
      tinggi: 574,
      fps: 30,
    });
    if (putaran === 0) tMulaiBaca = performance.now();
    let dalamPutaran = 0;
    try {
      for await (const f of sumber.bingkai()) {
        frameTerbaca++;
        if (!pemanasan) {
          // satu pemanasan dibuang: frame pertama diproses sekali tanpa dihitung
          await proses(
            999_999_999,
            { lebar: f.lebar, tinggi: f.tinggi, data: f.data.slice() },
            false,
          );
          pemanasan = true;
          tMulaiE2E = performance.now();
          terakhirHasil = tMulaiE2E;
        }
        const s = seqGlobal++;
        const p = proses(s, f, true);
        dalamPenerbangan.add(p);
        void p.finally(() => dalamPenerbangan.delete(p));
        while (dalamPenerbangan.size >= inflight) await Promise.race(dalamPenerbangan);
        dalamPutaran++;
        if (durasi === 0 && dalamPutaran >= maxFrame) {
          selesaiKarena = 'batas frame';
          break;
        }
        if (durasi > 0 && performance.now() >= tAkhirDurasi) {
          selesaiKarena = 'durasi habis';
          break;
        }
      }
    } finally {
      await sumber.tutup();
    }
    await Promise.all([...dalamPenerbangan]);
    putaran++;
    if (durasi === 0) break;
    if (performance.now() >= tAkhirDurasi) break;
  }
  const tAkhirE2E = performance.now();
  clearInterval(pemantau);
  clearInterval(sampler);
  rssPuncak = Math.max(rssPuncak, process.memoryUsage().rss / 1048576);
  const rssAkhir = process.memoryUsage().rss / 1048576;
  const durasiDetik = (tAkhirE2E - tMulaiE2E) / 1000;

  const ringkas = {
    label,
    skenario,
    runtime: siap.runtime,
    H,
    opsi: { intra, inter, mode: mode ?? 'sequential(bawaan)', opt: opt ?? 'all(bawaan)', inflight },
    msMuatModel: +(siap.msMuat ?? 0).toFixed(0),
    frameDiproses: selesai,
    frameGalat: galatFrame,
    putaran,
    selesaiKarena,
    detikTotal: +durasiDetik.toFixed(1),
    fpsE2E: +(selesai / durasiDetik).toFixed(2),
    fpsE2EDariBuka: +(selesai / ((tAkhirE2E - tMulaiBaca) / 1000)).toFixed(2),
    inferMs: { rata: +rata(infer).toFixed(1), p95: +pct(infer, 0.95).toFixed(1) },
    praMs: { rata: +rata(pra).toFixed(1), p95: +pct(pra, 0.95).toFixed(1) },
    pascaMs: { rata: +rata(pasca).toFixed(2) },
    latensiRoundtripMs: { rata: +rata(latensi).toFixed(1), p95: +pct(latensi, 0.95).toFixed(1) },
    jedaHasilMaksMs: +Math.max(0, ...jedaHasil).toFixed(0),
    stallLebih5s: stallLebih5,
    rssMb: {
      awal: +rssAwal.toFixed(0),
      puncakUtama: +rssPuncak.toFixed(0),
      akhirUtama: +rssAkhir.toFixed(0),
      puncakAnak: +rssAnakPuncak.toFixed(0),
    },
    banding: {
      frameDibanding: cocok15.length,
      persenFrameDalam15Atau2: +(
        (100 * cocok15.filter(Boolean).length) /
        Math.max(1, cocok15.length)
      ).toFixed(1),
      selisihRata: +rata(selisih).toFixed(2),
      selisihAbsRata: +rata(selisihAbs).toFixed(2),
      kotakOnnxRata: +rata(sampelDets.map((s) => s.n)).toFixed(2),
      kotakPythonRata: +rata(pembanding.map((p) => p.n)).toFixed(2),
      kotakPythonCocokIoU90Persen: +((100 * iouMatch) / Math.max(1, iouTotal)).toFixed(1),
      kotakPythonCocokIoU50Persen: +((100 * iouMatch50) / Math.max(1, iouTotal)).toFixed(1),
    },
    galatWorker: (pek as PekerjaBun).galat ?? [],
  };

  const tTutup = performance.now();
  const t = await pek.tutup();
  (ringkas as Record<string, unknown>).tutup = {
    ...t,
    msTotalTutup: +(performance.now() - tTutup).toFixed(0),
    rssSetelahTutupMb: +(process.memoryUsage().rss / 1048576).toFixed(0),
  };
  writeFileSync(resolve(dirHasil, `${label}.json`), JSON.stringify(ringkas, null, 1));
  console.log(
    `${label}: fpsE2E=${ringkas.fpsE2E} infer=${ringkas.inferMs.rata}/${ringkas.inferMs.p95}ms rss=${ringkas.rssMb.puncakUtama}MB frame=${selesai} galat=${galatFrame}`,
  );

  // proses harus keluar sendiri; bila ada handle tertinggal, watchdog memaksa keluar dengan kode 3
  const tSelesai = performance.now();
  process.on('exit', (kode) => {
    appendFileSync(
      logMenit,
      `exit kode=${kode} setelah ${(performance.now() - tSelesai).toFixed(0)} ms dari tutup selesai\n`,
    );
  });
  setTimeout(() => {
    appendFileSync(
      logMenit,
      'WATCHDOG: proses tidak keluar sendiri dalam 10 detik (handle tertinggal)\n',
    );
    process.exit(3);
  }, 10_000).unref();
}

void KELAS_NAMA;
utama().catch((e) => {
  console.log(`GALAT utama: ${String(e?.stack ?? e).slice(0, 500)}`);
  process.exit(2);
});
