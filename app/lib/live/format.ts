import type { HitunganLive, KeadaanLive, KotakLive } from '@server/deteksi/kontrak-live';

/** ID kamera untuk sumber `rekaman` (klip uji); server menolak sumber rekaman untuk id lain. */
export const ID_REKAMAN_UJI = 'klip-uji';

/** Ambang FPS efektif di bawahnya server menandai peringatan (dipakai untuk teks saja). */
export const AMBANG_FPS = 3;

/** Alamat WebSocket live, diturunkan dari lokasi halaman (same origin; cookie sesi ikut). */
export function urlWsLive(lokasi: { protocol: string; host: string }): string {
  const skema = lokasi.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${skema}//${lokasi.host}/api/app/live/ws`;
}

export type WarnaStatus = 'gray' | 'yellow' | 'green' | 'orange' | 'red';

/** Teks Indonesia untuk status koneksi dan warna lencananya. */
export function teksStatus(
  keadaan: KeadaanLive,
  percobaanSambung = 0,
): { label: string; warna: WarnaStatus } {
  switch (keadaan) {
    case 'diam':
      return { label: 'Belum berjalan', warna: 'gray' };
    case 'menghubungkan':
      return { label: 'Menghubungkan...', warna: 'yellow' };
    case 'berjalan':
      return { label: 'Berjalan', warna: 'green' };
    case 'menyambung-ulang':
      return {
        label:
          percobaanSambung > 0 ? `Menyambung ulang (ke-${percobaanSambung})` : 'Menyambung ulang',
        warna: 'orange',
      };
    case 'galat':
      return { label: 'Galat', warna: 'red' };
  }
}

/** Format FPS: satu desimal; tanda strip bila belum ada ukuran. */
export function teksFps(fps: number): string {
  return Number.isFinite(fps) && fps > 0 ? `${fps.toFixed(1)} FPS` : '-';
}

export function teksPeringatanFps(fps: number): string {
  return `FPS efektif ${teksFps(fps)}, di bawah ${AMBANG_FPS}. Tampilan tersendat dan hitungan bisa meleset karena ada kendaraan terlewat.`;
}

/** Antrean % = persen pita antrean (bukan meter). Null = belum bisa dihitung. */
export function teksAntrean(persen: number | null): string {
  return persen === null ? 'Belum tersedia' : `${Math.round(persen)}%`;
}

export const CATATAN_ANTREAN_NULL = 'Belum tersedia: butuh gambar latar kamera ini.';
export const CATATAN_ANTREAN =
  'Antrean % adalah persen pita antrean yang terisi, bukan panjang dalam meter.';
export const CATATAN_KOTAK = 'Jumlah kotak = jumlah deteksi, bukan akurasi.';
export const PERINGATAN_PRIVASI =
  'Video live dapat menampakkan wajah orang dan plat nomor. Tampilan ini untuk pengguna yang sudah masuk (satu sesi ditonton bersama); jangan dibagikan atau direkam.';

/**
 * Keterangan gambar latar untuk kartu hitungan live: "Latar dibuat X jam lalu", atau alasan latar tidak
 * dipakai (masalah = true). Gambar latar dipakai permanen, tidak ada penanda umur. null = tidak ada
 * keterangan (mis. rekaman uji atau kamera tanpa penanda).
 */
export function teksLatarLive(
  latar: HitunganLive['latar'],
  sekarangMs: number = Date.now(),
): { teks: string; masalah: boolean } | null {
  if (!latar) return null;
  if (!latar.ada)
    return {
      teks: 'Kamera ini belum punya gambar latar (super-admin: "Buat gambar latar").',
      masalah: true,
    };
  if (!latar.cocok) return { teks: latar.pesan ?? 'Gambar latar tidak dipakai.', masalah: true };
  const t = latar.ditulis ? Date.parse(latar.ditulis) : Number.NaN;
  if (!Number.isFinite(t))
    return { teks: 'Latar dibuat pada waktu yang tidak diketahui.', masalah: false };
  const umur = Math.max(0, sekarangMs - t);
  const menit = Math.floor(umur / 60_000);
  const kapan =
    menit < 1
      ? 'baru saja'
      : menit < 60
        ? `${menit} menit lalu`
        : menit < 48 * 60
          ? `${Math.floor(menit / 60)} jam lalu`
          : `${Math.floor(menit / 1440)} hari lalu`;
  return { teks: `Latar dibuat ${kapan}.`, masalah: false };
}

/** Teks jumlah penonton sesi (nonton bareng); null bila belum diketahui. */
export function teksPenonton(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n === 1 ? '1 penonton' : `${n} penonton`;
}

/** Badge penonton sesi simpang: halaman Kamera menonton live simpang yang sedang berjalan. */
export function teksMenontonSimpang(nama: string): string {
  return `Menonton live simpang ${nama}`;
}

export const TEKS_VIDEO_SAJA = 'Video saja: deteksi dimatikan';
export const TEKS_TAMPILAN_RINGAN = 'Tampilan ringan';

/** Alert saat simpang yang sedang ditonton berhenti (tanpa pindah otomatis ke live satu kamera). */
export function teksSimpangBerhenti(nama: string): string {
  return `Live simpang ${nama} berhenti, jadi tontonan ikut berhenti. Anda bisa lanjut menonton kamera ini sendiri.`;
}

/** Label kamera yang sedang ditayangkan: nama bila ada, lalu id (tanpa alamat). */
export function labelKameraAktif(k: { id: string; nama: string | null }): string {
  return k.nama ? `${k.nama} (${k.id})` : k.id;
}

/** Pesan Indonesia untuk kode galat server yang dikenal; selain itu pakai pesan server apa adanya. */
export function judulGalat(kode: string): string {
  const k = kode.toUpperCase();
  if (k === 'KAMERA_LAIN_AKTIF') return 'Kamera lain sedang ditayangkan';
  // Live simpang (S4): mode satu kamera ditolak selagi simpang dipantau, dan simpang lain ditolak.
  if (k === 'SIMPANG_AKTIF' || k === 'SIMPANG_LAIN_AKTIF') return 'Simpang sedang dipantau';
  if (k === 'LIVE_KAMERA_AKTIF') return 'Live satu kamera sedang berjalan';
  // Video saja (kamera di luar simpang yang berjalan) wajib video langsung; JPEG ditolak server.
  if (k === 'VIDEO_BUTUH_MSE') return 'Video saja butuh pemutar video langsung';
  if (k.includes('AKTIF') || k.includes('SIBUK') || k.includes('LAIN'))
    return 'Kamera lain sedang dipantau';
  if (k.includes('IZIN') || k.includes('FORBIDDEN') || k.includes('401') || k.includes('403'))
    return 'Tidak diizinkan';
  return 'Pantauan gagal dimulai';
}

/** Daftar baris kartu angka: kelas di zona (urut abjad), lalu total/masuk/keluar/menunggu. */
export function barisHitungan(h: HitunganLive): { label: string; nilai: number }[] {
  const kelas = Object.entries(h.perKelasDiZona)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => ({ label: k, nilai: n }));
  return kelas;
}

/** Rincian per kelas "mobil 2 · motor 5" (urut abjad, nol dilewati); null bila kosong. */
export function ringkasPerKelas(o: Record<string, number> | undefined): string | null {
  const isi = Object.entries(o ?? {})
    .filter(([, n]) => n > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, n]) => `${k} ${n}`);
  return isi.length ? isi.join(' · ') : null;
}

/** Label kartu masuk/keluar: istilah antrean bila ada garis masuk antrean, selain itu cara lama. */
export function labelMasukKeluar(h: Pick<HitunganLive, 'adaGarisMasuk'>): {
  masuk: string;
  keluar: string;
} {
  return h.adaGarisMasuk
    ? { masuk: 'Masuk antrean', keluar: 'Keluar antrean' }
    : { masuk: 'Masuk (cara lama)', keluar: 'Keluar (cara lama)' };
}

export const PETUNJUK_GARIS_MASUK = 'Gambar garis masuk antrean agar masuk dihitung sekali.';

/** Kaki tanpa garis masuk: antrean masuk − keluar tidak tersedia. */
export const PETUNJUK_GARIS_MASUK_IO =
  'Antrean masuk − keluar belum tersedia: gambar garis masuk antrean untuk kaki ini di editor penanda.';
export const PERINGATAN_SELISIH_BESAR =
  'Selisih besar antara antrean hitungan dan yang terlihat di zona. Mungkin ada kendaraan yang terlewat saat melintas garis, atau deteksi di zona kurang.';
export const CATATAN_ANTREAN_IO =
  'Antrean masuk − keluar masih eksperimen: awal = yang terlihat di zona saat pantauan dimulai; masuk = melintasi garis masuk, atau masuk zona dari sisi lain, atau muncul dekat tepi masuk (sekali per kendaraan); keluar = melintasi garis berhenti. Hitungan kotak, bukan ukuran akurasi.';

export const PERINGATAN_MASUK_MACET =
  'Masuk 0 lebih dari 2 menit padahal ada kendaraan yang keluar. Garis masuk mungkin di luar jalur kendaraan atau terlalu dekat tepi frame: periksa dan geser di Editor penanda.';
export const CATATAN_ANTREAN_KOTAK =
  'Antrean % = pita yang terisi kotak kendaraan (20 pita dari garis berhenti ke arah garis masuk, celah 1 pita boleh kosong), tanpa gambar latar. Persen pita, bukan meter; kendaraan yang tidak terdeteksi tidak mengisi pita.';

type IoRumus = {
  total: number;
  awal: { total: number } | null;
  masuk?: number;
  keluar?: number;
  penyesuaian?: number;
};

/**
 * Rumus antrean masuk − keluar yang jelas: "6 = awal 8 + masuk 0 − keluar 2" (+ "± penyesuaian n" bila koreksi
 * otomatis/pembulatan ke 0 mengubah total). null bila nilai awal belum ada atau server lama tanpa rincian.
 */
export function teksRumusAntrean(io: IoRumus): string | null {
  if (!io.awal || io.masuk === undefined || io.keluar === undefined) return null;
  const p = io.penyesuaian ?? 0;
  const adj = p === 0 ? '' : p > 0 ? ` + penyesuaian ${p}` : ` − penyesuaian ${Math.abs(p)}`;
  return `${io.total} = awal ${io.awal.total} + masuk ${io.masuk} − keluar ${io.keluar}${adj}`;
}

/**
 * Masuk/keluar kartu = jumlah masuk/keluar antrean IO semua kaki (sejak nilai awal yang sama dengan rumus per kaki).
 * null bila tidak ada kaki dengan rincian (kamera tanpa garis masuk atau server lama).
 */
export function jumlahMasukKeluarIo(h: Pick<HitunganLive, 'kaki'>): {
  masuk: number;
  keluar: number;
  masukPerKelas: Record<string, number>;
  keluarPerKelas: Record<string, number>;
  masukSisi: number;
} | null {
  let ada = false;
  const hasil = {
    masuk: 0,
    keluar: 0,
    masukPerKelas: {} as Record<string, number>,
    keluarPerKelas: {} as Record<string, number>,
    masukSisi: 0,
  };
  for (const k of h.kaki ?? []) {
    const io = k.antreanIo;
    if (!io || io.masuk === undefined || io.keluar === undefined) continue;
    ada = true;
    hasil.masuk += io.masuk;
    hasil.keluar += io.keluar;
    hasil.masukSisi += io.masukSisi ?? 0;
    for (const [c, n] of Object.entries(io.masukPerKelas ?? {}))
      hasil.masukPerKelas[c] = (hasil.masukPerKelas[c] ?? 0) + n;
    for (const [c, n] of Object.entries(io.keluarPerKelas ?? {}))
      hasil.keluarPerKelas[c] = (hasil.keluarPerKelas[c] ?? 0) + n;
  }
  return ada ? hasil : null;
}

/** Antrean % utama = dari kotak; server lama (tanpa bidang itu) = dari latar. */
export function antreanUtama(
  h: Pick<HitunganLive, 'antreanPersen' | 'antreanKotakPersen'>,
): number | null {
  return h.antreanKotakPersen !== undefined ? h.antreanKotakPersen : h.antreanPersen;
}

/** Jam lokal "HH.MM" dari epoch ms. */
export function jamMenit(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Label koreksi otomatis antrean input-output; null bila belum pernah. */
export function teksKoreksi(ms: number | null | undefined): string | null {
  return ms === null || ms === undefined ? null : `Disesuaikan saat zona kosong, ${jamMenit(ms)}`;
}

/** Kotak yang digambar: kotak terkunci (`tersembunyi`) dilewati kecuali `semua`. */
export function kotakTampil<T extends { tersembunyi?: boolean }>(
  kotak: readonly T[],
  semua: boolean,
): T[] {
  return semua ? [...kotak] : kotak.filter((k) => !k.tersembunyi);
}

/** Label kotak "kelas #id". */
export function labelKotak(k: KotakLive): string {
  return `${k.kelas} #${k.id}`;
}

export type UkuranPx = { lebar: number; tinggi: number };

/** Skala kotak dari piksel gambar ke piksel kanvas tampil, dijepit ke batas kanvas; null bila tak valid. */
export function skalaKotak(
  k: Pick<KotakLive, 'x1' | 'y1' | 'x2' | 'y2'>,
  gambar: UkuranPx,
  kanvas: UkuranPx,
): { x: number; y: number; w: number; h: number } | null {
  if (gambar.lebar <= 0 || gambar.tinggi <= 0 || kanvas.lebar <= 0 || kanvas.tinggi <= 0)
    return null;
  const sx = kanvas.lebar / gambar.lebar;
  const sy = kanvas.tinggi / gambar.tinggi;
  const x1 = Math.max(0, Math.min(kanvas.lebar, Math.min(k.x1, k.x2) * sx));
  const x2 = Math.max(0, Math.min(kanvas.lebar, Math.max(k.x1, k.x2) * sx));
  const y1 = Math.max(0, Math.min(kanvas.tinggi, Math.min(k.y1, k.y2) * sy));
  const y2 = Math.max(0, Math.min(kanvas.tinggi, Math.max(k.y1, k.y2) * sy));
  if (![x1, x2, y1, y2].every(Number.isFinite) || x2 - x1 < 1 || y2 - y1 < 1) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Tebal garis dan ukuran huruf supaya tetap terbaca saat kanvas tampil lebih kecil dari gambar. */
export function ukuranGaris(
  lebarGambar: number,
  lebarTampil: number,
): { garis: number; huruf: number } {
  const f = lebarTampil > 0 ? lebarGambar / lebarTampil : 1;
  const faktor = Math.min(4, Math.max(1, f));
  return { garis: Math.round(2 * faktor * 10) / 10, huruf: Math.round(12 * faktor) };
}
