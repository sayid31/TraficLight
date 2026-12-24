import { Badge, Box, Group, Paper, Stack, Text, Tooltip } from '@mantine/core';
import type { HitunganLive } from '@server/deteksi/kontrak-live';
import { useEffect, useRef } from 'react';
import { teksFps, teksStatus } from '~/lib/live/format';
import type { StatusKlien } from '~/lib/live/klien-live';
import type { KeadaanTile } from '~/lib/live/pakai-simpang';
import {
  type AlasanFallback,
  teksAlasanFallback,
  WARNA_KOTAK_TILE,
} from '~/lib/live/video-simpang';
import type { RingkasanKakiPantau } from '~/lib/simpang/api';
import { type KakiTile, labelTile, teksGalatLive, tileBasi } from '~/lib/simpang/layar';
import { TileVideoMse } from './TileVideoMse';

const WARNA_KOTAK = WARNA_KOTAK_TILE;

/** Video langsung (MSE) untuk tile ini: induk mengirim callback stabil (useCallback). */
export interface OpsiVideoMse {
  simpangId: string;
  onStatus: (kameraId: string, st: StatusKlien) => void;
  onFallback: (kameraId: string, alasan: AlasanFallback) => void;
  onHitungan?: (kameraId: string, hitungan: HitunganLive) => void;
}

/** Kanvas tile: gambar JPEG kecil + (opsional) kotak deteksi. Gambar hanya di memori, tidak disimpan. */
function KanvasTile({ t, kotak, label }: { t: KeadaanTile; kotak: boolean; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const f = t.frame;
  useEffect(() => {
    const c = ref.current;
    if (!c || !f) return;
    let batal = false;
    const img = new Image();
    img.onload = () => {
      if (batal) return;
      if (c.width !== f.lebar) c.width = f.lebar;
      if (c.height !== f.tinggi) c.height = f.tinggi;
      const g = c.getContext('2d');
      if (!g) return;
      g.drawImage(img, 0, 0, f.lebar, f.tinggi);
      if (!kotak) return;
      g.lineWidth = 2;
      for (const b of f.kotak) {
        if (b.tersembunyi) continue;
        g.globalAlpha = b.status === 'keluar' ? Math.max(0.2, b.pudar ?? 1) : 1;
        g.strokeStyle = WARNA_KOTAK[b.status ?? 'luar'] ?? WARNA_KOTAK.luar ?? '#fab005';
        g.strokeRect(b.x1, b.y1, b.x2 - b.x1, b.y2 - b.y1);
      }
      g.globalAlpha = 1;
    };
    img.src = `data:image/jpeg;base64,${f.jpegBase64}`;
    return () => {
      batal = true;
      img.onload = null;
    };
  }, [f, kotak]);
  if (!f) return null;
  return (
    <canvas
      ref={ref}
      aria-label={`Tampilan kamera ${label}`}
      style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 4 }}
    />
  );
}

const LATAR_OVERLAY = {
  background: 'rgba(0, 0, 0, 0.6)',
  borderRadius: 6,
  padding: 3,
} as const;

/**
 * Satu tile kaki simpang: label arah + nama satu baris, gambar kecil; lencana basi/gagal di kiri atas
 * dan FPS di kanan atas (overlay berlatar semi-transparan). Tile tanpa gambar berupa kotak pendek berisi
 * keterangan satu baris (bukan kosong). Hanya kaki yang ada yang digambar (S7).
 */
export function TileKamera({
  kaki,
  t,
  ringkas,
  kotak,
  marker = false,
  cat = false,
  labelJenis = false,
  liveAktif,
  teksNonaktif,
  mse,
  alasanJpeg,
}: {
  kaki: KakiTile;
  t: KeadaanTile | undefined;
  ringkas: RingkasanKakiPantau | undefined;
  kotak: boolean;
  /** Marker zona dan garis serta label jenis: hanya jalur video langsung (MSE); tile JPEG cadangan belum. */
  marker?: boolean;
  /** Gaya cat jalan untuk marka (saklar halaman "Gaya cat jalan"). */
  cat?: boolean;
  labelJenis?: boolean;
  liveAktif: boolean;
  /** Status pemantauan otomatis saat live tidak berjalan (mis. "Tidak berjalan: kapasitas penuh"); menggantikan "Live belum dimulai" dan lencana Basi. */
  teksNonaktif?: string | null;
  /** Ada = tile ini memakai video langsung (MSE) dan menggantikan kanvas JPEG. */
  mse?: OpsiVideoMse;
  /** Tile ini seharusnya MSE tetapi jatuh ke JPEG: lencana kecil "JPEG" dengan alasannya. */
  alasanJpeg?: AlasanFallback | null;
}) {
  const label = labelTile(kaki);
  const st = t?.status;
  const fps = st && st.fps > 0 ? st.fps : (ringkas?.live.fps ?? 0);
  const galatKode = ringkas?.live.galatKode ?? (st?.keadaan === 'galat' ? st.galat?.kode : null);
  const basi = (ringkas?.basi ?? false) && !(teksNonaktif && !liveAktif);
  const keadaan = st ? teksStatus(st.keadaan, st.percobaanSambung) : null;
  const ada = Boolean(t?.frame);
  const gambarBasi = ada && tileBasi(t?.terakhirMs ?? null, Date.now());
  let pengganti = teksNonaktif ?? 'Live belum dimulai';
  if (liveAktif) pengganti = galatKode ? teksGalatLive(galatKode) : 'Menunggu gambar…';
  const pendek = !liveAktif;
  return (
    <Paper withBorder radius="md" p="xs">
      <Stack gap={6}>
        <Text fw={600} size="sm" truncate title={label}>
          {label}
        </Text>
        <Box pos="relative">
          {mse && liveAktif ? (
            <TileVideoMse
              simpangId={mse.simpangId}
              kameraId={kaki.kameraId}
              label={label}
              kotak={kotak}
              marker={marker}
              cat={cat}
              labelJenis={labelJenis && kotak}
              onStatus={mse.onStatus}
              onFallback={mse.onFallback}
              onHitungan={mse.onHitungan}
            />
          ) : ada ? (
            <KanvasTile t={t as KeadaanTile} kotak={kotak} label={label} />
          ) : (
            <Box
              style={{
                aspectRatio: pendek ? '21 / 9' : '16 / 9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--mantine-color-default-hover)',
                borderRadius: 4,
              }}
            >
              <Text size="sm" c="dimmed" ta="center" px="sm" mt={pendek ? 0 : 'md'}>
                {pengganti}
              </Text>
            </Box>
          )}
          <Group
            gap={4}
            wrap="wrap"
            pos="absolute"
            top={6}
            left={6}
            maw="70%"
            style={LATAR_OVERLAY}
          >
            {liveAktif && keadaan && st?.keadaan !== 'berjalan' && (
              <Badge size="sm" variant="filled" color={keadaan.warna}>
                {keadaan.label}
              </Badge>
            )}
            {galatKode && (
              <Tooltip label={teksGalatLive(galatKode)} multiline w={240}>
                <Badge size="sm" color="red" variant="filled">
                  Gagal
                </Badge>
              </Tooltip>
            )}
            {basi && (
              <Tooltip
                label={
                  ringkas?.arus.alasan ??
                  'Data kaki ini tidak terbaru (live mati atau sampel lama).'
                }
                multiline
                w={240}
              >
                <Badge size="sm" color="orange" variant="filled">
                  Basi
                </Badge>
              </Tooltip>
            )}
            {alasanJpeg && (
              <Tooltip label={teksAlasanFallback(alasanJpeg)} multiline w={240}>
                <Badge size="sm" color="gray" variant="filled">
                  JPEG
                </Badge>
              </Tooltip>
            )}
            {gambarBasi && (
              <Badge size="sm" color="orange" variant="filled">
                Gambar tertahan
              </Badge>
            )}
          </Group>
          <Box pos="absolute" top={6} right={6} style={LATAR_OVERLAY}>
            <Badge size="sm" variant="filled" color={fps > 0 && fps < 3 ? 'orange' : 'dark'}>
              {teksFps(fps)}
            </Badge>
          </Box>
        </Box>
      </Stack>
    </Paper>
  );
}
