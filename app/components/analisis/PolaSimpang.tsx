import {
  ActionIcon,
  Alert,
  Button,
  Group,
  Paper,
  Popover,
  ScrollArea,
  SegmentedControl,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiInfo, FiRefreshCw } from 'react-icons/fi';
import {
  ambilPola,
  analisisPola,
  type PolaSimpang as DataPola,
  type HariPola,
  labelKaki,
  PILIHAN_HARI,
  teksGalatPola,
} from '~/lib/simpang/pola';
import { BatangJam } from './BatangJam';
import { KomposisiJam } from './KomposisiJam';

export interface KakiPilihan {
  kameraId: string;
  arah: string | null;
  nama: string | null;
}

function Judul({ children, catatan }: { children: string; catatan?: string }) {
  return (
    <Stack gap={0}>
      <Title order={5}>{children}</Title>
      {catatan && (
        <Text size="xs" c="dimmed">
          {catatan}
        </Text>
      )}
    </Stack>
  );
}

/**
 * Kartu baris penuh di Layar pantau: pola per jam (jam macet, profil arus, komposisi) dari `sampel_menit`.
 * Hitungan mesin, belum dikoreksi; indeks macet eksperimental. Jam tanpa data cukup dikosongkan (bukan nol).
 */
export function PolaSimpang({
  simpangId,
  kaki,
}: {
  simpangId: string;
  kaki: readonly KakiPilihan[];
}) {
  const [hari, setHari] = useState<HariPola>(7);
  const [pilihKaki, setPilihKaki] = useState<string>('');
  const [data, setData] = useState<DataPola | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [ulang, setUlang] = useState(0);
  const kunciTerakhir = useRef<string | null>(null);

  const kakiAda = pilihKaki === '' || kaki.some((k) => k.kameraId === pilihKaki);
  const kakiAktif = kakiAda ? pilihKaki : '';

  // biome-ignore lint/correctness/useExhaustiveDependencies: `ulang` memicu muat ulang manual
  useEffect(() => {
    const ac = new AbortController();
    // Simpang/rentang/kaki berganti: buang data lama agar tidak tampil sebagai milik pilihan baru. Muat ulang
    // manual (`ulang`) mempertahankan data lama sampai yang baru tiba.
    const kunciMuat = `${simpangId}|${hari}|${kakiAktif}`;
    if (kunciTerakhir.current !== kunciMuat) {
      kunciTerakhir.current = kunciMuat;
      setData(null);
      setGalat(null);
    }
    setMemuat(true);
    ambilPola(simpangId, hari, kakiAktif || null, ac.signal)
      .then((d) => {
        setData(d);
        setGalat(null);
      })
      .catch((e) => {
        if (ac.signal.aborted) return;
        setGalat(teksGalatPola(e));
      })
      .finally(() => {
        if (!ac.signal.aborted) setMemuat(false);
      });
    return () => ac.abort();
  }, [simpangId, hari, kakiAktif, ulang]);

  const muatUlang = useCallback(() => setUlang((n) => n + 1), []);

  return (
    <Paper withBorder radius="md" p="sm" data-testid="pola-simpang">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
          <Group gap={6} wrap="nowrap">
            <Title order={4}>Pola per jam</Title>
            <InfoPola data={data} />
          </Group>
          <Group gap="xs" wrap="wrap" justify="flex-end">
            <ScrollArea type="never" maw="100%">
              <SegmentedControl
                size="xs"
                value={String(hari)}
                onChange={(v) => setHari(Number(v) as HariPola)}
                data={PILIHAN_HARI.map((h) => ({ value: String(h), label: `${h} hari` }))}
                aria-label="Rentang hari"
              />
            </ScrollArea>
            <Button
              size="xs"
              variant="default"
              leftSection={<FiRefreshCw />}
              loading={memuat}
              onClick={muatUlang}
            >
              Muat ulang
            </Button>
          </Group>
        </Group>

        {kaki.length > 1 && (
          <ScrollArea type="never" maw="100%">
            <SegmentedControl
              size="xs"
              value={kakiAktif}
              onChange={setPilihKaki}
              data={[
                { value: '', label: 'Gabungan' },
                ...kaki.map((k) => ({ value: k.kameraId, label: labelKaki(k) })),
              ]}
              aria-label="Gabungan atau tiap kaki"
            />
          </ScrollArea>
        )}

        {galat && (
          <Alert color="red" variant="light" icon={<FiAlertTriangle />}>
            {galat}{' '}
            <Button size="compact-xs" variant="subtle" onClick={muatUlang}>
              Coba lagi
            </Button>
          </Alert>
        )}

        {!data && memuat && (
          <Stack gap="xs">
            <Skeleton h={18} w="60%" />
            <Skeleton h={120} />
          </Stack>
        )}

        {data && <IsiPola data={data} berubah={memuat} jumlahKaki={data.cakupan.kakiDiminta} />}
      </Stack>
    </Paper>
  );
}

export function IsiPola({
  data,
  berubah,
  jumlahKaki,
}: {
  data: DataPola;
  berubah: boolean;
  jumlahKaki: number;
}) {
  const analisis = analisisPola(data.profil, data.cakupan.hariBerdata, data.labelZona);
  // Server mengisi `persen` per jam hanya bila jam itu >= 200 kendaraan; tanpa satu pun jam, komposisi disembunyikan.
  const adaKomposisi = data.komposisi.some((k) => k.persen !== null);
  return (
    <Stack gap="sm" style={{ opacity: berubah ? 0.6 : 1 }}>
      <Text size="sm" fw={500} data-testid="ringkasan-pola">
        {analisis.kalimat ?? analisis.alasan}
      </Text>
      {analisis.cukup && (
        <>
          {analisis.jamSebagian > 0 && (
            <Text size="xs" c="dimmed">
              {analisis.jamSebagian} jam berpola garis karena hanya sebagian kaki yang berdata
              (tidak ditampilkan agar tidak tampak sepi).
            </Text>
          )}
          <BatangJam
            profil={data.profil}
            macet={data.macet}
            padat={analisis.padat}
            zona={data.labelZona}
            jumlahKaki={jumlahKaki}
          />
          {adaKomposisi && (
            <Stack gap="xs">
              <Judul catatan="Persen jenis kendaraan masuk per jam.">
                Komposisi kendaraan per jam
              </Judul>
              <KomposisiJam komposisi={data.komposisi} zona={data.labelZona} />
            </Stack>
          )}
        </>
      )}
    </Stack>
  );
}

/** Satu ikon info: penjelasan angka mesin, indeks macet eksperimental, zona waktu, dan catatan keterbatasan. */
export function InfoPola({ data }: { data: DataPola | null }) {
  return (
    <Popover width={320} position="bottom-start" withArrow shadow="md">
      <Popover.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Tentang angka pola per jam">
          <FiInfo />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown p="xs">
        <Stack gap={4}>
          <Text size="xs">
            Hitungan mesin, belum dikoreksi: angka kendaraan datang dari deteksi kamera dan bisa
            kurang dari jumlah sebenarnya, terutama motor di antrean padat.
          </Text>
          <Text size="xs">
            Garis merah (indeks macet) masih eksperimental; ambangnya belum disepakati.
          </Text>
          {data && <Text size="xs">Semua jam memakai zona waktu {data.labelZona}.</Text>}
          {data?.catatan.map((c) => (
            <Text key={c} size="xs" c="dimmed">
              {c}
            </Text>
          ))}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
