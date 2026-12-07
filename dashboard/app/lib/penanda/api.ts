/**
 * Pemanggil endpoint penanda untuk editor (Eden). Semua fungsi mengembalikan hasil yang sudah
 * dinormalisasi: `{ ok: true, data }` atau `{ ok: false, status, code, pesan, galat? }` (pesan Indonesia),
 * tidak pernah melempar karena galat HTTP.
 */
import type { KonfigKamera } from '@server/lalin/konfig';
import { client } from '~/lib/eden';

export type VersiPenanda = {
  nomor: number;
  konfig: KonfigKamera;
  catatan: string | null;
  penulis: { id: string; nama: string };
  dibuatPada: string;
  dariVersi: number | null;
};
export type RingkasanVersi = Omit<VersiPenanda, 'konfig'>;
export type GalatKonfigApi = { kode: string; pesan: string; jalur: string };

export type HasilApi<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; pesan: string; galat?: GalatKonfigApi[] };

type Galat = { status: number; value?: unknown };

function keGalat(e: Galat): Extract<HasilApi<never>, { ok: false }> {
  const v = (e.value ?? {}) as { error?: string; code?: string; galat?: GalatKonfigApi[] };
  return {
    ok: false,
    status: e.status,
    code: v.code ?? 'GALAT',
    pesan: v.error ?? 'Permintaan gagal. Coba lagi.',
    ...(v.galat ? { galat: v.galat } : {}),
  };
}

const GALAT_JARINGAN: Extract<HasilApi<never>, { ok: false }> = {
  ok: false,
  status: 0,
  code: 'JARINGAN',
  pesan: 'Tidak bisa menghubungi server. Periksa koneksi lalu coba lagi.',
};

async function jalankan<T>(
  panggil: () => Promise<{ data: unknown; error: unknown }>,
): Promise<HasilApi<T>> {
  try {
    const { data, error } = await panggil();
    if (error) return keGalat(error as Galat);
    return { ok: true, data: data as T };
  } catch {
    return GALAT_JARINGAN;
  }
}

const kamera = (id: string) => client.api.app.kamera({ id });

export const apiPenanda = {
  ambilAktif: (id: string) =>
    jalankan<{ versi: VersiPenanda | null }>(() => kamera(id).penanda.get()),
  simpan: (
    id: string,
    body: { versiDasar: number | null; konfig: KonfigKamera; catatan?: string },
  ) => jalankan<{ nomor: number; versi: VersiPenanda }>(() => kamera(id).penanda.put(body)),
  riwayat: (id: string) =>
    jalankan<{ riwayat: RingkasanVersi[] }>(() => kamera(id).penanda.riwayat.get()),
  ambilVersi: (id: string, nomor: number) =>
    jalankan<{ versi: VersiPenanda }>(() => kamera(id).penanda.versi({ nomor }).get()),
  rollback: (id: string, body: { versi: number; catatan?: string }) =>
    jalankan<{ nomor: number; dariVersi: number; versi: VersiPenanda }>(() =>
      kamera(id).penanda.rollback.post(body),
    ),
};

/** Alamat gambar acuan (hanya super-admin; dilayani `GET /api/app/kamera/:id/frame`). */
export const urlFrame = (id: string) => `/api/app/kamera/${encodeURIComponent(id)}/frame`;
