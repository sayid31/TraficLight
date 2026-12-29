/**
 * Alat paritas penyedia inferensi (plan 2026-12-09 bagian C, S0): jalankan model ONNX aktif dengan provider `cpu`
 * dan `dml` (DirectML) pada frame yang SAMA dari klip video lokal (bukan CCTV), lalu bandingkan: FPS (pra + infer +
 * pasca), selisih jumlah deteksi per frame, IoU rata-rata kotak yang dipasangkan (serakah per kelas, IoU>=0,5), dan
 * hitungan masuk/keluar klip per provider (mesin lalu-lintas dengan penanda `klip-uji`: riset/asset/config.json + garis
 * masuk sintetis; dilewati dengan catatan bila gagal). Toleransi hanya catatan usulan, bukan lulus/gagal keras.
 *
 * Pemakaian (HANYA Bun Windows; DirectML tidak ada di WSL/Linux; butuh FFMPEG_PATH atau ffmpeg di PATH):
 *   bun run --cwd "<jalur>\dashboard" tools/banding-provider.ts [--klip <mp4>] [--model <onnx>] [--maks-frame N]
 *     [--vid-stride N | --stride N] [--intra N] [--keluar <berkas.json>] [--tanpa-hitungan]
 * Bawaan: klip `riset/asset/clip_60s.mp4`, model aktif dashboard, stride 3, keluaran `storage/banding-provider-<waktu>.json`.
 * Bila dml ternyata jatuh ke cpu (mis. bukan Windows, DirectML.dll hilang), alat berhenti dengan pesan jelas.
 * Keluaran: tabel teks ke konsol + JSON ringkas ke `--keluar`. Tidak ada gambar/frame yang dicetak atau disimpan.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BerkasVideo } from '../server/deteksi/berkas';
import { sesuaikanKepala } from '../server/deteksi/detektor';
import { MesinOrt, type ProviderOrt } from '../server/deteksi/mesin-ort';
import { putarUlang } from '../server/deteksi/putar-ulang';
import { ukurKlip } from '../server/hitung/ukur-klip';
import { dedupDariEnv } from '../server/lalin/dedup';
import type { KonfigKamera } from '../server/lalin/konfig';
import { strideUntuk } from '../server/model/banding';
import { modelAktif } from '../server/model/simpan';
import {
  agregasiParitas,
  catatanToleransi,
  type Hitungan,
  type LaporanParitas,
  ringkasWaktu,
  tabelTeks,
} from './banding-provider-logika';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
/** Garis masuk sintetis (piksel 1280x574), sama dengan `tools/ukur-masuk-sisi.ts`. */
const GARIS_MASUK_PX = { a: [893, 178], b: [998, 184], dari: [945, 120] } as const;

interface Argumen {
  klip: string;
  model: string | null;
  maksFrame: number | null;
  stride: number | null;
  intra: number;
  keluar: string;
  tanpaHitungan: boolean;
}

function bacaArgumen(argv: readonly string[]): Argumen {
  const nilai = new Map<string, string>();
  const bendera = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new Error(`argumen tak dikenal: ${a}`);
    const k = a.slice(2);
    if (k === 'tanpa-hitungan') bendera.add(k);
    else {
      const v = argv[++i];
      if (v === undefined) throw new Error(`--${k} butuh nilai`);
      nilai.set(k, v);
    }
  }
  const n = (k: string) => (nilai.has(k) ? Number(nilai.get(k)) : null);
  const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return {
    klip: nilai.get('klip') ?? path.join(ROOT, 'riset', 'asset', 'clip_60s.mp4'),
    model: nilai.get('model') ?? null,
    maksFrame: n('maks-frame'),
    stride: n('vid-stride') ?? n('stride'),
    intra: n('intra') ?? 0,
    keluar: nilai.get('keluar') ?? path.join(DIR, 'storage', `banding-provider-${stempel}.json`),
    tanpaHitungan: bendera.has('tanpa-hitungan'),
  };
}

function konfigKlipUji(): KonfigKamera {
  const konfig = bangunKonfigKlipUji(
    readFileSync(path.join(ROOT, 'riset', 'asset', 'config.json'), 'utf8'),
  );
  const kaki = konfig.kaki[0];
  if (!kaki) throw new Error('penanda tanpa kaki');
  const n = (p: readonly [number, number]) => [p[0] / 1280, p[1] / 574] as [number, number];
  kaki.garisMasuk = {
    id: 'masuk-sintetis',
    nama: 'masuk sintetis',
    a: n(GARIS_MASUK_PX.a),
    b: n(GARIS_MASUK_PX.b),
    dari: n(GARIS_MASUK_PX.dari),
  };
  return konfig;
}

async function main() {
  const a = bacaArgumen(process.argv.slice(2));
  if (!existsSync(a.klip)) throw new Error(`klip tidak ada: ${path.basename(a.klip)}`);
  const m = a.model
    ? { id: 'berkas', jalur: path.resolve(a.model), tinggi: 448, lebar: 960, jalurTetap: true }
    : modelAktif();
  const buatMesin = (provider: ProviderOrt) =>
    new MesinOrt(
      sesuaikanKepala(
        {
          model: m.jalur,
          H: m.tinggi,
          W: m.lebar,
          intra: a.intra,
          conf: 0.1,
          jalurTetap: m.jalurTetap,
          provider,
        },
        { ...process.env, DETEKSI_PROVIDER: provider },
      ),
    );
  const mesinCpu = buatMesin('cpu');
  const mesinDml = buatMesin('dml');
  await mesinCpu.muat();
  await mesinDml.muat();
  console.log(`provider aktual: pass cpu = ${mesinCpu.provider}, pass dml = ${mesinDml.provider}`);
  if (mesinDml.provider !== 'dml' || mesinCpu.provider !== 'cpu') {
    await Promise.all([mesinCpu.lepas(), mesinDml.lepas()]);
    throw new Error(
      'DML tidak aktif (jatuh ke cpu); perbandingan dibatalkan agar tidak membandingkan cpu dengan cpu. Jalankan di Bun Windows dengan DirectML.dll tersedia.',
    );
  }

  const bukaSumber = async () => {
    const s = BerkasVideo({ jalur: a.klip, stride: a.stride ?? 3, label: 'klip-uji' });
    await s.buka();
    return s;
  };
  let sumber = await bukaSumber();
  const fpsVideo = sumber.info.fps ?? 30;
  const stride = a.stride ?? strideUntuk(fpsVideo);
  if (a.stride === null && stride !== 3) {
    await sumber.tutup().catch(() => {});
    sumber = BerkasVideo({ jalur: a.klip, stride, label: 'klip-uji' });
  }

  const wCpu: { pra: number; infer: number; pasca: number }[] = [];
  const wDml: { pra: number; infer: number; pasca: number }[] = [];
  const detsFrame: { a: number[]; b: number[] }[] = [];
  const bungkus =
    (mesin: MesinOrt, w: typeof wCpu) => async (rgb: Uint8Array, lebar: number, tinggi: number) => {
      const r = await mesin.deteksi(rgb, lebar, tinggi);
      w.push({ pra: r.pra, infer: r.infer, pasca: r.pasca });
      return { dets: r.dets, inferMs: r.infer };
    };
  let diproses = 0;
  const hasil = await putarUlang({
    sumber,
    detektor: [bungkus(mesinCpu, wCpu), bungkus(mesinDml, wDml)],
    batal: () => a.maksFrame !== null && diproses >= a.maksFrame,
    perFrame(_i, _f, r) {
      detsFrame.push({ a: (r[0]?.dets ?? []).slice(), b: (r[1]?.dets ?? []).slice() });
      diproses++;
      if (diproses % 20 === 0) console.log(`  ${diproses} frame...`);
    },
  }).finally(() => Promise.all([mesinCpu.lepas(), mesinDml.lepas()]));

  // Hitungan masuk/keluar: putar ulang klip dengan deteksi tersimpan tiap provider (deteksi tak dihitung ulang).
  let hitungan: { cpu: Hitungan; dml: Hitungan } | null = null;
  let catatanHitungan: string | undefined;
  if (a.tanpaHitungan) catatanHitungan = '--tanpa-hitungan';
  else {
    try {
      const konfig = konfigKlipUji();
      const dedup = dedupDariEnv(process.env.DETEKSI_DEDUP);
      const hitung = async (kunci: 'a' | 'b'): Promise<Hitungan> => {
        let i = 0;
        const s = BerkasVideo({ jalur: a.klip, stride, label: 'klip-uji' });
        const r = await ukurKlip({
          sumber: s,
          stride,
          fpsVideo,
          deteksi: async () => ({ dets: detsFrame[i++]?.[kunci] ?? [], inferMs: 0 }),
          konfig,
          latar: async () => null,
          dedup,
          varian: [true],
          batal: () => i >= detsFrame.length,
        });
        const t = (r.varian[0] as (typeof r.varian)[number]).total;
        return { masuk: t.masukGaris + t.masukSisi + t.masukTepi, keluar: t.keluar };
      };
      hitungan = { cpu: await hitung('a'), dml: await hitung('b') };
    } catch (e) {
      catatanHitungan = `mesin lalu-lintas gagal: ${(e instanceof Error ? e.message : String(e)).slice(0, 120)}`;
    }
  }

  const paritas = agregasiParitas(detsFrame);
  const laporan: LaporanParitas = {
    klip: path.basename(a.klip),
    model: path.basename(m.jalur),
    stride,
    frame: hasil.frame,
    provider: { cpu: mesinCpu.provider, dml: mesinDml.provider },
    waktu: { cpu: ringkasWaktu(wCpu), dml: ringkasWaktu(wDml) },
    paritas,
    hitungan,
    catatanHitungan,
    catatan: catatanToleransi(paritas, hitungan, {
      cpu: ringkasWaktu(wCpu),
      dml: ringkasWaktu(wDml),
    }),
  };
  mkdirSync(path.dirname(a.keluar), { recursive: true });
  writeFileSync(
    a.keluar,
    JSON.stringify({ dibuat: new Date().toISOString(), ...laporan }, null, 2),
  );
  console.log(tabelTeks(laporan));
  console.log(`hasil: ${path.relative(DIR, a.keluar)}`);
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
