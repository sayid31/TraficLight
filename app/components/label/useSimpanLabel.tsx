/**
 * Simpan label (C3): satu permintaan sekaligus (antrean berantai, data terbaru menang karena berurutan), otomatis
 * 2 detik setelah perubahan terakhir, saat pindah frame dan saat komponen dilepas. Label kosong hanya lewat aksi
 * eksplisit; bila semua kotak dihapus dari frame yang sudah berlabel, simpan otomatis berhenti (`kosongTertahan`).
 */
import { Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { type Dispatch, useCallback, useEffect, useRef, useState } from 'react';
import { keYolo } from '~/lib/label/kotak';
import type { AksiLabel, KeadaanLabel } from '~/lib/label/reducer';
import {
  GalatLatihApi,
  hapusLabelFrame,
  type KotakLabelApi,
  type StatusLabel,
  simpanLabelFrame,
} from '~/lib/latih/api';

export const JEDA_SIMPAN_MS = 2000;
const COBA_ULANG_MAKS = 6;
const MAKS_PUTARAN_SIMPAN = 5;
const JEDA_COBA_ULANG_MS = 2000;

const tidur = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Opsi {
  klip: string;
  frame: string | null;
  state: KeadaanLabel;
  dispatch: Dispatch<AksiLabel>;
  statusFrame: StatusLabel;
  setStatusFrame(s: StatusLabel): void;
  /** Dipanggil setelah server mengubah status frame (untuk memperbarui daftar). */
  onStatus(nama: string, status: StatusLabel, kotak: number): void;
}

export function useSimpanLabel(o: Opsi) {
  const { state, statusFrame } = o;
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState(false);
  const terbaru = useRef({ ...o });
  terbaru.current = { ...o };
  const rantai = useRef<Promise<unknown>>(Promise.resolve());
  const diberitahuSibuk = useRef(false);

  const antre = useCallback(<T,>(f: () => Promise<T>): Promise<T> => {
    const p = rantai.current.then(f, f);
    rantai.current = p.catch(() => undefined);
    return p;
  }, []);

  /** Kirim dengan percobaan ulang bila 409 TUGAS_BERJALAN (mis. dataset sedang dibangun). */
  const kirim = useCallback(async <T,>(f: () => Promise<T>): Promise<T> => {
    for (let i = 0; ; i++) {
      try {
        return await f();
      } catch (e) {
        if (
          !(e instanceof GalatLatihApi && e.status === 409 && e.code === 'TUGAS_BERJALAN') ||
          i >= COBA_ULANG_MAKS
        )
          throw e;
        if (!diberitahuSibuk.current) {
          diberitahuSibuk.current = true;
          notifications.show({
            id: 'label-sibuk',
            color: 'yellow',
            title: 'Server sedang sibuk',
            message:
              'Ada tugas lain yang berjalan (mis. dataset dibangun). Mencoba menyimpan ulang…',
          });
        }
        await tidur(JEDA_COBA_ULANG_MS);
      }
    }
  }, []);

  const gagal = useCallback((e: unknown, nama: string) => {
    setGalat(true);
    notifications.show({
      color: 'red',
      title: `Gagal menyimpan ${nama}`,
      message: e instanceof GalatLatihApi ? e.message : 'Gagal menyimpan. Coba lagi.',
    });
  }, []);

  const kosongTertahan = state.kotor && state.kotak.length === 0 && statusFrame === 'sudah';

  /**
   * Simpan perubahan sekarang. true hanya bila tidak ada yang tertinggal: setelah tiap kirim, bila ada edit baru
   * selama menunggu (mis. retry 409), simpan lagi sampai bersih. Tidak ada edit yang hilang diam-diam.
   */
  const simpanSekarang = useCallback(async (): Promise<boolean> => {
    const nama = terbaru.current.frame;
    if (!nama) return true;
    for (let putaran = 0; putaran < MAKS_PUTARAN_SIMPAN; putaran++) {
      const t = terbaru.current;
      if (t.frame !== nama) return true; // frame sudah berganti: state milik frame lain
      const s = t.state;
      if (!s.kotor) return true;
      if (s.kotak.length === 0) {
        if (t.statusFrame === 'sudah') return false; // tunggu pilihan: tandai kosong atau hapus label
        t.dispatch({ tipe: 'tersimpan', revisi: s.revisi });
        return true;
      }
      const isi = s.kotak.map(keYolo) as KotakLabelApi[];
      setMenyimpan(true);
      setGalat(false);
      try {
        const r = await antre(() => kirim(() => simpanLabelFrame(t.klip, nama, { kotak: isi })));
        diberitahuSibuk.current = false;
        notifications.hide('label-sibuk');
        terbaru.current.dispatch({ tipe: 'tersimpan', revisi: s.revisi });
        if (terbaru.current.frame === nama) terbaru.current.setStatusFrame(r.status);
        terbaru.current.onStatus(nama, r.status, r.kotak);
      } catch (e) {
        gagal(e, nama);
        return false;
      } finally {
        setMenyimpan(false);
      }
      // Beri kesempatan render supaya `terbaru` memuat edit yang masuk selama menunggu, lalu cek ulang.
      await tidur(30);
    }
    return false;
  }, [antre, kirim, gagal]);

  const simpanRef = useRef(simpanSekarang);
  simpanRef.current = simpanSekarang;

  // Simpan otomatis 2 detik setelah perubahan terakhir (berhenti bila menunggu pilihan label kosong atau masih ada usulan pra-label).
  // biome-ignore lint/correctness/useExhaustiveDependencies: dijadwalkan ulang tiap revisi berubah
  useEffect(() => {
    if (!state.kotor || kosongTertahan || state.usulan.length > 0) return;
    const id = setTimeout(() => void simpanRef.current(), JEDA_SIMPAN_MS);
    return () => clearTimeout(id);
  }, [state.revisi, state.kotor, kosongTertahan, state.usulan.length]);

  // Dilepas (pindah tab/rute): simpan sisa perubahan.
  useEffect(
    () => () => {
      void simpanRef.current();
    },
    [],
  );

  useEffect(() => {
    if (!state.kotor) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [state.kotor]);

  const lakukanKosong = useCallback(async () => {
    const t = terbaru.current;
    const nama = t.frame;
    if (!nama) return;
    setMenyimpan(true);
    try {
      const r = await antre(() => kirim(() => simpanLabelFrame(t.klip, nama, { kosong: true })));
      t.dispatch({ tipe: 'muat', kotak: [] });
      if (terbaru.current.frame === nama) t.setStatusFrame(r.status);
      t.onStatus(nama, r.status, 0);
      notifications.show({ color: 'teal', message: 'Frame ditandai tanpa kendaraan.' });
    } catch (e) {
      gagal(e, nama);
    } finally {
      setMenyimpan(false);
    }
  }, [antre, kirim, gagal]);

  const tandaiKosong = useCallback(() => {
    const t = terbaru.current;
    if (!t.frame) return;
    if (t.state.kotak.length === 0) return void lakukanKosong();
    modals.openConfirmModal({
      title: 'Tandai tanpa kendaraan',
      children: (
        <Text size="sm">
          {t.state.kotak.length} kotak pada frame ini akan dibuang dan frame ditandai tanpa
          kendaraan.
        </Text>
      ),
      labels: { confirm: 'Buang kotak dan tandai kosong', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void lakukanKosong(),
    });
  }, [lakukanKosong]);

  const hapusLabel = useCallback(() => {
    const t = terbaru.current;
    const nama = t.frame;
    if (!nama) return;
    modals.openConfirmModal({
      title: 'Hapus label frame',
      children: (
        <Text size="sm">
          Label frame ini akan dihapus permanen dan frame kembali berstatus belum dilabel.
        </Text>
      ),
      labels: { confirm: 'Hapus label', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        setMenyimpan(true);
        void antre(() => kirim(() => hapusLabelFrame(t.klip, nama)))
          .then(() => {
            t.dispatch({ tipe: 'muat', kotak: [] });
            if (terbaru.current.frame === nama) t.setStatusFrame('belum');
            t.onStatus(nama, 'belum', 0);
            notifications.show({ color: 'teal', message: 'Label dihapus.' });
          })
          .catch((e) => gagal(e, nama))
          .finally(() => setMenyimpan(false));
      },
    });
  }, [antre, kirim, gagal]);

  return {
    menyimpan,
    galat,
    kosongTertahan,
    simpanSekarang,
    tandaiKosong,
    hapusLabel,
  };
}
