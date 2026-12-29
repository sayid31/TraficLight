import { Badge, Drawer, Group, Paper, Stack, Text, Title } from '@mantine/core';
import { LencanaTingkat } from '~/components/simpang/LencanaTingkat';
import { BarisKaki, useLewatDetik } from '~/components/simpang/PanelLampuBayangan';
import type { RingkasanKakiPantau } from '~/lib/simpang/api';
import type { BayanganPantau } from '~/lib/simpang/bayangan';
import { statusKameraKaki } from '~/lib/simpang/layar';
import { type SumberTingkat, tingkatKameraDariTile } from '~/lib/simpang/tingkat-ui';

/** Satu kaki: status kamera (live, FPS deteksi, basi, resolusi, galat). Tanpa KPI 15 menit. */
function KartuStatusKamera({ s }: { s: ReturnType<typeof statusKameraKaki>[number] }) {
  return (
    <Paper withBorder radius="sm" p="xs">
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm" fw={600} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          {s.judul}
        </Text>
        <Group gap={4} wrap="wrap">
          <Badge size="sm" variant="light" color={s.warnaLive}>
            {s.teksLive}
          </Badge>
          {s.basi && (
            <Badge size="sm" variant="light" color="orange">
              Basi
            </Badge>
          )}
        </Group>
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        FPS deteksi {s.fps} · Resolusi {s.resolusi ?? '—'}
      </Text>
      {s.teksGalat && (
        <Text size="xs" c="red" mt={2}>
          Galat ({s.galatKode}): {s.teksGalat}
        </Text>
      )}
    </Paper>
  );
}

export function IsiDrawerKaki({
  bayangan,
  kaki,
  tile,
}: {
  bayangan: BayanganPantau | undefined;
  kaki: readonly RingkasanKakiPantau[];
  tile: Readonly<Record<string, SumberTingkat | undefined>>;
}) {
  const lewat = useLewatDetik(bayangan);
  const resolusi = Object.fromEntries(
    kaki.map((k) => {
      const f = tile[k.kameraId]?.frame;
      return [
        k.kameraId,
        f?.lebar !== undefined && f.tinggi !== undefined
          ? { lebar: f.lebar, tinggi: f.tinggi }
          : null,
      ];
    }),
  );
  const status = statusKameraKaki(kaki, resolusi);
  return (
    <Stack gap="md">
      {bayangan?.aktif && (
        <Stack gap="xs">
          <Title order={5}>Lampu simulasi per kaki</Title>
          <Text size="xs" c="dimmed">
            SIMULASI, bukan lampu sebenarnya.
          </Text>
          {bayangan.keputusan && (
            <Text size="xs" c="dimmed">
              Keputusan terakhir (detik {bayangan.keputusan.detik}): {bayangan.keputusan.teks}
            </Text>
          )}
          {bayangan.kaki.map((k) => (
            <BarisKaki
              key={k.arah}
              k={k}
              lewat={lewat}
              tingkat={tingkatKameraDariTile(tile[k.kameraId], Date.now())}
            />
          ))}
        </Stack>
      )}
      {!bayangan?.aktif && kaki.length > 0 && (
        <Stack gap="xs" data-testid="tingkat-drawer">
          <Title order={5}>Tingkat macet per kaki</Title>
          {kaki.map((k) => (
            <LencanaTingkat
              key={k.kameraId}
              nama={k.nama ?? k.kameraId}
              t={tingkatKameraDariTile(tile[k.kameraId], Date.now())}
            />
          ))}
        </Stack>
      )}
      <Stack gap="xs">
        <Title order={5}>Status kamera</Title>
        {status.length === 0 ? (
          <Text size="sm" c="dimmed">
            Simpang ini belum punya kaki.
          </Text>
        ) : (
          status.map((s) => <KartuStatusKamera key={s.kameraId} s={s} />)
        )}
      </Stack>
    </Stack>
  );
}

/**
 * Drawer "Detail per kaki": sisi kanan (desktop) atau penuh lebar (ponsel). Isinya lampu simulasi per kaki dan
 * status kamera per kaki; isi hanya dirender saat terbuka (jam hitung mundur tidak jalan saat tertutup).
 */
export function DrawerKaki({
  opened,
  onClose,
  seluler,
  bayangan,
  kaki,
  tile,
}: {
  opened: boolean;
  onClose: () => void;
  seluler: boolean;
  bayangan: BayanganPantau | undefined;
  kaki: readonly RingkasanKakiPantau[];
  tile: Readonly<Record<string, SumberTingkat | undefined>>;
}) {
  return (
    <Drawer
      opened={opened}
      onClose={onClose}
      position="right"
      size={seluler ? '100%' : 'md'}
      title="Detail per kaki"
      padding="md"
    >
      <IsiDrawerKaki bayangan={bayangan} kaki={kaki} tile={tile} />
    </Drawer>
  );
}
