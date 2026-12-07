/** Dialog antre MANUAL (tombol N) pada detik ke-30 satu menit: 7 NumberInput. Nilai manual tidak ditimpa antre otomatis. */
import {
  Button,
  Group,
  Modal,
  NumberInput,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { useEffect, useState } from 'react';
import { perJenisKosong } from '~/lib/hitung/kejadian';
import { JENIS, type PerJenis, type SampelAntre } from '~/lib/hitung/tipe';

export function DialogAntre({
  menit,
  t,
  awal,
  onSimpan,
  onTutup,
}: {
  /** null = tertutup. */
  menit: number | null;
  t: number;
  awal: SampelAntre | null;
  onSimpan(s: SampelAntre): void;
  onTutup(): void;
}) {
  const [nilai, setNilai] = useState<PerJenis>(perJenisKosong());
  const [catatan, setCatatan] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: isian diatur ulang tiap dialog dibuka untuk menit lain
  useEffect(() => {
    setNilai(awal?.perJenis ?? perJenisKosong());
    setCatatan(awal?.catatan ?? '');
  }, [menit]);
  const simpan = () => {
    if (menit === null) return;
    const perJenis = perJenisKosong();
    for (const j of JENIS) {
      const n = Number(nilai[j]);
      perJenis[j] = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    }
    onSimpan({ menit, t, perJenis, ...(catatan.trim() ? { catatan: catatan.trim() } : {}) });
  };
  return (
    <Modal
      opened={menit !== null}
      onClose={onTutup}
      title={`Antrean menit ${menit ?? ''} (detik ke-30)`}
      centered
      closeOnClickOutside={false}
    >
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Video dijeda tepat di detik ke-30. Hitung kendaraan di zona antrean, per jenis. Nilai ini
          menggantikan antre otomatis menit ini (bisa dikembalikan lewat "Pakai turunan").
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
        <TextInput
          label="Catatan (opsional)"
          value={catatan}
          maxLength={200}
          onChange={(e) => setCatatan(e.currentTarget.value)}
        />
        <Group justify="flex-end">
          <Button variant="default" onClick={onTutup}>
            Batal
          </Button>
          <Button onClick={simpan}>Simpan antrean</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
