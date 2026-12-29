/**
 * Logika murni alat `tools/banding-provider.ts` (paritas penyedia inferensi cpu vs dml): IoU, pencocokan kotak
 * serakah per kelas, agregasi selisih jumlah deteksi, ringkasan waktu, dan catatan toleransi usulan. Tanpa ONNX/GPU,
 * jadi bisa diuji dengan data sintetis. Format deteksi = daftar datar [x1,y1,x2,y2,skor,kelas, ...] seperti mesin.
 */

/** Toleransi USUL (belum disepakati pemilik): hanya catatan, bukan lulus/gagal keras. */
export const TOLERANSI = {
  selisihJumlahMaks: 1,
  persenFrameMin: 95,
  iouRataMin: 0.95,
  hitungMutlak: 1,
  hitungPersen: 5,
} as const;

export const IOU_PASANGAN_MIN = 0.5;

export type Kotak = readonly [number, number, number, number];

export function iouKotak(a: Kotak, b: Kotak): number {
  const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (iw <= 0 || ih <= 0) return 0;
  const irisan = iw * ih;
  const luasA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const luasB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const gab = luasA + luasB - irisan;
  return gab > 0 ? irisan / gab : 0;
}

interface Det {
  kotak: Kotak;
  kelas: number;
}

function uraikan(dets: readonly number[]): Det[] {
  const h: Det[] = [];
  for (let i = 0; i + 5 < dets.length; i += 6)
    h.push({
      kotak: [
        dets[i] as number,
        dets[i + 1] as number,
        dets[i + 2] as number,
        dets[i + 3] as number,
      ],
      kelas: dets[i + 5] as number,
    });
  return h;
}

export interface HasilCocok {
  jumlahA: number;
  jumlahB: number;
  /** IoU tiap pasangan (IoU >= `iouMin`, kelas sama). */
  iou: number[];
}

/** Pencocokan serakah per kelas: pasangan IoU tertinggi lebih dulu, tiap kotak dipakai sekali. */
export function cocokkanKotak(
  detsA: readonly number[],
  detsB: readonly number[],
  iouMin: number = IOU_PASANGAN_MIN,
): HasilCocok {
  const a = uraikan(detsA);
  const b = uraikan(detsB);
  const kandidat: { i: number; j: number; iou: number }[] = [];
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const da = a[i] as Det;
      const db = b[j] as Det;
      if (da.kelas !== db.kelas) continue;
      const v = iouKotak(da.kotak, db.kotak);
      if (v >= iouMin) kandidat.push({ i, j, iou: v });
    }
  kandidat.sort((x, y) => y.iou - x.iou || x.i - y.i || x.j - y.j);
  const pakaiA = new Set<number>();
  const pakaiB = new Set<number>();
  const iou: number[] = [];
  for (const k of kandidat) {
    if (pakaiA.has(k.i) || pakaiB.has(k.j)) continue;
    pakaiA.add(k.i);
    pakaiB.add(k.j);
    iou.push(k.iou);
  }
  return { jumlahA: a.length, jumlahB: b.length, iou };
}

export interface RingkasParitas {
  frame: number;
  /** Persen frame dengan |selisih jumlah deteksi| <= `TOLERANSI.selisihJumlahMaks`. */
  persenSelisihLe1: number;
  selisihMaks: number;
  selisihRata: number;
  pasangan: number;
  /** Deteksi tanpa pasangan (jumlah semua frame) di A dan B. */
  tanpaPasanganA: number;
  tanpaPasanganB: number;
  iouRata: number | null;
  iouMin: number | null;
}

const bulat = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

export function agregasiParitas(
  pasanganFrame: ReadonlyArray<{ a: readonly number[]; b: readonly number[] }>,
): RingkasParitas {
  let le1 = 0;
  let maks = 0;
  let jumlahSelisih = 0;
  let pasangan = 0;
  let tanpaA = 0;
  let tanpaB = 0;
  let totalIou = 0;
  let iouMin = 1;
  for (const f of pasanganFrame) {
    const c = cocokkanKotak(f.a, f.b);
    const s = Math.abs(c.jumlahA - c.jumlahB);
    if (s <= TOLERANSI.selisihJumlahMaks) le1++;
    maks = Math.max(maks, s);
    jumlahSelisih += s;
    pasangan += c.iou.length;
    tanpaA += c.jumlahA - c.iou.length;
    tanpaB += c.jumlahB - c.iou.length;
    for (const v of c.iou) {
      totalIou += v;
      if (v < iouMin) iouMin = v;
    }
  }
  const n = pasanganFrame.length;
  return {
    frame: n,
    persenSelisihLe1: n ? bulat((le1 / n) * 100, 1) : 0,
    selisihMaks: maks,
    selisihRata: n ? bulat(jumlahSelisih / n) : 0,
    pasangan,
    tanpaPasanganA: tanpaA,
    tanpaPasanganB: tanpaB,
    iouRata: pasangan ? bulat(totalIou / pasangan, 6) : null,
    iouMin: pasangan ? bulat(iouMin, 6) : null,
  };
}

export interface RingkasWaktu {
  frame: number;
  /** FPS rata-rata = frame / total (pra + infer + pasca), setelah membuang frame pemanasan. */
  fps: number;
  fpsInferSaja: number;
  msPra: number;
  msInfer: number;
  msPasca: number;
  dibuang: number;
}

/** `sampel` per frame: waktu ms tiap tahap. Frame pemanasan awal dibuang (bukan beban stabil). */
export function ringkasWaktu(
  sampel: ReadonlyArray<{ pra: number; infer: number; pasca: number }>,
  pemanasan = 3,
): RingkasWaktu {
  const dibuang = sampel.length > pemanasan ? pemanasan : 0;
  const s = sampel.slice(dibuang);
  const n = s.length;
  const jum = (k: 'pra' | 'infer' | 'pasca') => s.reduce((t, x) => t + x[k], 0);
  const pra = jum('pra');
  const infer = jum('infer');
  const pasca = jum('pasca');
  const total = pra + infer + pasca;
  return {
    frame: n,
    fps: total > 0 ? bulat((n / total) * 1000, 2) : 0,
    fpsInferSaja: infer > 0 ? bulat((n / infer) * 1000, 2) : 0,
    msPra: n ? bulat(pra / n, 2) : 0,
    msInfer: n ? bulat(infer / n, 2) : 0,
    msPasca: n ? bulat(pasca / n, 2) : 0,
    dibuang,
  };
}

export interface Hitungan {
  masuk: number;
  keluar: number;
}

/** Selisih hitungan dalam toleransi usulan: |d| <= 1 atau |d| <= 5% dari yang lebih besar. */
export function dalamToleransiHitung(a: number, b: number): boolean {
  const d = Math.abs(a - b);
  return d <= TOLERANSI.hitungMutlak || d <= (Math.max(a, b) * TOLERANSI.hitungPersen) / 100;
}

export interface Catatan {
  kriteria: string;
  nilai: string;
  memenuhi: boolean | null;
}

/** Catatan terhadap toleransi usulan (informasi, bukan lulus/gagal keras). */
export function catatanToleransi(
  p: RingkasParitas,
  hitungan: { cpu: Hitungan; dml: Hitungan } | null,
  waktu?: { cpu: RingkasWaktu; dml: RingkasWaktu },
): Catatan[] {
  const c: Catatan[] = [
    {
      kriteria: `selisih jumlah deteksi <= ${TOLERANSI.selisihJumlahMaks} pada >= ${TOLERANSI.persenFrameMin}% frame`,
      nilai: `${p.persenSelisihLe1}%`,
      memenuhi: p.persenSelisihLe1 >= TOLERANSI.persenFrameMin,
    },
    {
      kriteria: `IoU rata-rata pasangan >= ${TOLERANSI.iouRataMin}`,
      nilai: p.iouRata === null ? '-' : String(p.iouRata),
      memenuhi: p.iouRata === null ? null : p.iouRata >= TOLERANSI.iouRataMin,
    },
  ];
  if (waktu && waktu.dml.fpsInferSaja < waktu.cpu.fpsInferSaja * 1.05)
    c.push({
      kriteria: 'dml lebih cepat dari cpu (waktu infer; >5%)',
      nilai: `cpu ${waktu.cpu.fpsInferSaja} / dml ${waktu.dml.fpsInferSaja} FPS-infer; periksa apakah dml sungguh aktif`,
      memenuhi: false,
    });
  if (hitungan) {
    for (const k of ['masuk', 'keluar'] as const)
      c.push({
        kriteria: `hitungan ${k} dalam ±${TOLERANSI.hitungMutlak} atau ±${TOLERANSI.hitungPersen}%`,
        nilai: `cpu ${hitungan.cpu[k]} / dml ${hitungan.dml[k]}`,
        memenuhi: dalamToleransiHitung(hitungan.cpu[k], hitungan.dml[k]),
      });
  } else c.push({ kriteria: 'hitungan masuk/keluar klip', nilai: 'tidak diukur', memenuhi: null });
  return c;
}

export interface LaporanParitas {
  klip: string;
  model: string;
  stride: number;
  frame: number;
  provider: { cpu: string; dml: string };
  waktu: { cpu: RingkasWaktu; dml: RingkasWaktu };
  paritas: RingkasParitas;
  hitungan: { cpu: Hitungan; dml: Hitungan } | null;
  catatanHitungan?: string;
  catatan: Catatan[];
}

export function tabelTeks(l: LaporanParitas): string {
  const w = (r: RingkasWaktu) =>
    `${String(r.fps).padStart(7)} ${String(r.fpsInferSaja).padStart(9)} ${String(r.msPra).padStart(7)} ${String(r.msInfer).padStart(8)} ${String(r.msPasca).padStart(8)}`;
  const baris = [
    `klip ${l.klip} | model ${l.model} | stride ${l.stride} | ${l.frame} frame`,
    `provider aktual: pass 1 = ${l.provider.cpu}, pass 2 = ${l.provider.dml}`,
    '',
    'provider      FPS  FPS-infer  ms-pra  ms-infer  ms-pasca   (frame pemanasan dibuang)',
    `cpu       ${w(l.waktu.cpu)}`,
    `dml       ${w(l.waktu.dml)}`,
    '',
    `selisih jumlah deteksi per frame: <=1 pada ${l.paritas.persenSelisihLe1}% frame, maks ${l.paritas.selisihMaks}, rata-rata ${l.paritas.selisihRata}`,
    `pasangan kotak (IoU>=${IOU_PASANGAN_MIN}, kelas sama): ${l.paritas.pasangan}; tanpa pasangan cpu ${l.paritas.tanpaPasanganA}, dml ${l.paritas.tanpaPasanganB}; IoU rata-rata ${l.paritas.iouRata ?? '-'}, terendah ${l.paritas.iouMin ?? '-'}`,
    l.hitungan
      ? `hitungan klip: cpu masuk ${l.hitungan.cpu.masuk}/keluar ${l.hitungan.cpu.keluar}; dml masuk ${l.hitungan.dml.masuk}/keluar ${l.hitungan.dml.keluar}`
      : `hitungan klip: tidak diukur${l.catatanHitungan ? ` (${l.catatanHitungan})` : ''}`,
    '',
    'Catatan terhadap toleransi USULAN (belum disepakati; bukan lulus/gagal keras):',
    ...l.catatan.map(
      (c) =>
        `  [${c.memenuhi === null ? '?' : c.memenuhi ? 'ya' : 'tidak'}] ${c.kriteria}: ${c.nilai}`,
    ),
  ];
  return baris.join('\n');
}
