/**
 * Peringatan garis dekat tepi frame (1 Des 2026, murni, tanpa API Node/Bun). BUKAN galat: tidak ikut `validasiKonfig`.
 * Garis masuk/berhenti yang seluruhnya (kedua ujungnya) berada dalam `AMBANG_TEPI` (5%) tinggi/lebar frame dari
 * SATU tepi hampir tidak pernah dilewati titik acuan kendaraan yang terdeteksi: detektor jarang menangkap kendaraan
 * yang terpotong di tepi, sehingga lintasan tidak terhitung (kasus Magelang: garis masuk di tepi atas, masuk ~0).
 * Garis yang hanya SATU ujungnya menyentuh tepi (garis memotong jalan sampai tepi) tidak diperingatkan.
 */
import type { KonfigKamera } from '../konfig';

export const AMBANG_TEPI = 0.05;

export type TepiFrame = 'atas' | 'bawah' | 'kiri' | 'kanan';

export interface GarisDekatTepi {
  kakiId: string;
  kakiNama: string;
  jenis: 'berhenti' | 'masuk';
  garisId: string;
  garisNama: string;
  tepi: TepiFrame;
}

type P = readonly [number, number];

/** Tepi yang menampung kedua ujung garis dalam `ambang`, atau null. Koordinat norm 0..1. */
export function tepiGaris(a: P, b: P, ambang = AMBANG_TEPI): TepiFrame | null {
  if (a[1] <= ambang && b[1] <= ambang) return 'atas';
  if (a[1] >= 1 - ambang && b[1] >= 1 - ambang) return 'bawah';
  if (a[0] <= ambang && b[0] <= ambang) return 'kiri';
  if (a[0] >= 1 - ambang && b[0] >= 1 - ambang) return 'kanan';
  return null;
}

export function garisDekatTepi(konfig: KonfigKamera, ambang = AMBANG_TEPI): GarisDekatTepi[] {
  const hasil: GarisDekatTepi[] = [];
  for (const k of konfig.kaki) {
    const cek = (
      g: { id: string; nama: string; a: P; b: P } | undefined,
      jenis: 'berhenti' | 'masuk',
    ) => {
      const tepi = g ? tepiGaris(g.a, g.b, ambang) : null;
      if (g && tepi)
        hasil.push({
          kakiId: k.id,
          kakiNama: k.nama,
          jenis,
          garisId: g.id,
          garisNama: g.nama,
          tepi,
        });
    };
    cek(k.garisBerhenti, 'berhenti');
    cek(k.garisMasuk, 'masuk');
  }
  return hasil;
}

export function pesanDekatTepi(g: Pick<GarisDekatTepi, 'jenis' | 'garisNama' | 'tepi'>): string {
  const nama = g.jenis === 'masuk' ? 'masuk' : 'berhenti';
  return `Garis ${nama} "${g.garisNama}" berada di tepi ${g.tepi} frame (kurang dari 5%): kendaraan di sana jarang terdeteksi sehingga lintasan bisa tidak terhitung. Geser garis ke dalam jalur kendaraan.`;
}
