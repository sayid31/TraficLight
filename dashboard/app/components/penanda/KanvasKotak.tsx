import { useEffect, useRef } from 'react';
import type { UkuranLayar } from '~/lib/penanda/kanvas';

/** Kotak deteksi (norm 0..1). Belum dipakai di E1: lapis ini disiapkan untuk tampilan deteksi nanti. */
export type Kotak = { x1: number; y1: number; x2: number; y2: number; label?: string };

/**
 * Lapis 2 kanvas: kanvas HTML biasa (bukan Konva) di antara gambar dan lapis penanda. Di E1 `kotak` kosong,
 * jadi hanya mengosongkan kanvas.
 */
const KOSONG: Kotak[] = [];

export function KanvasKotak({ layar, kotak = KOSONG }: { layar: UkuranLayar; kotak?: Kotak[] }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const rasio = window.devicePixelRatio || 1;
    c.width = Math.round(layar.lebar * rasio);
    c.height = Math.round(layar.tinggi * rasio);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(rasio, 0, 0, rasio, 0, 0);
    g.clearRect(0, 0, layar.lebar, layar.tinggi);
    g.lineWidth = 2;
    g.strokeStyle = '#fab005';
    g.fillStyle = '#fab005';
    g.font = '12px sans-serif';
    for (const k of kotak) {
      const x = k.x1 * layar.lebar;
      const y = k.y1 * layar.tinggi;
      g.strokeRect(x, y, (k.x2 - k.x1) * layar.lebar, (k.y2 - k.y1) * layar.tinggi);
      if (k.label) g.fillText(k.label, x + 2, Math.max(12, y - 3));
    }
  }, [layar.lebar, layar.tinggi, kotak]);
  return (
    <div aria-hidden="true" style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
