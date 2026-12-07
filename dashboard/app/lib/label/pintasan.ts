/**
 * Keputusan pintasan papan ketik tab Label yang bergantung pada konteks (murni, diuji).
 * Pintasan diabaikan bila ada dialog/modal terbuka; Enter/Spasi juga diabaikan bila fokus di tombol atau tautan
 * (supaya tidak bentrok dengan aktivasi tombol). Esc bertahap: pertama melepas pilihan, kedua membuang usulan.
 */

export interface KonteksPintasan {
  key: string;
  /** Nama tag elemen yang fokus (huruf besar), mis. `BUTTON`. */
  tag: string;
  /** true bila target di dalam dialog, atau ada dialog/modal terbuka di halaman. */
  dialogTerbuka: boolean;
  jumlahUsulan: number;
  usulanTerpilih: number | null;
  kotakTerpilih: number | null;
}

export type AksiPintas =
  | { tipe: 'terimaUsulan' }
  | { tipe: 'terimaSemuaUsulan' }
  | { tipe: 'buangUsulan' }
  | { tipe: 'hapusKotak'; id: number }
  | { tipe: 'lepasPilihan' }
  | { tipe: 'buangSemuaUsulan' };

/** Semua pintasan dimatikan selama dialog terbuka. */
export const pintasanAktif = (dialogTerbuka: boolean): boolean => !dialogTerbuka;

export function putuskanPintasan(c: KonteksPintasan): AksiPintas | null {
  if (c.dialogTerbuka) return null;
  const pada = c.tag === 'BUTTON' || c.tag === 'A';
  switch (c.key) {
    case 'Enter':
      if (pada || c.jumlahUsulan === 0) return null;
      return c.usulanTerpilih !== null ? { tipe: 'terimaUsulan' } : { tipe: 'terimaSemuaUsulan' };
    case 'Delete':
    case 'Backspace':
      if (c.usulanTerpilih !== null) return { tipe: 'buangUsulan' };
      if (c.kotakTerpilih !== null) return { tipe: 'hapusKotak', id: c.kotakTerpilih };
      return null;
    case 'Escape':
      if (c.usulanTerpilih !== null || c.kotakTerpilih !== null) return { tipe: 'lepasPilihan' };
      return c.jumlahUsulan > 0 ? { tipe: 'buangSemuaUsulan' } : null;
    default:
      return null;
  }
}

/** Spasi (mode geser) tidak dipakai bila fokus di tombol/tautan. */
export const spasiUntukGeser = (tag: string): boolean => tag !== 'BUTTON' && tag !== 'A';
