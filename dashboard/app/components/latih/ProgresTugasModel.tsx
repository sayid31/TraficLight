import { Alert, Button, Group, Progress, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useEffect, useRef, useState } from 'react';
import { ambilTugasModel, batalkanTugasModel, type StatusTugasModel } from '~/lib/latih/model-api';
import {
  judulTugasModel,
  persenProgres,
  pesanGalatModel,
  pesanTugasGagal,
  tugasModelBerjalan,
} from '~/lib/latih/model-format';

const JEDA_POLLING_MS = 2000;

interface Props {
  tugas: StatusTugasModel;
  /** Dipanggil tiap status tugas berubah (selama polling). */
  onUbah: (t: StatusTugasModel | null) => void;
  /** Dipanggil sekali saat tugas berjalan berakhir (muat ulang daftar versi). */
  onSelesai: (t: StatusTugasModel | null) => void;
  onLihatHasil: (modelId: string, bid: string) => void;
  onTutup: () => void;
}

/** Progres tugas model (validasi atau banding). Polling GET /model/tugas tiap 2 dtk selama berjalan. */
export function ProgresTugasModel({ tugas, onUbah, onSelesai, onLihatHasil, onTutup }: Props) {
  const [batal, setBatal] = useState(false);
  const berjalan = tugasModelBerjalan(tugas);
  const ref = useRef({ onUbah, onSelesai });
  ref.current = { onUbah, onSelesai };

  useEffect(() => {
    if (!berjalan) return;
    const id = setInterval(async () => {
      try {
        const baru = await ambilTugasModel();
        ref.current.onUbah(baru);
        if (!tugasModelBerjalan(baru)) ref.current.onSelesai(baru);
      } catch {
        // gangguan sesaat: coba lagi pada ketukan berikutnya
      }
    }, JEDA_POLLING_MS);
    return () => clearInterval(id);
  }, [berjalan]);

  const batalkan = async () => {
    setBatal(true);
    try {
      await batalkanTugasModel();
      const baru = await ambilTugasModel().catch(() => null);
      onUbah(baru);
      if (!tugasModelBerjalan(baru)) onSelesai(baru);
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal membatalkan', message: pesanGalatModel(e) });
    } finally {
      setBatal(false);
    }
  };

  const warna =
    tugas.keadaan === 'gagal'
      ? 'red'
      : tugas.keadaan === 'selesai'
        ? 'green'
        : tugas.keadaan === 'batal'
          ? 'yellow'
          : 'blue';
  const persen = persenProgres(tugas.progres);

  return (
    <Alert variant="light" color={warna} title={judulTugasModel(tugas)} data-testid="progres-model">
      <Stack gap="xs">
        {berjalan ? (
          <>
            <Progress value={persen} animated aria-label="Progres tugas model" />
            <Group justify="space-between" gap="xs">
              <Text size="xs" c="dimmed">
                {persen}%{tugas.pesan ? ` · ${tugas.pesan}` : ''}
              </Text>
              <Button
                size="xs"
                color="red"
                variant="light"
                loading={batal}
                onClick={() => void batalkan()}
              >
                Batalkan
              </Button>
            </Group>
          </>
        ) : null}
        {tugas.keadaan === 'gagal' ? <Text size="sm">{pesanTugasGagal(tugas)}</Text> : null}
        {!berjalan ? (
          <Group gap="xs">
            {tugas.keadaan === 'selesai' &&
            tugas.jenis === 'banding' &&
            tugas.modelId &&
            tugas.bid ? (
              <Button
                size="xs"
                onClick={() => onLihatHasil(tugas.modelId as string, tugas.bid as string)}
              >
                Lihat hasil
              </Button>
            ) : null}
            <Button size="xs" variant="default" onClick={onTutup}>
              Tutup
            </Button>
          </Group>
        ) : null}
      </Stack>
    </Alert>
  );
}
