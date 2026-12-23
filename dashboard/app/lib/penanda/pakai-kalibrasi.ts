/**
 * Hook keadaan alat "Kalibrasi kamera" di editor penanda (T2c). Menampung alat aktif, titik klik sementara, kisi,
 * penggaris, dan isian lebar/panjang; perubahan data tetap lewat reducer (`aturKalibrasi`, ikut undo/redo).
 */

import { notifications } from '@mantine/notifications';
import type { KonfigKamera } from '@server/lalin/konfig';
import { useCallback, useEffect, useState } from 'react';
import {
  type AlatKalibrasi,
  bacaMeter,
  geserTitikKalibrasi,
  JUMLAH_TITIK_KALIBRASI,
  type LangkahKisi,
  type P,
  susunKalibrasi,
} from '~/lib/penanda/kalibrasi-editor';
import { type AksiPenanda, cobaAksi } from '~/lib/penanda/reducer';
import type { HasilZona } from '~/lib/penanda/zona-dari-kalibrasi';

export function usePakaiKalibrasi(
  konfig: KonfigKamera,
  dispatch: (aksi: AksiPenanda) => void,
  umumkan: (teks: string) => void,
) {
  const kal = konfig.kalibrasi;
  const [alat, setAlat] = useState<AlatKalibrasi>('tidak');
  const [draft, setDraft] = useState<P[]>([]);
  const [penggaris, setPenggaris] = useState<P[]>([]);
  const [kisi, setKisi] = useState<LangkahKisi>(0);
  const [lebarTeks, setLebarTeks] = useState<string | number>(kal?.lebarM ?? '');
  const [panjangTeks, setPanjangTeks] = useState<string | number>(kal?.panjangM ?? '');

  // Kalibrasi berubah dari luar (undo/redo, ganti versi): isian ikut.
  useEffect(() => {
    setLebarTeks(kal?.lebarM ?? '');
    setPanjangTeks(kal?.panjangM ?? '');
  }, [kal?.lebarM, kal?.panjangM]);

  const berhenti = useCallback(() => {
    setAlat('tidak');
    setDraft([]);
    setPenggaris([]);
  }, []);

  const peringatkan = (pesan: string) => {
    notifications.show({ color: 'yellow', title: 'Kalibrasi belum diterapkan', message: pesan });
    umumkan(pesan);
  };

  /** Mulai (atau ulangi) klik empat sudut. Butuh lebar dan panjang terisi lebih dulu. */
  const mulai = () => {
    if (bacaMeter(lebarTeks) === null || bacaMeter(panjangTeks) === null) {
      peringatkan('Isi Lebar (m) dan Panjang (m) dulu, lalu klik empat sudut.');
      return;
    }
    setAlat('klik');
    setDraft([]);
    setPenggaris([]);
    umumkan('Kalibrasi: klik sudut 1 dari 4 (kiri-dekat).');
  };

  const klik = (titik: P) => {
    if (alat === 'klik') {
      const baru = [...draft, titik];
      if (baru.length < JUMLAH_TITIK_KALIBRASI) {
        setDraft(baru);
        return;
      }
      const h = susunKalibrasi(
        baru,
        bacaMeter(lebarTeks),
        bacaMeter(panjangTeks),
        konfig.ukuranAcuan,
      );
      setDraft([]);
      if ('galat' in h) {
        peringatkan(h.galat);
        return;
      }
      dispatch({ tipe: 'aturKalibrasi', kalibrasi: h.kalibrasi });
      setAlat('geser');
      umumkan('Kalibrasi dipasang. Seret titik untuk menyesuaikan.');
    } else if (alat === 'penggaris') {
      setPenggaris(penggaris.length >= 2 ? [titik] : [...penggaris, titik]);
    }
  };

  const geser = (indeks: number, ke: P) => {
    if (!kal) return;
    dispatch({ tipe: 'aturKalibrasi', kalibrasi: geserTitikKalibrasi(kal, indeks, ke) });
  };

  /**
   * Terapkan lebar/panjang baru pada titik yang sudah ada (satu entri undo; tanpa perubahan angka = tanpa entri).
   * `ganti` memberi nilai yang belum sempat masuk state (pilihan cepat); `diam` = isian tak sah dilewati tanpa
   * notifikasi (dipakai saat kolom kehilangan fokus, panel tetap menampilkan peringatan "belum diterapkan").
   */
  const terapkanUkuran = (opsi?: {
    lebar?: string | number;
    panjang?: string | number;
    diam?: boolean;
  }) => {
    if (!kal) return;
    const h = susunKalibrasi(
      kal.titik as P[],
      bacaMeter(opsi?.lebar ?? lebarTeks),
      bacaMeter(opsi?.panjang ?? panjangTeks),
      konfig.ukuranAcuan,
    );
    if ('galat' in h) {
      if (!opsi?.diam) peringatkan(h.galat);
      return;
    }
    dispatch({ tipe: 'aturKalibrasi', kalibrasi: h.kalibrasi });
  };

  /** Pilihan cepat panjang: mengisi kolom dan, bila kalibrasi sudah ada, langsung diterapkan. */
  const pilihPanjang = (meter: number) => {
    setPanjangTeks(String(meter));
    terapkanUkuran({ panjang: meter, diam: true });
  };

  const hapus = () => {
    dispatch({ tipe: 'aturKalibrasi', kalibrasi: null });
    berhenti();
    umumkan('Kalibrasi kamera dihapus.');
  };

  /** Terapkan hasil `zonaDariKalibrasi` lewat reducer (satu entri undo; `kakiId` null = kaki baru). */
  const terapkanZona = (kakiId: string | null, hasil: HasilZona) => {
    const aksi: AksiPenanda = { tipe: 'zonaDariKalibrasi', kakiId, hasil };
    // Uji dulu dengan reducer yang sama: ditolak/tanpa perubahan = tidak ada sukses palsu.
    const coba = cobaAksi(konfig, aksi);
    if (coba.galat || !coba.berubah) {
      const pesan =
        coba.galat ?? 'Konfigurasi sudah sama dengan hasil kalibrasi; tidak ada perubahan.';
      notifications.show({ color: 'yellow', title: 'Penanda belum dibuat', message: pesan });
      umumkan(pesan);
      return false;
    }
    dispatch(aksi);
    umumkan('Zona antrean dan garis dibuat dari kalibrasi. Periksa hasilnya di gambar.');
    notifications.show({
      color: 'blue',
      title: 'Penanda dari kalibrasi',
      message: 'Periksa hasilnya di gambar; Undo membatalkan selama belum disimpan.',
    });
    return true;
  };

  const pilihPenggaris = () => {
    setAlat('penggaris');
    setPenggaris([]);
    setDraft([]);
  };

  return {
    alat,
    draft,
    penggaris,
    kisi,
    setKisi,
    lebarTeks,
    setLebarTeks,
    panjangTeks,
    setPanjangTeks,
    setAlat,
    berhenti,
    mulai,
    klik,
    geser,
    terapkanUkuran,
    pilihPanjang,
    hapus,
    terapkanZona,
    pilihPenggaris,
  };
}

export type KalibrasiEditor = ReturnType<typeof usePakaiKalibrasi>;
