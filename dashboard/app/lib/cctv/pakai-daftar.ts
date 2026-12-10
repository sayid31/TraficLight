import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ambilDaftarCctv, type DaftarCctv, type KameraCctv, periksaUlangCctv } from './api';

const JEDA_CEPAT_MS = 3_000;
const JEDA_SANTAI_MS = 30_000;
const MAKS_POLL_CEPAT = 15;

/**
 * Daftar kamera CCTV dari server dengan polling: cepat selagi ada kamera yang belum/sedang diperiksa,
 * santai selain itu. Pemeriksaan upstream tetap dilakukan server (cache + backoff), bukan tiap klien.
 */
export function useDaftarCctv() {
  const [daftar, setDaftar] = useState<DaftarCctv | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [periksaId, setPeriksaId] = useState<string | null>(null);
  const pollCepat = useRef(0);

  const muat = useCallback(async () => {
    try {
      const d = await ambilDaftarCctv();
      setDaftar(d);
      setGalat(null);
      return d;
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Daftar kamera gagal dimuat.');
      return null;
    }
  }, []);

  useEffect(() => {
    let batal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const putaran = async () => {
      if (batal) return;
      const d = typeof document !== 'undefined' && document.hidden ? null : await muat();
      if (batal) return;
      const menunggu = d?.kamera.some((k) => k.memeriksa || k.status === 'belum') ?? false;
      pollCepat.current = menunggu ? pollCepat.current + 1 : 0;
      const cepat = menunggu && pollCepat.current <= MAKS_POLL_CEPAT;
      timer = setTimeout(putaran, cepat ? JEDA_CEPAT_MS : JEDA_SANTAI_MS);
    };
    void putaran();
    return () => {
      batal = true;
      if (timer) clearTimeout(timer);
    };
  }, [muat]);

  /** Periksa ulang satu kamera (hanya super-admin; peran lain mendapat 403 dari server). */
  const periksaUlang = async (k: KameraCctv) => {
    setPeriksaId(k.id);
    try {
      const baru = await periksaUlangCctv(k.id);
      setDaftar((d) =>
        d ? { ...d, kamera: d.kamera.map((x) => (x.id === baru.id ? baru : x)) } : d,
      );
      notifications.show({
        color: baru.status === 'hidup' ? 'green' : 'red',
        title: baru.status === 'hidup' ? 'Kamera hidup' : 'Kamera mati',
        message: `${k.lokasi} - ${k.nama}`,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Gagal memeriksa',
        message: e instanceof Error ? e.message : 'Coba lagi.',
      });
    } finally {
      setPeriksaId(null);
    }
  };

  // Muat ulang saat tab kembali terlihat / jendela mendapat fokus.
  useEffect(() => {
    const saatKembali = () => {
      if (!document.hidden) void muat();
    };
    document.addEventListener('visibilitychange', saatKembali);
    window.addEventListener('focus', saatKembali);
    return () => {
      document.removeEventListener('visibilitychange', saatKembali);
      window.removeEventListener('focus', saatKembali);
    };
  }, [muat]);

  return { daftar, galat, periksaId, periksaUlang, segarkan: muat };
}
