/**
 * Alat sekali jalan (plan 2026-11-25 C(2)): impor penanda kamera `klip-uji` dari `riset/asset/config.json` (HANYA
 * dibaca), supaya mode rekaman di dashboard menghitung masuk/keluar.
 *
 * Alur: baca config.json -> `periksaKonfigPython` -> `dariKonfigPython` (normalisasi terhadap ukuran klip
 * 1280x574) -> `validasiKonfig` -> simpan versi baru lewat layanan penanda (catatan "Impor dari asset/config.json",
 * penulis "sistem") + satu baris audit `penanda.simpan` (aktor kosong = sistem).
 * Idempoten: bila versi aktif SAMA dengan hasil konversi, tidak ada versi baru. Bila versi aktif BERBEDA (mis.
 * penanda sudah digambar di editor), alat menolak kecuali diberi `--timpa` (versi lama tetap ada untuk rollback).
 *
 * Pemakaian (server dev HARUS dihentikan dulu: SQLite hanya boleh ditulis satu proses):
 *   bun run --cwd "<jalur>\dashboard" tools/impor-penanda-klip-uji.ts --db storage/app.db
 * Opsi: --config <jalur> (bawaan ../riset/asset/config.json), --lebar 1280 --tinggi 574, --timpa.
 * `--db` wajib supaya basis data tujuan selalu disebut jelas (relatif ke folder kerja, mis. `--cwd` dashboard).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { dariKonfigPython, type KonfigKamera, periksaKonfigPython } from '../server/lalin/konfig';
import { validasiKonfig } from '../server/lalin/penanda/validasi';

export const KAMERA_KLIP_UJI = 'klip-uji';
export const CATATAN_IMPOR = 'Impor dari asset/config.json';
export const PENULIS_SISTEM = { id: 'sistem', nama: 'sistem', email: '' } as const;
/** Ukuran `riset/asset/clip_60s.mp4` (= ukuran acuan koordinat piksel config.json). */
export const UKURAN_KLIP_UJI = { lebar: 1280, tinggi: 574 } as const;
export const JALUR_CONFIG_BAWAAN = path.resolve(import.meta.dir, '../../riset/asset/config.json');

export interface OpsiKonfigKlipUji {
  kameraId?: string;
  lebar?: number;
  tinggi?: number;
}

/** Teks config.json -> `KonfigKamera` tervalidasi. Melempar Error (Indonesia) bila bentuk/geometri tidak sah. */
export function bangunKonfigKlipUji(teksJson: string, opsi: OpsiKonfigKlipUji = {}): KonfigKamera {
  const cfg = periksaKonfigPython(JSON.parse(teksJson));
  const konfig = dariKonfigPython(cfg, {
    kameraId: opsi.kameraId ?? KAMERA_KLIP_UJI,
    ukuran: {
      lebar: opsi.lebar ?? UKURAN_KLIP_UJI.lebar,
      tinggi: opsi.tinggi ?? UKURAN_KLIP_UJI.tinggi,
    },
  });
  const v = validasiKonfig(konfig);
  if (!v.ok)
    throw new Error(
      `Penanda hasil impor tidak lolos validasi: ${v.galat.map((g) => `${g.jalur}: ${g.pesan}`).join('; ')}`,
    );
  return konfig;
}

export type HasilImpor =
  | { status: 'dibuat'; nomor: number; sebelumnya: number | null }
  | { status: 'sama'; nomor: number }
  | { status: 'beda'; nomor: number };

/**
 * Simpan `konfig` sebagai versi penanda baru bila berbeda dari versi aktif. Modul basis data dimuat malas
 * (`DATABASE_FILE` harus sudah diatur pemanggil).
 */
export async function imporPenanda(
  konfig: KonfigKamera,
  opsi: { timpa?: boolean } = {},
): Promise<HasilImpor> {
  const { simpanVersi, versiAktif } = await import('../server/penanda/layanan');
  const { AUDIT_ACTIONS, audit } = await import('../server/audit');
  const kameraId = konfig.kameraId;
  const aktif = versiAktif(kameraId);
  if (aktif && Bun.deepEquals(aktif.konfig, konfig, true))
    return { status: 'sama', nomor: aktif.nomor };
  if (aktif && !opsi.timpa) return { status: 'beda', nomor: aktif.nomor };
  const { nomor } = simpanVersi({
    kameraId,
    konfig,
    catatan: CATATAN_IMPOR,
    versiDasar: aktif?.nomor ?? null,
    penulis: { ...PENULIS_SISTEM },
  });
  await audit({
    actor: null,
    action: AUDIT_ACTIONS.PENANDA_SIMPAN,
    targetType: 'kamera',
    targetId: kameraId,
    summary: `Penanda kamera ${kameraId} diimpor dari asset/config.json sebagai versi ${nomor}`,
    meta: { kameraId, nomor, sumber: 'asset/config.json' },
  });
  return { status: 'dibuat', nomor, sebelumnya: aktif?.nomor ?? null };
}

function ambilOpsi(args: string[], nama: string): string | undefined {
  const i = args.indexOf(nama);
  return i >= 0 ? args[i + 1] : undefined;
}

async function utama(args: string[]): Promise<number> {
  const db = ambilOpsi(args, '--db');
  if (!db) {
    console.error(
      'Pakai: bun run --cwd "<jalur>\\dashboard" tools/impor-penanda-klip-uji.ts --db storage/app.db [--timpa]\n' +
        'Hentikan server dev dulu (SQLite hanya boleh ditulis satu proses).',
    );
    return 2;
  }
  // Basis data tujuan selalu dari --db (menimpa DATABASE_FILE dari .env); auth tidak dipakai alat ini.
  process.env.DATABASE_FILE = path.resolve(db);
  process.env.BETTER_AUTH_SECRET ||= 'tidak-dipakai-alat-impor';
  const jalurConfig = path.resolve(ambilOpsi(args, '--config') ?? JALUR_CONFIG_BAWAAN);
  const lebar = Number(ambilOpsi(args, '--lebar') ?? UKURAN_KLIP_UJI.lebar);
  const tinggi = Number(ambilOpsi(args, '--tinggi') ?? UKURAN_KLIP_UJI.tinggi);
  const konfig = bangunKonfigKlipUji(readFileSync(jalurConfig, 'utf8'), { lebar, tinggi });
  const h = await imporPenanda(konfig, { timpa: args.includes('--timpa') });
  if (h.status === 'sama') {
    console.log(
      `Tidak ada perubahan: versi aktif ${h.nomor} sudah sama dengan riset/asset/config.json.`,
    );
    return 0;
  }
  if (h.status === 'beda') {
    console.error(
      `Versi aktif ${h.nomor} kamera ${konfig.kameraId} berbeda dari riset/asset/config.json (mungkin digambar di editor). ` +
        'Tidak ada yang diubah. Tambahkan --timpa untuk tetap mengimpor (versi lama tetap ada untuk rollback).',
    );
    return 3;
  }
  console.log(
    `Penanda ${konfig.kameraId} disimpan sebagai versi ${h.nomor}` +
      `${h.sebelumnya ? ` (menggantikan versi ${h.sebelumnya})` : ''}: ` +
      `${konfig.kaki.length} kaki, ${konfig.garisLain.length} garis lain, ${konfig.zonaLain.length} zona lain.`,
  );
  return 0;
}

if (import.meta.main) {
  utama(process.argv.slice(2))
    .then((kode) => process.exit(kode))
    .catch((e) => {
      console.error(`Impor gagal: ${e instanceof Error ? e.message : String(e)}`);
      process.exit(1);
    });
}
