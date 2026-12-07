/**
 * Simpan otomatis sesi hitung manual: debounce 5 dtk setelah perubahan, saat jeda (dipanggil induk lewat
 * `simpanSekarang`), saat tab disembunyikan dan saat dilepas. Satu permintaan sekaligus (berantai); revisi server
 * dilacak di ref. 409 REVISI_BASI menghentikan simpan otomatis (`basi`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { simpanSesi } from '~/lib/hitung/api';
import type { KeadaanHitung } from '~/lib/hitung/kejadian';
import { jedaCobaUlang } from '~/lib/hitung/pintasan';
import type { LogGt } from '~/lib/hitung/tipe';
import { GalatLatihApi } from '~/lib/latih/api';

export const JEDA_SIMPAN_HITUNG_MS = 5000;

export function bangunLog(awal: LogGt, s: KeadaanHitung, revisiServer: number): LogGt {
  return {
    ...awal,
    revisi: revisiServer,
    kejadian: s.kejadian,
    sampelAntre: s.sampelAntre,
    catatanKlip: s.catatanKlip,
    // null = hapus di server (reset); objek = ganti.
    awalZona: s.awalZona,
  };
}

export function useSimpanHitung(
  awal: LogGt,
  state: KeadaanHitung,
  onTersimpan: (revisi: number) => void,
) {
  const [menyimpan, setMenyimpan] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [basi, setBasi] = useState(false);
  const [gagalBeruntun, setGagalBeruntun] = useState(0);
  const revisiServer = useRef(awal.revisi);
  const terbaru = useRef({ awal, state, onTersimpan });
  terbaru.current = { awal, state, onTersimpan };
  const rantai = useRef<Promise<unknown>>(Promise.resolve());
  const basiRef = useRef(false);

  const simpanSekarang = useCallback((): Promise<boolean> => {
    const p = rantai.current.then(async () => {
      const { awal: a, state: s, onTersimpan: cb } = terbaru.current;
      if (basiRef.current) return false;
      if (!s.kotor) return true;
      setMenyimpan(true);
      try {
        const r = await simpanSesi(a.klip, bangunLog(a, s, revisiServer.current));
        revisiServer.current = r;
        setGalat(null);
        setGagalBeruntun(0);
        cb(s.revisi);
        return true;
      } catch (e) {
        if (e instanceof GalatLatihApi && e.code === 'REVISI_BASI') {
          basiRef.current = true;
          setBasi(true);
        }
        setGalat(e instanceof Error ? e.message : 'Gagal menyimpan.');
        setGagalBeruntun((n) => n + 1);
        return false;
      } finally {
        setMenyimpan(false);
      }
    });
    rantai.current = p.catch(() => undefined);
    return p;
  }, []);

  const revisi = state.revisi;
  const kotor = state.kotor;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `revisi` memicu ulang jeda debounce
  useEffect(() => {
    if (!kotor) return;
    const id = setTimeout(() => void simpanSekarang(), JEDA_SIMPAN_HITUNG_MS);
    return () => clearTimeout(id);
  }, [revisi, kotor, simpanSekarang]);

  // Coba ulang dengan backoff selama masih kotor (kecuali revisi basi).
  useEffect(() => {
    if (gagalBeruntun === 0 || basi || !kotor) return;
    const id = setTimeout(() => void simpanSekarang(), jedaCobaUlang(gagalBeruntun));
    return () => clearTimeout(id);
  }, [gagalBeruntun, basi, kotor, simpanSekarang]);

  useEffect(() => {
    const sembunyi = () => {
      if (document.visibilityState === 'hidden') void simpanSekarang();
    };
    document.addEventListener('visibilitychange', sembunyi);
    return () => {
      document.removeEventListener('visibilitychange', sembunyi);
      void simpanSekarang();
    };
  }, [simpanSekarang]);

  return { menyimpan, galat, basi, simpanSekarang };
}
