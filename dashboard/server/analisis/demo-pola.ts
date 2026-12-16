/**
 * Data SINTETIS untuk pratinjau UI pola (`tools/seed-pola-demo.ts`). Murni: tanpa DB. Bukan data nyata; jangan
 * dipakai sebagai bukti akurasi. Hanya untuk DB sementara: `periksaJalurDbDemo` menolak `storage/app.db`.
 */
import { realpathSync, statSync } from 'node:fs';
import path from 'node:path';

export interface BarisMenitDemo {
  waktu: number;
  masuk: number;
  keluar: number;
  antreanKotakRata: number | null;
  antreanRata: number | null;
  masukJenis: Record<string, number> | null;
}

export const ID_SIMPANG_DEMO = 'demo-pola';
export const PENANDA_DEMO = 'seed-pola-demo';

/** Jalur basis data aplikasi milik proyek ini (storage/app.db) dan yang dirujuk cwd/DATABASE_FILE bawaan. */
function kandidatDbAplikasi(cwd: string): string[] {
  return [
    path.resolve(import.meta.dir, '..', '..', 'storage', 'app.db'),
    path.resolve(cwd, 'storage', 'app.db'),
  ];
}

/** realpath berkas bila ada; bila belum ada, realpath leluhur terdekat yang ada + sisa nama (tanpa membuat apa pun). */
function jalurNyata(p: string): string {
  const sisa: string[] = [];
  let kini = path.resolve(p);
  for (;;) {
    try {
      return path.join(realpathSync.native(kini), ...sisa.reverse());
    } catch {
      const induk = path.dirname(kini);
      if (induk === kini) return path.resolve(p);
      sisa.push(path.basename(kini));
      kini = induk;
    }
  }
}

function sebagaiTolakBanding(p: string): string {
  return p.replaceAll('\\', '/').toLowerCase();
}

function samaBerkas(a: string, b: string): boolean {
  try {
    const x = statSync(a, { bigint: true });
    const y = statSync(b, { bigint: true });
    return x.ino !== 0n && x.ino === y.ino && x.dev === y.dev; // symlink, hardlink, nama 8.3
  } catch {
    return false;
  }
}

const TOLAK =
  'Ditolak: ini berkas basis data aplikasi. Pakai berkas SEMENTARA lain (mis. %TEMP%\\pola-demo.db).';

/**
 * Galat bila jalur kosong, berupa :memory:, memakai trik nama Windows (akhiran titik/spasi, `::$DATA`), atau
 * menunjuk berkas basis data aplikasi (storage/app.db proyek, termasuk lewat symlink, hardlink, nama 8.3, atau huruf
 * besar-kecil berbeda). Berkas baru yang belum ada diperbolehkan.
 */
export function periksaJalurDbDemo(
  jalur: string | undefined | null,
  cwd = process.cwd(),
  dbAplikasi: readonly string[] = kandidatDbAplikasi(cwd),
): string {
  if (!jalur?.trim())
    throw new Error('Jalur DB sementara wajib (argumen --db <jalur> atau env DATABASE_FILE).');
  if (jalur === ':memory:')
    throw new Error('Pakai berkas, bukan :memory: (server perlu membukanya juga).');
  if (/::|\$data/i.test(jalur) || /[. ]$/.test(jalur)) throw new Error(TOLAK);
  const calon = path.resolve(cwd, jalur);
  const nyata = jalurNyata(calon);
  const nyataBanding = sebagaiTolakBanding(nyata);
  if (
    /\/app\.db(-wal|-shm|-journal)?$/.test(nyataBanding) ||
    /\/app\.db(-wal|-shm|-journal)?$/.test(sebagaiTolakBanding(calon))
  )
    throw new Error(TOLAK);
  for (const app of dbAplikasi) {
    const appNyata = jalurNyata(app);
    for (const akhiran of ['', '-wal', '-shm', '-journal']) {
      if (sebagaiTolakBanding(appNyata + akhiran) === nyataBanding) throw new Error(TOLAK);
      if (samaBerkas(calon, appNyata + akhiran)) throw new Error(TOLAK);
    }
  }
  return calon;
}

export interface IsiDb {
  simpang: ReadonlyArray<{ id: string; dibuatOleh: string | null }>;
  /** Kamera yang punya baris sampel_menit (berbeda). */
  kameraSampel: readonly string[];
}

/**
 * DB layak ditulis seed demo hanya bila kosong dari data simpang/sampel, atau hanya berisi data demo (simpang
 * `demo-pola` bertanda `seed-pola-demo` dan sampel milik kamera demo). Data lain = tolak (bisa DB nyata).
 */
export function periksaIsiDbDemo(isi: IsiDb, kameraDemo: readonly string[]): void {
  const asing =
    isi.simpang.some((s) => !(s.id === ID_SIMPANG_DEMO && s.dibuatOleh === PENANDA_DEMO)) ||
    isi.kameraSampel.some((k) => !kameraDemo.includes(k));
  if (asing)
    throw new Error(
      'Ditolak: DB ini berisi data selain data demo (simpang atau sampel kamera lain). Pakai berkas BARU yang kosong.',
    );
}

/** Pembangkit acak deterministik (mulberry32). */
function acak(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MENIT_MS = 60_000;
const JAM_MS = 3_600_000;
const HARI_MS = 24 * JAM_MS;
const OFFSET_WIB_MS = 7 * JAM_MS;

/**
 * 7 hari (berakhir pada `sekarang`) untuk satu kaki. Jam lokal WIB 06-20 berdata (21-05 kosong); beberapa jam
 * sengaja bolong (celah); puncak arus 07-08 dan 16-17; macet di 16-17 pada sebagian hari; data per jenis hanya
 * 4 hari terakhir (meniru data baru sejak A1).
 */
export function buatMenitDemo(sekarang: number, indeksKaki: number, hari = 7): BarisMenitDemo[] {
  const r = acak(1234 + indeksKaki * 977);
  const baris: BarisMenitDemo[] = [];
  const mulai = Math.floor(sekarang / MENIT_MS) * MENIT_MS - hari * HARI_MS;
  for (let t = mulai; t < sekarang; t += MENIT_MS) {
    const lokal = t + OFFSET_WIB_MS;
    const jam = Math.floor((lokal % HARI_MS) / JAM_MS);
    const hariKe = Math.floor((t - mulai) / HARI_MS);
    if (jam < 6 || jam > 20) continue;
    // Jam bolong: tiap hari satu jam berbeda tanpa data.
    if (jam === 10 + (hariKe % 4) && indeksKaki === 0) continue;
    // Live putus beberapa menit.
    if (Math.floor((lokal % JAM_MS) / MENIT_MS) >= 52 && r() < 0.5) continue;
    const dasar =
      jam === 7 || jam === 8 ? 14 : jam === 16 || jam === 17 ? 16 : jam >= 11 && jam <= 14 ? 9 : 5;
    const macet = (jam === 16 || jam === 17) && hariKe % 7 !== 3 && hariKe % 7 !== 6;
    // Saat macet deteksi tertinggal: arus tercatat turun.
    const masuk = Math.max(
      0,
      Math.round((macet ? dasar * 0.6 : dasar) * (0.7 + r() * 0.6) * (indeksKaki === 0 ? 1 : 0.7)),
    );
    const menitMacet =
      macet &&
      Math.floor((lokal % JAM_MS) / MENIT_MS) >= 10 &&
      Math.floor((lokal % JAM_MS) / MENIT_MS) < 45;
    const idx = menitMacet ? 55 + r() * 25 : 8 + r() * 25;
    const jenis =
      hariKe >= hari - 4
        ? ((): Record<string, number> => {
            const h: Record<string, number> = {};
            for (let i = 0; i < masuk; i++) {
              const x = r();
              const j = x < 0.68 ? 'motor' : x < 0.93 ? 'mobil' : x < 0.97 ? 'truk' : 'bus';
              h[j] = (h[j] ?? 0) + 1;
            }
            return h;
          })()
        : null;
    baris.push({
      waktu: t,
      masuk,
      keluar: Math.max(0, masuk - (r() < 0.2 ? 1 : 0)),
      antreanKotakRata: Math.round(idx * 10) / 10,
      antreanRata: null,
      masukJenis: jenis,
    });
  }
  return baris;
}
