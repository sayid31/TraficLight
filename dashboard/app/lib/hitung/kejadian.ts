/**
 * Reducer murni log hitung manual: kejadian (kendaraan lewat) dan sampel antre, dengan undo/redo.
 * Satu aksi = satu entri undo. `revisi` naik pada tiap perubahan; `kotor` = ada perubahan sejak simpan terakhir.
 */
import { turunkanSampel } from './agregasi';
import type { AwalZona, Jenis, Kejadian, PerJenis, SampelAntre, TipeKejadian } from './tipe';

export const BATAS_UNDO = 200;

export interface KeadaanHitung {
  kejadian: Kejadian[];
  sampelAntre: SampelAntre[];
  catatanKlip: string;
  /** Isi awal zona antrean (detik 0); null = belum diisi (antre otomatis belum dihitung). */
  awalZona: AwalZona | null;
  /** Waktu terjauh yang sudah ditonton (detik); menit di atasnya belum diturunkan. */
  batasTonton: number;
  /** Durasi klip (detik); menit dengan detik ke-30 di luar durasi tidak diturunkan. */
  durasi: number;
  undo: Snapshot[];
  redo: Snapshot[];
  idBerikut: number;
  revisi: number;
  kotor: boolean;
}

interface Snapshot {
  kejadian: Kejadian[];
  sampelAntre: SampelAntre[];
  awalZona: AwalZona | null;
}

export type AksiHitung =
  | {
      tipe: 'muat';
      kejadian: Kejadian[];
      sampelAntre: SampelAntre[];
      catatanKlip?: string;
      awalZona?: AwalZona | null;
      durasi?: number;
    }
  | { tipe: 'tambah'; t: number; jenis: Jenis; jenisTipe: TipeKejadian; kecepatan: number }
  | { tipe: 'hapus'; n: number }
  | { tipe: 'antre'; sampel: SampelAntre }
  | { tipe: 'reset' }
  | { tipe: 'awalZona'; nilai: AwalZona }
  | { tipe: 'batas'; t: number }
  | { tipe: 'hapusAntreManual'; menit: number }
  | { tipe: 'catatanKlip'; teks: string }
  | { tipe: 'undo' }
  | { tipe: 'redo' }
  | { tipe: 'tersimpan'; revisi: number };

export const keadaanAwal = (): KeadaanHitung => ({
  kejadian: [],
  sampelAntre: [],
  catatanKlip: '',
  awalZona: null,
  batasTonton: 0,
  durasi: Number.POSITIVE_INFINITY,
  undo: [],
  redo: [],
  idBerikut: 1,
  revisi: 0,
  kotor: false,
});

const potret = (s: KeadaanHitung): Snapshot => ({
  kejadian: s.kejadian,
  sampelAntre: s.sampelAntre,
  awalZona: s.awalZona,
});

const urutT = (a: Kejadian, b: Kejadian) => a.t - b.t || a.n - b.n;

/** Gabung sampel manual (otomatis !== true) dengan sampel turunan terbaru dari kejadian dan awalZona. */
function gabungAntre(
  sampel: readonly SampelAntre[],
  kejadian: readonly Kejadian[],
  awal: AwalZona | null,
  batas: number,
  durasi: number,
): SampelAntre[] {
  const manual = sampel.filter((x) => !x.otomatis);
  const auto = turunkanSampel(
    kejadian,
    awal?.perJenis ?? null,
    batas,
    durasi,
    new Set(manual.map((x) => x.menit)),
  );
  return [...manual, ...auto].sort((x, y) => x.menit - y.menit);
}

/** Pulihkan snapshot; sampel turunan dihitung ulang dengan batas tonton terkini (manual tetap). */
function pulih(s: KeadaanHitung, p: Snapshot): Snapshot {
  return {
    ...p,
    sampelAntre: gabungAntre(p.sampelAntre, p.kejadian, p.awalZona, s.batasTonton, s.durasi),
  };
}

function ubah(
  s: KeadaanHitung,
  p: { kejadian?: Kejadian[]; sampelAntre?: SampelAntre[]; awalZona?: AwalZona | null },
): KeadaanHitung {
  const kejadian = p.kejadian ?? s.kejadian;
  const awalZona = p.awalZona === undefined ? s.awalZona : p.awalZona;
  return {
    ...s,
    kejadian,
    awalZona,
    sampelAntre: gabungAntre(
      p.sampelAntre ?? s.sampelAntre,
      kejadian,
      awalZona,
      s.batasTonton,
      s.durasi,
    ),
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
        awalZona: a.awalZona ?? null,
        durasi: a.durasi ?? Number.POSITIVE_INFINITY,
        // Sampel tersimpan tidak boleh hilang: batas awal = waktu terjauh yang pernah tercatat.
        batasTonton: Math.max(0, ...a.kejadian.map((k) => k.t), ...a.sampelAntre.map((x) => x.t)),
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
        ...ubah(s, { kejadian: [...s.kejadian, k].sort(urutT) }),
        idBerikut: s.idBerikut + 1,
      };
    }
    case 'hapus': {
      if (!s.kejadian.some((k) => k.n === a.n)) return s;
      return ubah(s, { kejadian: s.kejadian.filter((k) => k.n !== a.n) });
    }
    case 'antre': {
      // Satu sampel per menit: sampel baru menggantikan yang lama.
      const lain = s.sampelAntre.filter((x) => x.menit !== a.sampel.menit);
      // Sampel dari dialog adalah nilai manual: penanda `otomatis` dibuang.
      const { otomatis: _o, ...manual } = a.sampel;
      return ubah(s, { sampelAntre: [...lain, manual].sort((x, y) => x.menit - y.menit) });
    }
    case 'reset':
      // Kosongkan semua kejadian dan sampel antre dalam SATU langkah undo. Sesi kosong: tidak berubah.
      // Nomor kejadian (idBerikut) dan catatan klip dipertahankan.
      if (s.kejadian.length === 0 && s.sampelAntre.length === 0 && s.awalZona === null) return s;
      return ubah(s, { kejadian: [], sampelAntre: [], awalZona: null });
    case 'awalZona':
      return ubah(s, { awalZona: a.nilai });
    case 'hapusAntreManual': {
      // Kembali ke nilai turunan untuk menit itu.
      if (!s.sampelAntre.some((x) => x.menit === a.menit && !x.otomatis)) return s;
      return ubah(s, { sampelAntre: s.sampelAntre.filter((x) => x.menit !== a.menit) });
    }
    case 'batas': {
      // Menonton lebih jauh menambah sampel turunan; tidak masuk undo. Tanpa perubahan sampel: revisi tetap.
      const t = Math.min(a.t, s.durasi);
      if (t <= s.batasTonton) return s;
      const sampel = gabungAntre(s.sampelAntre, s.kejadian, s.awalZona, t, s.durasi);
      const sama = JSON.stringify(sampel) === JSON.stringify(s.sampelAntre);
      return sama
        ? { ...s, batasTonton: t }
        : { ...s, batasTonton: t, sampelAntre: sampel, revisi: s.revisi + 1, kotor: true };
    }
    case 'catatanKlip':
      return a.teks === s.catatanKlip
        ? s
        : { ...s, catatanKlip: a.teks, revisi: s.revisi + 1, kotor: true };
    case 'undo': {
      const sebelum = s.undo[s.undo.length - 1];
      if (!sebelum) return s;
      return {
        ...s,
        ...pulih(s, sebelum),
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
        ...pulih(s, depan),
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
