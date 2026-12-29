import { Box, Group, Text } from '@mantine/core';
import type { HitunganLive, PenandaLive } from '@server/deteksi/kontrak-live';
import { useEffect, useRef, useState } from 'react';
import {
  ALFA_CAT,
  bangunLapisanCat,
  kunciLapisan,
  type PoligonCat,
  rencanaCat,
} from '~/lib/live/cat-jalan';
import { urlWsLive } from '~/lib/live/format';
import { KlienLive, STATUS_AWAL, type StatusKlien } from '~/lib/live/klien-live';
import { adaptorPenanda, LABEL_FONT_PX, susunLabel } from '~/lib/live/label-kotak';
import {
  bisaMse,
  type CatatanDeteksi,
  catatDeteksi,
  deteksiUntukTampil,
  PemutarMse,
} from '~/lib/live/mse';
import { gambarPenanda } from '~/lib/live/penanda-live';
import {
  adaSkalaLive,
  gambarPitaLive,
  type IsiPitaLive,
  isiPitaDariKaki,
  KETERANGAN_AMBANG_BEDA,
  kakiTanpaSkala,
  legendaTingkat,
  penandaEfektif,
  type RencanaPitaLive,
  rencanaPitaLive,
  TEKS_KALIBRASI_BASI,
  teksSkalaBelum,
} from '~/lib/live/pita-live';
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
  marker,
  cat = false,
  labelJenis,
  onStatus,
  onFallback,
  onHitungan,
}: {
  simpangId: string;
  kameraId: string;
  label: string;
  kotak: boolean;
  /** Gambar garis dan zona penanda di atas video (saklar halaman). */
  marker: boolean;
  /** Gaya cat jalan (marka diproyeksikan lewat kalibrasi); hanya bermakna bila `marker` menyala. */
  cat?: boolean;
  /** Chip jenis kendaraan di atas kotak (hanya bermakna bila `kotak` menyala). */
  labelJenis: boolean;
  onStatus: (kameraId: string, st: StatusKlien) => void;
  onFallback: (kameraId: string, alasan: AlasanFallback) => void;
  /** Hitungan tiap pesan `deteksi` (sumber lencana tingkat macet di induk; harus stabil/useCallback). */
  onHitungan?: (kameraId: string, hitungan: HitunganLive) => void;
}) {
  const kotakRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const kanvasRef = useRef<HTMLCanvasElement | null>(null);
  const kotakAktif = useRef(kotak);
  kotakAktif.current = kotak;
  const markerAktif = useRef(marker);
  markerAktif.current = marker;
  const catAktif = useRef(cat);
  catAktif.current = cat;
  const labelAktif = useRef(labelJenis);
  labelAktif.current = labelJenis;
  // null = belum ada pesan penanda; false = kamera ini belum punya penanda.
  const [adaPenanda, setAdaPenanda] = useState<boolean | null>(null);
  // null = belum ada penanda; false = penanda ada tetapi skala meter belum diisi (T2b).
  const [tanpaSkala, setTanpaSkala] = useState<string[] | null>(null);
  const [kalBasi, setKalBasi] = useState(false);
  const [legenda, setLegenda] = useState<ReturnType<typeof legendaTingkat> | null>(null);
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
      // jangan tinggalkan kotak/marker terakhir di atas "Video dijeda"
      kanvas.getContext('2d')?.clearRect(0, 0, kanvas.width, kanvas.height);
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
    let penanda: PenandaLive | null = null;
    let rencanaPita: { p: PenandaLive; vw: number; vh: number; r: RencanaPitaLive[] } | null = null;
    let isiPita: IsiPitaLive | undefined;
    // Lapisan cat statis: rencana per (penanda, ukuran video), bitmap per (+ ukuran kanvas, dpr, contain).
    let rencanaCatCache: { p: PenandaLive; vw: number; vh: number; r: PoligonCat[] | null } | null =
      null;
    let bitmapCat: { kunci: string; bitmap: CanvasImageSource | null } | null = null;
    const macet = new LacakMacet();
    let menungguInitSejak: number | null = null;
    let ukuranSumber: { lebar: number; tinggi: number } | null = null;
    // Penanda dari server, lalu versi efektifnya (kalibrasi basi karena aspek video beda dibuang; lihat `penandaEfektif`).
    let penandaAsli: PenandaLive | null = null;
    const terapkanPenanda = () => {
      const e = penandaEfektif(penandaAsli, ukuranSumber);
      penanda = e.penanda;
      setAdaPenanda(penandaAsli !== null);
      setKalBasi(e.basi);
      setTanpaSkala(e.penanda ? kakiTanpaSkala(e.penanda) : null);
      setLegenda(e.penanda && adaSkalaLive(e.penanda) ? legendaTingkat(e.penanda) : null);
    };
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
        isiPita = undefined;
        setSiap(false);
        if (v.mode !== 'mse') return gagal('server-jpeg');
        ukuranSumber = { lebar: v.lebar, tinggi: v.tinggi };
        terapkanPenanda();
        menungguInitSejak = Date.now();
        if (v.lebar > 0 && v.tinggi > 0) setRasio(v.lebar / v.tinggi);
        try {
          pemutar = new PemutarMse(video, v.mime, { onGalat: () => gagal('pemutar-galat') });
        } catch {
          gagal('pemutar-galat');
        }
      },
      onBiner: (d) => pemutar?.tambah(d),
      onPenanda: (p) => {
        penandaAsli = p;
        terapkanPenanda();
      },
      onDeteksi: (d) => {
        catatDeteksi(riwayat, d, video.currentTime);
        onHitungan?.(kameraId, d.hitungan);
        isiPita = d.hitungan.kaki ? isiPitaDariKaki(d.hitungan.kaki) : undefined;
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
      if (video.paused) return;
      const vw = video.videoWidth || ukuranSumber?.lebar || 0;
      const vh = video.videoHeight || ukuranSumber?.tinggi || 0;
      const s = skalaContain(ew, eh, vw, vh);
      if (!s) return;
      if (markerAktif.current && penanda) {
        const a = adaptorPenanda(s);
        g.save();
        g.translate(a.dx, a.dy);
        g.scale(a.skala, a.skala);
        let rc: PoligonCat[] | null = null;
        if (catAktif.current) {
          if (
            rencanaCatCache?.p !== penanda ||
            rencanaCatCache.vw !== vw ||
            rencanaCatCache.vh !== vh
          )
            rencanaCatCache = {
              p: penanda,
              vw,
              vh,
              r: rencanaCat(penanda, { lebar: vw, tinggi: vh }),
            };
          rc = rencanaCatCache.r;
        }
        if (rc) {
          const geo = { pw, ph, dpr, dx: a.dx, dy: a.dy, skala: a.skala };
          const kunci = kunciLapisan(penanda, geo, vw, vh);
          if (bitmapCat?.kunci !== kunci)
            bitmapCat = { kunci, bitmap: bangunLapisanCat(rc, geo) as CanvasImageSource | null };
          if (bitmapCat.bitmap) {
            // bitmap sudah dalam piksel perangkat: gambar tanpa translate/scale contain
            g.save();
            g.setTransform(1, 0, 0, 1, 0, 0);
            g.globalAlpha = ALFA_CAT;
            g.drawImage(bitmapCat.bitmap, 0, 0);
            g.restore();
          } else rc = null;
        }
        gambarPenanda(g, penanda, { lebar: vw, tinggi: vh }, a.skalaGaris, false, rc !== null);
        if (rencanaPita?.p !== penanda || rencanaPita.vw !== vw || rencanaPita.vh !== vh)
          rencanaPita = {
            p: penanda,
            vw,
            vh,
            r: rencanaPitaLive(penanda, { lebar: vw, tinggi: vh }),
          };
        gambarPitaLive(g, rencanaPita.r, { lebar: vw, tinggi: vh }, a.skalaGaris, isiPita);
        g.restore();
      }
      if (!kotakAktif.current) return;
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
      if (labelAktif.current) {
        const chip = susunLabel(
          d.kotak.map((b) => ({
            r: kotakKeLayar(b, s),
            kelas: b.kelas,
            warna: WARNA_KOTAK_TILE[b.status ?? 'luar'] ?? WARNA_KOTAK_TILE.luar ?? '#fab005',
            tersembunyi: b.tersembunyi,
            id: b.id,
            alpha: b.status === 'keluar' ? Math.max(0.2, b.pudar ?? 1) : 1,
          })),
          { w: ew, h: eh },
        );
        g.font = `600 ${LABEL_FONT_PX}px sans-serif`;
        g.textBaseline = 'middle';
        g.lineWidth = 1;
        for (const c of chip) {
          g.globalAlpha = c.alpha;
          g.fillStyle = 'rgba(0, 0, 0, 0.75)';
          g.fillRect(c.x, c.y, c.w, c.h);
          g.strokeStyle = c.warna;
          g.strokeRect(c.x + 0.5, c.y + 0.5, c.w - 1, c.h - 1);
          g.fillStyle = '#ffffff';
          g.fillText(c.teks, c.x + 3, c.y + c.h / 2 + 0.5);
        }
        g.globalAlpha = 1;
      }
    };
    rafId = requestAnimationFrame(gambar);
    const penjaga = setInterval(() => {
      const st = klien.keadaan.keadaan;
      // Server belum kirim video / sumber sedang menyambung ulang / dijeda / klien galat: jangan hitung macet.
      if (!pemutar || video.paused || st !== 'berjalan') {
        macet.setelEulang();
        isiPita = undefined;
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
  }, [aktif, kameraId, simpangId, onStatus, onFallback, onHitungan]);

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
      {marker && siap && adaPenanda === false && (
        <Text
          size="xs"
          c="gray.3"
          pos="absolute"
          style={{
            left: 6,
            bottom: 6,
            background: 'rgba(0, 0, 0, 0.6)',
            borderRadius: 4,
            padding: '1px 6px',
          }}
        >
          Belum ada penanda
        </Text>
      )}
      {marker && siap && adaPenanda === true && tanpaSkala && tanpaSkala.length > 0 && (
        <Text
          size="xs"
          c="gray.3"
          pos="absolute"
          style={{
            left: 6,
            top: 6,
            background: 'rgba(0, 0, 0, 0.6)',
            borderRadius: 4,
            padding: '1px 6px',
          }}
        >
          {kalBasi ? TEKS_KALIBRASI_BASI : teksSkalaBelum(tanpaSkala)}
        </Text>
      )}
      {marker && siap && legenda && (
        <Group
          gap={6}
          wrap="wrap"
          pos="absolute"
          aria-label="Legenda tingkat macet (eksperimental)"
          style={{
            left: 6,
            bottom: 6,
            right: 6,
            background: 'rgba(0, 0, 0, 0.6)',
            borderRadius: 4,
            padding: '1px 6px',
            width: 'fit-content',
            maxWidth: 'calc(100% - 12px)',
          }}
        >
          {legenda.butir.map((l) => (
            <Group key={l.kode} gap={3} wrap="nowrap">
              <span
                aria-hidden="true"
                style={{ width: 8, height: 8, background: l.warna, display: 'inline-block' }}
              />
              <Text size="10px" c="gray.2" style={{ whiteSpace: 'nowrap' }}>
                {l.label} {l.rentang}
              </Text>
            </Group>
          ))}
          {!legenda.seragam && (
            <Text size="10px" c="gray.4">
              {KETERANGAN_AMBANG_BEDA}
            </Text>
          )}
        </Group>
      )}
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
