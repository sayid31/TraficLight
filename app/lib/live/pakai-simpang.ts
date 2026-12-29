import type { PesanServer } from '@server/deteksi/kontrak-live';
import { useEffect, useRef, useState } from 'react';
import { tileBasi } from '~/lib/simpang/layar';
import { urlWsLive } from './format';
import { KlienLive, STATUS_AWAL, type StatusKlien } from './klien-live';

export type FrameTile = Extract<PesanServer, { t: 'frame' }>;

export interface KeadaanTile {
  status: StatusKlien;
  frame: FrameTile | null;
  /** Date.now() gambar terakhir diterima (null = belum ada). */
  terakhirMs: number | null;
}

const KOSONG: KeadaanTile = { status: STATUS_AWAL, frame: null, terakhirMs: null };
/** Jeda penjaga: tile yang galat (sesi belum siap) atau tanpa gambar lama disambung ulang. */
const JEDA_PENJAGA_MS = 5_000;
const KODE_ULANG = new Set(['SIMPANG_TIDAK_AKTIF', 'KAMERA_BERHENTI', 'KLIEN_PUTUS', 'LIVE_GALAT']);

/**
 * Tile kamera live simpang (Layar pantau, S6): satu WebSocket per kamera ke `/api/app/live/ws` dengan
 * `simpangId` (penonton tile: JPEG kecil ±2 FPS, hanya bergabung ke sesi yang sudah berjalan). Gambar hanya di
 * memori (state React), tidak disimpan. Semua soket ditutup saat `aktif` false, saat tab tersembunyi, dan saat
 * komponen dilepas. Penjaga tiap 5 detik menyambung ulang tile yang galat sementara atau basi (mis. sewa sempat
 * habis lalu diperpanjang, atau tile dibuka sedetik sebelum sesi kamera siap).
 */
export function usePakaiSimpang(simpangId: string, kameraIds: string[], aktif: boolean) {
  const [tile, setTile] = useState<Record<string, KeadaanTile>>({});
  const [terlihat, setTerlihat] = useState(true);
  const kunci = kameraIds.join('|');
  const klien = useRef(new Map<string, KlienLive>());

  useEffect(() => {
    const f = () => setTerlihat(!document.hidden);
    f();
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);

  useEffect(() => {
    const ids = kunci ? kunci.split('|') : [];
    if (!aktif || !terlihat || ids.length === 0) {
      setTile({});
      return;
    }
    const peta = klien.current;
    // Salinan lokal keadaan (penjaga membaca ini, bukan state React).
    const lokal = new Map<string, KeadaanTile>();
    const perbarui = (id: string, p: Partial<KeadaanTile>) => {
      const baru = { ...(lokal.get(id) ?? KOSONG), ...p };
      lokal.set(id, baru);
      setTile((t) => ({ ...t, [id]: baru }));
    };
    const mulaiUlang = new Map<string, number>();
    const buka = (id: string) => {
      peta.get(id)?.putus();
      const k = new KlienLive({
        url: urlWsLive(window.location),
        onStatus: (status) => perbarui(id, { status }),
        onFrame: (frame) => perbarui(id, { frame, terakhirMs: Date.now() }),
        maksPercobaan: 3,
      });
      peta.set(id, k);
      mulaiUlang.set(id, Date.now());
      k.mulai(id, 'cctv', false, false, simpangId);
    };
    for (const id of ids) buka(id);
    const penjaga = setInterval(() => {
      const now = Date.now();
      for (const id of ids) {
        const s = lokal.get(id) ?? KOSONG;
        if (now - (mulaiUlang.get(id) ?? 0) < 15_000) continue;
        const galatSementara =
          s.status.keadaan === 'galat' && KODE_ULANG.has(s.status.galat?.kode ?? '');
        if (galatSementara || tileBasi(s.terakhirMs, now, 15_000)) buka(id);
      }
    }, JEDA_PENJAGA_MS);
    return () => {
      clearInterval(penjaga);
      for (const k of peta.values()) k.putus();
      peta.clear();
    };
  }, [simpangId, kunci, aktif, terlihat]);

  return { tile, terlihat };
}
