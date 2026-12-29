import { Badge, Button, Card, Group, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import type { RingkasHasil } from '~/lib/simulasi/api';
import { namaAlgoritma, teksDurasiUkur } from '~/lib/simulasi/format';

const WARNA: Record<string, string> = {
  selesai: 'green',
  gagal: 'red',
  batal: 'gray',
  berjalan: 'blue',
};

/** Daftar hasil tersimpan: buka dan hapus (konfirmasi). Kartu, bukan tabel, supaya pas di ponsel. */
export function RiwayatHasil({
  daftar,
  terbuka,
  menghapus,
  onBuka,
  onHapus,
}: {
  daftar: RingkasHasil[] | null;
  terbuka: string | null;
  menghapus: string | null;
  onBuka: (hid: string) => void;
  onHapus: (hid: string) => void;
}) {
  if (daftar === null) {
    return (
      <Text size="sm" c="dimmed">
        Memuat riwayat...
      </Text>
    );
  }
  if (daftar.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Belum ada hasil simulasi. Jalankan simulasi dulu.
      </Text>
    );
  }
  return (
    <Stack gap="xs">
      {daftar.map((h) => (
        <Card
          key={h.hid}
          withBorder
          radius="md"
          p="sm"
          bg={terbuka === h.hid ? 'var(--mantine-color-blue-light)' : undefined}
        >
          <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
            <Stack gap={2} style={{ flex: '1 1 220px', minWidth: 0 }}>
              <Group gap="xs" wrap="wrap">
                <Text fw={600}>{h.nama}</Text>
                <Badge variant="light" color={WARNA[h.keadaan] ?? 'gray'}>
                  {h.keadaan}
                </Badge>
              </Group>
              <Text size="xs" c="dimmed">
                {new Date(h.dibuat).toLocaleString('id-ID')} -{' '}
                {h.algoritma.map(namaAlgoritma).join(', ')} - {h.jumlahSeed} seed - ukur{' '}
                {teksDurasiUkur(h.ukurS)}
              </Text>
            </Stack>
            <Group gap="xs" wrap="wrap">
              <Button size="compact-sm" variant="light" onClick={() => onBuka(h.hid)}>
                Buka
              </Button>
              <Button
                size="compact-sm"
                variant="subtle"
                color="red"
                loading={menghapus === h.hid}
                onClick={() =>
                  modals.openConfirmModal({
                    title: 'Hapus hasil',
                    centered: true,
                    children: <Text size="sm">Hasil "{h.nama}" akan dihapus permanen.</Text>,
                    labels: { confirm: 'Hapus hasil', cancel: 'Batal' },
                    confirmProps: { color: 'red' },
                    onConfirm: () => onHapus(h.hid),
                  })
                }
              >
                Hapus
              </Button>
            </Group>
          </Group>
        </Card>
      ))}
    </Stack>
  );
}
