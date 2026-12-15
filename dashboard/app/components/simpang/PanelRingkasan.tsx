import { ActionIcon, Group, Popover, Stack, Text } from '@mantine/core';
import { FiInfo } from 'react-icons/fi';
import type { RingkasanPantau } from '~/lib/simpang/api';

/**
 * Footer satu baris (kecil). Popover "Catatan" hanya muncul bila server mengirim catatan tambahan; ambang dan
 * catatan KPI sudah tidak relevan sejak KPI dan tabel kaki dihapus dari layar (Tahap 1 plan video-mse).
 */
export function FooterCatatan({ data }: { data: Pick<RingkasanPantau, 'catatan'> }) {
  return (
    <Group gap="xs" wrap="nowrap" align="center">
      <Text size="xs" c="dimmed" style={{ minWidth: 0, flex: 1 }}>
        Simulasi dan hitungan mesin (bukan hitungan manual).
      </Text>
      {data.catatan.length > 0 && (
        <Popover width={320} position="top-end" withArrow shadow="md">
          <Popover.Target>
            <ActionIcon variant="subtle" color="gray" size="md" aria-label="Catatan">
              <FiInfo />
            </ActionIcon>
          </Popover.Target>
          <Popover.Dropdown>
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                Catatan
              </Text>
              {data.catatan.map((c) => (
                <Text key={c} size="xs">
                  {c}
                </Text>
              ))}
            </Stack>
          </Popover.Dropdown>
        </Popover>
      )}
    </Group>
  );
}
