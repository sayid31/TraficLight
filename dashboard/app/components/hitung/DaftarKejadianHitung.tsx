/** Daftar kejadian terbaru (klik = lompat ke t-1,5 dtk; hapus dengan konfirmasi). */
import { ActionIcon, Group, Paper, ScrollArea, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { FiTrash2 } from 'react-icons/fi';
import { formatWaktu } from '~/lib/hitung/pintasan';
import { type Kejadian, LABEL_TIPE } from '~/lib/hitung/tipe';

export const LOMPAT_MUNDUR_DETIK = 1.5;

export function DaftarKejadianHitung({
  kejadian,
  onLompat,
  onHapus,
}: {
  kejadian: readonly Kejadian[];
  onLompat(t: number): void;
  onHapus(n: number): void;
}) {
  const terbalik = [...kejadian].reverse();
  const konfirmasi = (k: Kejadian) =>
    modals.openConfirmModal({
      title: 'Hapus kejadian?',
      children: (
        <Text size="sm">
          {k.jenis} ({LABEL_TIPE[k.tipe]}) di {formatWaktu(k.t)} dihapus. Bisa diurungkan dengan
          Ctrl+Z.
        </Text>
      ),
      labels: { confirm: 'Hapus', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => onHapus(k.n),
    });
  return (
    <Paper withBorder radius="md" p="xs">
      <Text size="xs" c="dimmed" mb={4}>
        Kejadian ({kejadian.length}), terbaru di atas
      </Text>
      <ScrollArea.Autosize mah={260}>
        <Stack gap={2}>
          {terbalik.length === 0 && (
            <Text size="sm" c="dimmed">
              Belum ada.
            </Text>
          )}
          {terbalik.slice(0, 300).map((k) => (
            <Group key={k.n} justify="space-between" wrap="nowrap" gap="xs">
              <button
                type="button"
                onClick={() => onLompat(Math.max(0, k.t - LOMPAT_MUNDUR_DETIK))}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  textAlign: 'left',
                  color: 'inherit',
                  font: 'inherit',
                  cursor: 'pointer',
                  flex: 1,
                  minWidth: 0,
                  fontSize: 'var(--mantine-font-size-sm)',
                }}
              >
                {formatWaktu(k.t)} · {k.jenis} · {LABEL_TIPE[k.tipe]}
              </button>
              <ActionIcon
                size="sm"
                variant="subtle"
                color="red"
                aria-label={`Hapus kejadian ${k.n}`}
                onClick={() => konfirmasi(k)}
              >
                <FiTrash2 />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
      </ScrollArea.Autosize>
    </Paper>
  );
}
