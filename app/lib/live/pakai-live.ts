import type { ModeVideo, PenandaLive, PesanServer, SumberLive } from '@server/deteksi/kontrak-live';
import { useCallback, useEffect, useRef, useState } from 'react';
import { urlWsLive } from './format';
import { KlienLive, STATUS_AWAL, type StatusKlien } from './klien-live';
import {
  bisaMse,
  type CatatanDeteksi,
  catatDeteksi,
  PemutarMse,
  type StatistikPemutar,
  selisihMs,
} from './mse';

export type FrameLive = Extract<PesanServer, { t: 'frame' }>;
export type DeteksiLive = Extract<PesanServer, { t: 'deteksi' }>;
export type VideoLive = Extract<PesanServer, { t: 'video' }>;

/** Detik tab tersembunyi sebelum sesi dihentikan. */
export const BATAS_TAB_TERSEMBUNYI_MS = 60_000;

export type InfoVideoKlien = { mode: ModeVideo; lebar: number; tinggi: number };

/**
 * Hook sesi live: koneksi WebSocket, status, dan tampilan. Dua mode:
 *  - `mse` (utama): video langsung di elemen `<video>` (MediaSource) + hasil deteksi terpisah (`deteksi`, riwayat)
 *    yang digambar di kanvas overlay menurut `video.currentTime`.
 *  - `jpeg` (cadangan): bingkai JPEG + kotak (`frame`), satu bingkai tertunda per `requestAnimationFrame`.
 * Sesi ditutup saat komponen dilepas dan saat tab tersembunyi lebih dari 60 detik (hanya melepas penonton ini;
 * penonton lain tetap menonton).
 */
export function usePakaiLive() {
  const [status, setStatus] = useState<StatusKlien>(STATUS_AWAL);
  const [frame, setFrame] = useState<FrameLive | null>(null);
  const [deteksi, setDeteksi] = useState<DeteksiLive | null>(null);
  const [infoVideo, setInfoVideo] = useState<InfoVideoKlien | null>(null);
  const [selisih, setSelisih] = useState<number | null>(null);
  const [penanda, setPenanda] = useState<PenandaLive | null>(null);
  /** Waktu (performance.now) lintasan keluar terakhir: garis berhenti berkedip ±0,5 dtk. */
  const kedipMulai = useRef<number | null>(null);
  const klien = useRef<KlienLive | null>(null);
  const tertunda = useRef<FrameLive | null>(null);
  const raf = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pemutar = useRef<PemutarMse | null>(null);
  const riwayat = useRef<CatatanDeteksi[]>([]);
  const terakhir = useRef<{ kameraId: string; sumber: SumberLive } | null>(null);
  const mseNonaktif = useRef(false);
  const mode = useRef<ModeVideo | null>(null);

  const lepasPemutar = useCallback(() => {
    pemutar.current?.tutup();
    pemutar.current = null;
    riwayat.current = [];
  }, []);

  const resetTampilan = useCallback(() => {
    lepasPemutar();
    tertunda.current = null;
    mode.current = null;
    setFrame(null);
    setDeteksi(null);
    setInfoVideo(null);
    setSelisih(null);
    setPenanda(null);
    kedipMulai.current = null;
  }, [lepasPemutar]);

  useEffect(() => {
    const gambarFrame = () => {
      raf.current = null;
      const f = tertunda.current;
      tertunda.current = null;
      if (f) setFrame(f);
    };
    // Cadangan: ulangi sesi dengan mode JPEG (browser/format tak mendukung MediaSource).
    const kembaliKeJpeg = () => {
      mseNonaktif.current = true;
      const t = terakhir.current;
      lepasPemutar();
      mode.current = null;
      setInfoVideo(null);
      setDeteksi(null);
      if (t) klien.current?.mulai(t.kameraId, t.sumber, false);
    };
    const k = new KlienLive({
      url: urlWsLive(window.location),
      tutupBilaSimpangBerhenti: true,
      onStatus: (s) => {
        setStatus(s);
        // Simpang yang ditonton berhenti: pemutar dan gambar terakhir dibuang (sesi sudah ditutup klien).
        if (s.simpangBerhenti) resetTampilan();
      },
      onPenanda: setPenanda,
      onFrame: (f) => {
        if ((f.hitungan?.keluarBaru ?? 0) > 0) kedipMulai.current = performance.now();
        if (mode.current !== 'jpeg') {
          mode.current = 'jpeg';
          setInfoVideo({ mode: 'jpeg', lebar: f.lebar, tinggi: f.tinggi });
        }
        tertunda.current = f; // frame lama yang belum tergambar dibuang
        if (raf.current === null) raf.current = requestAnimationFrame(gambarFrame);
      },
      onVideo: (v) => {
        lepasPemutar();
        if (v.mode === 'jpeg') {
          mode.current = 'jpeg';
          setInfoVideo({ mode: 'jpeg', lebar: v.lebar, tinggi: v.tinggi });
          return;
        }
        const el = videoRef.current;
        let didukung = false;
        try {
          didukung = bisaMse() && MediaSource.isTypeSupported(v.mime);
        } catch {
          didukung = false;
        }
        if (!el || !didukung) {
          kembaliKeJpeg();
          return;
        }
        mode.current = 'mse';
        pemutar.current = new PemutarMse(el, v.mime, { onGalat: kembaliKeJpeg });
        setInfoVideo({ mode: 'mse', lebar: v.lebar, tinggi: v.tinggi });
      },
      onBiner: (d) => pemutar.current?.tambah(d),
      onDeteksi: (d) => {
        if ((d.hitungan?.keluarBaru ?? 0) > 0) kedipMulai.current = performance.now();
        const waktu = videoRef.current?.currentTime ?? 0;
        const c = catatDeteksi(riwayat.current, d, waktu);
        setDeteksi(d);
        if (d.pts >= 0) setSelisih(selisihMs(waktu, c.pts));
      },
    });
    klien.current = k;

    let timerTersembunyi: ReturnType<typeof setTimeout> | null = null;
    const saatVisibilitas = () => {
      if (document.hidden) {
        if (timerTersembunyi) clearTimeout(timerTersembunyi);
        timerTersembunyi = setTimeout(() => {
          if (k.keadaan.keadaan !== 'diam') {
            k.henti();
            resetTampilan();
          }
        }, BATAS_TAB_TERSEMBUNYI_MS);
      } else if (timerTersembunyi) {
        clearTimeout(timerTersembunyi);
        timerTersembunyi = null;
      }
    };
    document.addEventListener('visibilitychange', saatVisibilitas);

    return () => {
      document.removeEventListener('visibilitychange', saatVisibilitas);
      if (timerTersembunyi) clearTimeout(timerTersembunyi);
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      raf.current = null;
      tertunda.current = null;
      pemutar.current?.tutup();
      pemutar.current = null;
      k.putus();
      klien.current = null;
    };
  }, [lepasPemutar, resetTampilan]);

  const mulai = useCallback(
    /** `ganti` = super-admin mengganti kamera untuk semua penonton (setelah konfirmasi di UI). */
    (kameraId: string, sumber: SumberLive, ganti = false) => {
      resetTampilan();
      terakhir.current = { kameraId, sumber };
      klien.current?.mulai(kameraId, sumber, !mseNonaktif.current && bisaMse(), ganti);
    },
    [resetTampilan],
  );

  const henti = useCallback(() => {
    klien.current?.henti();
    resetTampilan();
  }, [resetTampilan]);

  const statistik = useCallback(
    (): StatistikPemutar | null => pemutar.current?.statistik() ?? null,
    [],
  );

  return {
    status,
    frame,
    deteksi,
    infoVideo,
    selisihMs: selisih,
    videoRef,
    riwayat,
    penanda,
    kedipMulai,
    statistik,
    mulai,
    henti,
  };
}
