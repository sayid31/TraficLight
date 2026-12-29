/**
 * Reducer murni editor label (untuk `useReducer`). Satu seretan = satu entri undo (aksi dikirim SEKALI saat
 * dilepas). `revisi` naik pada tiap perubahan; `kotor` = ada perubahan sejak simpan terakhir yang berhasil.
 */
import { dariYolo, JUMLAH_KELAS, type KotakLabel, type KotakYolo, MAKS_KOTAK } from './kotak';
import { saringUsulan, type Usulan } from './pralabel';

export const BATAS_UNDO = 50;

export interface KeadaanLabel {
  kotak: KotakLabel[];
  terpilih: number | null;
  kelasAktif: number;
  undo: KotakLabel[][];
  redo: KotakLabel[][];
  kotor: boolean;
  /** Naik pada tiap perubahan isi kotak (termasuk undo/redo). */
  revisi: number;
  idBerikut: number;
  /** Usulan pra-label (belum jadi label; tidak ikut disimpan). */
  usulan: Usulan[];
  usulanTerpilih: number | null;
}

export type AksiLabel =
  | { tipe: 'muat'; kotak: readonly KotakYolo[] }
  | { tipe: 'tambah'; kotak: Omit<KotakLabel, 'id'> }
  | { tipe: 'ganti'; kotak: KotakLabel }
  | { tipe: 'hapus'; id: number }
  | { tipe: 'ubahKelas'; kelas: number; id?: number }
  | { tipe: 'pilih'; id: number | null }
  | { tipe: 'kelasAktif'; kelas: number }
  | { tipe: 'undo' }
  | { tipe: 'redo' }
  | { tipe: 'usulan'; usulan: readonly Usulan[] }
  | { tipe: 'pilihUsulan'; id: number | null }
  | { tipe: 'terimaUsulan'; id?: number }
  | { tipe: 'terimaSemuaUsulan' }
  | { tipe: 'buangUsulan'; id?: number }
  | { tipe: 'buangSemuaUsulan' }
  | { tipe: 'tersimpan'; revisi: number };

export const keadaanAwalLabel = (kelasAktif = 0): KeadaanLabel => ({
  kotak: [],
  terpilih: null,
  kelasAktif,
  undo: [],
  redo: [],
  kotor: false,
  revisi: 0,
  idBerikut: 1,
  usulan: [],
  usulanTerpilih: null,
});

const kelasSah = (k: number) => Number.isInteger(k) && k >= 0 && k < JUMLAH_KELAS;

/** Terapkan perubahan isi kotak: simpan snapshot lama ke undo, kosongkan redo. */
function ubah(s: KeadaanLabel, kotak: KotakLabel[], terpilih: number | null): KeadaanLabel {
  return {
    ...s,
    kotak,
    terpilih,
    undo: [...s.undo, s.kotak].slice(-BATAS_UNDO),
    redo: [],
    kotor: true,
    revisi: s.revisi + 1,
  };
}

export function reducerLabel(s: KeadaanLabel, a: AksiLabel): KeadaanLabel {
  switch (a.tipe) {
    case 'muat': {
      let id = 1;
      const kotak = a.kotak.slice(0, MAKS_KOTAK).map((k) => dariYolo(k, id++));
      return {
        ...s,
        usulan: [],
        usulanTerpilih: null,
        kotak,
        terpilih: null,
        undo: [],
        redo: [],
        kotor: false,
        revisi: s.revisi + 1,
        idBerikut: id,
      };
    }
    case 'tambah': {
      if (s.kotak.length >= MAKS_KOTAK || !kelasSah(a.kotak.kelas)) return s;
      const baru: KotakLabel = { ...a.kotak, id: s.idBerikut };
      return { ...ubah(s, [...s.kotak, baru], baru.id), idBerikut: s.idBerikut + 1 };
    }
    case 'ganti': {
      if (!s.kotak.some((k) => k.id === a.kotak.id)) return s;
      return ubah(
        s,
        s.kotak.map((k) => (k.id === a.kotak.id ? a.kotak : k)),
        s.terpilih,
      );
    }
    case 'hapus': {
      if (!s.kotak.some((k) => k.id === a.id)) return s;
      return ubah(
        s,
        s.kotak.filter((k) => k.id !== a.id),
        s.terpilih === a.id ? null : s.terpilih,
      );
    }
    case 'ubahKelas': {
      const id = a.id ?? s.terpilih;
      if (!kelasSah(a.kelas)) return s;
      const sasaran = s.kotak.find((k) => k.id === id);
      if (!sasaran || sasaran.kelas === a.kelas) return s;
      return ubah(
        s,
        s.kotak.map((k) => (k.id === id ? { ...k, kelas: a.kelas } : k)),
        s.terpilih,
      );
    }
    case 'pilih':
      return s.terpilih === a.id && s.usulanTerpilih === null
        ? s
        : { ...s, terpilih: a.id, usulanTerpilih: null };
    case 'usulan': {
      // Usulan baru menggantikan yang lama; yang tumpang tindih kuat dengan kotak yang ada disaring.
      const usulan = saringUsulan(a.usulan, s.kotak);
      return { ...s, usulan, usulanTerpilih: null };
    }
    case 'pilihUsulan':
      return { ...s, usulanTerpilih: a.id, terpilih: a.id === null ? s.terpilih : null };
    case 'terimaUsulan': {
      const id = a.id ?? s.usulanTerpilih;
      const u = s.usulan.find((x) => x.id === id);
      if (!u || s.kotak.length >= MAKS_KOTAK) return s;
      const baru: KotakLabel = {
        id: s.idBerikut,
        kelas: u.kelas,
        x1: u.x1,
        y1: u.y1,
        x2: u.x2,
        y2: u.y2,
      };
      return {
        ...ubah(s, [...s.kotak, baru], baru.id),
        idBerikut: s.idBerikut + 1,
        usulan: s.usulan.filter((x) => x.id !== u.id),
        usulanTerpilih: null,
      };
    }
    case 'buangUsulan': {
      const id = a.id ?? s.usulanTerpilih;
      if (!s.usulan.some((x) => x.id === id)) return s;
      return { ...s, usulan: s.usulan.filter((x) => x.id !== id), usulanTerpilih: null };
    }
    case 'terimaSemuaUsulan': {
      if (s.usulan.length === 0) return s;
      let id = s.idBerikut;
      const ruang = Math.max(0, MAKS_KOTAK - s.kotak.length);
      const baru: KotakLabel[] = s.usulan
        .slice(0, ruang)
        .map((u) => ({ id: id++, kelas: u.kelas, x1: u.x1, y1: u.y1, x2: u.x2, y2: u.y2 }));
      if (baru.length === 0) return s;
      // Satu entri undo untuk seluruh penerimaan.
      return {
        ...ubah(s, [...s.kotak, ...baru], null),
        idBerikut: id,
        usulan: [],
        usulanTerpilih: null,
      };
    }
    case 'buangSemuaUsulan':
      return s.usulan.length === 0 ? s : { ...s, usulan: [], usulanTerpilih: null };
    case 'kelasAktif':
      return kelasSah(a.kelas) ? { ...s, kelasAktif: a.kelas } : s;
    case 'undo': {
      const sebelum = s.undo[s.undo.length - 1];
      if (!sebelum) return s;
      return {
        ...s,
        kotak: sebelum,
        terpilih: sebelum.some((k) => k.id === s.terpilih) ? s.terpilih : null,
        undo: s.undo.slice(0, -1),
        redo: [...s.redo, s.kotak],
        kotor: true,
        revisi: s.revisi + 1,
      };
    }
    case 'redo': {
      const sesudah = s.redo[s.redo.length - 1];
      if (!sesudah) return s;
      return {
        ...s,
        kotak: sesudah,
        terpilih: sesudah.some((k) => k.id === s.terpilih) ? s.terpilih : null,
        undo: [...s.undo, s.kotak].slice(-BATAS_UNDO),
        redo: s.redo.slice(0, -1),
        kotor: true,
        revisi: s.revisi + 1,
      };
    }
    case 'tersimpan':
      // Hanya bersih bila tidak ada perubahan sejak snapshot yang disimpan diambil.
      return a.revisi === s.revisi && s.kotor ? { ...s, kotor: false } : s;
  }
}
