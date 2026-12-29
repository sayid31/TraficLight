/**
 * Layanan versi penanda per kamera (SQLite). Tambah-saja: versi aktif = nomor terbesar; rollback = versi baru
 * berisi salinan versi lama. Nomor dan cek versiDasar dilakukan dalam satu transaksi.
 */
import { Value } from '@sinclair/typebox/value';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../db';
import { penandaVersi } from '../db/schema';
import { type KonfigKamera, KonfigKameraSkema } from '../lalin/konfig';
import { validasiKonfig } from '../lalin/penanda/validasi';

export const KAMERA_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
export const BATAS_KONFIG_BYTE = 100 * 1024;
export const BATAS_CATATAN = 200;
export const BATAS_RIWAYAT = 100;

export type GalatKonfig = { kode: string; pesan: string; jalur: string };

/** Galat layanan yang dipetakan ke status HTTP oleh rute. */
export class GalatPenanda extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly galat?: GalatKonfig[],
  ) {
    super(message);
  }
}

export type Penulis = { id: string; nama: string; email: string };

export type VersiPenanda = {
  nomor: number;
  konfig: KonfigKamera;
  catatan: string | null;
  penulis: { id: string; nama: string };
  dibuatPada: string;
  dariVersi: number | null;
};

export type RingkasanVersi = Omit<VersiPenanda, 'konfig'>;

type Baris = typeof penandaVersi.$inferSelect;

function keVersi(b: Baris): VersiPenanda {
  return {
    nomor: b.nomor,
    konfig: JSON.parse(b.konfigJson) as KonfigKamera,
    catatan: b.catatan,
    penulis: { id: b.penulisId, nama: b.penulisNama },
    dibuatPada: b.dibuatPada.toISOString(),
    dariVersi: b.dariVersi,
  };
}

export function pastikanKameraId(id: string): void {
  if (!KAMERA_ID_RE.test(id))
    throw new GalatPenanda(
      400,
      'KAMERA_ID_TIDAK_VALID',
      'ID kamera tidak valid. Pakai huruf kecil, angka, "-" atau "_" (maks 64 karakter).',
    );
}

function bersihkanCatatan(catatan: unknown): string | null {
  if (catatan === undefined || catatan === null) return null;
  if (typeof catatan !== 'string')
    throw new GalatPenanda(422, 'CATATAN_TIDAK_VALID', 'Catatan harus berupa teks.');
  const c = catatan.trim();
  if (c.length > BATAS_CATATAN)
    throw new GalatPenanda(
      422,
      'CATATAN_TERLALU_PANJANG',
      `Catatan maksimal ${BATAS_CATATAN} karakter.`,
    );
  return c === '' ? null : c;
}

/** Periksa bentuk + aturan geometri. Melempar GalatPenanda 413/422. */
export function periksaKonfig(kameraId: string, konfig: unknown): KonfigKamera {
  let teks: string | undefined;
  try {
    teks = JSON.stringify(konfig);
  } catch {
    teks = undefined;
  }
  if (teks === undefined)
    throw new GalatPenanda(422, 'KONFIG_TIDAK_VALID', 'Konfigurasi penanda tidak bisa dibaca.');
  if (new TextEncoder().encode(teks).length > BATAS_KONFIG_BYTE)
    throw new GalatPenanda(
      413,
      'KONFIG_TERLALU_BESAR',
      `Konfigurasi penanda terlalu besar (maksimal ${BATAS_KONFIG_BYTE / 1024} KB).`,
    );
  if (!Value.Check(KonfigKameraSkema, konfig)) {
    const galat = [...Value.Errors(KonfigKameraSkema, konfig)].slice(0, 20).map((e) => ({
      kode: 'BENTUK_TIDAK_VALID',
      pesan: e.message,
      jalur: e.path,
    }));
    throw new GalatPenanda(
      422,
      'KONFIG_TIDAK_VALID',
      'Bentuk konfigurasi penanda tidak valid.',
      galat,
    );
  }
  const k = konfig as KonfigKamera;
  if (k.kameraId !== kameraId)
    throw new GalatPenanda(
      422,
      'KONFIG_TIDAK_VALID',
      'ID kamera di konfigurasi tidak sama dengan ID kamera di alamat.',
      [{ kode: 'KAMERA_BEDA', pesan: 'kameraId tidak sama dengan alamat.', jalur: '/kameraId' }],
    );
  const hasil = validasiKonfig(k);
  if (!hasil.ok)
    throw new GalatPenanda(
      422,
      'KONFIG_TIDAK_VALID',
      'Konfigurasi penanda tidak lolos validasi.',
      hasil.galat,
    );
  return k;
}

function versiTerbaruSync(tx: Pick<typeof db, 'select'>, kameraId: string): Baris | undefined {
  return tx
    .select()
    .from(penandaVersi)
    .where(eq(penandaVersi.kameraId, kameraId))
    .orderBy(desc(penandaVersi.nomor))
    .limit(1)
    .get();
}

export function versiAktif(kameraId: string): VersiPenanda | null {
  pastikanKameraId(kameraId);
  const b = versiTerbaruSync(db, kameraId);
  return b ? keVersi(b) : null;
}

export function riwayat(kameraId: string): RingkasanVersi[] {
  pastikanKameraId(kameraId);
  const baris = db
    .select()
    .from(penandaVersi)
    .where(eq(penandaVersi.kameraId, kameraId))
    .orderBy(desc(penandaVersi.nomor))
    .limit(BATAS_RIWAYAT)
    .all();
  return baris.map((b) => {
    const { konfig: _k, ...ringkas } = keVersi(b);
    return ringkas;
  });
}

export function ambilVersi(kameraId: string, nomor: number): VersiPenanda {
  pastikanKameraId(kameraId);
  const b = db
    .select()
    .from(penandaVersi)
    .where(and(eq(penandaVersi.kameraId, kameraId), eq(penandaVersi.nomor, nomor)))
    .get();
  if (!b) throw new GalatPenanda(404, 'VERSI_TIDAK_ADA', `Versi ${nomor} tidak ditemukan.`);
  return keVersi(b);
}

function bentrok(terbaru: number): GalatPenanda {
  return new GalatPenanda(
    409,
    'VERSI_BENTROK',
    `Penanda sudah diubah orang lain (versi terbaru: ${terbaru}). Muat ulang lalu simpan lagi.`,
  );
}

function sisipVersi(
  kameraId: string,
  versiDasar: number | null,
  konfigJson: string,
  catatan: string | null,
  penulis: Penulis,
  dariVersi: number | null,
): number {
  return db.transaction((tx) => {
    const terbaru = versiTerbaruSync(tx, kameraId)?.nomor ?? null;
    if (terbaru !== versiDasar) throw bentrok(terbaru ?? 0);
    const nomor = (terbaru ?? 0) + 1;
    tx.insert(penandaVersi)
      .values({
        kameraId,
        nomor,
        konfigJson,
        catatan,
        penulisId: penulis.id,
        penulisNama: penulis.nama,
        penulisEmail: penulis.email,
        dariVersi,
      })
      .run();
    return nomor;
  });
}

export function simpanVersi(input: {
  kameraId: string;
  konfig: unknown;
  catatan?: unknown;
  versiDasar: unknown;
  penulis: Penulis;
}): { nomor: number } {
  pastikanKameraId(input.kameraId);
  const { versiDasar } = input;
  if (versiDasar !== null && !(Number.isInteger(versiDasar) && (versiDasar as number) >= 1))
    throw new GalatPenanda(
      422,
      'VERSI_DASAR_TIDAK_VALID',
      'versiDasar harus angka bulat positif atau null.',
    );
  const catatan = bersihkanCatatan(input.catatan);
  const konfig = periksaKonfig(input.kameraId, input.konfig);
  const nomor = sisipVersi(
    input.kameraId,
    versiDasar as number | null,
    JSON.stringify(konfig),
    catatan,
    input.penulis,
    null,
  );
  return { nomor };
}

export function rollbackVersi(input: {
  kameraId: string;
  versi: unknown;
  catatan?: unknown;
  penulis: Penulis;
}): { nomor: number; dariVersi: number } {
  pastikanKameraId(input.kameraId);
  if (!Number.isInteger(input.versi) || (input.versi as number) < 1)
    throw new GalatPenanda(422, 'VERSI_TIDAK_VALID', 'versi harus angka bulat positif.');
  const dari = input.versi as number;
  const catatan = bersihkanCatatan(input.catatan);
  const lama = db
    .select()
    .from(penandaVersi)
    .where(and(eq(penandaVersi.kameraId, input.kameraId), eq(penandaVersi.nomor, dari)))
    .get();
  if (!lama) throw new GalatPenanda(404, 'VERSI_TIDAK_ADA', `Versi ${dari} tidak ditemukan.`);
  const terbaru = versiTerbaruSync(db, input.kameraId)?.nomor ?? null;
  const nomor = sisipVersi(input.kameraId, terbaru, lama.konfigJson, catatan, input.penulis, dari);
  return { nomor, dariVersi: dari };
}
