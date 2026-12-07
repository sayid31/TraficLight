/** Daftar frame klip untuk label: lencana belum/sudah/kosong, filter "belum saja", sebelum/berikut. */
import {
  ActionIcon,
  Badge,
  Group,
  ScrollArea,
  Stack,
  Switch,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useEffect, useRef } from 'react';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';
import type { ItemFrame, StatusLabel } from '~/lib/latih/api';

export const statusItem = (f: ItemFrame): StatusLabel =>
  f.status ?? (f.berlabel ? 'sudah' : 'belum');

const LENCANA: Record<StatusLabel, { teks: string; warna: string }> = {
  belum: { teks: 'belum', warna: 'gray' },
  sudah: { teks: 'sudah', warna: 'teal' },
  kosong: { teks: 'kosong', warna: 'blue' },
};

export function DaftarFrameLabel({
  frame,
  aktif,
  gt,
  belumSaja,
  onBelumSaja,
  onPilih,
  onSebelum,
  onBerikut,
}: {
  frame: ItemFrame[];
  aktif: string | null;
  gt: boolean;
  belumSaja: boolean;
  onBelumSaja(v: boolean): void;
  onPilih(nama: string): void;
  onSebelum?: () => void;
  onBerikut?: () => void;
}) {
  const tampil = belumSaja
    ? frame.filter((f) => statusItem(f) === 'belum' || f.nama === aktif)
    : frame;
  const jmlSudah = frame.filter((f) => statusItem(f) !== 'belum').length;
  const aktifRef = useRef<HTMLButtonElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: gulir ke frame aktif saat berganti
  useEffect(() => {
    aktifRef.current?.scrollIntoView({ block: 'nearest' });
  }, [aktif]);
  return (
    <Stack gap="xs">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Text size="sm" fw={600}>
          Frame ({jmlSudah}/{frame.length} berlabel)
        </Text>
        {gt && (
          <Tooltip label="Klip hitungan manual (ground truth): frame untuk grup uji." withArrow>
            <Badge color="grape" variant="light">
              GT
            </Badge>
          </Tooltip>
        )}
      </Group>
      <Group gap="xs" justify="space-between" wrap="wrap">
        <Switch
          size="sm"
          label="Belum saja"
          checked={belumSaja}
          onChange={(e) => onBelumSaja(e.currentTarget.checked)}
        />
        <Group gap={4}>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Frame sebelumnya"
            onClick={onSebelum}
            disabled={!onSebelum}
          >
            <FiChevronLeft />
          </ActionIcon>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Frame berikutnya"
            onClick={onBerikut}
            disabled={!onBerikut}
          >
            <FiChevronRight />
          </ActionIcon>
        </Group>
      </Group>
      {tampil.length === 0 ? (
        <Text size="sm" c="dimmed">
          {frame.length === 0
            ? 'Klip ini belum punya frame. Ambil frame di halaman Latih.'
            : 'Semua frame sudah berlabel.'}
        </Text>
      ) : (
        <ScrollArea.Autosize mah={{ base: 220, md: 420 }} type="auto">
          <Stack gap={2}>
            {tampil.map((f) => {
              const st = statusItem(f);
              const ini = f.nama === aktif;
              return (
                <UnstyledButton
                  key={f.nama}
                  ref={ini ? aktifRef : undefined}
                  onClick={() => onPilih(f.nama)}
                  aria-current={ini ? 'true' : undefined}
                  px="xs"
                  py={6}
                  style={{
                    borderRadius: 'var(--mantine-radius-sm)',
                    background: ini ? 'var(--mantine-primary-color-light)' : undefined,
                    minHeight: 36,
                  }}
                >
                  <Group justify="space-between" wrap="nowrap" gap="xs">
                    <Text size="sm" fw={ini ? 700 : 400}>
                      #{f.nomor}
                    </Text>
                    <Group gap={4} wrap="nowrap">
                      {st === 'sudah' && (
                        <Text size="xs" c="dimmed">
                          {f.kotak ?? 0} kotak
                        </Text>
                      )}
                      <Badge size="sm" variant="light" color={LENCANA[st].warna}>
                        {LENCANA[st].teks}
                      </Badge>
                    </Group>
                  </Group>
                </UnstyledButton>
              );
            })}
          </Stack>
        </ScrollArea.Autosize>
      )}
    </Stack>
  );
}
