/** Ringkasan antre per menit: nilai turunan dari tabel (otomatis) dan nilai manual (dialog N), dengan label. */
import { Badge, Button, Group, Paper, Stack, Text } from '@mantine/core';
import { antreTurunan, totalPerJenis, waktuAntre } from '~/lib/hitung/agregasi';
import { JENIS, type Kejadian, type PerJenis, type SampelAntre } from '~/lib/hitung/tipe';

const teksJenis = (p: PerJenis) => {
  const bagian = JENIS.filter((j) => p[j] > 0).map((j) => `${j} ${p[j]}`);
  return bagian.length ? bagian.join(', ') : 'kosong';
};

export function RingkasAntre({
  sampel,
  kejadian,
  awal,
  onKembaliTurunan,
}: {
  sampel: readonly SampelAntre[];
  kejadian: readonly Kejadian[];
  awal: PerJenis | null;
  onKembaliTurunan(menit: number): void;
}) {
  return (
    <Stack gap={4}>
      <Text size="sm" fw={600}>
        Antrean detik ke-30 per menit
      </Text>
      {sampel.length === 0 ? (
        <Text size="xs" c="dimmed">
          Belum ada. Antrean otomatis muncul setelah isi awal zona diisi dan video melewati detik
          ke-30; atau tekan N untuk mengisi manual.
        </Text>
      ) : null}
      {sampel.map((s) => {
        const manual = !s.otomatis;
        const turunan = manual && awal ? antreTurunan(kejadian, awal, waktuAntre(s.menit)) : null;
        return (
          <Paper key={s.menit} withBorder p="xs" radius="sm">
            <Group justify="space-between" gap="xs" wrap="wrap">
              <Group gap="xs" wrap="nowrap">
                <Text size="sm" fw={600}>
                  Menit {s.menit}
                </Text>
                <Badge size="sm" variant="light" color={manual ? 'orange' : 'blue'} tt="none">
                  {manual ? 'manual' : 'otomatis (turunan)'}
                </Badge>
              </Group>
              <Text size="sm" fw={600}>
                {totalPerJenis(s.perJenis)} kendaraan
              </Text>
            </Group>
            <Text size="xs" c="dimmed">
              {teksJenis(s.perJenis)}
            </Text>
            {turunan ? (
              <Group justify="space-between" gap="xs" mt={4}>
                <Text size="xs" c="dimmed">
                  Turunan tabel: {totalPerJenis(turunan)} ({teksJenis(turunan)})
                </Text>
                <Button
                  size="compact-xs"
                  variant="default"
                  onClick={() => onKembaliTurunan(s.menit)}
                >
                  Pakai turunan
                </Button>
              </Group>
            ) : null}
          </Paper>
        );
      })}
    </Stack>
  );
}
