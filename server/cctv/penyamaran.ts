/**
 * Penyamaran alamat CCTV. Alamat (dan kunci di dalamnya) HANYA boleh ada di memori server; semua teks
 * yang keluar (log, galat, respons) wajib lewat `samarkan`. Selain URL utuh, potongan turunannya
 * (host, jalur, kueri, nama pengguna/sandi) ikut disamarkan karena ffmpeg sering menulis host tanpa skema
 * (mis. "Failed to resolve hostname ...").
 */

const POLA_URL = /[a-z][a-z0-9+.-]*:\/\/[^\s'"<>]+/gi;

function lolosRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function dekode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Daftar rahasia turunan dari satu URL, terpanjang dahulu (supaya potongan pendek tidak memecah yang panjang). */
export function turunanRahasia(url: string): string[] {
  const hasil = new Set<string>();
  const tambah = (s: string | null | undefined, min: number) => {
    if (s && s.length >= min) hasil.add(s);
  };
  tambah(url, 1);
  try {
    const u = new URL(url);
    tambah(u.href, 1);
    tambah(u.host, 4);
    tambah(u.hostname, 4);
    tambah(u.username, 3);
    tambah(u.password, 3);
    tambah(u.pathname, 6);
    tambah(u.search, 4);
    for (const [k, v] of u.searchParams) {
      tambah(k, 4);
      tambah(v, 4);
    }
    for (const bagian of u.pathname.split('/')) {
      tambah(bagian, 6);
      tambah(dekode(bagian), 6);
    }
  } catch {
    // bukan URL yang valid: cukup string utuh
  }
  return [...hasil].sort((a, b) => b.length - a.length);
}

/** Ganti setiap rahasia (tanpa membedakan huruf besar/kecil) dan setiap pola `skema://...` pada teks. */
export function samarkan(teks: string, rahasia: readonly string[] = []): string {
  let hasil = teks;
  const urut = [...rahasia].filter(Boolean).sort((a, b) => b.length - a.length);
  for (const r of urut) hasil = hasil.replace(new RegExp(lolosRegex(r), 'gi'), '[sumber]');
  return hasil.replace(POLA_URL, '[url]');
}

/** Pesan galat yang aman dicatat: disamarkan lalu dipotong. */
export function pesanGalatAman(e: unknown, rahasia: readonly string[] = [], maks = 200): string {
  const mentah = e instanceof Error ? e.message : String(e);
  return samarkan(mentah, rahasia).slice(0, maks);
}

// ---------- registri rahasia untuk log ----------
// Setiap alamat CCTV yang pernah dibaca server didaftarkan (turunannya ikut), lalu semua teks log disamarkan
// dengan satu regex gabungan yang di-cache. Pola `skema://...` selalu aktif walau registri kosong.

/** Batas jumlah string unik di registri (menjaga regex gabungan tetap kecil dan cepat dibangun). */
export const REGISTRI_MAKS = 1500;
// Keadaan di globalThis: salinan modul ini di bundel SSR harus memakai registri yang sama dengan proses Bun.
interface KeadaanRegistri {
  /** Urutan = terakhir dipakai (LRU): alamat -> turunannya. */
  perUrl: Map<string, string[]>;
  /** Berapa alamat yang memakai tiap turunan (host bersama tidak hilang saat satu alamat dibuang). */
  hitung: Map<string, number>;
  regex: RegExp | null;
  siap: boolean;
}
const g = globalThis as typeof globalThis & { __rahasiaLog2?: KeadaanRegistri };
g.__rahasiaLog2 ??= { perUrl: new Map(), hitung: new Map(), regex: null, siap: false };
const kead = g.__rahasiaLog2;

/** Potongan acak yang layak didaftarkan sendiri: cukup panjang dan berdigit, atau sangat panjang. */
function potonganAcak(s: string): boolean {
  if (s.length >= 16 && /^[A-Za-z0-9_-]+$/.test(s)) return true;
  return s.length >= 8 && /\d/.test(s) && /[a-z]/i.test(s);
}

/**
 * Turunan alamat untuk disamarkan di LOG: URL utuh, host, nama pengguna/sandi, jalur dan kueri utuh, serta
 * potongan acak (kunci/token). Kata umum (nama parameter, segmen jalur pendek, "live", "stream") sengaja tidak
 * ikut agar teks log biasa tidak rusak.
 */
export function turunanLog(url: string): string[] {
  const hasil = new Set<string>();
  const tambah = (s: string | null | undefined, min: number) => {
    if (s && s.length >= min) hasil.add(s);
  };
  tambah(url, 1);
  try {
    const u = new URL(url);
    tambah(u.href, 1);
    tambah(u.host, 4);
    tambah(u.hostname, 4);
    tambah(u.username, 3);
    tambah(u.password, 3);
    tambah(u.pathname, 6);
    tambah(u.search, 4);
    const kandidat = [...[...u.searchParams].map(([, v]) => v)];
    for (const bagian of u.pathname.split('/')) kandidat.push(bagian, dekode(bagian));
    for (const k of kandidat) if (potonganAcak(k)) hasil.add(k);
  } catch {
    // bukan URL yang valid: cukup string utuh
  }
  return [...hasil];
}

/** Daftarkan alamat (dan turunannya) agar disamarkan di semua log. Alamat yang dipakai lagi dianggap terbaru. */
export function daftarkanRahasia(url: string): void {
  if (!url) return;
  const ada = kead.perUrl.get(url);
  if (ada) {
    kead.perUrl.delete(url);
    kead.perUrl.set(url, ada);
    return;
  }
  const turunan = new Set<string>();
  for (const r of turunanLog(url)) {
    turunan.add(r);
    const enc = encodeURIComponent(r);
    if (enc !== r) turunan.add(enc);
  }
  const daftar = [...turunan];
  kead.perUrl.set(url, daftar);
  for (const r of daftar) kead.hitung.set(r, (kead.hitung.get(r) ?? 0) + 1);
  // Buang alamat terlama beserta turunannya yang tidak dipakai alamat lain.
  while (kead.hitung.size > REGISTRI_MAKS && kead.perUrl.size > 1) {
    const [tertua, turunanLama] = kead.perUrl.entries().next().value as [string, string[]];
    kead.perUrl.delete(tertua);
    for (const r of turunanLama) {
      const n = (kead.hitung.get(r) ?? 1) - 1;
      if (n <= 0) kead.hitung.delete(r);
      else kead.hitung.set(r, n);
    }
  }
  kead.siap = false;
}

const alnum = /[A-Za-z0-9]/;

/** Satu rahasia sebagai pola regex; berbatas kata hanya di sisi yang berawalan/berakhiran huruf atau angka. */
function polaRahasia(r: string): string {
  const awal = alnum.test(r[0] ?? '') ? '(?<![A-Za-z0-9])' : '';
  const akhir = alnum.test(r.at(-1) ?? '') ? '(?![A-Za-z0-9])' : '';
  return `${awal}${lolosRegex(r)}${akhir}`;
}

function regexRegistri(): RegExp | null {
  if (!kead.siap) {
    const urut = [...kead.hitung.keys()].sort((a, b) => b.length - a.length).map(polaRahasia);
    kead.regex = urut.length ? new RegExp(urut.join('|'), 'gi') : null;
    kead.siap = true;
  }
  return kead.regex;
}

/** Samarkan teks log: rahasia terdaftar (tanpa beda huruf besar/kecil) lalu setiap `skema://...`. */
export function samarkanLog(teks: string): string {
  const re = regexRegistri();
  let hasil = teks;
  if (re) {
    re.lastIndex = 0;
    hasil = hasil.replace(re, '[url]');
  }
  return hasil.replace(POLA_URL, '[url]');
}

/** Hanya untuk tes: kosongkan registri. */
export function kosongkanRegistriRahasia(): void {
  kead.perUrl.clear();
  kead.hitung.clear();
  kead.siap = false;
}
