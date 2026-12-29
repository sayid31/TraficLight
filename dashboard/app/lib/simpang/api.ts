/**
 * Klien endpoint simpang dan CCTV tambahan (/api/app/simpang, /api/app/cctv/tambahan) + logika murni
 * (peta kode galat, pengelompokan kamera per simpang). Alamat (URL) CCTV hanya dikirim sekali saat tambah/uji,
 * tidak pernah disimpan di state global/URL/penyimpanan browser, dan tidak pernah dikembalikan server.
 */
import type { KameraCctv } from '~/lib/cctv/api';
import type { BayanganPantau } from './bayangan';

export type Arah = 'U' | 'T' | 'S' | 'B';
export const URUTAN_ARAH: Arah[] = ['U', 'T', 'S', 'B'];
export const NAMA_ARAH: Record<Arah, string> = {
  U: 'Utara',
  T: 'Timur',
  S: 'Selatan',
  B: 'Barat',
};

export interface KakiSimpang {
  arah: Arah | null;
  kameraId: string;
  urutan: number;
  zona: string | null;
  kamera: {
    ada: boolean;
    nama: string | null;
    asal: 'berkas' | 'ui' | null;
    status: string | null;
  };
}

export interface Simpang {
  id: string;
  nama: string;
  daerah: string;
  dibuatPada: string;
  kaki: KakiSimpang[];
}

export interface KameraTambahan {
  id: string;
  nama: string;
  lokasi: string;
  aktif: boolean;
  asal: 'berkas' | 'ui';
  /** Boolean saja: alamat dan nilai Referer tidak pernah dikirim server. */
  adaAlamat: boolean;
  adaReferer: boolean;
  /** Referer diisi server sendiri setelah 403 (nilainya rahasia, tidak ditampilkan). */
  refererOtomatis: boolean;
  simpang: { id: string; nama: string } | null;
  dibuatPada: string;
}

export interface HasilUji {
  hidup: boolean;
  kode: string | null;
  kodeHttp: number | null;
  jenis: string | null;
  jumlahSegmen: number | null;
  targetDurasiDetik: number | null;
  resolusi: string | null;
  /** Server menemukan Referer yang cocok sendiri (hanya penanda, tanpa nilai). */
  refererOtomatis?: boolean;
}

export class GalatApp extends Error {
  readonly code: string;
  readonly status: number;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const PESAN_GALAT: Record<string, string> = {
  SIMPANG_TIDAK_ADA: 'Simpang tidak ditemukan.',
  SIMPANG_SUDAH_ADA: 'Id simpang sudah dipakai.',
  KAKI_TIDAK_ADA: 'Kaki simpang tidak ditemukan.',
  KAMERA_TIDAK_ADA: 'Kamera tidak ada di daftar CCTV.',
  KAMERA_SUDAH_TERTAUT: 'Kamera ini sudah menjadi kaki simpang.',
  ARAH_SUDAH_ADA: 'Arah ini sudah dipakai kaki lain di simpang yang sama.',
  DATA_TIDAK_VALID: 'Isian belum valid. Periksa nama, alamat, atau pilihan Anda.',
  URL_TIDAK_VALID: 'Alamat tidak valid. Pakai alamat http/https lengkap.',
  HOST_DILARANG: 'Alamat ini tidak diizinkan (alamat internal atau terlarang).',
  TIDAK_HIDUP: 'Alamat tidak menghasilkan siaran HLS yang hidup.',
  ID_SUDAH_ADA: 'Id kamera sudah dipakai.',
  BATAS_KAMERA: 'Batas jumlah CCTV tambahan sudah tercapai.',
  KAMERA_TERTAUT: 'Kamera masih menjadi kaki simpang. Lepaskan dari simpang dulu.',
  TERLALU_SERING: 'Terlalu sering. Tunggu sebentar lalu coba lagi.',
};

/** Teks galat Indonesia dari kode; kode asing memakai pesan umum (tidak memantulkan pesan server). */
export function teksGalat(e: unknown): string {
  const kode = e instanceof GalatApp ? e.code : '';
  if (e instanceof GalatApp && kode === 'KAMERA_TERTAUT' && e.message.startsWith('Dipakai simpang'))
    return e.message;
  if (kode && PESAN_GALAT[kode]) return PESAN_GALAT[kode];
  if (e instanceof GalatApp && e.status === 401) return 'Sesi berakhir, masuk lagi.';
  if (e instanceof GalatApp && e.status === 403)
    return 'Hanya super-admin yang boleh melakukan ini.';
  if (e instanceof GalatApp && e.status === 429) return PESAN_GALAT.TERLALU_SERING;
  return 'Permintaan gagal. Coba lagi.';
}

async function panggil<T>(method: string, jalur: string, badan?: unknown): Promise<T> {
  const res = await fetch(jalur, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: badan === undefined ? undefined : { 'content-type': 'application/json' },
    body: badan === undefined ? undefined : JSON.stringify(badan),
  });
  if (!res.ok) {
    let kode = 'GALAT';
    let pesan = 'Permintaan gagal.';
    try {
      const b = (await res.json()) as { code?: string; error?: string };
      if (typeof b.code === 'string') kode = b.code;
      // Hanya penolakan hapus (memuat nama simpang, tanpa alamat) yang pesannya dipakai apa adanya.
      if (kode === 'KAMERA_TERTAUT' && typeof b.error === 'string') pesan = b.error;
    } catch {}
    throw new GalatApp(res.status, kode, pesan);
  }
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export const apiSimpang = {
  daftar: (daerah?: string) =>
    panggil<{ daerah: string[]; simpang: Simpang[] }>(
      'GET',
      daerah ? `/api/app/simpang?daerah=${enc(daerah)}` : '/api/app/simpang',
    ),
  pantau: (id: string) => panggil<RingkasanPantau>('GET', `/api/app/simpang/${enc(id)}/pantau`),
  buat: (b: { nama: string; daerah: string }) =>
    panggil<{ simpang: Simpang }>('POST', '/api/app/simpang', b),
  ubah: (id: string, b: { nama?: string; daerah?: string }) =>
    panggil<{ simpang: Simpang }>('PUT', `/api/app/simpang/${enc(id)}`, b),
  hapus: (id: string) => panggil<unknown>('DELETE', `/api/app/simpang/${enc(id)}`),
  tambahKaki: (id: string, b: { kameraId: string; arah?: Arah | null; urutan?: number }) =>
    panggil<{ simpang: Simpang }>('POST', `/api/app/simpang/${enc(id)}/kaki`, b),
  ubahKaki: (id: string, kameraId: string, b: { arah?: Arah | null; urutan?: number }) =>
    panggil<{ simpang: Simpang }>('PUT', `/api/app/simpang/${enc(id)}/kaki/${enc(kameraId)}`, b),
  hapusKaki: (id: string, kameraId: string) =>
    panggil<{ simpang: Simpang }>('DELETE', `/api/app/simpang/${enc(id)}/kaki/${enc(kameraId)}`),
};

export interface BadanTambah {
  nama: string;
  url: string;
  lokasi?: string;
  referer?: string;
  refererOtomatis?: boolean;
}

/** Hanya berisi yang berubah/diisi; `hapusReferer` dan `referer` tidak boleh bersamaan. */
export interface BadanUbahKamera {
  nama?: string;
  lokasi?: string;
  aktif?: boolean;
  url?: string;
  referer?: string;
  hapusReferer?: boolean;
}

export const apiTambahan = {
  daftar: () => panggil<{ kamera: KameraTambahan[] }>('GET', '/api/app/cctv/tambahan'),
  /** Alamat hanya dikirim di badan permintaan ini. */
  tambah: (b: BadanTambah) => panggil<unknown>('POST', '/api/app/cctv/tambahan', b),
  ubah: (id: string, b: BadanUbahKamera) =>
    panggil<unknown>('PATCH', `/api/app/cctv/tambahan/${enc(id)}`, b),
  hapus: (id: string) => panggil<unknown>('DELETE', `/api/app/cctv/tambahan/${enc(id)}`),
  ujiBaru: (url: string, referer?: string) =>
    panggil<{ hasil: HasilUji }>('POST', '/api/app/cctv/tambahan/uji', {
      url,
      ...(referer ? { referer } : {}),
    }),
  ujiTersimpan: (id: string) =>
    panggil<{ hasil: HasilUji }>('POST', `/api/app/cctv/tambahan/${enc(id)}/uji`),
};

/** Ringkasan angka hasil uji (tanpa gambar, tanpa alamat). */
export function teksHasilUji(h: HasilUji): string {
  if (!h.hidup && h.kodeHttp === 403)
    return "Ditolak (403). Isi 'Situs asal (Referer)' dengan alamat situs resmi kamera.";
  const bagian = [
    h.hidup ? 'Hidup' : `Tidak hidup${h.kode ? ` (${h.kode})` : ''}`,
    h.kodeHttp != null ? `HTTP ${h.kodeHttp}` : null,
    h.jenis ? `jenis ${h.jenis}` : null,
    h.resolusi ? `resolusi ${h.resolusi}` : null,
    h.jumlahSegmen != null ? `${h.jumlahSegmen} segmen` : null,
    h.targetDurasiDetik != null ? `target ${h.targetDurasiDetik} dtk` : null,
  ];
  if (h.hidup && h.refererOtomatis) bagian.push('Referer otomatis terisi');
  return bagian.filter(Boolean).join(', ');
}

/** Keadaan awal/sesudah simpan form tambah CCTV: alamat selalu dikosongkan. */
export interface IsiFormTambah {
  nama: string;
  url: string;
  lokasi: string;
  referer?: string;
}
export const formTambahKosong = (): IsiFormTambah => ({
  nama: '',
  url: '',
  lokasi: '',
  referer: '',
});

export function badanTambah(f: IsiFormTambah, refererOtomatis = false): BadanTambah {
  const lokasi = f.lokasi.trim();
  const referer = (f.referer ?? '').trim();
  return {
    nama: f.nama.trim(),
    url: f.url.trim(),
    ...(lokasi ? { lokasi } : {}),
    ...(referer ? { referer } : refererOtomatis ? { refererOtomatis: true } : {}),
  };
}

export interface IsiFormUbah {
  nama: string;
  lokasi: string;
  aktif: boolean;
  url: string;
  referer: string;
  hapusReferer: boolean;
}

/** Badan PATCH hanya berisi yang berubah; alamat dan Referer kosong tidak dikirim (artinya tidak diubah). */
export function badanUbah(
  k: { nama: string; lokasi: string; aktif: boolean },
  f: IsiFormUbah,
): BadanUbahKamera {
  const nama = f.nama.trim();
  const lokasi = f.lokasi.trim();
  const url = f.url.trim();
  const referer = f.referer.trim();
  return {
    ...(nama !== k.nama ? { nama } : {}),
    ...(lokasi !== k.lokasi ? { lokasi } : {}),
    ...(f.aktif !== k.aktif ? { aktif: f.aktif } : {}),
    ...(url ? { url } : {}),
    ...(referer ? { referer } : f.hapusReferer ? { hapusReferer: true } : {}),
  };
}

export interface KelompokKamera {
  kunci: string;
  simpang: Simpang | null;
  /** true = daftar polos tanpa judul kelompok (belum ada simpang). */
  tanpaJudul?: boolean;
  /** Kamera + label arah (null = tanpa arah). */
  butir: Array<{ kamera: KameraCctv; arah: Arah | null }>;
}

export function labelArah(a: Arah | null): string {
  return a ? NAMA_ARAH[a] : 'Tanpa arah';
}

/**
 * Kelompokkan kamera per simpang (urut sesuai `urutan` kaki), lalu "Belum masuk simpang". Filter daerah
 * (kosong = semua) menyaring simpang; kelompok "Belum masuk simpang" hanya tampil bila tanpa filter daerah.
 */
export function kelompokkanKamera(
  kamera: KameraCctv[],
  simpang: Simpang[],
  daerah: string | null = null,
): KelompokKamera[] {
  if (kamera.length === 0) return [];
  if (simpang.length === 0)
    return [
      {
        kunci: '_semua',
        simpang: null,
        tanpaJudul: true,
        butir: kamera.map((k) => ({ kamera: k, arah: null })),
      },
    ];
  const peta = new Map(kamera.map((k) => [k.id, k]));
  const dipakai = new Set<string>();
  const hasil: KelompokKamera[] = [];
  const dae = daerah?.trim().toLowerCase() ?? '';
  for (const s of simpang) {
    for (const kk of s.kaki) dipakai.add(kk.kameraId);
    if (dae && s.daerah.trim().toLowerCase() !== dae) continue;
    const butir = [...s.kaki]
      .sort((a, b) => a.urutan - b.urutan)
      .flatMap((kk) => {
        const k = peta.get(kk.kameraId);
        return k ? [{ kamera: k, arah: kk.arah }] : [];
      });
    if (butir.length > 0) hasil.push({ kunci: s.id, simpang: s, butir });
  }
  if (!dae) {
    const sisa = kamera.filter((k) => !dipakai.has(k.id));
    if (sisa.length > 0)
      hasil.push({
        kunci: '_belum',
        simpang: null,
        butir: sisa.map((k) => ({ kamera: k, arah: null })),
      });
  }
  return hasil;
}

/** Daerah terpilih yang sah (cocok tanpa beda huruf besar/kecil dengan daftar) atau null. */
export function daerahSah(pilihan: string | null, daftar: string[]): string | null {
  if (!pilihan) return null;
  const p = pilihan.trim().toLowerCase();
  return daftar.find((d) => d.trim().toLowerCase() === p) ?? null;
}

/** Kamera yang belum menjadi kaki simpang mana pun (kamera hanya boleh di satu simpang). */
export function kameraBebas(kamera: KameraCctv[], semuaSimpang: Simpang[]): KameraCctv[] {
  const dipakai = new Set(semuaSimpang.flatMap((s) => s.kaki.map((k) => k.kameraId)));
  return kamera.filter((k) => !dipakai.has(k.id));
}

/** Urutan kaki baru = urutan terbesar + 1 (0 bila belum ada kaki). */
export function urutanBaru(kaki: Array<{ urutan: number }>): number {
  return kaki.length === 0 ? 0 : Math.max(...kaki.map((k) => k.urutan)) + 1;
}

// ---- Ringkasan pantau (GET /api/app/simpang/:id/pantau; kontrak S5, dipakai Layar pantau S6) ----

export type TingkatMacet = 'lancar' | 'padat' | 'macet' | 'macet-parah';

export interface RingkasanKakiPantau {
  arah: string | null;
  kameraId: string;
  nama: string | null;
  live: {
    disesi: boolean;
    hidup: boolean;
    keadaan: string | null;
    fps: number | null;
    galatKode: string | null;
    basi: boolean;
  };
  waktuData: number | null;
  usiaDetik: number | null;
  basi: boolean;
  arus: {
    kendaraanPerJam: number | null;
    /** Perkiraan, bobot PCU placeholder. `sumberPcu` 'per-jenis' = dari komposisi masuk nyata, 'perkiraan-zona' = dari kendaraan di zona. */
    pcuPerJam: number | null;
    sumberPcu: 'per-jenis' | 'perkiraan-zona' | null;
    keluarPerJam: number | null;
    rasioKeluarMasuk: number | null;
    jendelaDetik: number | null;
    totalJamIni: number | null;
    cakupanJamIniMenit: number | null;
    /** Rekaman sempat putus (> 5 detik) di jendela; durasi hanya dari bagian berdata. */
    adaCelah: boolean;
    celahDetik: number;
    alasan: string | null;
  };
  komposisi: {
    dasar: 'kendaraan-sesaat-di-zona';
    jendelaDetik: number;
    data: {
      rataDiZona: Record<string, number>;
      bagian: Record<string, number>;
      jumlahSampel: number;
    } | null;
    alasan: string | null;
    /** Masuk per jenis di jendela arus (A1); null + alasan bila belum ada data jenis. */
    masukPerJenis: {
      jumlah: Record<string, number>;
      keluar: Record<string, number>;
      bagian: Record<string, number>;
      perJam: Record<string, number>;
      masukSisi: number | null;
      cakupan: 'penuh' | 'sebagian';
    } | null;
    alasanMasukPerJenis: string | null;
  };
  antrean: {
    persen: number | null;
    sumber: 'kotak' | 'latar' | null;
    persenLatar: number | null;
    antreanIo: number | null;
    totalDiZona: number | null;
  };
  indeks: {
    nilai: number | null;
    tingkat: TingkatMacet | null;
    tingkatSesaat: TingkatMacet | null;
    lamaMacetMenit: number | null;
    alasan: string | null;
  };
}

export interface RingkasanPantau {
  simpangId: string;
  nama: string;
  waktuServer: number;
  live: {
    aktif: boolean;
    simpangLainAktif: boolean;
    sewaSampai: string | null;
    fpsPerKamera: number | null;
    peringatanAnggaran: boolean;
  };
  ambang: {
    padat: number;
    macet: number;
    parah: number;
    menitMacet: number;
    menitParah: number;
    eksperimental: true;
  };
  catatan: string[];
  jumlahKaki: number;
  kakiBerdata: number;
  basi: boolean;
  arus: {
    kendaraanPerJam: number | null;
    pcuPerJam: number | null;
    totalJamIni: number | null;
  };
  indeks: {
    nilai: number | null;
    tingkat: TingkatMacet | null;
    kakiMacetParah: number;
    lamaMacetMenit: number | null;
  };
  kaki: RingkasanKakiPantau[];
  /** Lampu bayangan (S7; SIMULASI, bukan lampu sebenarnya). Opsional untuk server lama. */
  bayangan?: BayanganPantau;
}

export const NAMA_TINGKAT: Record<TingkatMacet, string> = {
  lancar: 'Lancar',
  padat: 'Padat',
  macet: 'Macet',
  'macet-parah': 'Macet parah',
};
