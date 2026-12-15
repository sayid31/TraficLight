import { Box, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { urlWsLive } from '~/lib/live/format';
import { KlienLive, STATUS_AWAL, type StatusKlien } from '~/lib/live/klien-live';
import {
  bisaMse,
  type CatatanDeteksi,
  catatDeteksi,
  deteksiUntukTampil,
  PemutarMse,
} from '~/lib/live/mse';
import {
  type AlasanFallback,
  BATAS_TUNGGU_INIT_MS,
  kotakKeLayar,
  LacakMacet,
  skalaContain,
  WARNA_KOTAK_TILE,
} from '~/lib/live/video-simpang';

/**
 * Tile video langsung (MSE) untuk SATU kamera simpang (tahap 2 plan video MSE): `<video muted playsInline>` yang
 * diputar `PemutarMse`, dengan kanvas overlay terpisah untuk kotak deteksi (digambar lewat requestAnimationFrame dari
 * deteksi seq+pts mengikuti `currentTime`). Satu WebSocket tile dengan `mse: true`. Hanya aktif saat tab dan tile
 * terlihat: tersembunyi = video dijeda dan soket ditutup; terlihat lagi = sambung baru dan mulai dari tepi live.
 * Fallback ke tile JPEG (`onFallback`) bila browser tak mendukung, server menjawab jpeg, pemutar galat, atau video
 * macet lebih dari 8 detik. Gambar/video hanya di memori; alamat CCTV tidak pernah sampai ke sini.
 */
export function TileVideoMse({
  simpangId,
  kameraId,
  label,
  kotak,
  onStatus,
  onFallback,
}: {
  simpangId: string;
  kameraId: string;
  label: string;
  kotak: boolean;
  onStatus: (kameraId: string, st: StatusKlien) => void;
  onFallback: (kameraId: string, alasan: AlasanFallback) => void;
}) {
  const kotakRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const kanvasRef = useRef<HTMLCanvasElement | null>(null);
  const kotakAktif = useRef(kotak);
  kotakAktif.current = kotak;
  const [tabTerlihat, setTabTerlihat] = useState(true);
  const [tileTerlihat, setTileTerlihat] = useState(true);
  const [siap, setSiap] = useState(false);
  const [rasio, setRasio] = useState(16 / 9);

  useEffect(() => {
    const f = () => setTabTerlihat(!document.hidden);
    f();
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    const el = kotakRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((e) => setTileTerlihat(e.some((x) => x.isIntersecting)), {
      threshold: 0.05,
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const aktif = tabTerlihat && tileTerlihat;

  useEffect(() => {
    const video = videoRef.current;
    const kanvas = kanvasRef.current;
    if (!video || !kanvas) return;
    if (!aktif) {
      setSiap(false);
      onStatus(kameraId, STATUS_AWAL); // dijeda: badge tidak boleh tetap "berjalan"
      return; // tersembunyi: tanpa soket dan tanpa pemutar (kembali terlihat = mulai dari tepi live)
    }
    if (!bisaMse()) {
      onFallback(kameraId, 'tak-didukung');
      return;
    }
    let selesai = false;
    let pemutar: PemutarMse | null = null;
    const riwayat: CatatanDeteksi[] = [];
    const macet = new LacakMacet();
    let menungguInitSejak: number | null = null;
    let ukuranSumber: { lebar: number; tinggi: number } | null = null;
    const gagal = (a: AlasanFallback) => {
      if (selesai) return;
      selesai = true; // hanya sekali; efek dibersihkan saat induk mengalihkan ke JPEG
      onFallback(kameraId, a);
    };
    const klien = new KlienLive({
      url: urlWsLive(window.location),
      onStatus: (st) => onStatus(kameraId, st),
      onFrame: () => {}, // gambar JPEG tidak dipakai di tile video
      onVideo: (v) => {
        pemutar?.tutup();
        pemutar = null;
        riwayat.length = 0;
        macet.setelEulang();
        setSiap(false);
        if (v.mode !== 'mse') return gagal('server-jpeg');
        ukuranSumber = { lebar: v.lebar, tinggi: v.tinggi };
        menungguInitSejak = Date.now();
        if (v.lebar > 0 && v.tinggi > 0) setRasio(v.lebar / v.tinggi);
        try {
          pemutar = new PemutarMse(video, v.mime, { onGalat: () => gagal('pemutar-galat') });
        } catch {
          gagal('pemutar-galat');
        }
      },
      onBiner: (d) => pemutar?.tambah(d),
      onDeteksi: (d) => {
        catatDeteksi(riwayat, d, video.currentTime);
      },
      maksPercobaan: 3,
    });
    const saatMain = () => {
      menungguInitSejak = null;
      setSiap(true);
    };
    video.addEventListener('playing', saatMain);
    klien.mulai(kameraId, 'cctv', true, false, simpangId);

    let rafId = 0;
    const gambar = () => {
      rafId = requestAnimationFrame(gambar);
      const g = kanvas.getContext('2d');
      if (!g) return;
      const ew = kanvas.clientWidth;
      const eh = kanvas.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      const pw = Math.round(ew * dpr);
      const ph = Math.round(eh * dpr);
      if (kanvas.width !== pw) kanvas.width = pw;
      if (kanvas.height !== ph) kanvas.height = ph;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, ew, eh);
      if (!kotakAktif.current || video.paused) return;
      const vw = video.videoWidth || ukuranSumber?.lebar || 0;
      const vh = video.videoHeight || ukuranSumber?.tinggi || 0;
      const s = skalaContain(ew, eh, vw, vh);
      if (!s) return;
      const d = deteksiUntukTampil(riwayat, video.currentTime, { lebar: vw, tinggi: vh });
      if (!d) return;
      g.lineWidth = 2;
      for (const b of d.kotak) {
        if (b.tersembunyi) continue;
        const r = kotakKeLayar(b, s);
        g.globalAlpha = b.status === 'keluar' ? Math.max(0.2, b.pudar ?? 1) : 1;
        g.strokeStyle = WARNA_KOTAK_TILE[b.status ?? 'luar'] ?? WARNA_KOTAK_TILE.luar ?? '#fab005';
        g.strokeRect(r.x, r.y, r.w, r.h);
      }
      g.globalAlpha = 1;
    };
    rafId = requestAnimationFrame(gambar);
    const penjaga = setInterval(() => {
      const st = klien.keadaan.keadaan;
      // Server belum kirim video / sumber sedang menyambung ulang / dijeda / klien galat: jangan hitung macet.
      if (!pemutar || video.paused || st !== 'berjalan') {
        macet.setelEulang();
      } else if (macet.perbarui(Date.now(), video.currentTime)) gagal('buffer-macet');
      // Init/fragmen tak kunjung membuat video bermain setelah pesan `video` mse.
      if (menungguInitSejak !== null && Date.now() - menungguInitSejak > BATAS_TUNGGU_INIT_MS)
        gagal('buffer-macet');
    }, 1000);

    return () => {
      selesai = true;
      cancelAnimationFrame(rafId);
      clearInterval(penjaga);
      video.removeEventListener('playing', saatMain);
      pemutar?.tutup();
      pemutar = null;
      klien.putus();
    };
  }, [aktif, kameraId, simpangId, onStatus, onFallback]);

  return (
    <Box
      ref={kotakRef}
      pos="relative"
      style={{
        aspectRatio: String(rasio),
        background: '#000',
        borderRadius: 4,
        overflow: 'hidden',
      }}
    >
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label={`Video langsung kamera ${label}`}
        style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
      />
      <canvas
        ref={kanvasRef}
        aria-label={`Kotak deteksi kamera ${label}`}
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
        }}
      />
      {!siap && (
        <Box
          pos="absolute"
          style={{ inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <Text size="sm" c="gray.4" ta="center" px="sm">
            {aktif ? 'Menunggu video…' : 'Video dijeda (tab/tile tidak terlihat)'}
          </Text>
        </Box>
      )}
    </Box>
  );
}
