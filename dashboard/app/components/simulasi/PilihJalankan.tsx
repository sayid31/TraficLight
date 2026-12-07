import { Alert, Button, Checkbox, Group, SegmentedControl, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  ALGORITMA,
  DURASI_UKUR,
  jumlahRun,
  MAKS_RUN,
  MAKS_SEED,
  perkiraanMenit,
  teksPerkiraan,
} from '~/lib/simulasi/format';

export interface PilihanJalankan {
  algoritma: string[];
  jumlahSeed: number;
  ukurS: 1800 | 3600;
}

export function PilihJalankan({
  nilai,
  onUbah,
  sedangBerjalan,
  alasanMati,
  memulai,
  onMulai,
}: {
  nilai: PilihanJalankan;
  onUbah: (n: PilihanJalankan) => void;
  /** Ada simulasi berjalan: tombol mati. */
  sedangBerjalan: boolean;
  /** Alasan Jalankan mati selain sedang berjalan (jenuh, belok salah, SUMO belum siap, ...). */
  alasanMati: string | null;
  memulai: boolean;
  onMulai: () => void;
}) {
  const run = jumlahRun(nilai.algoritma.length, nilai.jumlahSeed);
  const perkiraan = teksPerkiraan(
    perkiraanMenit(nilai.algoritma.length, nilai.jumlahSeed, nilai.ukurS),
  );
  const alasan =
    alasanMati ??
    (nilai.algoritma.length === 0
      ? 'Pilih minimal satu algoritma.'
      : run > MAKS_RUN
        ? `Total ${run} run melebihi batas ${MAKS_RUN}. Kurangi algoritma atau seed.`
        : null);
  const mati = sedangBerjalan || alasan !== null;

  const konfirmasi = () =>
    modals.openConfirmModal({
      title: 'Jalankan simulasi',
      centered: true,
      labels: { confirm: 'Jalankan', cancel: 'Batal' },
      children: (
        <Stack gap={4}>
          <Text size="sm">
            {run} run ({nilai.algoritma.length} algoritma x {nilai.jumlahSeed} seed), ukur{' '}
            {nilai.ukurS / 60} menit simulasi, {perkiraan} waktu nyata.
          </Text>
          <Text size="sm">
            CPU server akan penuh selama simulasi. Live deteksi tidak bisa dinyalakan sampai
            selesai.
          </Text>
        </Stack>
      ),
      onConfirm: onMulai,
    });

  return (
    <Stack gap="sm">
      <Checkbox.Group
        label="Algoritma lampu (boleh lebih dari satu)"
        value={nilai.algoritma}
        onChange={(v) => onUbah({ ...nilai, algoritma: v })}
      >
        <Stack gap="xs" mt="xs">
          {ALGORITMA.map((a) => (
            <Checkbox key={a.nilai} value={a.nilai} label={a.label} description={a.info} />
          ))}
        </Stack>
      </Checkbox.Group>
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Jumlah seed (acak ulang)
        </Text>
        <SegmentedControl
          fullWidth
          data={Array.from({ length: MAKS_SEED }, (_, i) => String(i + 1))}
          value={String(nilai.jumlahSeed)}
          onChange={(v) => onUbah({ ...nilai, jumlahSeed: Number(v) })}
        />
      </Stack>
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Durasi ukur (setelah pemanasan 10 menit)
        </Text>
        <SegmentedControl
          fullWidth
          data={DURASI_UKUR}
          value={String(nilai.ukurS)}
          onChange={(v) => onUbah({ ...nilai, ukurS: Number(v) as 1800 | 3600 })}
        />
      </Stack>
      <Text size="sm">
        Total {run} run, {perkiraan} waktu nyata.
      </Text>
      <Alert color="orange" variant="light">
        Simulasi memakai CPU server penuh selama puluhan menit. Live deteksi tidak bisa dinyalakan
        selama simulasi berjalan.
      </Alert>
      <Group gap="sm" wrap="wrap">
        <Button disabled={mati} loading={memulai} onClick={konfirmasi}>
          Jalankan simulasi
        </Button>
        {mati ? (
          <Text size="xs" c="dimmed">
            {sedangBerjalan ? 'Simulasi sedang berjalan.' : alasan}
          </Text>
        ) : null}
      </Group>
    </Stack>
  );
}
