/** Pintasan papan ketik tab Hitung manual (diabaikan saat mengetik atau dialog terbuka). */
import { useEffect, useRef } from 'react';
import { type AksiHitungKey, putuskanTombol, sedangMengetikEl } from '~/lib/hitung/pintasan';

/** `aktif` false = semua pintasan mati (mis. tab bukan "Hitung"; panel tetap terpasang karena keepMounted). */
export function usePintasanHitung(onAksi: (a: AksiHitungKey) => void, aktif = true) {
  const aktifRef = useRef(aktif);
  aktifRef.current = aktif;
  const ref = useRef(onAksi);
  ref.current = onAksi;
  useEffect(() => {
    const turun = (e: KeyboardEvent) => {
      if (!aktifRef.current) return;
      const el = e.target as HTMLElement | null;
      const aksi = putuskanTombol({
        key: e.key,
        code: e.code,
        ctrl: e.ctrlKey || e.metaKey,
        shift: e.shiftKey,
        alt: e.altKey,
        tag: el?.tagName ?? '',
        tipeInput: el?.tagName === 'INPUT' ? (el as HTMLInputElement).type : undefined,
        role: el?.getAttribute?.('role') ?? undefined,
        mengetik: sedangMengetikEl({
          tag: el?.tagName ?? '',
          tipeInput: el?.tagName === 'INPUT' ? (el as HTMLInputElement).type : undefined,
          editable: !!el?.isContentEditable,
        }),
        dialogTerbuka:
          !!el?.closest?.('[role=dialog]') || !!document.querySelector('[role=dialog]'),
      });
      if (!aksi) return;
      e.preventDefault();
      if (e.repeat && aksi.tipe === 'catat') return; // tahan tombol tidak mencatat berulang
      ref.current(aksi);
    };
    window.addEventListener('keydown', turun);
    return () => window.removeEventListener('keydown', turun);
  }, []);
}
