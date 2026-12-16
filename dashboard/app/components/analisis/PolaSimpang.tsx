import {
  Accordion,
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  ScrollArea,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiInfo, FiRefreshCw } from 'react-icons/fi';
import {
  ambilPola,
  type PolaSimpang as DataPola,
  type HariPola,
  labelKaki,
  PILIHAN_HARI,
  teksGalatPola,
} from '~/lib/simpang/pola';
import { BatangJam } from './BatangJam';
import { KomposisiJam } from './KomposisiJam';
import { StripMacet } from './StripMacet';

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
          <Stack gap={4}>
            <Title order={4}>Pola per jam</Title>
            <Group gap={6} wrap="wrap">
              <Badge variant="light" color="gray" size="sm">
                hitungan mesin, belum dikoreksi
              </Badge>
              <Badge variant="light" color="orange" size="sm">
                indeks macet eksperimental
              </Badge>
              {data && (
                <Badge variant="light" color="blue" size="sm">
                  jam {data.labelZona}
                </Badge>
              )}
            </Group>
          </Stack>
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
  const { cakupan } = data;
  return (
    <Stack gap="md" style={{ opacity: berubah ? 0.6 : 1 }}>
      <Alert
        variant="light"
        color={cakupan.status === 'cukup' ? 'blue' : 'yellow'}
        icon={<FiInfo />}
        p="xs"
      >
        <Text size="sm">{data.kalimat ?? data.alasanTanpaKalimat ?? ''}</Text>
        <Text size="xs" c="dimmed" mt={cakupan.status === 'cukup' && data.kalimat ? 2 : 0}>
          {cakupan.status === 'kosong'
            ? `${cakupan.pesan} Data per jenis kendaraan baru ada sejak 15 Des 2026, jadi grafik di bawah mungkin masih kosong.`
            : cakupan.pesan}
        </Text>
      </Alert>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Stack gap="xs">
          <Judul catatan="Median antarhari, kendaraan masuk per jam. Jam berpola garis = belum ada data cukup, bukan nol.">
            Profil arus per jam
          </Judul>
          <BatangJam profil={data.profil} zona={data.labelZona} jumlahKaki={jumlahKaki} />
        </Stack>
        <Stack gap="xs">
          <Judul catatan="Makin pekat = makin sering macet di jam itu (eksperimental).">
            Jam macet
          </Judul>
          <StripMacet macet={data.macet} zona={data.labelZona} />
          <Text size="xs" c="dimmed">
            Arus saat macet bisa tampak turun karena deteksi bisa kurang dari jumlah sebenarnya,
            terutama motor di antrean padat, jadi profil arus dan jam macet bisa tampak
            bertentangan.
          </Text>
        </Stack>
      </SimpleGrid>

      <Stack gap="xs">
        <Judul catatan="Persen jenis kendaraan masuk per jam; baru tampil bila minimal 200 kendaraan tercatat.">
          Komposisi kendaraan per jam
        </Judul>
        <KomposisiJam komposisi={data.komposisi} zona={data.labelZona} />
      </Stack>

      <Accordion variant="contained" radius="sm">
        <Accordion.Item value="catatan">
          <Accordion.Control>
            <Text size="xs">Catatan dan keterbatasan</Text>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={4}>
              {data.catatan.map((c) => (
                <Text key={c} size="xs" c="dimmed">
                  {c}
                </Text>
              ))}
              <Text size="xs" c="dimmed">
                Ambang indeks macet: macet {data.ambang.macet}, minimal {data.ambang.menitMacet}{' '}
                menit berturut-turut (belum disepakati).
              </Text>
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </Stack>
  );
}
