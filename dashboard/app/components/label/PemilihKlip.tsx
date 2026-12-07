/** Pemilih klip untuk tab Label (dipakai bila query `klip` kosong atau tidak valid). */
import { Alert, Badge, Button, Group, Paper, Skeleton, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { ambilInfoFrame, type InfoFrameKlip } from '~/lib/latih/api';

export function PemilihKlip({
  tidakSah,
  onPilih,
}: {
  tidakSah: boolean;
  onPilih(klip: string): void;
}) {
  const [daftar, setDaftar] = useState<InfoFrameKlip[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  useEffect(() => {
    let batal = false;
    ambilInfoFrame()
      .then((r) => !batal && setDaftar(r.klip))
      .catch(
        (e: unknown) =>
          !batal && setGalat(e instanceof Error ? e.message : 'Gagal memuat daftar klip.'),
      );
    return () => {
      batal = true;
    };
  }, []);
  return (
    <Stack gap="sm">
      {tidakSah && (
        <Alert color="yellow" title="Nama klip tidak valid">
          Pilih klip dari daftar di bawah.
        </Alert>
      )}
      <Text size="sm" c="dimmed">
        Pilih klip yang frame-nya akan diberi label.
      </Text>
      {galat && <Alert color="red">{galat}</Alert>}
      {!daftar && !galat && <Skeleton h={120} />}
      {daftar && daftar.length === 0 && (
        <Alert color="blue" title="Belum ada klip berframe">
          Rekam klip dan ambil frame-nya di halaman Latih lebih dulu.
        </Alert>
      )}
      {daftar?.map((k) => (
        <Paper key={k.nama} withBorder p="sm" radius="md">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
                {k.nama}
              </Text>
              <Group gap="xs">
                <Text size="xs" c="dimmed">
                  {k.berlabel}/{k.jumlah} berlabel
                </Text>
                {k.gt && (
                  <Badge size="xs" color="grape" variant="light">
                    GT
                  </Badge>
                )}
              </Group>
            </div>
            <Button size="sm" variant="light" onClick={() => onPilih(k.nama)}>
              Beri label
            </Button>
          </Group>
        </Paper>
      ))}
    </Stack>
  );
}
