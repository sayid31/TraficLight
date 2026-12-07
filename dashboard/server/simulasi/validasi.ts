/** Validasi masukan simulasi lampu (bagian G). Semua galat -> `GalatSimulasi` 400 tanpa jalur. */
import { GalatSimulasi } from './galat';

export const KAKI = ['U', 'T', 'S', 'B'] as const;
export type IdKaki = (typeof KAKI)[number];
export const JENIS = ['motor', 'mobil', 'bus', 'truk'] as const;
export const BELOK = ['kiri', 'lurus', 'kanan'] as const;
export const SUMBER = ['manual', 'hipotesis', 'kamera'] as const;
export type SumberKaki = (typeof SUMBER)[number];

export interface Kaki {
  arus: Record<(typeof JENIS)[number], number>;
  belok: Record<(typeof BELOK)[number], number>;
  sumber: SumberKaki;
}
export type KakiSemua = Record<IdKaki, Kaki>;

export const MAKS_ARUS = 5000;
export const MAKS_NAMA = 80;
export const MAKS_CATATAN = 500;
export const UKUR_SAH = [1800, 3600] as const;
export const PEMANASAN_S = 600;
export const MAKS_ALGORITMA = 4;
export const MAKS_SEED = 5;
export const MAKS_RUN = 20;

const tidakSah = (pesan: string) => new GalatSimulasi(400, 'MASUKAN_TIDAK_SAH', pesan);
const objek = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

/** Ada karakter kontrol (kode < 32 atau 127)? `izinBarisBaru`: TAB, LF, CR dibolehkan. */
function adaKontrol(s: string, izinBarisBaru: boolean): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 127 || (c < 32 && !(izinBarisBaru && (c === 9 || c === 10 || c === 13)))) return true;
  }
  return false;
}

export function validasiNama(v: unknown): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s || s.length > MAKS_NAMA || adaKontrol(s, false))
    throw new GalatSimulasi(
      400,
      'NAMA_TIDAK_VALID',
      `Nama wajib diisi, maksimal ${MAKS_NAMA} karakter, tanpa karakter kontrol.`,
    );
  return s;
}

export function validasiCatatan(v: unknown): string {
  if (v === undefined || v === null) return '';
  if (typeof v !== 'string' || v.length > MAKS_CATATAN || adaKontrol(v, true))
    throw tidakSah(`Catatan maksimal ${MAKS_CATATAN} karakter.`);
  return v.trim();
}

function angka(v: unknown, nama: string, maks: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > maks)
    throw tidakSah(`${nama} harus angka 0 sampai ${maks}.`);
  return v;
}

/** Validasi + normalisasi empat kaki (kunci tambahan dibuang). */
export function validasiKaki(v: unknown): KakiSemua {
  const o = objek(v);
  if (!o) throw tidakSah('Data kaki wajib berupa objek U, T, S, B.');
  const hasil = {} as KakiSemua;
  for (const id of KAKI) {
    const k = objek(o[id]);
    if (!k) throw tidakSah(`Kaki ${id} wajib ada.`);
    const a = objek(k.arus);
    const b = objek(k.belok);
    if (!a || !b) throw tidakSah(`Kaki ${id}: arus dan belok wajib ada.`);
    const arus = {} as Kaki['arus'];
    for (const j of JENIS) arus[j] = angka(a[j], `Kaki ${id}: arus ${j}`, MAKS_ARUS);
    const belok = {} as Kaki['belok'];
    let jumlah = 0;
    for (const x of BELOK) {
      belok[x] = angka(b[x], `Kaki ${id}: belok ${x}`, 100);
      jumlah += belok[x];
    }
    if (Math.abs(jumlah - 100) > 0.5)
      throw tidakSah(`Kaki ${id}: persen belok harus berjumlah 100.`);
    const sumber = k.sumber;
    if (!SUMBER.includes(sumber as SumberKaki)) throw tidakSah(`Kaki ${id}: sumber tidak dikenal.`);
    hasil[id] = { arus, belok, sumber: sumber as SumberKaki };
  }
  const total = KAKI.reduce((n, id) => n + JENIS.reduce((m, j) => m + hasil[id].arus[j], 0), 0);
  if (total <= 0) throw tidakSah('Minimal satu kaki harus punya arus lebih dari 0.');
  return hasil;
}

export interface PermintaanJalan {
  algoritma: string[];
  jumlahSeed: number;
  ukurS: number;
}

export function validasiParam(o: Record<string, unknown>): PermintaanJalan {
  const al = o.algoritma;
  if (
    !Array.isArray(al) ||
    al.length < 1 ||
    al.length > MAKS_ALGORITMA ||
    al.some((x) => typeof x !== 'string' || !/^[a-z][a-z0-9_]{0,29}$/.test(x)) ||
    new Set(al).size !== al.length
  )
    throw tidakSah(`Pilih 1 sampai ${MAKS_ALGORITMA} algoritma (nama unik).`);
  const n = o.jumlahSeed;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > MAKS_SEED)
    throw tidakSah(`Jumlah seed harus bilangan bulat 1 sampai ${MAKS_SEED}.`);
  if (!UKUR_SAH.includes(o.ukurS as 1800 | 3600))
    throw tidakSah('Durasi ukur harus 1800 atau 3600 detik.');
  if (al.length * n > MAKS_RUN) throw tidakSah(`Total run maksimal ${MAKS_RUN}.`);
  return { algoritma: al as string[], jumlahSeed: n, ukurS: o.ukurS as number };
}

/** Kaki camelCase klien -> masukan Python (snake_case). */
export function kakiKePython(k: KakiSemua): Record<string, unknown> {
  const hasil: Record<string, unknown> = {};
  for (const id of KAKI)
    hasil[id] = { arus_kend_jam: k[id].arus, belok_persen: k[id].belok, sumber: k[id].sumber };
  return hasil;
}

export function objekAman(v: unknown): Record<string, unknown> {
  const o = objek(v);
  if (!o) throw tidakSah('Isi permintaan wajib berupa objek JSON.');
  return o;
}
