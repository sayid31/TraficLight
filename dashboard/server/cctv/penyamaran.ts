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
