import { Badge, Box, Group, Paper, Stack, Text, Tooltip } from '@mantine/core';
import { useEffect, useRef } from 'react';
import { teksFps, teksStatus } from '~/lib/live/format';
import type { KeadaanTile } from '~/lib/live/pakai-simpang';
import type { RingkasanKakiPantau } from '~/lib/simpang/api';
import { type KakiTile, labelTile, teksGalatLive, tileBasi } from '~/lib/simpang/layar';

const WARNA_KOTAK: Record<string, string> = {
  luar: '#fab005',
  antrean: '#228be6',
  keluar: '#40c057',
};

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

/**
 * Satu tile kaki simpang: label arah + nama, FPS, status kaki (basi/gagal), gambar kecil. Slot tanpa kamera atau
 * tile tanpa gambar menampilkan kotak pengganti berisi keterangan (bukan kosong).
 */
export function TileKamera({
  kaki,
  arahKosong,
  t,
  ringkas,
  kotak,
  liveAktif,
}: {
  kaki: KakiTile | null;
  arahKosong?: string;
  t: KeadaanTile | undefined;
  ringkas: RingkasanKakiPantau | undefined;
  kotak: boolean;
  liveAktif: boolean;
}) {
  if (!kaki)
    return (
      <Paper withBorder radius="md" p="xs" h="100%">
        <Box
          style={{
            aspectRatio: '16 / 9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--mantine-color-default-hover)',
            borderRadius: 4,
          }}
        >
          <Text size="sm" c="dimmed" ta="center" px="sm">
            {arahKosong ? `${arahKosong}: tidak ada kamera` : 'Tidak ada kamera'}
          </Text>
        </Box>
      </Paper>
    );
  const label = labelTile(kaki);
  const st = t?.status;
  const fps = st && st.fps > 0 ? st.fps : (ringkas?.live.fps ?? 0);
  const galatKode = ringkas?.live.galatKode ?? (st?.keadaan === 'galat' ? st.galat?.kode : null);
  const basi = ringkas?.basi ?? false;
  const keadaan = st ? teksStatus(st.keadaan, st.percobaanSambung) : null;
  const ada = Boolean(t?.frame);
  const gambarBasi = ada && tileBasi(t?.terakhirMs ?? null, Date.now());
  let pengganti = 'Live simpang belum dimulai.';
  if (liveAktif) pengganti = galatKode ? teksGalatLive(galatKode) : 'Menunggu gambar…';
  return (
    <Paper withBorder radius="md" p="xs">
      <Stack gap={6}>
        <Group justify="space-between" gap={4} wrap="wrap">
          <Text fw={600} size="sm" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {label}
          </Text>
          <Group gap={4} wrap="wrap">
            {liveAktif && keadaan && st?.keadaan !== 'berjalan' && (
              <Badge size="sm" variant="light" color={keadaan.warna}>
                {keadaan.label}
              </Badge>
            )}
            <Badge size="sm" variant="outline" color={fps > 0 && fps < 3 ? 'orange' : 'gray'}>
              {teksFps(fps)}
            </Badge>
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
                <Badge size="sm" color="orange" variant="light">
                  Basi
                </Badge>
              </Tooltip>
            )}
          </Group>
        </Group>
        <Box pos="relative">
          {ada ? (
            <KanvasTile t={t as KeadaanTile} kotak={kotak} label={label} />
          ) : (
            <Box
              style={{
                aspectRatio: '16 / 9',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'var(--mantine-color-default-hover)',
                borderRadius: 4,
              }}
            >
              <Text size="sm" c="dimmed" ta="center" px="sm">
                {pengganti}
              </Text>
            </Box>
          )}
          {gambarBasi && (
            <Badge pos="absolute" top={6} left={6} color="orange" variant="filled" size="sm">
              Gambar tertahan
            </Badge>
          )}
        </Box>
      </Stack>
    </Paper>
  );
}
