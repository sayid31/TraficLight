/** Pemilih klip GT untuk tab Hitung manual (dipakai bila query `klip` kosong atau tidak valid). */
import { Alert, Badge, Button, Group, Paper, Skeleton, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { daftarKlipGt, pesanGalatGt } from '~/lib/hitung/api';
import type { KlipGt } from '~/lib/hitung/tipe';
import { teksDurasi } from '~/lib/latih/api';

export function PemilihKlipHitung({
  tidakSah,
  onPilih,
}: {
  tidakSah: boolean;
  onPilih(klip: string): void;
}) {
  const [daftar, setDaftar] = useState<KlipGt[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  useEffect(() => {
    let batal = false;
    daftarKlipGt()
      .then((r) => !batal && setDaftar(r))
      .catch((e: unknown) => !batal && setGalat(pesanGalatGt(e)));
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
        Pilih klip hitungan manual (GT) yang akan dihitung kendaraannya.
      </Text>
      {galat && <Alert color="red">{galat}</Alert>}
      {!daftar && !galat && <Skeleton h={100} />}
      {daftar && daftar.length === 0 && (
        <Alert color="blue" title="Belum ada klip hitungan manual">
          Rekam klip dengan opsi hitungan manual di halaman Latih lebih dulu.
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
                  {teksDurasi(k.durasiDetik)} · {k.jumlahSesi} sesi
                </Text>
                {k.terkunci && (
                  <Badge size="xs" color="blue" variant="light">
                    terkunci (sesi aktif)
                  </Badge>
                )}
                {k.codec && !/^h264|avc/i.test(k.codec) && (
                  <Badge size="xs" color="orange" variant="light">
                    codec {k.codec}: mungkin tak bisa diputar
                  </Badge>
                )}
              </Group>
            </div>
            <Button size="sm" variant="light" onClick={() => onPilih(k.nama)}>
              Hitung
            </Button>
          </Group>
        </Paper>
      ))}
    </Stack>
  );
}
