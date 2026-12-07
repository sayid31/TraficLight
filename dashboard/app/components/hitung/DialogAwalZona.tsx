/** Dialog satu kali: jumlah kendaraan di zona antrean pada detik 0 (per jenis), dasar antre otomatis dari tabel. */
import { Button, Group, Modal, NumberInput, SimpleGrid, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { perJenisKosong } from '~/lib/hitung/kejadian';
import { JENIS, type PerJenis } from '~/lib/hitung/tipe';

export function DialogAwalZona({
  buka,
  awal,
  onSimpan,
  onLewati,
  onBatal,
}: {
  buka: boolean;
  /** Nilai sekarang (untuk "Ubah"); null = belum pernah diisi. */
  awal: PerJenis | null;
  onSimpan(p: PerJenis): void;
  /** Lewati: dianggap 0 (antre turunan bisa meleset). */
  onLewati(): void;
  /** Hanya untuk "Ubah" (isian sudah ada); tanpa ini dialog wajib dijawab. */
  onBatal?: () => void;
}) {
  const [nilai, setNilai] = useState<PerJenis>(perJenisKosong());
  // biome-ignore lint/correctness/useExhaustiveDependencies: isian diatur ulang tiap dialog dibuka
  useEffect(() => {
    if (buka) setNilai(awal ?? perJenisKosong());
  }, [buka]);
  const simpan = () => {
    const p = perJenisKosong();
    for (const j of JENIS) {
      const n = Number(nilai[j]);
      p[j] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    onSimpan(p);
  };
  return (
    <Modal
      opened={buka}
      onClose={() => onBatal?.()}
      title="Isi zona antrean pada detik 0"
      centered
      withCloseButton={!!onBatal}
      closeOnEscape={!!onBatal}
      closeOnClickOutside={false}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Hitung kendaraan yang sudah berada di zona antrean pada detik 0, per jenis. Antrean tiap
          menit lalu dihitung otomatis dari tabel: isi awal + masuk - keluar. Salah hitung satu
          kendaraan akan terbawa ke menit berikutnya.
        </Text>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs">
          {JENIS.map((j, i) => (
            <NumberInput
              key={j}
              label={`${i + 1}. ${j}`}
              min={0}
              max={999}
              allowDecimal={false}
              allowNegative={false}
              value={nilai[j]}
              data-autofocus={i === 0 ? true : undefined}
              onChange={(v) => setNilai((s) => ({ ...s, [j]: Number(v) || 0 }))}
              inputMode="numeric"
              size="md"
            />
          ))}
        </SimpleGrid>
        <Group justify="flex-end">
          {onBatal ? (
            <Button variant="default" onClick={onBatal}>
              Batal
            </Button>
          ) : null}
          <Button variant="default" onClick={onLewati}>
            Lewati (anggap 0)
          </Button>
          <Button onClick={simpan}>Simpan isi awal</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
