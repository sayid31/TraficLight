import { Alert, Button, Group, Paper, Progress, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import type { StatusTugasSimulasi } from '~/lib/simulasi/api';
import { namaAlgoritma, nomorRun, pesanGalat } from '~/lib/simulasi/format';

/** Progres tugas simulasi: run ke-i dari n, algoritma/seed, tombol Batalkan (konfirmasi). */
export function ProgresSimulasi({
  tugas,
  membatalkan,
  onBatal,
  onBukaHasil,
}: {
  tugas: StatusTugasSimulasi | null;
  membatalkan: boolean;
  onBatal: () => void;
  onBukaHasil: (hid: string) => void;
}) {
  if (!tugas) return null;
  const persen = Math.round(Math.min(1, Math.max(0, tugas.progres)) * 100);
  const konfirmasi = () =>
    modals.openConfirmModal({
      title: 'Batalkan simulasi',
      centered: true,
      children: (
        <Text size="sm">
          Simulasi dihentikan; riwayat mencatatnya sebagai dibatalkan tanpa hasil lengkap.
        </Text>
      ),
      labels: { confirm: 'Batalkan simulasi', cancel: 'Lanjutkan' },
      confirmProps: { color: 'red' },
      onConfirm: onBatal,
    });

  if (tugas.keadaan === 'berjalan') {
    return (
      <Paper withBorder p="sm" radius="md">
        <Stack gap="xs">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text fw={600}>
              Simulasi berjalan: run {nomorRun(tugas.run, tugas.totalRun)} dari {tugas.totalRun}
            </Text>
            <Button
              size="xs"
              color="red"
              variant="light"
              loading={membatalkan}
              onClick={konfirmasi}
            >
              Batalkan
            </Button>
          </Group>
          <Progress value={persen} animated={false} aria-label="Progres simulasi" />
          <Text size="sm" c="dimmed">
            {persen}%{tugas.algoritma ? ` - ${namaAlgoritma(tugas.algoritma)}` : ''}
            {tugas.seed != null ? `, seed ${tugas.seed}` : ''}
          </Text>
        </Stack>
      </Paper>
    );
  }
  if (tugas.keadaan === 'selesai') {
    return (
      <Alert color="green" title="Simulasi selesai">
        <Group gap="sm" wrap="wrap">
          <Text size="sm">{tugas.totalRun} run selesai.</Text>
          {tugas.hid ? (
            <Button
              size="compact-sm"
              variant="light"
              onClick={() => onBukaHasil(tugas.hid as string)}
            >
              Buka hasil
            </Button>
          ) : null}
        </Group>
      </Alert>
    );
  }
  if (tugas.keadaan === 'batal') {
    return <Alert color="gray">Simulasi dibatalkan.</Alert>;
  }
  return (
    <Alert color="red" title="Simulasi gagal">
      {tugas.kode ? pesanGalat(tugas.kode) : 'Simulasi berhenti dengan galat.'}
    </Alert>
  );
}
