import {
  Alert,
  Box,
  Button,
  Code,
  Group,
  Loader,
  Paper,
  Stack,
  Table,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { requireUser } from '@server/guard';
import { ROLES } from '@server/permissions';
import { FiVideoOff } from 'react-icons/fi';
import { Link } from 'react-router';
import { infoWaktu, LencanaStatus } from '~/components/cctv/KameraCctvUi';
import { useDaftarCctv } from '~/lib/cctv/pakai-daftar';
import type { Route } from './+types/home';

export function meta() {
  return [{ title: 'Kamera — Traffic Light' }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const actor = await requireUser(request);
  return { superAdmin: actor.role === ROLES.SUPER_ADMIN };
}

/** Beranda: daftar kamera CCTV nyata (lokasi, nama, status hidup/mati, waktu periksa). */
export default function AppHome({ loaderData }: Route.ComponentProps) {
  const { superAdmin } = loaderData;
  const { daftar, galat } = useDaftarCctv();
  const kamera = daftar?.kamera ?? [];

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} maw={1200} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={3}>Kamera</Title>
          <Text size="sm" c="dimmed">
            Pantau kamera CCTV dan status hidup atau matinya. Buka satu kamera untuk detailnya.
          </Text>
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Button component={Link} to="/app/pantau" variant="light" size="sm">
            Buka layar pantau
          </Button>
        </Group>
      </Group>

      {galat && (
        <Alert color="red" title="Daftar kamera gagal dimuat">
          {galat}
        </Alert>
      )}

      {!daftar && !galat && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">Memuat daftar kamera...</Text>
        </Group>
      )}

      {superAdmin && daftar && !daftar.pilihanAda && (
        <Alert color="yellow" title="Daftar kamera belum dibuat">
          Berkas <Code>storage/cctv-pilihan.json</Code> belum ada. Buat dengan menjalankan{' '}
          <Code>bun tools/pilih-cctv.ts</Code> dari folder <Code>dashboard</Code> (butuh{' '}
          <Code>urlcctv.csv</Code> di root proyek), lalu muat ulang halaman ini.
        </Alert>
      )}

      {superAdmin && daftar?.pilihanAda && !daftar.csvAda && (
        <Alert color="red" title="Berkas alamat tidak ditemukan">
          Server tidak menemukan <Code>urlcctv.csv</Code>, jadi status dan snapshot tidak tersedia.
        </Alert>
      )}

      {daftar && kamera.length === 0 && (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <ThemeIcon size={48} radius="xl" variant="light">
              <FiVideoOff size={24} />
            </ThemeIcon>
            <Text fw={600}>Belum ada kamera</Text>
            <Text size="sm" c="dimmed" maw={420}>
              Kamera akan tampil di sini setelah ditambahkan oleh pengelola.
            </Text>
          </Stack>
        </Paper>
      )}

      {kamera.length > 0 && (
        <>
          {/* Desktop: tabel */}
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
                {kamera.map((k) => (
                  <Table.Tr key={k.id}>
                    <Table.Td>{k.lokasi}</Table.Td>
                    <Table.Td>{k.nama}</Table.Td>
                    <Table.Td style={{ whiteSpace: 'nowrap', minWidth: 120 }}>
                      <LencanaStatus k={k} />
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm" c="dimmed">
                        {infoWaktu(k)}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Button
                        component={Link}
                        to={`/app/kamera/${encodeURIComponent(k.id)}`}
                        size="xs"
                        variant="light"
                      >
                        Buka kamera
                      </Button>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>

          {/* Mobile: kartu */}
          <Stack gap="xs" hiddenFrom="sm">
            {kamera.map((k) => (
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
                    </Stack>
                    <div style={{ flexShrink: 0 }}>
                      <LencanaStatus k={k} />
                    </div>
                  </Group>
                  <Text size="xs" c="dimmed">
                    {infoWaktu(k)}
                  </Text>
                  <Group>
                    <Button
                      component={Link}
                      to={`/app/kamera/${encodeURIComponent(k.id)}`}
                      size="sm"
                      variant="light"
                    >
                      Buka kamera
                    </Button>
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
