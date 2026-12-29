import { Alert, Badge, Box, Button, Group, Paper, Stack, Table, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { FiEdit3, FiTrash2 } from 'react-icons/fi';
import { Link } from 'react-router';
import { hitungLabel, urlEditorLabel } from '~/lib/label/tautan';
import {
  GalatLatihApi,
  hapusFrameLatih,
  type InfoFrame,
  type InfoFrameKlip,
  pesanGalat,
} from '~/lib/latih/api';

const pesanDari = (e: unknown) => (e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'));

interface Props {
  info: InfoFrame | null;
  /** true bila ada tugas (rekam atau frame) yang berjalan. */
  sibuk: boolean;
  onUbah: () => void;
}

/** Langkah 4: ringkasan label per klip dan pintu masuk ke editor label (tab Label di /app/penanda). */
export function LangkahLabel({ info, sibuk, onUbah }: Props) {
  const [hapus, setHapus] = useState<string | null>(null);
  const klip = info?.klip ?? [];

  const konfirmasiHapus = (k: InfoFrameKlip) =>
    modals.openConfirmModal({
      title: 'Hapus frame klip ini?',
      children: (
        <Text size="sm">
          {k.jumlah} frame dari klip {k.nama} dihapus permanen dari komputer server. Frame yang
          sudah berlabel (salinan di folder berlabel) tidak ikut terhapus.
        </Text>
      ),
      labels: { confirm: 'Hapus Frame', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setHapus(k.nama);
        try {
          const n = await hapusFrameLatih(k.nama);
          notifications.show({ color: 'green', title: 'Frame dihapus', message: `${n} frame.` });
          onUbah();
        } catch (e) {
          notifications.show({
            color: 'red',
            title: 'Gagal menghapus frame',
            message: pesanDari(e),
          });
        } finally {
          setHapus(null);
        }
      },
    });

  const aksi = (k: InfoFrameKlip) => (
    <Group gap="xs" wrap="wrap">
      <Button
        size="xs"
        component={Link}
        to={urlEditorLabel(k.nama)}
        leftSection={<FiEdit3 />}
        disabled={k.jumlah === 0 && k.berlabel === 0}
      >
        Buka Editor Label
      </Button>
      {k.jumlah > 0 ? (
        <Button
          size="xs"
          color="red"
          variant="light"
          leftSection={<FiTrash2 />}
          loading={hapus === k.nama}
          disabled={sibuk}
          onClick={() => konfirmasiHapus(k)}
        >
          Hapus Frame
        </Button>
      ) : null}
    </Group>
  );

  const lencana = (k: InfoFrameKlip) => {
    const h = hitungLabel(k);
    return (
      <Group gap={4} wrap="wrap">
        <Badge color="green" variant="light">
          {h.sudah} sudah
        </Badge>
        <Badge color="blue" variant="light">
          {h.kosong} kosong
        </Badge>
        <Badge color={h.belum > 0 ? 'orange' : 'gray'} variant="light">
          {h.belum} belum
        </Badge>
        {k.gt ? (
          <Badge color="grape" variant="light">
            GT (hanya test)
          </Badge>
        ) : null}
      </Group>
    );
  };

  return (
    <Stack gap="md">
      {info && !info.pythonSiap ? (
        <Alert color="orange" variant="light" title="Alat dataset belum siap">
          {info.pythonMasalah} Label frame butuh alat ini.
        </Alert>
      ) : null}
      <Text size="sm">
        {info ? `${info.totalFrame} frame tersimpan, ${info.totalBerlabel} berlabel.` : 'Memuat...'}{' '}
        Beri kotak per kendaraan langsung di editor (7 kelas); frame tanpa kendaraan ditandai
        eksplisit. Label tersimpan otomatis.
      </Text>
      {klip.length === 0 ? (
        <Paper withBorder p="lg" radius="md" data-testid="frame-kosong">
          <Text size="sm" c="dimmed" ta="center">
            Belum ada frame. Klik "Ambil Frame" pada klip di langkah 2.
          </Text>
        </Paper>
      ) : (
        <>
          <Stack gap="xs" hiddenFrom="sm">
            {klip.map((k) => (
              <Paper key={k.nama} withBorder p="sm" radius="md">
                <Stack gap={6}>
                  <Text size="sm" fw={600} style={{ wordBreak: 'break-all' }}>
                    {k.nama}
                  </Text>
                  <Text size="xs" c="dimmed">
                    Grup {k.grup} - {k.jumlah} frame
                  </Text>
                  {lencana(k)}
                  {aksi(k)}
                </Stack>
              </Paper>
            ))}
          </Stack>
          <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
            <Table striped verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Klip</Table.Th>
                  <Table.Th>Grup</Table.Th>
                  <Table.Th>Frame</Table.Th>
                  <Table.Th>Label</Table.Th>
                  <Table.Th aria-label="Aksi" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {klip.map((k) => (
                  <Table.Tr key={k.nama}>
                    <Table.Td>{k.nama}</Table.Td>
                    <Table.Td>{k.grup}</Table.Td>
                    <Table.Td>{k.jumlah}</Table.Td>
                    <Table.Td>{lencana(k)}</Table.Td>
                    <Table.Td>{aksi(k)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
        </>
      )}
    </Stack>
  );
}
