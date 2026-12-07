/** Daftar versi penanda (terbaru di atas): penulis, waktu, catatan, Pratinjau dan Kembalikan (rollback). */
import { Badge, Button, Group, Paper, Skeleton, Stack, Text } from '@mantine/core';
import { FiClock } from 'react-icons/fi';
import type { RingkasanVersi } from '~/lib/penanda/api';
import { useTimeFormat } from '~/lib/time-format';

interface Props {
  riwayat: RingkasanVersi[];
  memuat: boolean;
  /** Nomor versi aktif (terbaru). */
  aktif: number | null;
  /** Nomor yang sedang dipratinjau. */
  pratinjau: number | null;
  /** Versi yang sedang diproses (muat pratinjau / rollback). */
  sibuk: { nomor: number; jenis: 'pratinjau' | 'kembalikan' } | null;
  /** Alasan Kembalikan dimatikan (mis. sedang mengedit), atau null bila boleh. */
  alasanTolak: string | null;
  onPratinjau(nomor: number): void;
  onKembalikan(nomor: number): void;
}

export function PanelRiwayat({
  riwayat,
  memuat,
  aktif,
  pratinjau,
  sibuk,
  alasanTolak,
  onPratinjau,
  onKembalikan,
}: Props) {
  const { dateTime } = useTimeFormat();

  if (memuat && riwayat.length === 0)
    return (
      <Stack gap="xs">
        <Skeleton height={56} />
        <Skeleton height={56} />
      </Stack>
    );

  if (riwayat.length === 0)
    return (
      <Stack align="center" gap={4} py="md" ta="center">
        <FiClock size={22} />
        <Text fw={600} size="sm">
          Belum ada versi tersimpan
        </Text>
        <Text size="xs" c="dimmed">
          Versi pertama muncul di sini setelah Anda menekan Simpan.
        </Text>
      </Stack>
    );

  return (
    <Stack gap="xs">
      {alasanTolak && (
        <Text size="xs" c="dimmed">
          {alasanTolak}
        </Text>
      )}
      {riwayat.map((v) => (
        <Paper key={v.nomor} withBorder radius="md" p="xs">
          <Group justify="space-between" wrap="nowrap" align="flex-start" gap="xs">
            <div style={{ minWidth: 0 }}>
              <Group gap={6}>
                <Text size="sm" fw={600}>
                  Versi {v.nomor}
                </Text>
                {v.nomor === aktif && (
                  <Badge size="xs" variant="light">
                    aktif
                  </Badge>
                )}
                {v.dariVersi !== null && (
                  <Badge size="xs" variant="light" color="gray">
                    kembalian versi {v.dariVersi}
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                {v.penulis.nama} · {dateTime(v.dibuatPada)}
              </Text>
              {v.catatan && (
                <Text size="xs" mt={2} style={{ overflowWrap: 'anywhere' }}>
                  {v.catatan}
                </Text>
              )}
            </div>
          </Group>
          <Group gap="xs" mt="xs" wrap="wrap">
            <Button
              size="compact-xs"
              variant={pratinjau === v.nomor ? 'filled' : 'default'}
              loading={sibuk?.nomor === v.nomor && sibuk.jenis === 'pratinjau'}
              onClick={() => onPratinjau(v.nomor)}
            >
              Pratinjau
            </Button>
            <Button
              size="compact-xs"
              variant="light"
              loading={sibuk?.nomor === v.nomor && sibuk.jenis === 'kembalikan'}
              disabled={!!alasanTolak || v.nomor === aktif}
              onClick={() => onKembalikan(v.nomor)}
            >
              Kembalikan
            </Button>
          </Group>
        </Paper>
      ))}
    </Stack>
  );
}
