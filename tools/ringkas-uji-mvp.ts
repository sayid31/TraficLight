/**
 * Ringkasan uji MVP Max Pressure (L5 plan `plan/2026-12-23-mvp-max-pressure-kamera.md`): kriteria 3 dan 4.
 * Input HANYA berkas CSV hasil unduhan ("Unduh log keputusan (CSV)" di kartu Lampu); tidak membaca basis data.
 *
 * Pemakaian (dari folder `dashboard`):
 *   bun tools/ringkas-uji-mvp.ts kriteria3 --log log.csv --penilaian penilaian.csv [--format md|json]
 *   bun tools/ringkas-uji-mvp.ts kriteria4 --log log.csv [--format md|json]
 *
 * Kolom log: lihat `KOLOM_CSV` di `server/bayangan/log-keputusan.ts`. Kolom penilaian pemilik (tabel D
 * `plan/uji.md`): `waktu` (waktu_iso atau waktu_ms dari log), `kaki_dipilih`, `kaki_terpadat_menurut_pemilik`,
 * `cocok` (ya/tidak), `catatan`. Pemisah koma atau titik koma (hasil simpan Excel Indonesia).
 */
import { readFileSync } from 'node:fs';
import { PARAM_BAYANGAN_BAWAAN } from '../server/bayangan/konfig';
import { MesinBayangan, type ParamBayangan, type StatusKamera } from '../server/bayangan/mesin';

export class GalatRingkas extends Error {}

export const LABEL_KRITERIA3 =
  'Uji awal sampel kecil, bukan klaim akurasi. "Kaki terpadat" memakai antrean MODEL di log, bukan hitungan nyata.';
export const LABEL_KRITERIA4 =
  'Model bayangan buatan sendiri, arus jenuh 5100 kend/jam asumsi, bukan lalu lintas nyata.';

// ================================================================= CSV

/** Urai CSV (kutip ganda, "" = kutip, CRLF/LF). Baris yang seluruh selnya kosong dibuang. */
export function uraiCsv(teks: string, pemisah = ','): string[][] {
  const t = teks.charCodeAt(0) === 0xfeff ? teks.slice(1) : teks;
  const baris: string[][] = [];
  let sel = '';
  let row: string[] = [];
  let kutip = false;
  const akhiriSel = () => {
    row.push(sel);
    sel = '';
  };
  const akhiriBaris = () => {
    akhiriSel();
    if (row.some((s) => s.trim() !== '')) baris.push(row);
    row = [];
  };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (kutip) {
      if (c === '"' && t[i + 1] === '"') {
        sel += '"';
        i++;
      } else if (c === '"') kutip = false;
      else sel += c;
    } else if (c === '"') kutip = true;
    else if (c === pemisah) akhiriSel();
    else if (c === '\n') akhiriBaris();
    else if (c !== '\r') sel += c;
  }
  if (kutip) throw new GalatRingkas('CSV rusak: tanda kutip ganda tidak ditutup.');
  if (sel !== '' || row.length > 0) akhiriBaris();
  return baris;
}

function bacaBerkas(jalur: string, nama: string): string {
  try {
    return readFileSync(jalur, 'utf8');
  } catch (e) {
    throw new GalatRingkas(
      `Berkas ${nama} tidak bisa dibaca (${jalur}): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

/** Header + baris menjadi objek per baris; header wajib memuat `wajib`. */
function tabel(
  teks: string,
  nama: string,
  wajib: readonly string[],
  pemisah?: string,
): { baris: Record<string, string>[]; noBaris: number[] } {
  const sep = pemisah ?? (teks.split(/\r?\n/, 1)[0].includes(';') ? ';' : ',');
  const semua = uraiCsv(teks, sep);
  if (semua.length === 0) throw new GalatRingkas(`Berkas ${nama} kosong.`);
  const head = semua[0].map((h) => h.trim().toLowerCase());
  const hilang = wajib.filter((k) => !head.includes(k));
  if (hilang.length > 0)
    throw new GalatRingkas(`Berkas ${nama} tidak punya kolom: ${hilang.join(', ')}.`);
  const baris: Record<string, string>[] = [];
  const noBaris: number[] = [];
  semua.slice(1).forEach((r, i) => {
    const o: Record<string, string> = {};
    head.forEach((h, j) => {
      o[h] = (r[j] ?? '').trim();
    });
    baris.push(o);
    noBaris.push(i + 2);
  });
  if (baris.length === 0) throw new GalatRingkas(`Berkas ${nama} tidak berisi baris data.`);
  return { baris, noBaris };
}

// ================================================================= log keputusan

export interface BarisLog {
  waktuMs: number;
  waktuIso: string;
  detik: number;
  pemicu: string;
  fasePrev: string;
  faseDipilih: string;
  lamaHijauS: number;
  tekanan: Record<string, number>;
  /** Masuk per menit per arah (null = '-' di log). */
  masukPerMenit: Record<string, number | null>;
}

const KOLOM_LOG = [
  'waktu_iso',
  'waktu_ms',
  'detik_simulasi',
  'pemicu',
  'fase_dipilih',
  'lama_hijau_dtk',
  'tekanan_per_kaki_kend',
  'masukan_per_kaki',
] as const;

function angka(v: string, nama: string, no: number): number {
  const n = Number(v);
  if (v === '' || !Number.isFinite(n))
    throw new GalatRingkas(`Log baris ${no}: kolom ${nama} bukan angka ("${v}").`);
  return n;
}

export function uraiLog(teks: string): BarisLog[] {
  const { baris, noBaris } = tabel(teks, 'log keputusan', KOLOM_LOG, ',');
  return baris.map((b, i) => {
    const no = noBaris[i];
    const tekanan: Record<string, number> = {};
    for (const m of b.tekanan_per_kaki_kend.matchAll(/(\S+?)=(-?[\d.]+)/g))
      tekanan[m[1]] = Number(m[2]);
    if (Object.keys(tekanan).length === 0)
      throw new GalatRingkas(`Log baris ${no}: kolom tekanan_per_kaki_kend kosong atau rusak.`);
    const masukPerMenit: Record<string, number | null> = {};
    for (const seg of b.masukan_per_kaki.split(' | ')) {
      const m = seg.match(/^(.+?): .*masuk_per_menit=(\S+)/);
      if (!m) throw new GalatRingkas(`Log baris ${no}: kolom masukan_per_kaki rusak ("${seg}").`);
      masukPerMenit[m[1]] = m[2] === '-' ? null : angka(m[2], 'masuk_per_menit', no);
    }
    return {
      waktuMs: angka(b.waktu_ms, 'waktu_ms', no),
      waktuIso: b.waktu_iso,
      detik: angka(b.detik_simulasi, 'detik_simulasi', no),
      pemicu: b.pemicu,
      fasePrev: b.fase_sebelumnya ?? '',
      faseDipilih: b.fase_dipilih,
      lamaHijauS: angka(b.lama_hijau_dtk, 'lama_hijau_dtk', no),
      tekanan,
      masukPerMenit,
    };
  });
}

/** Kaki dipilih termasuk yang bertekanan terbesar di log (seri dihitung cocok). */
function terbesar(b: BarisLog): boolean {
  const t = b.tekanan[b.faseDipilih];
  if (t === undefined)
    throw new GalatRingkas(
      `Log ${b.waktuIso}: fase_dipilih "${b.faseDipilih}" tidak ada di kolom tekanan.`,
    );
  return t >= Math.max(...Object.values(b.tekanan)) - 1e-9;
}

// ================================================================= kriteria 3

export interface StatJenis {
  jumlah: number;
  /** Kaki dipilih = kaki bertekanan terbesar di log. */
  terbesar: number;
  persenTerbesar: number | null;
  /** Hanya dari penilaian pemilik. */
  cocokYa?: number;
  persenCocok?: number | null;
}

export interface HasilKriteria3 {
  label: string;
  titik: number;
  cocokYa: number;
  persenCocok: number | null;
  targetPersen: number;
  dilampauiTarget: boolean | null;
  tidakDitemukanDiLog: number;
  kakiBedaDenganLog: number;
  perJenis: Record<string, StatJenis>;
  /** Seluruh log (bukan hanya titik yang dinilai). */
  seluruhLog: { jumlah: number; perJenis: Record<string, StatJenis> };
}

const JENIS = ['tekanan', 'pengaman-tunggu', 'hijau-maks', 'hijau-kosong'] as const;
const persen = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

function waktuMs(v: string, no: number): number {
  const n = /^\d+$/.test(v) ? Number(v) : Date.parse(v);
  if (!Number.isFinite(n))
    throw new GalatRingkas(`Penilaian baris ${no}: kolom waktu tidak terbaca ("${v}").`);
  return n;
}

export function ringkasKriteria3(teksLog: string, teksPenilaian: string): HasilKriteria3 {
  const log = uraiLog(teksLog);
  const { baris, noBaris } = tabel(teksPenilaian, 'penilaian', [
    'waktu',
    'kaki_dipilih',
    'kaki_terpadat_menurut_pemilik',
    'cocok',
  ]);
  const jenis = (): Record<string, StatJenis> =>
    Object.fromEntries(
      JENIS.map((j) => [j, { jumlah: 0, terbesar: 0, persenTerbesar: null, cocokYa: 0 }]),
    );
  const perJenis = jenis();
  const seluruh = jenis();
  const slot = (m: Record<string, StatJenis>, j: string): StatJenis => {
    m[j] ??= { jumlah: 0, terbesar: 0, persenTerbesar: null, cocokYa: 0 };
    return m[j];
  };
  for (const b of log) {
    const s = slot(seluruh, b.pemicu);
    s.jumlah++;
    if (terbesar(b)) s.terbesar++;
  }
  let ya = 0;
  let tidakAda = 0;
  let beda = 0;
  baris.forEach((r, i) => {
    const no = noBaris[i];
    const cocok = r.cocok.toLowerCase();
    if (cocok !== 'ya' && cocok !== 'tidak')
      throw new GalatRingkas(
        `Penilaian baris ${no}: kolom cocok harus "ya" atau "tidak" ("${r.cocok}").`,
      );
    if (cocok === 'ya') ya++;
    const t = waktuMs(r.waktu, no);
    let hit: BarisLog | undefined;
    for (const b of log)
      if (
        Math.abs(b.waktuMs - t) <= 1000 &&
        (!hit || Math.abs(b.waktuMs - t) < Math.abs(hit.waktuMs - t))
      )
        hit = b;
    if (!hit) {
      tidakAda++;
      return;
    }
    if (r.kaki_dipilih && r.kaki_dipilih !== hit.faseDipilih) beda++;
    const s = slot(perJenis, hit.pemicu);
    s.jumlah++;
    if (cocok === 'ya') s.cocokYa = (s.cocokYa ?? 0) + 1;
    if (terbesar(hit)) s.terbesar++;
  });
  for (const m of [perJenis, seluruh])
    for (const s of Object.values(m)) {
      s.persenTerbesar = persen(s.terbesar, s.jumlah);
      if (m === perJenis) s.persenCocok = persen(s.cocokYa ?? 0, s.jumlah);
      else s.cocokYa = undefined;
    }
  const pc = persen(ya, baris.length);
  return {
    label: LABEL_KRITERIA3,
    titik: baris.length,
    cocokYa: ya,
    persenCocok: pc,
    targetPersen: 80,
    dilampauiTarget: pc === null ? null : pc > 80,
    tidakDitemukanDiLog: tidakAda,
    kakiBedaDenganLog: beda,
    perJenis,
    seluruhLog: { jumlah: log.length, perJenis: seluruh },
  };
}

// ================================================================= kriteria 4

export interface StatModel {
  rataTotal: number;
  p95Total: number;
  rataPerKaki: Record<string, number>;
  p95PerKaki: Record<string, number>;
  tungguMaksPerKakiS: Record<string, number>;
  pengamanTunggu: number;
  pindah: number;
}

export interface HasilKriteria4 {
  label: string;
  catatan: string[];
  kaki: string[];
  durasiS: number;
  titikLog: number;
  pemakaianPengamanTungguDiLog: number;
  maxPressure: StatModel;
  waktuTetap: StatModel;
  /** (tetap - MP) / tetap x 100; positif = Max Pressure lebih sedikit menunggu. Null bila tetap = 0. */
  selisihPersen: { total: number | null; perKaki: Record<string, number | null> };
}

const r1 = (v: number) => Math.round(v * 10) / 10;

function persentil(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(p * s.length) - 1))];
}

/** Satu model dari deret kedatangan (kend/detik per kaki per detik). `mp` = Max Pressure, selain itu waktu tetap. */
function jalankan(
  param: ParamBayangan,
  kaki: string[],
  datang: number[][],
  mp: boolean,
): StatModel {
  const n = kaki.length;
  const m = new MesinBayangan(n, param);
  const status: StatusKamera[] = Array(n).fill(mp ? 'sehat' : 'putus');
  if (mp) {
    m.mode.mode = 'max-pressure';
    m.mode.target = 'max-pressure';
  }
  const antrean: number[][] = kaki.map(() => []);
  const total: number[] = [];
  const tungguMaks = Array(n).fill(0);
  let pengaman = 0;
  let pindah = 0;
  for (const d of datang) {
    const h = m.langkah({ datang: d, status });
    if (h.pindah) {
      pindah++;
      const a = h.pindah.alasan;
      if (
        a.jenis === 'algoritma' &&
        a.keputusan.algoritma === 'max-pressure' &&
        a.keputusan.aturan === 'pengaman-tunggu'
      )
        pengaman++;
    }
    let jml = 0;
    for (let i = 0; i < n; i++) {
      antrean[i].push(m.antrean[i]);
      jml += m.antrean[i];
      tungguMaks[i] = Math.max(tungguMaks[i], m.lampu.lamaMerah[i]);
    }
    total.push(jml);
  }
  const rata = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return {
    rataTotal: r1(rata(total)),
    p95Total: r1(persentil(total, 0.95)),
    rataPerKaki: Object.fromEntries(kaki.map((k, i) => [k, r1(rata(antrean[i]))])),
    p95PerKaki: Object.fromEntries(kaki.map((k, i) => [k, r1(persentil(antrean[i], 0.95))])),
    tungguMaksPerKakiS: Object.fromEntries(kaki.map((k, i) => [k, r1(tungguMaks[i])])),
    pengamanTunggu: pengaman,
    pindah,
  };
}

export function ringkasKriteria4(
  teksLog: string,
  param: ParamBayangan = PARAM_BAYANGAN_BAWAAN,
): HasilKriteria4 {
  const log = uraiLog(teksLog);
  if (log.length < 2)
    throw new GalatRingkas(
      'Kriteria 4 butuh minimal 2 baris keputusan di log untuk membentuk deret kedatangan.',
    );
  for (let i = 1; i < log.length; i++)
    if (log[i].detik <= log[i - 1].detik)
      throw new GalatRingkas(
        `Log baris ${i + 2}: detik_simulasi tidak naik (${log[i - 1].detik} lalu ${log[i].detik}); log mungkin melewati restart server. Potong CSV ke satu rentang tanpa restart.`,
      );
  const kaki = Object.keys(log[0].tekanan);
  const mulai = log[0].detik;
  const akhir = log[log.length - 1].detik;
  const datang: number[][] = [];
  let idx = 0;
  for (let t = mulai; t < akhir; t++) {
    while (idx + 1 < log.length - 1 && log[idx + 1].detik <= t) idx++;
    const b = log[idx];
    datang.push(kaki.map((k) => (b.masukPerMenit[k] ?? 0) / 60));
  }
  const mpStat = jalankan(param, kaki, datang, true);
  const tetap = jalankan(param, kaki, datang, false);
  const sel = (tetapV: number, mpV: number) =>
    tetapV > 0 ? r1(((tetapV - mpV) / tetapV) * 100) : null;
  return {
    label: LABEL_KRITERIA4,
    catatan: [
      'Kedatangan direkonstruksi dari kolom masuk_per_menit tiap baris, dianggap konstan sampai baris berikutnya (log hanya mencatat saat pergantian fase), jadi perkiraan kasar. Nilai "-" dianggap 0.',
      'Model dimulai dengan antrean kosong; keduanya memakai deret kedatangan dan parameter bawaan yang sama.',
      '"Waktu tetap" = mode timer (hijau 20 dtk per kaki, urutan tetap). "Max Pressure" = fase bertekanan terbesar dengan pengaman tunggu 120 dtk.',
      '"Kendaraan menunggu" = antrean model per detik (kendaraan), bukan hitungan nyata.',
    ],
    kaki,
    durasiS: akhir - mulai,
    titikLog: log.length,
    pemakaianPengamanTungguDiLog: log.filter((b) => b.pemicu === 'pengaman-tunggu').length,
    maxPressure: mpStat,
    waktuTetap: tetap,
    selisihPersen: {
      total: sel(tetap.rataTotal, mpStat.rataTotal),
      perKaki: Object.fromEntries(
        kaki.map((k) => [k, sel(tetap.rataPerKaki[k], mpStat.rataPerKaki[k])]),
      ),
    },
  };
}

// ================================================================= keluaran

const pct = (v: number | null | undefined) => (v === null || v === undefined ? '-' : `${v}%`);

export function mdKriteria3(h: HasilKriteria3): string {
  const baris = (m: Record<string, StatJenis>, dinilai: boolean) =>
    Object.entries(m)
      .map(([j, s]) =>
        dinilai
          ? `| ${j} | ${s.jumlah} | ${s.cocokYa ?? 0} (${pct(s.persenCocok)}) | ${s.terbesar} (${pct(s.persenTerbesar)}) |`
          : `| ${j} | ${s.jumlah} | ${s.terbesar} (${pct(s.persenTerbesar)}) |`,
      )
      .join('\n');
  return [
    '# Ringkasan kriteria 3 (periksa titik keputusan)',
    '',
    `> ${h.label}`,
    '',
    `- Jumlah titik dinilai: ${h.titik}`,
    `- Cocok menurut pemilik: ${h.cocokYa} (${pct(h.persenCocok)}); target lebih dari ${h.targetPersen}%: ${h.dilampauiTarget === null ? '-' : h.dilampauiTarget ? 'tercapai' : 'belum tercapai'}`,
    `- Titik yang waktunya tidak ketemu di log: ${h.tidakDitemukanDiLog}`,
    `- Titik dengan kaki_dipilih beda dari log: ${h.kakiBedaDenganLog}`,
    '',
    '## Per jenis keputusan (titik yang dinilai)',
    '',
    '| Jenis | Jumlah | Cocok menurut pemilik | Kaki dipilih = tekanan terbesar di log |',
    '| --- | --- | --- | --- |',
    baris(h.perJenis, true),
    '',
    `## Seluruh log (${h.seluruhLog.jumlah} keputusan)`,
    '',
    '| Jenis | Jumlah | Kaki dipilih = tekanan terbesar di log |',
    '| --- | --- | --- |',
    baris(h.seluruhLog.perJenis, false),
    '',
    'Catatan: jenis `pengaman-tunggu`, `hijau-maks`, `hijau-kosong` sengaja bukan tekanan terbesar, jadi dipisah. Pada jenis `tekanan` angka "= tekanan terbesar" hampir pasti tinggi karena aturannya memang memilih tekanan terbesar; ukuran yang berarti adalah kolom "Cocok menurut pemilik".',
    '',
  ].join('\n');
}

export function mdKriteria4(h: HasilKriteria4): string {
  const f = (m: Record<string, number>) => h.kaki.map((k) => m[k]).join(' / ');
  return [
    '# Ringkasan kriteria 4 (Max Pressure vs waktu tetap, model bayangan)',
    '',
    `> ${h.label}`,
    '',
    ...h.catatan.map((c) => `- ${c}`),
    '',
    `Durasi model: ${h.durasiS} dtk dari ${h.titikLog} baris log. Kaki (urutan): ${h.kaki.join(' / ')}.`,
    '',
    '| Ukuran (kendaraan menunggu) | Max Pressure | Waktu tetap | Selisih (positif = MP lebih sedikit) |',
    '| --- | --- | --- | --- |',
    `| Rata-rata total | ${h.maxPressure.rataTotal} | ${h.waktuTetap.rataTotal} | ${pct(h.selisihPersen.total)} |`,
    `| p95 total | ${h.maxPressure.p95Total} | ${h.waktuTetap.p95Total} | - |`,
    `| Rata-rata per kaki (${h.kaki.join('/')}) | ${f(h.maxPressure.rataPerKaki)} | ${f(h.waktuTetap.rataPerKaki)} | ${h.kaki.map((k) => pct(h.selisihPersen.perKaki[k])).join(' / ')} |`,
    `| p95 per kaki | ${f(h.maxPressure.p95PerKaki)} | ${f(h.waktuTetap.p95PerKaki)} | - |`,
    `| Tunggu maksimum per kaki (dtk) | ${f(h.maxPressure.tungguMaksPerKakiS)} | ${f(h.waktuTetap.tungguMaksPerKakiS)} | - |`,
    `| Jumlah pindah fase | ${h.maxPressure.pindah} | ${h.waktuTetap.pindah} | - |`,
    `| Pemakaian pengaman tunggu | ${h.maxPressure.pengamanTunggu} (model) | - | - |`,
    '',
    `Pengaman tunggu pada log asli: ${h.pemakaianPengamanTungguDiLog} baris.`,
    '',
  ].join('\n');
}

// ================================================================= CLI

function argumen(av: string[]): { perintah: string; opsi: Record<string, string> } {
  const [perintah, ...sisa] = av;
  const opsi: Record<string, string> = {};
  for (let i = 0; i < sisa.length; i++) {
    const k = sisa[i];
    if (!k.startsWith('--') || sisa[i + 1] === undefined)
      throw new GalatRingkas(`Opsi tidak dikenal atau tanpa nilai: ${k}`);
    opsi[k.slice(2)] = sisa[++i];
  }
  return { perintah: perintah ?? '', opsi };
}

const BANTUAN = `Pemakaian:
  bun tools/ringkas-uji-mvp.ts kriteria3 --log <log.csv> --penilaian <penilaian.csv> [--format md|json]
  bun tools/ringkas-uji-mvp.ts kriteria4 --log <log.csv> [--format md|json]`;

/** Jalankan CLI; mengembalikan teks keluaran. Galat masukan = GalatRingkas. */
export function jalankanCli(av: string[]): string {
  const { perintah, opsi } = argumen(av);
  const format = opsi.format ?? 'md';
  if (format !== 'md' && format !== 'json')
    throw new GalatRingkas(`--format harus md atau json (diberikan "${format}").`);
  if (perintah !== 'kriteria3' && perintah !== 'kriteria4') throw new GalatRingkas(BANTUAN);
  if (!opsi.log) throw new GalatRingkas(`--log wajib.\n${BANTUAN}`);
  if (perintah === 'kriteria3' && !opsi.penilaian)
    throw new GalatRingkas(`--penilaian wajib untuk kriteria3.\n${BANTUAN}`);
  const log = bacaBerkas(opsi.log, 'log keputusan');
  if (perintah === 'kriteria3') {
    const h = ringkasKriteria3(log, bacaBerkas(opsi.penilaian, 'penilaian'));
    return format === 'json' ? `${JSON.stringify(h, null, 2)}\n` : mdKriteria3(h);
  }
  const h = ringkasKriteria4(log);
  return format === 'json' ? `${JSON.stringify(h, null, 2)}\n` : mdKriteria4(h);
}

if (import.meta.main) {
  try {
    process.stdout.write(jalankanCli(process.argv.slice(2)));
  } catch (e) {
    if (!(e instanceof GalatRingkas)) throw e;
    process.stderr.write(`Galat: ${e.message}\n`);
    process.exit(1);
  }
}
