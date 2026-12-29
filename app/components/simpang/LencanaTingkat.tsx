import { Badge, Group, Text } from '@mantine/core';
import type { TingkatTampil } from '~/lib/simpang/tingkat-ui';

/**
 * Lencana tingkat macet (T4): teks + warna, label "eksperimental", dan alasan bila tidak dinilai. Hanya di kartu
 * Lampu dan Drawer kaki (bukan di tile).
 */
export function LencanaTingkat({ t, nama }: { t: TingkatTampil; nama?: string }) {
  return (
    <Group gap={6} wrap="wrap" data-tingkat={t.kode}>
      {nama && (
        <Text size="xs" c="dimmed">
          {nama}
        </Text>
      )}
      <Badge size="sm" variant="light" color={t.warna} title="Eksperimental, belum dikalibrasi">
        {t.label}
      </Badge>
      <Text size="xs" c="dimmed">
        eksperimental
      </Text>
      {t.alasan && (
        <Text size="xs" c="dimmed" style={{ overflowWrap: 'anywhere' }}>
          {t.alasan}
        </Text>
      )}
    </Group>
  );
}
