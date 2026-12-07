import { Box } from '@mantine/core';
import type { PenandaLive } from '@server/deteksi/kontrak-live';
import { type RefObject, useEffect, useRef } from 'react';
import { kotakTampil, labelKotak, skalaKotak, ukuranGaris } from '~/lib/live/format';
import type { FrameLive } from '~/lib/live/pakai-live';
import { gambarPenanda, kedipAktif, warnaKotak } from '~/lib/live/penanda-live';

/** Satu kanvas: gambar JPEG dari server + kotak deteksi (koordinat piksel gambar). Responsif lewat CSS. */
export function KanvasLive({
  frame,
  tampilKotak,
  semuaKotak = false,
  penanda = null,
  tampilPenanda = false,
  kedipMulai,
}: {
  frame: FrameLive | null;
  tampilKotak: boolean;
  /** Gambar juga kotak terkunci (`tersembunyi`), dengan garis putus-putus abu. */
  semuaKotak?: boolean;
  /** Geometri penanda dari sesi live dan saklar tampilnya (mode JPEG cadangan). */
  penanda?: PenandaLive | null;
  tampilPenanda?: boolean;
  kedipMulai?: RefObject<number | null>;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = ref.current;
    if (!c || !frame) return;
    let batal = false;
    const img = new Image();
    img.onload = () => {
      if (batal) return;
      c.width = frame.lebar;
      c.height = frame.tinggi;
      const g = c.getContext('2d');
      if (!g) return;
      g.drawImage(img, 0, 0, frame.lebar, frame.tinggi);
      const { garis, huruf } = ukuranGaris(frame.lebar, c.clientWidth || frame.lebar);
      if (tampilPenanda && penanda)
        gambarPenanda(
          g,
          penanda,
          { lebar: frame.lebar, tinggi: frame.tinggi },
          garis / 2,
          (frame.hitungan?.keluarBaru ?? 0) > 0 ||
            kedipAktif(performance.now(), kedipMulai?.current ?? null),
        );
      if (!tampilKotak) return;
      g.lineWidth = garis;
      g.font = `${huruf}px sans-serif`;
      for (const k of kotakTampil(frame.kotak, semuaKotak)) {
        const r = skalaKotak(k, frame, { lebar: frame.lebar, tinggi: frame.tinggi });
        if (!r) continue;
        const { warna, alpha } = warnaKotak(k);
        g.globalAlpha = alpha;
        g.strokeStyle = warna;
        g.setLineDash(k.tersembunyi ? [garis * 3, garis * 2] : []);
        g.strokeRect(r.x, r.y, r.w, r.h);
        g.setLineDash([]);
        const teks = labelKotak(k);
        const lebarTeks = g.measureText(teks).width + 6;
        const yLabel = Math.max(huruf + 4, r.y);
        g.fillStyle = 'rgba(0,0,0,0.65)';
        g.fillRect(r.x, yLabel - huruf - 4, lebarTeks, huruf + 4);
        g.fillStyle = warna;
        g.fillText(teks, r.x + 3, yLabel - 4);
        g.globalAlpha = 1;
      }
    };
    img.src = `data:image/jpeg;base64,${frame.jpegBase64}`;
    return () => {
      batal = true;
      img.onload = null;
    };
  }, [frame, tampilKotak, semuaKotak, penanda, tampilPenanda, kedipMulai]);

  return (
    <Box
      style={{
        position: 'relative',
        width: '100%',
        background: 'var(--mantine-color-dark-8)',
        borderRadius: 'var(--mantine-radius-md)',
        overflow: 'hidden',
        aspectRatio: frame ? `${frame.lebar} / ${frame.tinggi}` : '16 / 9',
      }}
    >
      <canvas
        ref={ref}
        role="img"
        aria-label="Tampilan live kamera dengan kotak deteksi"
        data-testid="kanvas-live"
        data-kotak={frame ? kotakTampil(frame.kotak, semuaKotak).length : 0}
        data-seq={frame ? frame.seq : -1}
        style={{ width: '100%', height: '100%', display: 'block', objectFit: 'contain' }}
      />
    </Box>
  );
}
