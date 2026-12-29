/**
 * Log keputusan lampu bayangan (L2 plan MVP Max Pressure): logika MURNI (pembentukan baris, CSV, ringkasan), tanpa
 * basis data. Penyimpanan: `log-penyimpanan.ts`.
 *
 * Yang dicatat: SATU baris tiap hijau berakhir (pindah fase), bukan per frame atau per titik keputusan "pertahankan".
 * Dipilih karena paling sederhana dan cukup untuk kriteria 2 (tiap keputusan pindah punya tekanan + alasan) dan
 * kriteria 1 (persen waktu per mode dihitung dari lama hijau tiap baris). Satuan kendaraan; tanpa frame/URL CCTV.
 * "Tekanan" = antrean MODEL per kaki saat keputusan (angka yang dibandingkan Max Pressure; di mode timer hanya info).
 */
import { type KakiMasukan, pilihanTeks } from './kontrak';
import type { MesinBayangan, ModeBayangan, Perpindahan } from './mesin';

export type JenisPindah =
  | 'algoritma'
  | 'hijau_maks'
  | 'merah_maks'
  | 'tekanan'
  | 'pengaman-tunggu'
  | 'hijau-maks'
  | 'hijau-kosong';

/** Jenis baris: pada mode pilih-fase (tekanan) pemicu = aturan yang menang; selain itu = jenis alasan mesin. */
function jenisDari(a: Perpindahan['alasan']): JenisPindah {
  if (a.jenis === 'algoritma' && a.keputusan.algoritma === 'max-pressure') {
    const r = a.keputusan.aturan;
    if (r === 'tekanan' || r === 'pengaman-tunggu' || r === 'hijau-maks' || r === 'hijau-kosong')
      return r;
  }
  return a.jenis;
}

export interface MasukanKakiLog {
  /** Kendaraan masuk kumulatif sejak instans bayangan dimulai. */
  masukTotal: number;
  /** Kendaraan masuk per menit (jendela 60 dtk); null bila jendela belum ada / kamera tanpa penanda. */
  masukPerMenit: number | null;
  /** Antrean model (kendaraan). */
  antrean: number;
}

export interface BarisKeputusan {
  simpangId: string;
  /** Epoch ms jam server. */
  waktu: number;
  detikSimulasi: number;
  mode: ModeBayangan;
  jenis: JenisPindah;
  fasePrev: string;
  faseDipilih: string;
  lamaHijauS: number;
  tekanan: Record<string, number>;
  masukan: Record<string, MasukanKakiLog>;
  alasan: string;
}

const r1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Baris log dari perpindahan TERAKHIR mesin (panggil tepat setelah `mesin.langkah` yang mengembalikan `pindah`).
 * Null bila belum ada perpindahan. `spanduk` = teks mode timer (alasan timer) atau null.
 */
export function barisDariMesin(
  simpangId: string,
  waktuMs: number,
  mesin: MesinBayangan,
  kaki: KakiMasukan[],
  spanduk: string | null,
): BarisKeputusan | null {
  const p = mesin.riwayat[mesin.riwayat.length - 1];
  if (!p) return null;
  const arah = kaki.map((k) => k.arah);
  const tekanan: Record<string, number> = {};
  const masukan: Record<string, MasukanKakiLog> = {};
  kaki.forEach((k, i) => {
    const w = mesin.datangJendela(i);
    tekanan[k.arah] = r1(mesin.antrean[i]);
    masukan[k.arah] = {
      masukTotal: r1(mesin.datangTotal[i]),
      masukPerMenit: w.detik > 0 && k.adaPenanda === true ? r1((w.jumlah * 60) / w.detik) : null,
      antrean: r1(mesin.antrean[i]),
    };
  });
  return {
    simpangId,
    waktu: waktuMs,
    detikSimulasi: p.detik,
    mode: p.algoritma === 'max-pressure' ? 'max-pressure' : 'timer',
    jenis: jenisDari(p.alasan),
    fasePrev: arah[p.fase] ?? '?',
    faseDipilih: arah[p.ke] ?? '?',
    lamaHijauS: r1(p.lamaHijau),
    tekanan,
    masukan,
    alasan: pilihanTeks(p, arah, spanduk),
  };
}

export const KOLOM_CSV = [
  'waktu_iso',
  'waktu_ms',
  'simpang',
  'detik_simulasi',
  'mode',
  'pemicu',
  'fase_sebelumnya',
  'fase_dipilih',
  'lama_hijau_dtk',
  'tekanan_per_kaki_kend',
  'masukan_per_kaki',
  'alasan',
] as const;

const sel = (v: string | number) => {
  const s = String(v);
  return /[",\n\r;]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

const teksTekanan = (t: Record<string, number>) =>
  Object.entries(t)
    .map(([a, v]) => `${a}=${v}`)
    .join(' ');

const teksMasukan = (m: Record<string, MasukanKakiLog>) =>
  Object.entries(m)
    .map(
      ([a, v]) =>
        `${a}: masuk_total=${v.masukTotal} masuk_per_menit=${v.masukPerMenit ?? '-'} antrean=${v.antrean}`,
    )
    .join(' | ');

/** CSV (koma, header Indonesia, CRLF). Sel dengan koma/kutip/baris baru diberi kutip. */
export function keCsv(baris: BarisKeputusan[]): string {
  const lines = [KOLOM_CSV.join(',')];
  for (const b of baris)
    lines.push(
      [
        new Date(b.waktu).toISOString(),
        b.waktu,
        b.simpangId,
        b.detikSimulasi,
        b.mode,
        b.jenis,
        b.fasePrev,
        b.faseDipilih,
        b.lamaHijauS,
        teksTekanan(b.tekanan),
        teksMasukan(b.masukan),
        b.alasan,
      ]
        .map(sel)
        .join(','),
    );
  return `${lines.join('\r\n')}\r\n`;
}

export interface RingkasanKeputusan {
  jumlah: number;
  /** Total lama hijau (detik) yang dicatat, dasar persen mode. */
  totalHijauS: number;
  /** Persen waktu (dari lama hijau tercatat) per mode; null bila belum ada data. */
  persenMode: { maxPressure: number | null; timer: number | null };
  detikMode: { maxPressure: number; timer: number };
  /** Jumlah dan persen keputusan per fase hijau yang dipilih. */
  distribusiFase: Record<string, { jumlah: number; persen: number }>;
  pemicu: Partial<Record<JenisPindah, number>>;
  pertama: number | null;
  terakhir: number | null;
}

export type BarisRingkas = Pick<
  BarisKeputusan,
  'waktu' | 'mode' | 'jenis' | 'faseDipilih' | 'lamaHijauS'
>;

export function ringkas(baris: BarisRingkas[]): RingkasanKeputusan {
  const detikMode = { maxPressure: 0, timer: 0 };
  // Tiga jenis lama selalu ada; jenis pilih-fase (tekanan, pengaman-tunggu, ...) muncul bila pernah terjadi.
  const pemicu: Partial<Record<JenisPindah, number>> = {
    algoritma: 0,
    hijau_maks: 0,
    merah_maks: 0,
  };
  const fase: Record<string, number> = {};
  let pertama: number | null = null;
  let terakhir: number | null = null;
  for (const b of baris) {
    if (b.mode === 'max-pressure') detikMode.maxPressure += b.lamaHijauS;
    else detikMode.timer += b.lamaHijauS;
    pemicu[b.jenis] = (pemicu[b.jenis] ?? 0) + 1;
    fase[b.faseDipilih] = (fase[b.faseDipilih] ?? 0) + 1;
    pertama = pertama === null ? b.waktu : Math.min(pertama, b.waktu);
    terakhir = terakhir === null ? b.waktu : Math.max(terakhir, b.waktu);
  }
  const total = detikMode.maxPressure + detikMode.timer;
  const persen = (v: number) => (total > 0 ? Math.round((v / total) * 1000) / 10 : null);
  return {
    jumlah: baris.length,
    totalHijauS: r1(total),
    persenMode: { maxPressure: persen(detikMode.maxPressure), timer: persen(detikMode.timer) },
    detikMode: { maxPressure: r1(detikMode.maxPressure), timer: r1(detikMode.timer) },
    distribusiFase: Object.fromEntries(
      Object.entries(fase).map(([a, n]) => [
        a,
        { jumlah: n, persen: Math.round((n / baris.length) * 1000) / 10 },
      ]),
    ),
    pemicu,
    pertama,
    terakhir,
  };
}
