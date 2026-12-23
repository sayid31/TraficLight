/**
 * Reducer murni editor penanda (untuk `useReducer`). Tiap ubahan: terapkan operasi, validasi hasilnya, dan
 * bila gagal pertahankan keadaan lama + isi `galat`.
 *
 * Aturan validasi: yang menolak hanyalah galat BARU (kode + jalur yang belum ada pada keadaan sebelumnya),
 * supaya konfigurasi lama yang sudah cacat tetap bisa diperbaiki bertahap. Kelengkapan kaki (`kaki-tidak-lengkap`)
 * tidak dicek di reducer: model tidak mengenal kaki setengah jadi, `tambahKaki` selalu membuat zona antrean + garis
 * berhenti awal; kelengkapan hanya dicek penuh saat simpan lewat `validasiKonfig`.
 */
import {
  balikArahKaki,
  type JenisGarisArah,
  type Kaki,
  type KonfigKamera,
} from '@server/lalin/konfig';
import {
  aturAmbangTingkat,
  aturKalibrasi,
  aturSkalaMeter,
  GalatOperasi,
  geserPenanda,
  geserTitik,
  hapusKaki,
  hapusPenanda,
  hapusTitik,
  type JenisPenanda,
  type Rujukan,
  type Titik,
  tambahKaki,
  tambahPenanda,
  tambahTitikTengahSisi,
  ubahNama,
  ubahNamaKaki,
} from '@server/lalin/penanda/operasi';
import { type GalatPenanda, validasiKonfig } from '@server/lalin/penanda/validasi';
import { type HasilZona, pasangZonaKalibrasi } from './zona-dari-kalibrasi';

export const BATAS_RIWAYAT = 100;

export interface StatePenanda {
  konfig: KonfigKamera;
  /** Konfigurasi tersimpan terakhir (dasar untuk `batalEdit` dan penanda `kotor`). */
  dasar: KonfigKamera;
  riwayat: { lalu: KonfigKamera[]; depan: KonfigKamera[] };
  mode: 'lihat' | 'edit';
  terpilih: Rujukan | null;
  galat: string | null;
  kotor: boolean;
  versiDasar: number | null;
}

export type AksiPenanda =
  | { tipe: 'muatKonfig'; konfig: KonfigKamera; versi: number | null }
  | { tipe: 'masukModeEdit' }
  | { tipe: 'batalEdit' }
  | { tipe: 'tandaiTersimpan'; versi: number }
  | { tipe: 'pilih'; rujukan: Rujukan | null }
  | { tipe: 'hapusGalat' }
  | { tipe: 'geserTitik'; rujukan: Rujukan; indeks: number; ke: Titik }
  | { tipe: 'geserPenanda'; rujukan: Rujukan; dx: number; dy: number }
  | { tipe: 'tambahTitik'; rujukan: Rujukan; indeksSisi: number }
  | { tipe: 'hapusTitik'; rujukan: Rujukan; indeks: number }
  | { tipe: 'ubahNama'; rujukan: Rujukan; nama: string }
  | { tipe: 'ubahNamaKaki'; kakiId: string; nama: string }
  | { tipe: 'tambahPenanda'; jenis: JenisPenanda; kakiId?: string }
  | { tipe: 'hapusPenanda'; rujukan: Rujukan }
  | { tipe: 'tambahKaki'; nama?: string }
  | { tipe: 'hapusKaki'; kakiId: string }
  /** Ganti seluruh konfigurasi (mis. hasil `salinPenanda`), divalidasi seperti ubahan lain. */
  | { tipe: 'aturSkala'; kakiId: string; skala: Kaki['skalaMeter'] | null }
  /** Ambang tingkat macet kaki (tiga angka meter); `null` = kembali ke bawaan. */
  | { tipe: 'aturAmbang'; kakiId: string; ambang: readonly number[] | null }
  /** Kalibrasi kamera (homografi 4 titik, T2c); `null` = hapus. */
  | { tipe: 'aturKalibrasi'; kalibrasi: KonfigKamera['kalibrasi'] | null }
  /** Zona + garis dari kalibrasi (`zona-dari-kalibrasi.ts`): `kakiId` null = buat kaki baru. */
  | { tipe: 'zonaDariKalibrasi'; kakiId: string | null; hasil: HasilZona }
  | { tipe: 'balikArah'; kakiId: string; jenis: JenisGarisArah }
  | { tipe: 'gantiKonfig'; konfig: KonfigKamera }
  | { tipe: 'undo' }
  | { tipe: 'redo' };

export function keadaanAwal(konfig: KonfigKamera, versi: number | null = null): StatePenanda {
  return {
    konfig,
    dasar: konfig,
    riwayat: { lalu: [], depan: [] },
    mode: 'lihat',
    terpilih: null,
    galat: null,
    kotor: false,
    versiDasar: versi,
  };
}

function galatBaru(sebelum: KonfigKamera, sesudah: KonfigKamera): GalatPenanda[] {
  const kunci = (g: GalatPenanda) => `${g.kode}|${g.jalur}`;
  const hitung = (k: KonfigKamera): GalatPenanda[] => {
    const h = validasiKonfig(k);
    return h.ok ? [] : h.galat.filter((g) => g.kode !== 'kaki-tidak-lengkap');
  };
  const lama = new Set(hitung(sebelum).map(kunci));
  return hitung(sesudah).filter((g) => !lama.has(kunci(g)));
}

function terapkan(s: StatePenanda, buat: (k: KonfigKamera) => KonfigKamera): StatePenanda {
  if (s.mode !== 'edit') return s;
  let hasil: KonfigKamera;
  try {
    hasil = buat(s.konfig);
  } catch (e) {
    if (e instanceof GalatOperasi) return { ...s, galat: e.message };
    throw e;
  }
  if (hasil === s.konfig) return s; // operasi tanpa perubahan: tanpa kotor dan tanpa entri undo
  const baru = galatBaru(s.konfig, hasil);
  if (baru.length > 0) return { ...s, galat: (baru[0] as GalatPenanda).pesan };
  const lalu = [...s.riwayat.lalu, s.konfig].slice(-BATAS_RIWAYAT);
  return {
    ...s,
    konfig: hasil,
    riwayat: { lalu, depan: [] },
    galat: null,
    kotor: hasil !== s.dasar,
  };
}

/**
 * Uji coba aksi pada `konfig` tanpa mengubah state apa pun (reducer yang sama, mode edit): `galat` = pesan penolakan
 * (operasi atau validasi), `berubah` = konfigurasi benar-benar berubah. Dipakai UI agar sukses tak diumumkan palsu.
 */
export function cobaAksi(
  konfig: KonfigKamera,
  aksi: AksiPenanda,
): { galat: string | null; berubah: boolean } {
  const hasil = reducerPenanda({ ...keadaanAwal(konfig), mode: 'edit' }, aksi);
  return { galat: hasil.galat, berubah: hasil.konfig !== konfig };
}

export function reducerPenanda(s: StatePenanda, a: AksiPenanda): StatePenanda {
  switch (a.tipe) {
    case 'muatKonfig':
      return keadaanAwal(a.konfig, a.versi);
    case 'masukModeEdit':
      return s.mode === 'edit' ? s : { ...s, mode: 'edit', galat: null };
    case 'batalEdit':
      return { ...keadaanAwal(s.dasar, s.versiDasar) };
    case 'tandaiTersimpan':
      return { ...s, dasar: s.konfig, versiDasar: a.versi, kotor: false, galat: null };
    case 'pilih':
      return { ...s, terpilih: a.rujukan };
    case 'hapusGalat':
      return s.galat === null ? s : { ...s, galat: null };
    case 'undo': {
      if (s.mode !== 'edit') return s;
      const lalu = s.riwayat.lalu;
      const sebelumnya = lalu[lalu.length - 1];
      if (!sebelumnya) return s;
      return {
        ...s,
        konfig: sebelumnya,
        riwayat: {
          lalu: lalu.slice(0, -1),
          depan: [s.konfig, ...s.riwayat.depan].slice(0, BATAS_RIWAYAT),
        },
        galat: null,
        kotor: sebelumnya !== s.dasar,
      };
    }
    case 'redo': {
      if (s.mode !== 'edit') return s;
      const [berikut, ...sisa] = s.riwayat.depan;
      if (!berikut) return s;
      return {
        ...s,
        konfig: berikut,
        riwayat: { lalu: [...s.riwayat.lalu, s.konfig].slice(-BATAS_RIWAYAT), depan: sisa },
        galat: null,
        kotor: berikut !== s.dasar,
      };
    }
    case 'geserTitik':
      return terapkan(s, (k) => geserTitik(k, a.rujukan, a.indeks, a.ke));
    case 'geserPenanda':
      return terapkan(s, (k) => geserPenanda(k, a.rujukan, a.dx, a.dy));
    case 'tambahTitik':
      return terapkan(s, (k) => tambahTitikTengahSisi(k, a.rujukan, a.indeksSisi));
    case 'hapusTitik':
      return terapkan(s, (k) => hapusTitik(k, a.rujukan, a.indeks));
    case 'ubahNama':
      return terapkan(s, (k) => ubahNama(k, a.rujukan, a.nama));
    case 'ubahNamaKaki':
      return terapkan(s, (k) => ubahNamaKaki(k, a.kakiId, a.nama));
    case 'tambahPenanda':
      return terapkan(s, (k) => tambahPenanda(k, a.jenis, a.kakiId));
    case 'hapusPenanda': {
      const n = terapkan(s, (k) => hapusPenanda(k, a.rujukan));
      return n.konfig !== s.konfig ? { ...n, terpilih: null } : n;
    }
    case 'tambahKaki':
      return terapkan(s, (k) => tambahKaki(k, a.nama));
    case 'hapusKaki': {
      const n = terapkan(s, (k) => hapusKaki(k, a.kakiId));
      return n.konfig !== s.konfig ? { ...n, terpilih: null } : n;
    }
    case 'balikArah':
      return terapkan(s, (k) => balikArahKaki(k, a.kakiId, a.jenis));
    case 'aturSkala':
      return terapkan(s, (k) => aturSkalaMeter(k, a.kakiId, a.skala));
    case 'aturAmbang':
      return terapkan(s, (k) => aturAmbangTingkat(k, a.kakiId, a.ambang));
    case 'aturKalibrasi':
      return terapkan(s, (k) => aturKalibrasi(k, a.kalibrasi));
    case 'zonaDariKalibrasi': {
      const n = terapkan(s, (k) => pasangZonaKalibrasi(k, a.kakiId, a.hasil));
      return n.konfig !== s.konfig ? { ...n, terpilih: null } : n;
    }
    case 'gantiKonfig':
      return terapkan(s, () => a.konfig);
  }
}
