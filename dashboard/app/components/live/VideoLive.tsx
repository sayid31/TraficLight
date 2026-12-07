import { Box } from '@mantine/core';
import type { PenandaLive } from '@server/deteksi/kontrak-live';
import { type RefObject, useEffect, useRef } from 'react';
import { kotakTampil, labelKotak, skalaKotak, ukuranGaris } from '~/lib/live/format';
import { type CatatanDeteksi, deteksiUntukTampil } from '~/lib/live/mse';
import { gambarPenanda, kedipAktif, warnaKotak } from '~/lib/live/penanda-live';

/**
 * Video langsung (elemen `<video>` diisi MediaSource oleh hook) + kanvas overlay untuk kotak deteksi. Kanvas
 * menggambar tiap frame video yang tampil (`requestVideoFrameCallback`, cadangan `requestAnimationFrame`) memakai
 * waktu media frame itu; posisi kotak diperhalus per id antara dua deteksi (`deteksiUntukTampil`). Elemen `<video>` selalu ada di DOM supaya hook bisa memasangnya sebelum pesan pertama tiba.
 */
export function VideoLive({
  videoRef,
  riwayat,
  lebar,
  tinggi,
  tampil,
  tampilKotak,
  halus = true,
  semuaKotak = false,
  penanda = null,
  tampilPenanda = false,
  kedipMulai,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  riwayat: RefObject<CatatanDeteksi[]>;
  lebar: number;
  tinggi: number;
  /** Mode `mse` aktif: elemen ditampilkan. */
  tampil: boolean;
  tampilKotak: boolean;
  /** Kotak digeser (interpolasi/ekstrapolasi per id) mengikuti frame video; false = deteksi apa adanya. */
  halus?: boolean;
  /** Gambar juga kotak terkunci (`tersembunyi`), dengan garis putus-putus abu. */
  semuaKotak?: boolean;
  /** Geometri penanda dari sesi live (dikirim server ke semua penonton) dan saklar tampilnya. */
  penanda?: PenandaLive | null;
  tampilPenanda?: boolean;
  /** Waktu (performance.now) lintasan keluar terakhir untuk kedip garis berhenti. */
  kedipMulai?: RefObject<number | null>;
}) {
  const kanvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!tampil || lebar <= 0 || tinggi <= 0) return;
    let raf = 0;
    let rvfc = 0;
    let kunciTergambar = '';
    let maksKotak = 0;
    let mediaTime = -1; // waktu media frame yang benar-benar tampil (requestVideoFrameCallback)
    const v0 = videoRef.current;
    const punyaRvfc = !!v0 && typeof v0.requestVideoFrameCallback === 'function';
    const gambar = () => {
      const c = kanvas.current;
      const v = videoRef.current;
      if (!c || !v) return;
      if (c.width !== lebar || c.height !== tinggi) {
        c.width = lebar;
        c.height = tinggi;
        kunciTergambar = '';
      }
      // currentTime bisa meleset beberapa frame dari frame yang tampil; mediaTime dari rVFC tepat.
      const waktu =
        mediaTime >= 0 && Math.abs(mediaTime - v.currentTime) < 0.5 ? mediaTime : v.currentTime;
      const d = tampilKotak
        ? deteksiUntukTampil(riwayat.current ?? [], waktu, { halus, lebar, tinggi })
        : null;
      const seq = d ? d.seq : -1;
      const kedip = tampilPenanda && kedipAktif(performance.now(), kedipMulai?.current ?? null);
      const kunci = `${seq}|${waktu}|${d?.digeser ?? 0}|${semuaKotak}|${kedip}`;
      if (kunci === kunciTergambar) return;
      kunciTergambar = kunci;
      const g = c.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, lebar, tinggi);
      const { garis, huruf } = ukuranGaris(lebar, c.clientWidth || lebar);
      if (tampilPenanda && penanda) gambarPenanda(g, penanda, { lebar, tinggi }, garis / 2, kedip);
      let n = 0;
      if (d) {
        g.lineWidth = garis;
        g.font = `${huruf}px sans-serif`;
        for (const k of kotakTampil(d.kotak, semuaKotak)) {
          const r = skalaKotak(k, { lebar, tinggi }, { lebar, tinggi });
          if (!r) continue;
          n++;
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
      }
      maksKotak = Math.max(maksKotak, n);
      c.dataset.kotak = String(n);
      c.dataset.maksKotak = String(maksKotak);
      c.dataset.seq = String(seq);
      c.dataset.waktu = waktu.toFixed(4);
      c.dataset.pts = d ? d.pts.toFixed(4) : '';
      c.dataset.digeser = String(d?.digeser ?? 0);
    };
    if (punyaRvfc) {
      // gambar tepat saat frame video baru tampil
      const saatFrame = (_now: number, meta: VideoFrameCallbackMetadata) => {
        mediaTime = meta.mediaTime;
        gambar();
        rvfc = videoRef.current?.requestVideoFrameCallback(saatFrame) ?? 0;
      };
      rvfc = v0?.requestVideoFrameCallback(saatFrame) ?? 0;
      gambar();
      return () => {
        if (rvfc) videoRef.current?.cancelVideoFrameCallback(rvfc);
        // elemen bisa sudah dilepas; pembatalan yang gagal tidak berbahaya
      };
    }
    const putaran = () => {
      raf = requestAnimationFrame(putaran);
      gambar();
    };
    raf = requestAnimationFrame(putaran);
    return () => cancelAnimationFrame(raf);
  }, [
    tampil,
    lebar,
    tinggi,
    tampilKotak,
    halus,
    semuaKotak,
    videoRef,
    riwayat,
    penanda,
    tampilPenanda,
    kedipMulai,
  ]);

  return (
    <Box
      style={{
        position: 'relative',
        width: '100%',
        background: 'var(--mantine-color-dark-8)',
        borderRadius: 'var(--mantine-radius-md)',
        overflow: 'hidden',
        aspectRatio: lebar > 0 && tinggi > 0 ? `${lebar} / ${tinggi}` : '16 / 9',
        display: tampil ? 'block' : 'none',
      }}
    >
      <video
        ref={videoRef}
        muted
        autoPlay
        playsInline
        data-testid="video-live"
        aria-label="Video langsung kamera"
        style={{ width: '100%', height: '100%', display: 'block', objectFit: 'fill' }}
      >
        <track kind="captions" />
      </video>
      <canvas
        ref={kanvas}
        role="img"
        aria-label="Kotak deteksi di atas video langsung"
        data-testid="overlay-live"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />
    </Box>
  );
}
