import { Badge, Box, Button, Group, Paper, Stack, Table, Text, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { FiEdit3, FiImage, FiTrash2 } from 'react-icons/fi';
import { Link } from 'react-router';
import { teksTanggalWaktu } from '~/lib/cctv/api';
import { urlEditorHitung } from '~/lib/hitung/tautan';
import {
  GalatLatihApi,
  hapusKlipLatih,
  type InfoKlip,
  type KuotaLatih,
  pesanGalat,
  type TugasFrame,
  teksDurasi,
  teksSisaUmur,
  teksUkuran,
} from '~/lib/latih/api';
import { bukaAmbilFrame } from './AmbilFrame';

interface Props {
  klip: InfoKlip[];
  kuota: KuotaLatih | null;
  /** Nama klip yang sedang direkam tidak ada di daftar; tombol hapus tetap aman (server menolak 409). */
  onUbah: () => void;
  /** true bila ada tugas lain berjalan (rekam, frame): tombol Ambil Frame dinonaktifkan. */
  sibuk?: boolean;
  /** Dipanggil setelah ambil frame dimulai. */
  onFrame?: (t: TugasFrame) => void;
}

function Lencana({ k }: { k: InfoKlip }) {
  return (
    <Group gap={4}>
      {k.gt ? (
        <Badge color="grape" variant="light">
          Hitungan manual
        </Badge>
      ) : null}
      {k.terpotong ? (
        <Badge
          color="orange"
          variant="light"
          title="Rekaman terputus di tengah; klip lebih pendek dari yang diminta."
        >
          Terpotong
        </Badge>
      ) : null}
      {k.privasi ? (
        <Badge color="gray" variant="light">
          Privasi ditutup
        </Badge>
      ) : null}
      {!k.dikelola ? (
        <Badge color="blue" variant="light">
          Manual
        </Badge>
      ) : null}
    </Group>
  );
}

export function DaftarKlip({ klip, kuota, onUbah, sibuk = false, onFrame }: Props) {
  const [hapus, setHapus] = useState<string | null>(null);

  const jalankanHapus = async (nama: string) => {
    setHapus(nama);
    try {
      await hapusKlipLatih(nama);
      notifications.show({ color: 'green', title: 'Klip dihapus', message: nama });
      onUbah();
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Gagal menghapus',
        message: e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'),
      });
    } finally {
      setHapus(null);
    }
  };

  const konfirmasi = (k: InfoKlip) =>
    modals.openConfirmModal({
      title: 'Hapus klip?',
      children: (
        <Text size="sm">
          Klip {k.nama} ({teksUkuran(k.ukuranByte)}) dihapus dari komputer server dan tidak bisa
          dikembalikan.
        </Text>
      ),
      labels: { confirm: 'Hapus Klip', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void jalankanHapus(k.nama),
    });

  const tombol = (k: InfoKlip) => (
    <Group gap="xs">
      <Tooltip label="Tunggu tugas yang sedang berjalan selesai." disabled={!sibuk}>
        <Button
          size="xs"
          variant="light"
          leftSection={<FiImage />}
          disabled={sibuk}
          onClick={() => bukaAmbilFrame(k, (t) => onFrame?.(t))}
        >
          Ambil Frame
        </Button>
      </Tooltip>
      {k.gt ? (
        <Button
          component={Link}
          to={urlEditorHitung(k.nama, k.kameraId)}
          size="xs"
          variant="light"
          color="grape"
          leftSection={<FiEdit3 aria-hidden />}
        >
          Hitung
        </Button>
      ) : null}
      <Button
        color="red"
        variant="light"
        size="xs"
        leftSection={<FiTrash2 />}
        loading={hapus === k.nama}
        onClick={() => konfirmasi(k)}
      >
        Hapus Klip
      </Button>
    </Group>
  );

  return (
    <Stack gap="sm">
      {kuota ? (
        <Text size="sm" data-testid="sisa-kuota">
          Terpakai {teksUkuran(kuota.terpakaiByte)} dari {teksUkuran(kuota.kuotaByte)} (sisa{' '}
          {teksUkuran(kuota.sisaByte)}).
        </Text>
      ) : null}
      {klip.length === 0 ? (
        <Paper withBorder p="lg" radius="md" data-testid="klip-kosong">
          <Text size="sm" c="dimmed" ta="center">
            Belum ada klip. Rekam klip di bagian atas; klip muncul di sini setelah selesai.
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
                    {teksTanggalWaktu(k.mulai)} - {teksDurasi(k.durasiDetik)} -{' '}
                    {teksUkuran(k.ukuranByte)}
                  </Text>
                  <Lencana k={k} />
                  <Text size="xs" c="dimmed">
                    Sisa umur: {teksSisaUmur(k.sisaUmurJam)}
                  </Text>
                  {tombol(k)}
                </Stack>
              </Paper>
            ))}
          </Stack>
          <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
            <Table striped highlightOnHover verticalSpacing="xs">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Nama</Table.Th>
                  <Table.Th>Waktu</Table.Th>
                  <Table.Th>Durasi</Table.Th>
                  <Table.Th>Ukuran</Table.Th>
                  <Table.Th>Label</Table.Th>
                  <Table.Th>Sisa umur</Table.Th>
                  <Table.Th aria-label="Aksi" />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {klip.map((k) => (
                  <Table.Tr key={k.nama}>
                    <Table.Td>{k.nama}</Table.Td>
                    <Table.Td>{teksTanggalWaktu(k.mulai)}</Table.Td>
                    <Table.Td>{teksDurasi(k.durasiDetik)}</Table.Td>
                    <Table.Td>{teksUkuran(k.ukuranByte)}</Table.Td>
                    <Table.Td>
                      <Lencana k={k} />
                    </Table.Td>
                    <Table.Td>{teksSisaUmur(k.sisaUmurJam)}</Table.Td>
                    <Table.Td>{tombol(k)}</Table.Td>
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
