import { Badge, Box, Code, Group, Paper, Stack, Table, Text } from '@mantine/core';
import {
  type BarisLog,
  formatWaktu,
  LABEL_LEVEL,
  labelJenis,
  WARNA_LEVEL,
} from '~/lib/server-log/api';

export function LencanaLevel({ level }: { level: BarisLog['level'] }) {
  return (
    <Badge color={WARNA_LEVEL[level]} variant="light" size="sm">
      {LABEL_LEVEL[level]}
    </Badge>
  );
}

function LencanaJenis({ baris }: { baris: BarisLog }) {
  const label = labelJenis(baris);
  if (!label) return null;
  return (
    <Badge color="orange" variant="outline" size="sm" style={{ maxWidth: '100%' }}>
      {label}
    </Badge>
  );
}

/** Atribut agar baris/kartu yang bisa diklik juga bisa dipakai dengan keyboard (Enter atau Spasi). */
function bisaDiklik(aksi: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    onClick: aksi,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        aksi();
      }
    },
  };
}

interface Props {
  baris: BarisLog[];
  onPilih: (b: BarisLog) => void;
}

/** Tabel di desktop, kartu di ponsel. Klik baris membuka detail. */
export function TabelLog({ baris, onPilih }: Props) {
  return (
    <>
      <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
        <Table highlightOnHover verticalSpacing="xs" miw={720}>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Waktu</Table.Th>
              <Table.Th>Level</Table.Th>
              <Table.Th>Modul</Table.Th>
              <Table.Th>Kamera</Table.Th>
              <Table.Th>Pesan</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {baris.map((b) => (
              <Table.Tr
                key={b.seq}
                {...bisaDiklik(() => onPilih(b))}
                aria-label={`Buka detail log ${b.seq}`}
                style={{ cursor: 'pointer' }}
              >
                <Table.Td style={{ whiteSpace: 'nowrap' }}>
                  <Text size="xs">{formatWaktu(b.waktu)}</Text>
                </Table.Td>
                <Table.Td>
                  <LencanaLevel level={b.level} />
                </Table.Td>
                <Table.Td>
                  <Code>{b.modul}</Code>
                </Table.Td>
                <Table.Td>
                  <Text size="xs">{b.kameraId ?? '-'}</Text>
                </Table.Td>
                <Table.Td>
                  <Stack gap={4}>
                    <Text size="sm" lineClamp={2} style={{ wordBreak: 'break-word' }}>
                      {b.pesan}
                    </Text>
                    <LencanaJenis baris={b} />
                  </Stack>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Box>
      <Stack gap="xs" hiddenFrom="sm">
        {baris.map((b) => (
          <Paper
            key={b.seq}
            withBorder
            p="sm"
            radius="md"
            {...bisaDiklik(() => onPilih(b))}
            aria-label={`Buka detail log ${b.seq}`}
            style={{ cursor: 'pointer' }}
          >
            <Stack gap={6}>
              <Group gap="xs" wrap="wrap" justify="space-between">
                <Group gap="xs">
                  <LencanaLevel level={b.level} />
                  <Code>{b.modul}</Code>
                </Group>
                <Text size="xs" c="dimmed">
                  {formatWaktu(b.waktu)}
                </Text>
              </Group>
              <Text size="sm" lineClamp={3} style={{ wordBreak: 'break-word' }}>
                {b.pesan}
              </Text>
              {b.kameraId && (
                <Text size="xs" c="dimmed">
                  Kamera: {b.kameraId}
                </Text>
              )}
              <LencanaJenis baris={b} />
            </Stack>
          </Paper>
        ))}
      </Stack>
    </>
  );
}
