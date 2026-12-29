/**
 * Alat ukur aturan (f) "masuk lewat sisi zona" (plan 2026-12-01 bagian E). Memutar ulang SATU klip (stride tetap
 * ±10 fps lewat `server/deteksi/putar-ulang.ts`; BUKAN live ±5 fps), mengambil deteksi SEKALI, lalu menjalankan mesin
 * dua kali pada deteksi yang sama: `ANTREAN_MASUK_SISI=1` (varian `sisi-nyala`) dan `=0` (`sisi-mati`), supaya
 * kontribusi aturan (f) terlihat. Env ANTREAN_MASUK_SISI ditimpa alat ini; ambang lain tetap dari env.
 * Perilaku mesin hitung/live TIDAK diubah (hanya pencatat opsional `AntreanIo.catat`).
 *
 * Keluaran: per menit per jenis (masuk garis, masuk sisi, masuk tepi, keluar, antre detik ke-30), daftar kejadian
 * masuk lewat sisi/tepi (waktu, jenis, id track) untuk dicek manual di video, dan bila `--gt` diberikan, selisih
 * terhadap hitungan manual. Tanpa GT: angka pembanding, BUKAN akurasi.
 *
 * Pemakaian:
 *   bun run --cwd "<jalur>\dashboard" tools/ukur-masuk-sisi.ts --klip ..\riset\asset\clip_60s.mp4
 *     [--nama <klip di GT>] [--gt <ground_truth.csv>] [--kamera klip-uji] [--db storage/app.db]
 *     [--penanda <konfig.json> | --config-asset [--garis-masuk-sintetis]] [--latar <png>]
 *     [--model <onnx>] [--stride N] [--intra N] [--out tools/hasil/masuk-sisi]
 * Penanda: bawaan = versi aktif `--kamera` dari `--db` (dibuka HANYA-BACA). Model bawaan = model aktif dashboard.
 * Butuh FFMPEG_PATH (atau ffmpeg di PATH).
 */
import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BerkasVideo } from '../server/deteksi/berkas';
import { sesuaikanKepala } from '../server/deteksi/detektor';
import { jalurFfmpeg } from '../server/deteksi/ffmpeg';
import { MesinOrt } from '../server/deteksi/mesin-ort';
import { type HasilVarian, ukurKlip } from '../server/hitung/ukur-klip';
import {
  bandingkan,
  barisRingkas,
  CATATAN_PEMBANDING,
  csvKejadian,
  csvUkur,
  type HasilBanding,
  parseGt,
} from '../server/hitung/ukur-logika';
import { opsiAntreanIoDariEnv } from '../server/lalin/antrean-io';
import { type Citra, citraDariBytes } from '../server/lalin/citra';
import { dedupDariEnv } from '../server/lalin/dedup';
import type { KonfigKamera } from '../server/lalin/konfig';
import { FPS_BANDING, strideUntuk } from '../server/model/banding';
import { modelAktif } from '../server/model/simpan';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
/** Garis masuk sintetis (piksel 1280x574, sama dengan `tools/ukur-antrean-io.ts`): tepi atas zona antrean timur. */
const GARIS_MASUK_PX = { a: [893, 178], b: [998, 184], dari: [945, 120] } as const;

interface Argumen {
  klip: string;
  nama: string;
  gt: string | null;
  kamera: string;
  db: string;
  penanda: string | null;
  configAsset: boolean;
  sintetis: boolean;
  latar: string | null;
  model: string | null;
  stride: number | null;
  intra: number;
  out: string;
}

function bacaArgumen(argv: readonly string[]): Argumen {
  const nilai = new Map<string, string>();
  const bendera = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) throw new Error(`argumen tak dikenal: ${a}`);
    const k = a.slice(2);
    if (['config-asset', 'garis-masuk-sintetis'].includes(k)) bendera.add(k);
    else {
      const v = argv[++i];
      if (v === undefined) throw new Error(`--${k} butuh nilai`);
      nilai.set(k, v);
    }
  }
  const klip = nilai.get('klip') ?? path.join(ROOT, 'riset', 'asset', 'clip_60s.mp4');
  const n = (k: string) => (nilai.has(k) ? Number(nilai.get(k)) : null);
  return {
    klip,
    nama: nilai.get('nama') ?? path.basename(klip).replace(/\.[^.]+$/, ''),
    gt: nilai.get('gt') ?? null,
    kamera: nilai.get('kamera') ?? 'klip-uji',
    db: nilai.get('db') ?? path.join(DIR, 'storage', 'app.db'),
    penanda: nilai.get('penanda') ?? null,
    configAsset: bendera.has('config-asset'),
    sintetis: bendera.has('garis-masuk-sintetis'),
    latar: nilai.get('latar') ?? null,
    model: nilai.get('model') ?? null,
    stride: n('stride'),
    intra: n('intra') ?? 0,
    out: nilai.get('out') ?? path.join(DIR, 'tools', 'hasil', 'masuk-sisi'),
  };
}

function muatPenanda(a: Argumen): { konfig: KonfigKamera; sumber: string } {
  if (a.penanda)
    return {
      konfig: JSON.parse(readFileSync(a.penanda, 'utf8')) as KonfigKamera,
      sumber: `berkas ${path.basename(a.penanda)}`,
    };
  if (a.configAsset) {
    const konfig = bangunKonfigKlipUji(
      readFileSync(path.join(ROOT, 'riset', 'asset', 'config.json'), 'utf8'),
    );
    if (a.sintetis) {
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
    }
    return {
      konfig,
      sumber: `riset/asset/config.json${a.sintetis ? ' + garis masuk sintetis' : ''}`,
    };
  }
  // Versi aktif kamera dari DB, dibuka HANYA-BACA (tidak menjalankan migrasi, tidak menulis).
  const db = new Database(a.db, { readonly: true });
  try {
    const b = db
      .query(
        'SELECT nomor, konfig_json FROM penanda_versi WHERE kamera_id = ? ORDER BY nomor DESC LIMIT 1',
      )
      .get(a.kamera) as { nomor: number; konfig_json: string } | null;
    if (!b) throw new Error(`kamera "${a.kamera}" belum punya penanda di ${path.basename(a.db)}`);
    return { konfig: JSON.parse(b.konfig_json) as KonfigKamera, sumber: `${a.kamera} v${b.nomor}` };
  } finally {
    db.close();
  }
}

async function muatLatar(jalur: string, lebar: number, tinggi: number): Promise<Citra | null> {
  if (!existsSync(jalur)) return null;
  const p = Bun.spawn(
    [
      jalurFfmpeg(),
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-i',
      jalur,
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
  return data.length === lebar * tinggi * 3 ? citraDariBytes(data, lebar, tinggi) : null;
}

async function main() {
  const a = bacaArgumen(process.argv.slice(2));
  if (!existsSync(a.klip)) throw new Error(`klip tidak ada: ${path.basename(a.klip)}`);
  const { konfig, sumber: sumberPenanda } = muatPenanda(a);
  if (!konfig.kaki.some((k) => k.garisMasuk))
    console.warn(
      'PERINGATAN: penanda tanpa garis masuk, antrean input-output tidak tersedia (semua angka 0). Pakai penanda dengan garis masuk, atau --config-asset --garis-masuk-sintetis untuk klip-uji.',
    );
  const gt = a.gt ? parseGt(readFileSync(a.gt, 'utf8')) : null;
  const dedup = dedupDariEnv(process.env.DETEKSI_DEDUP);
  const { io, kunci } = opsiAntreanIoDariEnv(process.env);

  const m = a.model
    ? { id: 'berkas', jalur: path.resolve(a.model), tinggi: 448, lebar: 960, jalurTetap: true }
    : modelAktif();
  const opsiMesin = sesuaikanKepala(
    {
      model: m.jalur,
      H: m.tinggi,
      W: m.lebar,
      intra: a.intra,
      conf: 0.1,
      jalurTetap: m.jalurTetap,
    },
    process.env,
  );
  const ort = new MesinOrt(opsiMesin);
  await ort.muat();

  const sumber = BerkasVideo({ jalur: a.klip, stride: a.stride ?? 3, label: 'klip-uji' });
  await sumber.buka();
  const fpsVideo = sumber.info.fps ?? 30;
  const stride = a.stride ?? strideUntuk(fpsVideo);
  if (a.stride === null && stride !== 3) {
    // Sumber sudah dibuka dengan stride 3; buka ulang dengan stride yang benar bila fps bukan 30.
    await sumber.tutup().catch(() => {});
  }
  const sumberPakai =
    a.stride === null && stride !== 3
      ? BerkasVideo({ jalur: a.klip, stride, label: 'klip-uji' })
      : sumber;

  const hasil = await ukurKlip({
    sumber: sumberPakai,
    stride,
    fpsVideo,
    deteksi: async (rgb, w, h) => ({ dets: (await ort.deteksi(rgb, w, h)).dets, inferMs: 0 }),
    konfig,
    latar: (l, t) => muatLatar(a.latar ?? path.join(ROOT, 'riset', 'asset', 'latar.png'), l, t),
    dedup,
    antreanIo: { io, kunci },
  }).finally(() => ort.lepas());
  const { durasiProsesDetik: durasiProses, fpsEfektif, durasiKlipDetik: durasiKlip } = hasil;
  const hv: HasilVarian[] = hasil.varian;
  const banding: Record<string, HasilBanding> = {};
  if (gt) for (const v of hv) banding[v.nama] = bandingkan(gt, v.tabel, a.nama);

  mkdirSync(a.out, { recursive: true });
  const stempel = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dasar = path.join(a.out, `${a.nama}-${stempel}`);
  writeFileSync(
    `${dasar}.json`,
    JSON.stringify(
      {
        dibuat: new Date().toISOString(),
        catatan: gt ? 'Dibandingkan dengan hitungan manual (GT).' : CATATAN_PEMBANDING,
        klip: a.nama,
        penanda: sumberPenanda,
        model: { id: m.id, berkas: path.basename(opsiMesin.model) },
        putarUlang: {
          stride,
          fpsVideo,
          fpsEfektif,
          frame: hasil.frame,
          durasiKlipDetik: durasiKlip,
          durasiProsesDetik: durasiProses,
          dedup,
          catatan: `stride tetap (bukan live ±5 fps); target ${FPS_BANDING} fps`,
        },
        varian: hv.map((v) => ({ ...v, banding: banding[v.nama] ?? null })),
      },
      null,
      2,
    ),
  );
  writeFileSync(`${dasar}-menit.csv`, csvUkur(hv));
  writeFileSync(
    `${dasar}-kejadian.csv`,
    csvKejadian(
      hv.map((v) => ({
        nama: v.nama,
        kejadian: v.kejadian,
      })),
    ),
  );

  console.log(
    `klip ${a.nama} | penanda ${sumberPenanda} | model ${path.basename(opsiMesin.model)} | ${hasil.frame} frame, stride ${stride} (${Math.round(fpsEfektif * 10) / 10} fps, bukan live) | proses ${durasiProses} s`,
  );
  for (const v of hv) {
    const t = v.total;
    console.log(
      `${v.nama}: masuk garis ${t.masukGaris}, masuk sisi ${t.masukSisi}, masuk tepi ${t.masukTepi}, keluar ${t.keluar}, antre akhir ${Object.values(v.antreAkhir).reduce((x, y) => x + y, 0)}`,
    );
    const b = banding[v.nama];
    if (b) {
      for (const l of barisRingkas(v.nama, b)) console.log(l);
      if (b.barisGtDiluarKlip)
        console.log(`  ${b.barisGtDiluarKlip} baris GT di luar klip (dilewati)`);
      if (b.menitParsial.length)
        console.log(`  menit parsial (klip berakhir di tengah menit): ${b.menitParsial.join(',')}`);
    }
  }
  if (!gt) console.log(CATATAN_PEMBANDING);
  console.log(`hasil: ${path.relative(DIR, dasar)}{.json,-menit.csv,-kejadian.csv}`);
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  });
}
