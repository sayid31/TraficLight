/** Validasi masukan simpang/kaki (body `unknown`, validasi manual; galat generik berkode). */

export const ARAH = ['U', 'T', 'S', 'B'] as const;
export type Arah = (typeof ARAH)[number];
export const ID_SIMPANG_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
/** Pola id kamera sekelas ID_CCTV_RE (server/cctv/daftar.ts). */
export const ID_KAMERA_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export type KodeSimpang =
  | 'DATA_TIDAK_VALID'
  | 'SIMPANG_TIDAK_ADA'
  | 'SIMPANG_SUDAH_ADA'
  | 'KAKI_TIDAK_ADA'
  | 'KAMERA_TIDAK_ADA'
  | 'KAMERA_SUDAH_TERTAUT'
  | 'ARAH_SUDAH_ADA';

const PESAN: Record<KodeSimpang, [number, string]> = {
  DATA_TIDAK_VALID: [400, 'Data simpang tidak valid.'],
  SIMPANG_TIDAK_ADA: [404, 'Simpang tidak ditemukan.'],
  SIMPANG_SUDAH_ADA: [409, 'Id simpang sudah dipakai.'],
  KAKI_TIDAK_ADA: [404, 'Kaki simpang tidak ditemukan.'],
  KAMERA_TIDAK_ADA: [404, 'Kamera tidak ada di daftar CCTV.'],
  KAMERA_SUDAH_TERTAUT: [409, 'Kamera ini sudah menjadi kaki simpang.'],
  ARAH_SUDAH_ADA: [409, 'Arah ini sudah dipakai kaki lain di simpang yang sama.'],
};

export class GalatSimpang extends Error {
  readonly status: number;
  readonly code: KodeSimpang;
  constructor(code: KodeSimpang) {
    const [status, pesan] = PESAN[code];
    super(pesan);
    this.name = 'GalatSimpang';
    this.status = status;
    this.code = code;
  }
}

const tidakSah = () => new GalatSimpang('DATA_TIDAK_VALID');
// biome-ignore lint/suspicious/noControlCharactersInRegex: sengaja menolak karakter kontrol
const KONTROL = /[\u0000-\u001f\u007f]/;

function objek(b: unknown): Record<string, unknown> {
  if (typeof b !== 'object' || b === null || Array.isArray(b)) throw tidakSah();
  return b as Record<string, unknown>;
}

function teks(v: unknown, min: number, maks: number): string {
  if (typeof v !== 'string') throw tidakSah();
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < min || s.length > maks || KONTROL.test(s)) throw tidakSah();
  return s;
}

export interface KakiMasuk {
  kameraId: string;
  arah: Arah | null;
  urutan: number | null;
  zona: string | null;
}

export interface SimpangMasuk {
  id: string | null;
  nama: string;
  daerah: string;
  kaki: KakiMasuk[];
}

export function idSimpang(v: unknown): string {
  if (typeof v !== 'string' || !ID_SIMPANG_RE.test(v)) throw tidakSah();
  return v;
}

function arahDari(v: unknown): Arah | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string' && (ARAH as readonly string[]).includes(v)) return v as Arah;
  throw tidakSah();
}

function zonaDari(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  return teks(v, 1, 80);
}

function urutanDari(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 99) throw tidakSah();
  return v;
}

export function parseKaki(body: unknown): KakiMasuk {
  const b = objek(body);
  if (typeof b.kameraId !== 'string' || !ID_KAMERA_RE.test(b.kameraId)) throw tidakSah();
  return {
    kameraId: b.kameraId,
    arah: arahDari(b.arah),
    urutan: urutanDari(b.urutan),
    zona: zonaDari(b.zona),
  };
}

export interface UbahKakiMasuk {
  arah?: Arah | null;
  urutan?: number;
  zona?: string | null;
}

export function parseUbahKaki(body: unknown): UbahKakiMasuk {
  const b = objek(body);
  const h: UbahKakiMasuk = {};
  if ('arah' in b) h.arah = arahDari(b.arah);
  if ('urutan' in b) {
    const u = urutanDari(b.urutan);
    if (u === null) throw tidakSah();
    h.urutan = u;
  }
  if ('zona' in b) h.zona = zonaDari(b.zona);
  if (Object.keys(h).length === 0) throw tidakSah();
  return h;
}

export function parseBuat(body: unknown): SimpangMasuk {
  const b = objek(body);
  const id = b.id === undefined || b.id === null || b.id === '' ? null : idSimpang(b.id);
  const kakiMentah = b.kaki === undefined ? [] : b.kaki;
  if (!Array.isArray(kakiMentah) || kakiMentah.length > 8) throw tidakSah();
  return {
    id,
    nama: teks(b.nama, 1, 120),
    daerah: teks(b.daerah, 1, 120),
    kaki: kakiMentah.map(parseKaki),
  };
}

export function parseUbah(body: unknown): { nama?: string; daerah?: string } {
  const b = objek(body);
  const h: { nama?: string; daerah?: string } = {};
  if (b.nama !== undefined) h.nama = teks(b.nama, 1, 120);
  if (b.daerah !== undefined) h.daerah = teks(b.daerah, 1, 120);
  if (Object.keys(h).length === 0) throw tidakSah();
  return h;
}

export function slugSimpang(nama: string): string {
  const s = nama
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return s === '' ? 'simpang' : s;
}
