import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  Stack,
  Switch,
  Table,
  Text,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useEffect, useMemo, useState } from 'react';
import { FiDownload } from 'react-icons/fi';
import { teksTanggalWaktu } from '~/lib/cctv/api';
import {
  buatDataset,
  type DaftarGrup,
  GalatLatihApi,
  type InfoDataset,
  type InfoGrup,
  PERAN_LABEL,
  type PeranGrup,
  pesanGalat,
  type RingkasanDataset,
  teksUkuran,
  URL_UNDUH_DATASET,
} from '~/lib/latih/api';

const pesanDari = (e: unknown) => (e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'));
const MIN_TEST = 50;

interface Props {
  grup: DaftarGrup | null;
  dataset: InfoDataset | null;
  sibuk: boolean;
  onUbah: () => void;
}

function opsiPeran(g: InfoGrup) {
  return (Object.keys(PERAN_LABEL) as PeranGrup[]).map((p) => ({
    value: p,
    label: PERAN_LABEL[p],
    disabled: g.gt && (p === 'latih' || p === 'val'),
  }));
}

export function Ringkasan({ r }: { r: RingkasanDataset }) {
  const splits = ['train', 'val', 'test'] as const;
  return (
    <Stack gap="xs" data-testid="ringkasan-dataset">
      <Box style={{ overflowX: 'auto' }}>
        <Table verticalSpacing="xs" striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Kelas</Table.Th>
              {splits.map((s) => (
                <Table.Th key={s}>{s}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            <Table.Tr>
              <Table.Td fw={600}>Gambar</Table.Td>
              {splits.map((s) => (
                <Table.Td key={s}>{r.split[s]?.gambar ?? 0}</Table.Td>
              ))}
            </Table.Tr>
            {r.kelas.map((k) => (
              <Table.Tr key={k}>
                <Table.Td>{k}</Table.Td>
                {splits.map((s) => {
                  const n = r.kotak_per_kelas[s]?.[k] ?? 0;
                  const lemah = s === 'test' && n < MIN_TEST;
                  return (
                    <Table.Td key={s} c={lemah ? 'orange' : undefined} fw={lemah ? 600 : undefined}>
                      {n}
                    </Table.Td>
                  );
                })}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Box>
      <Text size="xs" c="dimmed">
        Angka kelas = jumlah kotak. Oranye = kurang dari {MIN_TEST} contoh di test.
        {r.indonesia_vehicle_v1
          ? ` Indonesia Vehicle v1 dipakai ${r.indonesia_vehicle_v1.dipakai} gambar (hanya train).`
          : ''}
        {r.frame_gt_di_test ? ` ${r.frame_gt_di_test} frame hitungan manual ada di test.` : ''}
      </Text>
      {(r.peringatan ?? []).length > 0 ? (
        <Alert color="orange" variant="light" title="Peringatan">
          <Stack gap={2}>
            {(r.peringatan ?? []).map((p) => (
              <Text size="sm" key={p}>
                {p}
              </Text>
            ))}
          </Stack>
        </Alert>
      ) : null}
    </Stack>
  );
}

/** Bagian 4: peran tiap grup, buat dataset.zip, ringkasan, unduh. */
export function DatasetPanel({ grup, dataset, sibuk, onUbah }: Props) {
  const [peran, setPeran] = useState<Record<string, PeranGrup>>({});
  const [rasio, setRasio] = useState<number | string>(0.3);
  const [indonesia, setIndonesia] = useState(false);
  const [buat, setBuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  const daftar = useMemo(() => grup?.grup ?? [], [grup]);
  useEffect(() => {
    setPeran((lama) => {
      const baru: Record<string, PeranGrup> = {};
      for (const g of daftar) baru[g.grup] = lama[g.grup] ?? g.peranUsulan;
      return baru;
    });
  }, [daftar]);

  const pythonMati = grup !== null && !grup.pythonSiap;
  const nRasio = Number(rasio);
  const rasioSah = Number.isFinite(nRasio) && nRasio >= 0 && nRasio <= 0.9;
  const adaIndonesia = (grup?.indonesia.ada ?? 0) > 0;
  const nLatih = Object.values(peran).filter((p) => p === 'latih').length;
  const nVal = Object.values(peran).filter((p) => p === 'val').length;
  const nTest = Object.values(peran).filter((p) => p === 'test').length;
  const nOto = Object.values(peran).filter((p) => p === 'otomatis').length;
  const cukup = daftar.length >= 3;
  const alasanMati = pythonMati
    ? 'Alat dataset belum siap di server.'
    : !cukup
      ? 'Butuh minimal 3 grup berlabel (latih, val, test). Label lebih banyak klip dari jam berbeda.'
      : !rasioSah
        ? 'Maks rasio harus 0 sampai 0,9.'
        : sibuk
          ? 'Tunggu tugas yang sedang berjalan selesai.'
          : null;

  const jalankan = async () => {
    setBuat(true);
    setGalat(null);
    try {
      const r = await buatDataset({
        peranGrup: peran,
        maksRasio: nRasio,
        pakaiIndonesia: indonesia,
      });
      notifications.show({
        color: 'green',
        title: 'Dataset dibuat',
        message: `${teksUkuran(r.zipByte)}. Unduh lalu unggah ke Colab.`,
      });
      onUbah();
    } catch (e) {
      setGalat(pesanDari(e));
      notifications.show({ color: 'red', title: 'Gagal membuat dataset', message: pesanDari(e) });
    } finally {
      setBuat(false);
    }
  };

  const konfirmasi = () =>
    modals.openConfirmModal({
      title: 'Buat dataset?',
      children: (
        <Stack gap="xs">
          <Text size="sm">
            Pembagian grup dicatat di ringkasan dan audit. Jangan mengubah pembagian setelah melihat
            skor model (supaya hasil uji tetap jujur).
          </Text>
          {dataset?.ada ? <Text size="sm">dataset.zip yang sudah ada akan diganti.</Text> : null}
        </Stack>
      ),
      labels: { confirm: 'Buat Dataset', cancel: 'Batal' },
      onConfirm: () => void jalankan(),
    });

  const pilih = (g: InfoGrup) => (
    <Select
      aria-label={`Peran grup ${g.grup}`}
      data={opsiPeran(g)}
      value={peran[g.grup] ?? g.peranUsulan}
      onChange={(v) => v && setPeran((p) => ({ ...p, [g.grup]: v as PeranGrup }))}
      allowDeselect={false}
      comboboxProps={{ withinPortal: true }}
      w={{ base: '100%', sm: 170 }}
    />
  );

  return (
    <Stack gap="md">
      {pythonMati ? (
        <Alert color="orange" variant="light" title="Alat dataset belum siap">
          {grup?.pythonMasalah}
        </Alert>
      ) : null}

      {daftar.length === 0 ? (
        <Paper withBorder p="lg" radius="md" data-testid="grup-kosong">
          <Text size="sm" c="dimmed" ta="center">
            Belum ada frame berlabel. Unggah hasil label di bagian Label; grup (tanggal dan jam
            rekam) muncul di sini.
          </Text>
        </Paper>
      ) : (
        <>
          <Stack gap="xs" hiddenFrom="sm">
            {daftar.map((g) => (
              <Paper key={g.grup} withBorder p="sm" radius="md">
                <Stack gap={6}>
                  <Group gap="xs">
                    <Text size="sm" fw={600}>
                      {g.grup}
                    </Text>
                    {g.gt ? (
                      <Badge color="grape" variant="light">
                        Hitungan manual
                      </Badge>
                    ) : null}
                  </Group>
                  <Text size="xs" c="dimmed">
                    {g.frame} frame, {g.kotak} kotak
                  </Text>
                  {pilih(g)}
                </Stack>
              </Paper>
            ))}
          </Stack>
          <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
            <Table verticalSpacing="xs" striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Grup (tanggal-jam)</Table.Th>
                  <Table.Th>Frame</Table.Th>
                  <Table.Th>Kotak</Table.Th>
                  <Table.Th>Klip</Table.Th>
                  <Table.Th>Peran</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {daftar.map((g) => (
                  <Table.Tr key={g.grup}>
                    <Table.Td>
                      {g.grup}{' '}
                      {g.gt ? (
                        <Badge color="grape" variant="light">
                          Hitungan manual
                        </Badge>
                      ) : null}
                    </Table.Td>
                    <Table.Td>{g.frame}</Table.Td>
                    <Table.Td>{g.kotak}</Table.Td>
                    <Table.Td>{g.klip.length}</Table.Td>
                    <Table.Td>{pilih(g)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Box>
          <Text size="xs" c="dimmed">
            Dipilih: {nLatih} latih, {nVal} validasi, {nTest} test, {nOto} otomatis. Grup berisi
            klip hitungan manual hanya boleh test atau tidak dipakai. "Otomatis" dibagi
            deterministik (seed tetap); tentukan sendiri bila ingin pasti.
          </Text>
        </>
      )}

      <Group align="flex-start" gap="lg">
        <NumberInput
          label="Maks rasio Indonesia Vehicle v1"
          description="Porsi maksimal gambar tambahan di train (0,3 = 30%)."
          value={rasio}
          onChange={setRasio}
          min={0}
          max={0.9}
          step={0.1}
          decimalScale={2}
          inputMode="decimal"
          disabled={!indonesia}
          error={rasioSah ? undefined : 'Isi angka 0 sampai 0,9.'}
          w={{ base: '100%', sm: 260 }}
        />
        <Switch
          label="Pakai Indonesia Vehicle v1"
          description={
            adaIndonesia
              ? 'Tambahan 4 kelas (motor, mobil, bus, truk), hanya masuk train.'
              : 'Belum diatur: isi LATIH_INDONESIA di server (folder dipisah titik koma).'
          }
          checked={indonesia}
          onChange={(e) => setIndonesia(e.currentTarget.checked)}
          disabled={!adaIndonesia}
        />
      </Group>

      <Group>
        <Button onClick={konfirmasi} loading={buat} disabled={alasanMati !== null}>
          Buat Dataset
        </Button>
        {alasanMati ? (
          <Text size="xs" c="dimmed">
            {alasanMati}
          </Text>
        ) : null}
      </Group>
      {galat ? (
        <Alert color="red" variant="light" title="Dataset gagal dibuat">
          {galat}
        </Alert>
      ) : null}

      <Stack gap="xs">
        <Text size="sm" fw={600}>
          Dataset terakhir
        </Text>
        {dataset?.ada && dataset.zip ? (
          <>
            <Group gap="sm">
              <Text size="sm">
                dataset.zip, {teksUkuran(dataset.zip.ukuranByte)}, dibuat{' '}
                {teksTanggalWaktu(dataset.zip.dibuat)}.
              </Text>
              <Button
                component="a"
                href={URL_UNDUH_DATASET}
                download="dataset.zip"
                leftSection={<FiDownload />}
                variant="light"
                size="xs"
              >
                Unduh dataset.zip
              </Button>
            </Group>
            {dataset.ringkasan ? <Ringkasan r={dataset.ringkasan} /> : null}
          </>
        ) : (
          <Paper withBorder p="lg" radius="md" data-testid="dataset-kosong">
            <Text size="sm" c="dimmed" ta="center">
              Belum ada dataset. Pilih peran grup lalu klik "Buat Dataset".
            </Text>
          </Paper>
        )}
      </Stack>
    </Stack>
  );
}
