import { Alert, Button, Group, Progress, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { batalkanRekam, GalatLatihApi, pesanGalat, type TugasFrame } from '~/lib/latih/api';

/** Progres ambil frame (tugas tunggal; sumber: GET /tugas). Tombol Batalkan hanya saat berjalan. */
export function ProgresFrame({ tugas, onUbah }: { tugas: TugasFrame; onUbah: () => void }) {
  const [batal, setBatal] = useState(false);
  const aktif = tugas.keadaan === 'berjalan';
  const persen = aktif
    ? Math.min(99, (tugas.jumlahFrame / Math.max(1, tugas.perkiraanFrame)) * 100)
    : 100;
  const warna = tugas.keadaan === 'gagal' ? 'red' : tugas.keadaan === 'selesai' ? 'green' : 'blue';
  const judul = {
    berjalan: 'Mengambil frame',
    selesai: 'Frame selesai diambil',
    gagal: 'Ambil frame gagal',
    dibatalkan: 'Ambil frame dibatalkan',
  }[tugas.keadaan];

  const batalkan = async () => {
    setBatal(true);
    try {
      await batalkanRekam();
      notifications.show({ color: 'yellow', title: 'Ambil frame dibatalkan', message: tugas.nama });
      onUbah();
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Gagal membatalkan',
        message: e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'),
      });
    } finally {
      setBatal(false);
    }
  };

  return (
    <Alert
      variant="light"
      color={warna}
      title={`${judul}: ${tugas.nama}`}
      data-testid="progres-frame"
    >
      <Stack gap="xs">
        <Text size="sm">
          Interval {String(tugas.intervalDetik).replace('.', ',')} dtk
          {tugas.buangMirip ? ', frame mirip dibuang' : ''}
          {tugas.gt ? ', hitungan manual (hanya test)' : ''}
        </Text>
        {aktif ? (
          <>
            <Progress value={persen} animated aria-label="Progres ambil frame" />
            <Group justify="space-between" gap="xs">
              <Text size="xs" c="dimmed">
                {tugas.jumlahFrame} dari paling banyak {tugas.perkiraanFrame} frame
              </Text>
              <Button
                size="xs"
                color="red"
                variant="light"
                onClick={() => void batalkan()}
                loading={batal}
              >
                Batalkan
              </Button>
            </Group>
          </>
        ) : null}
        {tugas.keadaan === 'selesai' ? (
          <Text size="sm">
            {tugas.jumlahFrame} frame tersimpan.
            {tugas.klipDihapus ? ' Klip sumber dihapus otomatis.' : ' Klip sumber tetap disimpan.'}
          </Text>
        ) : null}
        {tugas.keadaan === 'gagal' ? (
          <Text size="sm">{tugas.pesan ?? pesanGalat(tugas.kode ?? 'GALAT')}</Text>
        ) : null}
      </Stack>
    </Alert>
  );
}
