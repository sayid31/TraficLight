/** Panel kelas label: 7 kelas (pintasan 1-7) dengan jumlah kotak per kelas pada frame ini. */
import { Badge, Group, Stack, Text, UnstyledButton } from '@mantine/core';
import { KELAS } from '~/lib/label/kotak';

export function PanelKelas({
  kelasAktif,
  jumlah,
  bolehEdit,
  onKelas,
}: {
  kelasAktif: number;
  jumlah: number[];
  bolehEdit: boolean;
  onKelas(kelas: number): void;
}) {
  return (
    <Stack gap={4} role="radiogroup" aria-label="Kelas kendaraan">
      {KELAS.map((k) => {
        const aktif = k.id === kelasAktif;
        return (
          <UnstyledButton
            key={k.id}
            role="radio"
            aria-checked={aktif}
            disabled={!bolehEdit}
            onClick={() => onKelas(k.id)}
            p="xs"
            style={{
              border: `2px solid ${aktif ? k.warna : 'var(--mantine-color-default-border)'}`,
              borderRadius: 'var(--mantine-radius-sm)',
              background: aktif ? `${k.warna}22` : undefined,
              minHeight: 40,
            }}
          >
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <Group gap="xs" wrap="nowrap">
                <span
                  aria-hidden
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 3,
                    background: k.warna,
                    flexShrink: 0,
                  }}
                />
                <Text size="sm" fw={aktif ? 700 : 500}>
                  {k.nama}
                </Text>
              </Group>
              <Group gap={6} wrap="nowrap">
                <Badge variant="light" color="gray" size="sm" radius="sm" title="Jumlah kotak">
                  {jumlah[k.id] ?? 0}
                </Badge>
                <Text
                  size="xs"
                  c="dimmed"
                  visibleFrom="sm"
                  style={{ width: 12, textAlign: 'center' }}
                >
                  {k.id + 1}
                </Text>
              </Group>
            </Group>
          </UnstyledButton>
        );
      })}
    </Stack>
  );
}
