/** Peta papan ketik hitung manual (murni, diuji). */
import { JENIS, type Jenis, LABEL_TIPE, type TipeKejadian } from './tipe';

export const KECEPATAN = [0.1, 0.25, 0.5, 0.75, 1] as const;

export type AksiHitungKey =
  | { tipe: 'catat'; jenis: Jenis }
  | { tipe: 'mode'; mode: TipeKejadian }
  | { tipe: 'putar' }
  | { tipe: 'undo' }
  | { tipe: 'redo' }
  | { tipe: 'lompat'; detik: number }
  | { tipe: 'frame'; arah: 1 | -1 }
  | { tipe: 'kecepatan'; arah: 1 | -1 }
  | { tipe: 'antre' }
  | { tipe: 'bantuan' }
  | { tipe: 'potonganUlang' }
  | { tipe: 'potonganBerikut' }
  | { tipe: 'simpan' };

export interface TombolHitung {
  key: string;
  code?: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  tag: string;
  /** Atribut `type` bila target `<input>`. */
  tipeInput?: string;
  /** Atribut `role` target (mis. `slider`, `tab`). */
  role?: string;
  mengetik: boolean;
  dialogTerbuka: boolean;
}

const INPUT_BUKAN_TEKS = new Set(['radio', 'checkbox', 'range', 'button', 'submit']);

/** true bila fokus di isian yang menerima ketikan (radio/checkbox/range bukan isian teks). */
export function sedangMengetikEl(el: {
  tag: string;
  tipeInput?: string;
  editable?: boolean;
}): boolean {
  if (el.editable) return true;
  if (el.tag === 'INPUT') return !INPUT_BUKAN_TEKS.has((el.tipeInput ?? 'text').toLowerCase());
  return el.tag === 'TEXTAREA' || el.tag === 'SELECT';
}

/**
 * Angka 1-7 = catat satu kendaraan jenis itu pada mode aktif (cara tercepat). A/S/D = mode masuk garis, masuk
 * sisi, keluar. Dimatikan saat mengetik atau dialog terbuka.
 */
export function putuskanTombol(t: TombolHitung): AksiHitungKey | null {
  if (t.mengetik || t.dialogTerbuka) return null;
  const k = t.key.toLowerCase();
  if (t.ctrl) {
    if (k === 'z') return { tipe: t.shift ? 'redo' : 'undo' };
    if (k === 'y') return { tipe: 'redo' };
    if (k === 's') return { tipe: 'simpan' };
    return null;
  }
  if (t.alt) return null;
  // Slider dan tab menangani panah/spasi sendiri: jangan seek ganda.
  if (t.role === 'slider' || t.role === 'tab') return null;
  const kontrolNative =
    t.tag === 'INPUT' && INPUT_BUKAN_TEKS.has((t.tipeInput ?? '').toLowerCase());
  if (kontrolNative && (t.key === ' ' || t.key.startsWith('Arrow'))) return null;
  const tombol = t.tag === 'BUTTON' || t.tag === 'A';
  if (/^[1-7]$/.test(t.key)) return { tipe: 'catat', jenis: JENIS[Number(t.key) - 1] as Jenis };
  switch (k) {
    case 'a':
      return { tipe: 'mode', mode: 'masuk' };
    case 's':
      return { tipe: 'mode', mode: 'masuk_sisi' };
    case 'd':
      return { tipe: 'mode', mode: 'keluar' };
    case 'k':
      return { tipe: 'putar' };
    case ' ':
      return tombol ? null : { tipe: 'putar' };
    case 'arrowleft':
      return { tipe: 'lompat', detik: -5 };
    case 'arrowright':
      return { tipe: 'lompat', detik: 5 };
    case ',':
      return { tipe: 'frame', arah: -1 };
    case '.':
      return { tipe: 'frame', arah: 1 };
    case '[':
      return { tipe: 'kecepatan', arah: -1 };
    case ']':
      return { tipe: 'kecepatan', arah: 1 };
    case 'j':
      return { tipe: 'lompat', detik: -LANGKAH_HALUS_S };
    case 'l':
      return { tipe: 'lompat', detik: LANGKAH_HALUS_S };
    case 'r':
      return { tipe: 'potonganUlang' };
    case 'f':
      return { tipe: 'potonganBerikut' };
    case '?':
      return { tipe: 'bantuan' };
    case 'n':
      return { tipe: 'antre' };
    default:
      return null;
  }
}

export function kecepatanBerikut(sekarang: number, arah: 1 | -1): number {
  let i = (KECEPATAN as readonly number[]).indexOf(sekarang);
  if (i < 0) i = KECEPATAN.length - 1;
  return KECEPATAN[Math.min(KECEPATAN.length - 1, Math.max(0, i + arah))] as number;
}

/** Jeda coba ulang simpan (ms) setelah `n` kegagalan beruntun: 2 dtk, berlipat ganda, maks 30 dtk. */
export const jedaCobaUlang = (n: number): number =>
  Math.min(30_000, 2000 * 2 ** Math.max(0, n - 1));

export const formatWaktu = (t: number): string => {
  const d = Math.max(0, t);
  const m = Math.floor(d / 60);
  const s = d - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** Langkah maju/mundur halus (J/L), selain 5 dtk (panah) dan satu frame (, .). */
export const LANGKAH_HALUS_S = 0.5;

export const WARNA_MODE: Record<TipeKejadian, string> = {
  masuk: 'blue',
  masuk_sisi: 'orange',
  keluar: 'teal',
};
export const HURUF_MODE: Record<TipeKejadian, string> = {
  masuk: 'A',
  masuk_sisi: 'S',
  keluar: 'D',
};

/** Aksi `tambah` untuk reducer: klik sel (jenis x tipe) mencatat dengan tipe sel itu, waktu = waktu video saat ini. */
export function aksiCatat(o: {
  waktu: number;
  durasi: number;
  jenis: Jenis;
  tipe: TipeKejadian;
  kecepatan: number;
}) {
  return {
    tipe: 'tambah' as const,
    t: Math.min(Math.max(0, o.waktu), Math.max(0, o.durasi - 0.001)),
    jenis: o.jenis,
    jenisTipe: o.tipe,
    kecepatan: o.kecepatan,
  };
}

export const UKURAN_POTONGAN = [5, 10] as const;
const TOLERANSI_JEDA_S = 0.02;

/** Awal potongan yang memuat waktu t (potongan sejajar kelipatan ukuran). */
export const mulaiPotongan = (t: number, ukuran: number): number =>
  Math.floor((Math.max(0, t) + 1e-6) / ukuran) * ukuran;

/** Akhir potongan, dipotong di durasi klip. */
export const akhirPotongan = (mulai: number, ukuran: number, durasi: number): number =>
  Math.min(mulai + ukuran, durasi);

/** Awal potongan berikut; tetap di potongan terakhir bila sudah di ujung klip. */
export function potonganBerikut(mulai: number, ukuran: number, durasi: number): number {
  const terakhir = mulaiPotongan(Math.max(0, durasi - 0.001), ukuran);
  return Math.min(mulai + ukuran, terakhir);
}

/** true bila pemutaran sudah mencapai ujung potongan (toleransi sepersekian frame). */
export const harusJedaPotongan = (t: number, akhir: number): boolean =>
  t >= akhir - TOLERANSI_JEDA_S;

/** Status papan ketik untuk penanda terlihat. */
export function statusPapan(o: { tabHitung: boolean; dialog: boolean; mengetik: boolean }): {
  aktif: boolean;
  teks: string;
} {
  if (!o.tabHitung) return { aktif: false, teks: 'Papan ketik nonaktif: tab bukan Hitung' };
  if (o.dialog) return { aktif: false, teks: 'Papan ketik nonaktif: dialog terbuka' };
  if (o.mengetik) return { aktif: false, teks: 'Papan ketik nonaktif: sedang mengetik' };
  return { aktif: true, teks: 'Papan ketik aktif' };
}

/** Daftar pintasan untuk hint dan lembar bantuan (satu sumber). */
export const DAFTAR_PINTASAN: { tombol: string; arti: string }[] = [
  {
    tombol: '1-7',
    arti: 'Catat satu kendaraan: motor, mobil, bus, truk, sepeda, becak, bentor (mode aktif)',
  },
  {
    tombol: 'A / S / D',
    arti: `Mode: ${LABEL_TIPE.masuk} / ${LABEL_TIPE.masuk_sisi} / ${LABEL_TIPE.keluar}`,
  },
  { tombol: 'Spasi / K', arti: 'Putar atau jeda' },
  { tombol: 'Panah kiri/kanan', arti: 'Mundur/maju 5 detik' },
  { tombol: 'J / L', arti: `Mundur/maju ${LANGKAH_HALUS_S} detik` },
  { tombol: ', / .', arti: 'Mundur/maju satu frame' },
  { tombol: '[ / ]', arti: 'Kecepatan lebih lambat/cepat (0,1x sampai 1x)' },
  { tombol: 'R', arti: 'Ulangi potongan (mode potongan aktif)' },
  { tombol: 'F', arti: 'Potongan berikut (mode potongan aktif)' },
  {
    tombol: 'N',
    arti: 'Isi antre manual menit ini (video lompat ke detik ke-30); antre otomatis dihitung dari tabel',
  },
  { tombol: 'Ctrl+Z / Ctrl+Y', arti: 'Urungkan / ulangi' },
  { tombol: 'Ctrl+S', arti: 'Simpan sekarang' },
  { tombol: '?', arti: 'Lembar bantuan ini (Esc menutup)' },
];
