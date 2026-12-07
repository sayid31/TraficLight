import { Alert, Badge, Group, Paper, Text } from '@mantine/core';
import type { StatusSumo as Status } from '~/lib/simulasi/api';
import { pesanGalat } from '~/lib/simulasi/format';

/** Kartu status SUMO: siap atau ada masalah (pesan masalah dari server sudah tanpa jalur). */
export function StatusSumo({ status, galat }: { status: Status | null; galat: string | null }) {
  if (galat) {
    return (
      <Alert color="red" title="Status SUMO tidak terbaca">
        {galat}
      </Alert>
    );
  }
  if (!status) {
    return (
      <Paper withBorder p="sm" radius="md">
        <Text size="sm" c="dimmed">
          Memeriksa SUMO...
        </Text>
      </Paper>
    );
  }
  return (
    <Paper withBorder p="sm" radius="md">
      <Group gap="sm" wrap="wrap">
        <Text fw={600}>SUMO</Text>
        <Badge color={status.siap ? 'green' : 'red'} variant="light">
          {status.siap ? 'Siap' : 'Belum siap'}
        </Badge>
        {status.versiSumo ? (
          <Text size="sm" c="dimmed">
            versi {status.versiSumo}
          </Text>
        ) : null}
      </Group>
      {!status.siap ? (
        <Text size="sm" c="red" mt={6}>
          {status.masalah ?? pesanGalat('SUMO_TIDAK_ADA')}
        </Text>
      ) : null}
    </Paper>
  );
}
