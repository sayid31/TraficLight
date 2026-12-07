/** Panel pra-label: tombol (P), ambang conf, dan aksi atas usulan (terima/buang). */
import { Button, Group, NumberInput, Stack, Text } from '@mantine/core';
import { FiCheck, FiCpu, FiX } from 'react-icons/fi';
import { CONF_MAKS, CONF_MIN } from '~/lib/label/pralabel';

export function PanelPralabel({
  conf,
  onConf,
  memuat,
  bolehEdit,
  jumlahUsulan,
  onJalankan,
  onTerimaSemua,
  onBuangSemua,
}: {
  conf: number;
  onConf(n: number): void;
  memuat: boolean;
  bolehEdit: boolean;
  jumlahUsulan: number;
  onJalankan(): void;
  onTerimaSemua(): void;
  onBuangSemua(): void;
}) {
  return (
    <Stack gap="xs">
      <Group gap="xs" wrap="wrap" align="flex-end">
        <Button
          size="sm"
          variant="light"
          leftSection={<FiCpu />}
          loading={memuat}
          disabled={!bolehEdit}
          onClick={onJalankan}
        >
          Pra-label (P)
        </Button>
        <NumberInput
          size="sm"
          label="Conf"
          aria-label="Ambang keyakinan pra-label"
          w={90}
          min={CONF_MIN}
          max={CONF_MAKS}
          step={0.05}
          decimalScale={2}
          value={conf}
          onChange={(v) => onConf(typeof v === 'number' ? v : Number(v))}
        />
      </Group>
      {jumlahUsulan > 0 && (
        <Group gap="xs" wrap="wrap">
          <Button size="xs" leftSection={<FiCheck />} onClick={onTerimaSemua}>
            Terima semua ({jumlahUsulan}) · Enter
          </Button>
          <Button size="xs" variant="default" leftSection={<FiX />} onClick={onBuangSemua}>
            Buang semua · Esc
          </Button>
          <Text size="xs" c="dimmed" w="100%">
            Klik usulan lalu Enter untuk menerima, Del untuk membuang. Simpan otomatis berhenti
            sampai semua usulan diputuskan. Undo tidak memulihkan usulan yang sudah diterima atau
            dibuang.
          </Text>
        </Group>
      )}
      <Text size="xs" c="dimmed">
        Dengan model bawaan pra-label hanya motor/mobil/bus/truk; model 7 kelas juga
        sepeda/becak/bentor. Kelas yang tidak dikenal model harus diberi kotak manual; periksa
        kendaraan yang tidak diberi kotak.
      </Text>
    </Stack>
  );
}
