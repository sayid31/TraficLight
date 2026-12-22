/**
 * Pita jarak berperspektif dari kalibrasi kamera (T2c): logika murni (tanpa React/Konva/DOM), dipakai editor penanda
 * dan video langsung. Menggantikan pita sejajar garis berhenti (`rencanaMistar`, T2b) HANYA bila kamera punya
 * kalibrasi sah.
 *
 * Garis jarak tiap `langkahM` meter dihitung DI BIDANG JALAN: garis tegak lurus sumbu zona pada jarak d dari titik
 * tengah garis berhenti, diproyeksikan balik ke gambar (invers homografi) lalu dipotong poligon zona (lihat
 * `bidangKaki` di `server/lalin/kalibrasi.ts`). Bentuk keluaran sama dengan `RencanaMistar` supaya gambar editor
 * (`GambarMistar`) dan video (`gambarPitaLive`) dipakai ulang. Warna menurut tingkat dari ambang kaki.
 */
import {
  BATAS_KALIBRASI,
  bidangKaki,
  type DataKalibrasi,
  type GeometriKakiKal,
  homografiKalibrasi,
} from '@server/lalin/kalibrasi';
import { type AmbangTingkat, tingkatDariMeter } from '@server/lalin/tingkat-meter';
import {
  type BagianPita,
  type GarisJarak,
  LANGKAH_JARAK_M,
  type RencanaMistar,
  type UkuranFrame,
} from '~/lib/penanda/mistar';

const EPS = 1e-6;
/** Jarak maksimum pita (m) dan jumlah maksimum garis/tepi bagian; di atas ini meter dekat cakrawala tak andal. */
export const MAKS_UJUNG_M = 200;
export const MAKS_ELEMEN = 400;
const bulat6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Rencana pita satu kaki dari kalibrasi kamera. Null bila kalibrasi tak sah atau geometri kaki tak bisa diukur.
 * `ujungM` = min(ambang tertinggi, batas andal kalibrasi, `MAKS_UJUNG_M`); bisa melewati tepi jauh zona.
 */
export function rencanaKalibrasi(
  kal: DataKalibrasi | null | undefined,
  kaki: GeometriKakiKal,
  ambang: AmbangTingkat,
  ukuran: UkuranFrame,
  langkahM: number = LANGKAH_JARAK_M,
): RencanaMistar | null {
  if (!(langkahM >= 1)) return null;
  const h = homografiKalibrasi(kal, ukuran);
  if (!h) return null;
  const b = bidangKaki(h, kaki, ukuran);
  if (!b) return null;
  // T4: pita digambar sampai batas ambang tertinggi atau batas andal kalibrasi, BUKAN berhenti di tepi zona (di atas
  // tepi zona hanya digambar, perhitungan antrean tidak berubah). Jarak dan jumlah garis dibatasi supaya UI tidak beku.
  const ujungM = Math.min(ambang[2], BATAS_KALIBRASI.andalM, MAKS_UJUNG_M);
  if (!(ujungM > b.jarakMin + EPS)) return null;
  // Di dalam zona garis dipotong zona (di tepi jauh persis menyentuh sudut, jadi digeser sedikit ke dalam); di
  // atasnya lebar jalan diteruskan dari tepi jauh zona.
  const tepiZona = b.jarakMaks * (1 - 1e-6);
  const garisDi = (d: number) => (d < tepiZona ? b.garisPada(d) : b.garisLuar(d));

  const tepi = new Set<number>([bulat6(Math.max(b.jarakMin, 0)), bulat6(ujungM)]);
  for (let m = langkahM; m < ujungM - EPS && tepi.size < MAKS_ELEMEN; m += langkahM)
    if (m > b.jarakMin) tepi.add(bulat6(m));
  for (const a of ambang) if (a > b.jarakMin + EPS && a < ujungM - EPS) tepi.add(bulat6(a));
  const urut = [...tepi].sort((x, y) => x - y);

  const bagian: BagianPita[] = [];
  for (let i = 1; i < urut.length; i++) {
    const dariM = urut[i - 1] as number;
    const keM = urut[i] as number;
    if (keM - dariM < 1e-9) continue;
    const c1 = garisDi(Math.max(dariM, b.jarakMin + 1e-6));
    const c2 = garisDi(keM);
    if (!c1 || !c2) continue;
    bagian.push({
      dariM,
      keM,
      tingkat: tingkatDariMeter(dariM + EPS, ambang),
      perkiraan: false,
      sudut: [c1[0], c1[1], c2[1], c2[0]],
    });
  }
  const garis: GarisJarak[] = [];
  for (let m = langkahM; m < ujungM + EPS && garis.length < MAKS_ELEMEN; m += langkahM) {
    if (m < b.jarakMin - 1e-9) continue;
    const c = garisDi(m);
    if (!c) continue;
    garis.push({ meter: m, label: `${bulat6(m)} m`, perkiraan: false, a: c[0], b: c[1] });
  }
  return { mode: 'proyektif', kualitas: 'baik', ujungM, bagian, garis, acuan: [] };
}
