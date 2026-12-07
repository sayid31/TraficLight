/**
 * Pemutar klip GT: `<video>` ke endpoint terlindung + lapisan penanda Konva (pointer-events:none) di atas.
 * Waktu video diteruskan dari `requestVideoFrameCallback` (mediaTime); tanpa itu jatuh ke `timeupdate`.
 */
import { Alert, Box, Skeleton } from '@mantine/core';
import type { KonfigKamera } from '@server/lalin/konfig';
import { lazy, type RefObject, Suspense, useEffect, useRef, useState } from 'react';
import { urlVideoGt } from '~/lib/hitung/api';
import type { SumberWaktu } from '~/lib/hitung/tipe';
import { useHydrated } from '~/lib/time-format';

const LapisanPenanda = lazy(() => import('./LapisanPenanda'));

interface Props {
  klip: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  lebar: number;
  tinggi: number;
  konfig: KonfigKamera | null;
  /** Dipanggil tiap frame baru (rvfc) atau tiap `timeupdate`/`seeked`. */
  onWaktu(t: number): void;
  onSumber(s: SumberWaktu): void;
  onMain(main: boolean): void;
  onSiap(durasi: number): void;
  codec?: string | null;
}

export function PemutarHitung(p: Props) {
  const terhidrasi = useHydrated();
  const wadahRef = useRef<HTMLDivElement>(null);
  const [ukuran, setUkuran] = useState({ l: 0, t: 0 });
  const [galat, setGalat] = useState(false);
  const cb = useRef(p);
  cb.current = p;

  useEffect(() => {
    const el = wadahRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setUkuran({ l: el.clientWidth, t: el.clientHeight }));
    ro.observe(el);
    setUkuran({ l: el.clientWidth, t: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const v = p.videoRef.current;
    if (!v) return;
    const punyaRvfc = typeof v.requestVideoFrameCallback === 'function';
    cb.current.onSumber(punyaRvfc ? 'rvfc' : 'currentTime');
    let id = 0;
    let hidup = true;
    const loop = (_now: number, meta: VideoFrameCallbackMetadata) => {
      if (!hidup) return;
      cb.current.onWaktu(meta.mediaTime);
      id = v.requestVideoFrameCallback(loop);
    };
    if (punyaRvfc) id = v.requestVideoFrameCallback(loop);
    const perbarui = () => cb.current.onWaktu(v.currentTime);
    const main = () => cb.current.onMain(true);
    const jeda = () => {
      cb.current.onMain(false);
      perbarui();
    };
    const meta = () => cb.current.onSiap(v.duration);
    v.addEventListener('seeked', perbarui);
    v.addEventListener('pause', jeda);
    v.addEventListener('play', main);
    v.addEventListener('ended', jeda);
    v.addEventListener('loadedmetadata', meta);
    if (!punyaRvfc) v.addEventListener('timeupdate', perbarui);
    if (v.readyState >= 1) meta();
    return () => {
      hidup = false;
      if (punyaRvfc && id) v.cancelVideoFrameCallback(id);
      v.removeEventListener('seeked', perbarui);
      v.removeEventListener('pause', jeda);
      v.removeEventListener('play', main);
      v.removeEventListener('ended', jeda);
      v.removeEventListener('loadedmetadata', meta);
      v.removeEventListener('timeupdate', perbarui);
    };
  }, [p.videoRef]);

  return (
    <>
      {galat && (
        <Alert color="red" title="Video tidak bisa diputar" mb="xs">
          Browser tidak bisa memutar klip ini
          {p.codec ? ` (codec ${p.codec})` : ''}. Klip tanpa area privasi mengikuti codec sumber
          (bisa HEVC). Coba browser lain atau rekam ulang klip.
        </Alert>
      )}
      <Box
        ref={wadahRef}
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: `${p.lebar} / ${p.tinggi}`,
          background: 'var(--mantine-color-dark-9)',
          overflow: 'hidden',
        }}
      >
        <video
          ref={p.videoRef}
          src={urlVideoGt(p.klip)}
          preload="auto"
          playsInline
          muted
          onError={() => setGalat(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
          }}
        >
          <track kind="captions" />
        </video>
        {terhidrasi && p.konfig && ukuran.l > 0 && ukuran.t > 0 && (
          <Suspense fallback={<Skeleton h="100%" opacity={0.2} />}>
            <LapisanPenanda konfig={p.konfig} lebar={ukuran.l} tinggi={ukuran.t} />
          </Suspense>
        )}
      </Box>
    </>
  );
}
