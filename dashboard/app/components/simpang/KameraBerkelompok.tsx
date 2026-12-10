import { Badge, Box, Button, Group, Paper, Stack, Table, Text, Title } from '@mantine/core';
import { Link } from 'react-router';
import { infoWaktu, LencanaStatus } from '~/components/cctv/KameraCctvUi';
import type { KameraCctv } from '~/lib/cctv/api';
import { type Arah, type KelompokKamera, labelArah } from '~/lib/simpang/api';

function Lencana({ k, arah }: { k: KameraCctv; arah: Arah | null }) {
  return (
    <Group gap={4} wrap="wrap">
      {arah && (
        <Badge variant="outline" size="sm">
          {labelArah(arah)}
        </Badge>
      )}
      {k.asal === 'ui' && (
        <Badge color="grape" variant="light" size="sm">
          Ditambahkan
        </Badge>
      )}
    </Group>
  );
}

function Tautan({ id, size }: { id: string; size: 'xs' | 'sm' }) {
  return (
    <Button
      component={Link}
      to={`/app/kamera/${encodeURIComponent(id)}`}
      size={size}
      variant="light"
    >
      Buka kamera
    </Button>
  );
}

/** Satu kelompok: judul simpang (atau "Belum masuk simpang"), tabel di desktop, kartu di ponsel. */
export function KelompokKameraUi({ kelompok }: { kelompok: KelompokKamera }) {
  const { simpang, butir } = kelompok;
  return (
    <Stack gap="xs">
      {!kelompok.tanpaJudul && (
        <Group justify="space-between" align="flex-start" gap="xs" wrap="wrap">
          <div>
            <Title order={5}>{simpang ? simpang.nama : 'Belum masuk simpang'}</Title>
            {simpang && (
              <Text size="xs" c="dimmed">
                {simpang.daerah}
              </Text>
            )}
          </div>
          {simpang && (
            <Button
              component={Link}
              to={`/app/pantau/${encodeURIComponent(simpang.id)}`}
              size="xs"
              variant="light"
            >
              Pantau simpang
            </Button>
          )}
        </Group>
      )}
      {butir.length > 0 && (
        <>
          <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
            <Table verticalSpacing="xs" highlightOnHover>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Lokasi</Table.Th>
                  <Table.Th>Nama</Table.Th>
                  <Table.Th>Status</Table.Th>
                  <Table.Th>Waktu periksa</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {butir.map(({ kamera: k, arah }) => (
                  <Table.Tr key={k.id}>
                    <Table.Td>{k.lokasi}</Table.Td>
                    <Table.Td>
                      <Stack gap={2}>
                        <span>{k.nama}</span>
                        <Lencana k={k} arah={arah} />
                      </Stack>
                    </Table.Td>
                    <Table.Td style={{ whiteSpace: 'nowrap', minWidth: 120 }}>
                      <LencanaStatus k={k} />
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c="dimmed">
                        {infoWaktu(k)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Tautan id={k.id} size="xs" />
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
          <Stack gap="xs" hiddenFrom="sm">
            {butir.map(({ kamera: k, arah }) => (
              <Paper key={k.id} withBorder p="sm" radius="md">
                <Stack gap={6}>
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                    <Stack gap={2} style={{ minWidth: 0, flex: 1 }}>
                      <Text fw={600} truncate style={{ minWidth: 0 }}>
                        {k.nama}
                      </Text>
                      <Text size="xs" c="dimmed">
                        {k.lokasi}
                      </Text>
                      <Lencana k={k} arah={arah} />
                    </Stack>
                    <div style={{ flexShrink: 0 }}>
                      <LencanaStatus k={k} />
                    </div>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {infoWaktu(k)}
                  </Text>
                  <Group>
                    <Tautan id={k.id} size="sm" />
                  </Group>
                </Stack>
              </Paper>
            ))}
          </Stack>
        </>
      )}
    </Stack>
  );
}
