/**
 * Reducer murni log hitung manual: kejadian (kendaraan lewat) dan sampel antre, dengan undo/redo.
 * Satu aksi = satu entri undo. `revisi` naik pada tiap perubahan; `kotor` = ada perubahan sejak simpan terakhir.
 */
import type { Jenis, Kejadian, PerJenis, SampelAntre, TipeKejadian } from './tipe';

export const BATAS_UNDO = 200;

export interface KeadaanHitung {
  kejadian: Kejadian[];
  sampelAntre: SampelAntre[];
  catatanKlip: string;
  undo: Snapshot[];
  redo: Snapshot[];
  idBerikut: number;
  revisi: number;
  kotor: boolean;
}

interface Snapshot {
  kejadian: Kejadian[];
  sampelAntre: SampelAntre[];
}

export type AksiHitung =
  | {
      tipe: 'muat';
      kejadian: Kejadian[];
      sampelAntre: SampelAntre[];
      catatanKlip?: string;
    }
  | { tipe: 'tambah'; t: number; jenis: Jenis; jenisTipe: TipeKejadian; kecepatan: number }
  | { tipe: 'hapus'; n: number }
  | { tipe: 'antre'; sampel: SampelAntre }
  | { tipe: 'reset' }
  | { tipe: 'catatanKlip'; teks: string }
  | { tipe: 'undo' }
  | { tipe: 'redo' }
  | { tipe: 'tersimpan'; revisi: number };

export const keadaanAwal = (): KeadaanHitung => ({
  kejadian: [],
  sampelAntre: [],
  catatanKlip: '',
  undo: [],
  redo: [],
  idBerikut: 1,
  revisi: 0,
  kotor: false,
});

const potret = (s: KeadaanHitung): Snapshot => ({
  kejadian: s.kejadian,
  sampelAntre: s.sampelAntre,
});

const urutT = (a: Kejadian, b: Kejadian) => a.t - b.t || a.n - b.n;

function ubah(s: KeadaanHitung, kejadian: Kejadian[], sampelAntre: SampelAntre[]): KeadaanHitung {
  return {
    ...s,
    kejadian,
    sampelAntre,
    undo: [...s.undo, potret(s)].slice(-BATAS_UNDO),
    redo: [],
    revisi: s.revisi + 1,
    kotor: true,
  };
}

export function reducerHitung(s: KeadaanHitung, a: AksiHitung): KeadaanHitung {
  switch (a.tipe) {
    case 'muat': {
      const maks = a.kejadian.reduce((m, k) => Math.max(m, k.n), 0);
      return {
        ...keadaanAwal(),
        kejadian: [...a.kejadian].sort(urutT),
        sampelAntre: [...a.sampelAntre],
        catatanKlip: a.catatanKlip ?? '',
        idBerikut: maks + 1,
      };
    }
    case 'tambah': {
      const k: Kejadian = {
        n: s.idBerikut,
        t: Math.max(0, a.t),
        jenis: a.jenis,
        tipe: a.jenisTipe,
        kecepatan: a.kecepatan,
      };
      return {
        ...ubah(s, [...s.kejadian, k].sort(urutT), s.sampelAntre),
        idBerikut: s.idBerikut + 1,
      };
    }
    case 'hapus': {
      if (!s.kejadian.some((k) => k.n === a.n)) return s;
      return ubah(
        s,
        s.kejadian.filter((k) => k.n !== a.n),
        s.sampelAntre,
      );
    }
    case 'antre': {
      // Satu sampel per menit: sampel baru menggantikan yang lama.
      const lain = s.sampelAntre.filter((x) => x.menit !== a.sampel.menit);
      return ubah(
        s,
        s.kejadian,
        [...lain, a.sampel].sort((x, y) => x.menit - y.menit),
      );
    }
    case 'reset':
      // Kosongkan semua kejadian dan sampel antre dalam SATU langkah undo. Sesi kosong: tidak berubah.
      // Nomor kejadian (idBerikut) dan catatan klip dipertahankan.
      if (s.kejadian.length === 0 && s.sampelAntre.length === 0) return s;
      return ubah(s, [], []);
    case 'catatanKlip':
      return a.teks === s.catatanKlip
        ? s
        : { ...s, catatanKlip: a.teks, revisi: s.revisi + 1, kotor: true };
    case 'undo': {
      const sebelum = s.undo[s.undo.length - 1];
      if (!sebelum) return s;
      return {
        ...s,
        ...sebelum,
        undo: s.undo.slice(0, -1),
        redo: [...s.redo, potret(s)],
        revisi: s.revisi + 1,
        kotor: true,
      };
    }
    case 'redo': {
      const depan = s.redo[s.redo.length - 1];
      if (!depan) return s;
      return {
        ...s,
        ...depan,
        redo: s.redo.slice(0, -1),
        undo: [...s.undo, potret(s)],
        revisi: s.revisi + 1,
        kotor: true,
      };
    }
    case 'tersimpan':
      // Hanya bersih bila tidak ada perubahan baru sejak permintaan simpan dikirim.
      return a.revisi === s.revisi ? { ...s, kotor: false } : s;
  }
}

export const perJenisKosong = (): PerJenis => ({
  motor: 0,
  mobil: 0,
  bus: 0,
  truk: 0,
  sepeda: 0,
  becak: 0,
  bentor: 0,
});
