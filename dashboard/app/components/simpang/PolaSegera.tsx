import { Paper, Text } from '@mantine/core';

/** Tempat ringkasan pola per jam di bawah tile dan lampu; isinya diganti pada Tahap 5 plan video-mse/pola. */
export function PolaSegera() {
  return (
    <Paper withBorder radius="md" p="sm">
      <Text fw={600} size="sm">
        Pola per jam segera hadir
      </Text>
      <Text size="xs" c="dimmed">
        Ringkasan jam sibuk dan komposisi kendaraan akan tampil di sini.
      </Text>
    </Paper>
  );
}
