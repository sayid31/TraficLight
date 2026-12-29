/** Pintasan papan ketik tab Label (diabaikan saat fokus di isian). Aksi terbaru dibaca lewat ref. */
import { type Dispatch, type MutableRefObject, useEffect, useRef } from 'react';
import {
  type AksiPintas,
  pintasanAktif,
  putuskanPintasan,
  spasiUntukGeser,
} from '~/lib/label/pintasan';
import type { AksiLabel, KeadaanLabel } from '~/lib/label/reducer';

export interface AksiPintasan {
  state: KeadaanLabel;
  dispatch: Dispatch<AksiLabel>;
  berikut: string | undefined;
  sebelum: string | undefined;
  pindah(nama: string | undefined): Promise<void>;
  simpanSekarang(): Promise<boolean>;
  tandaiKosong(): void;
  pilihKelas(k: number): void;
  zoom(faktor: number): void;
  fit(): void;
  alihPenanda(): void;
  pralabel(): void;
}

const sedangMengetik = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
};

export function usePintasanLabel(aksi: AksiPintasan, spasiRef: MutableRefObject<boolean>) {
  const ref = useRef(aksi);
  ref.current = aksi;
  // biome-ignore lint/correctness/useExhaustiveDependencies: pendengar dipasang sekali; data terbaru lewat `ref`
  useEffect(() => {
    const turun = (e: KeyboardEvent) => {
      if (sedangMengetik(e.target)) return;
      const el = e.target as HTMLElement | null;
      const dialogTerbuka =
        !!el?.closest?.('[role=dialog]') || !!document.querySelector('[role=dialog]');
      if (!pintasanAktif(dialogTerbuka)) return;
      const r = ref.current;
      const { state, dispatch } = r;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const aksi: AksiPintas | null = putuskanPintasan({
        key: e.key,
        tag: el?.tagName ?? '',
        dialogTerbuka,
        jumlahUsulan: state.usulan.length,
        usulanTerpilih: state.usulanTerpilih,
        kotakTerpilih: state.terpilih,
      });
      if (e.code === 'Space') {
        spasiRef.current = true;
        if (spasiUntukGeser(el?.tagName ?? '')) e.preventDefault();
        return;
      }
      if (ctrl && k === 's') {
        e.preventDefault();
        void r.simpanSekarang();
      } else if (ctrl && k === 'z') {
        e.preventDefault();
        dispatch({ tipe: e.shiftKey ? 'redo' : 'undo' });
      } else if (ctrl && k === 'y') {
        e.preventDefault();
        dispatch({ tipe: 'redo' });
      } else if (ctrl || e.altKey) return;
      else if (aksi) {
        e.preventDefault();
        if (aksi.tipe === 'hapusKotak') dispatch({ tipe: 'hapus', id: aksi.id });
        else if (aksi.tipe === 'lepasPilihan') dispatch({ tipe: 'pilih', id: null });
        else dispatch({ tipe: aksi.tipe });
      } else if (/^[1-7]$/.test(e.key)) r.pilihKelas(Number(e.key) - 1);
      else if (e.key === 'ArrowRight' || k === 'd') void r.pindah(r.berikut);
      else if (e.key === 'ArrowLeft' || k === 'a') void r.pindah(r.sebelum);
      else if (k === 'e') r.tandaiKosong();
      else if (k === 'p') r.pralabel();
      else if (k === 'h') r.alihPenanda();
      else if (e.key === '+' || e.key === '=') r.zoom(1.25);
      else if (e.key === '-') r.zoom(0.8);
      else if (e.key === '0') r.fit();
    };
    const naik = (e: KeyboardEvent) => {
      if (e.code === 'Space') spasiRef.current = false;
    };
    window.addEventListener('keydown', turun);
    window.addEventListener('keyup', naik);
    return () => {
      window.removeEventListener('keydown', turun);
      window.removeEventListener('keyup', naik);
    };
  }, []);
}
