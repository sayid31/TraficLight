import { Button, Group, NumberInput, Stack, Switch, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import {
  GalatLatihApi,
  type InfoKlip,
  mulaiFrame,
  pesanGalat,
  type TugasFrame,
} from '~/lib/latih/api';

const ID_MODAL = 'ambil-frame';

function FormFrame({
  klip,
  paksa,
  onMulai,
}: {
  klip: InfoKlip;
  paksa: boolean;
  onMulai: (t: TugasFrame) => void;
}) {
  const [interval, setInterval] = useState<number | string>(2.5);
  const [buang, setBuang] = useState(true);
  const [kirim, setKirim] = useState(false);
  const n = Number(interval);
  const sah = Number.isFinite(n) && n >= 0.5 && n <= 30;
  const perkiraan = sah && klip.durasiDetik ? Math.min(400, Math.ceil(klip.durasiDetik / n)) : null;

  const jalan = async () => {
    setKirim(true);
    try {
      const t = await mulaiFrame(klip.nama, { intervalDetik: n, buangMirip: buang, paksa });
      modals.close(ID_MODAL);
      notifications.show({
        color: 'blue',
        title: 'Ambil frame dimulai',
        message: `Frame dari klip ${klip.nama} sedang diambil.`,
      });
      onMulai(t);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Tidak bisa mengambil frame',
        message: e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'),
      });
    } finally {
      setKirim(false);
    }
  };

  return (
    <Stack gap="sm">
      <NumberInput
        label="Interval (detik)"
        description="Satu frame tiap sekian detik. Rentang 0,5 sampai 30; bawaan 2,5."
        value={interval}
        onChange={setInterval}
        min={0.5}
        max={30}
        step={0.5}
        decimalScale={1}
        inputMode="decimal"
        error={sah ? undefined : 'Isi angka 0,5 sampai 30.'}
      />
      <Switch
        label="Buang frame yang mirip"
        description="Frame hampir sama (jalan sepi) dibuang agar label tidak berulang."
        checked={buang}
        onChange={(e) => setBuang(e.currentTarget.checked)}
      />
      <Text size="sm" c="dimmed">
        {perkiraan !== null
          ? `Perkiraan paling banyak ${perkiraan} frame`
          : 'Paling banyak 400 frame'}{' '}
        dari klip ini.
        {paksa ? ' Frame ditandai hitungan manual dan hanya boleh masuk grup test.' : ''}
      </Text>
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={() => modals.close(ID_MODAL)}>
          Batal
        </Button>
        <Button onClick={() => void jalan()} loading={kirim} disabled={!sah}>
          Ambil Frame
        </Button>
      </Group>
    </Stack>
  );
}

function bukaForm(klip: InfoKlip, paksa: boolean, onMulai: (t: TugasFrame) => void) {
  modals.open({
    modalId: ID_MODAL,
    title: `Ambil frame: ${klip.nama}`,
    children: <FormFrame klip={klip} paksa={paksa} onMulai={onMulai} />,
  });
}

/** Klip biasa: langsung modal interval. Klip hitungan manual (GT): konfirmasi dulu, lalu modal dengan `paksa`. */
export function bukaAmbilFrame(klip: InfoKlip, onMulai: (t: TugasFrame) => void) {
  if (!klip.gt) {
    bukaForm(klip, false, onMulai);
    return;
  }
  modals.openConfirmModal({
    title: 'Ambil frame dari klip hitungan manual?',
    children: (
      <Stack gap="xs">
        <Text size="sm">
          Klip ini dipakai untuk hitungan manual (uji akhir). Frame dari klip ini hanya boleh masuk
          grup TEST, tidak pernah latih atau validasi.
        </Text>
        <Text size="sm">
          Klip tetap disimpan sampai batas umurnya (tidak dihapus otomatis setelah ambil frame).
        </Text>
      </Stack>
    ),
    labels: { confirm: 'Lanjutkan', cancel: 'Batal' },
    onConfirm: () => bukaForm(klip, true, onMulai),
  });
}
