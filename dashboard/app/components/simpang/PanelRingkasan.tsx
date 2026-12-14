import {
  ActionIcon,
  Badge,
  Group,
  Paper,
  Popover,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Tooltip,
} from '@mantine/core';
import { FiInfo } from 'react-icons/fi';
import { NAMA_TINGKAT, type RingkasanPantau, type TingkatMacet } from '~/lib/simpang/api';
import {
  type BarisKakiTabel,
  barisKaki,
  lamaMacet,
  nilai,
  ringkasKosong,
  type StatusKaki,
  teksAmbang,
  warnaTingkat,
} from '~/lib/simpang/layar';

export const CATATAN_PCU = 'Perkiraan, bobot PCU placeholder (bukan nilai resmi).';

const WARNA_STATUS: Record<StatusKaki, string> = {
  gagal: 'red',
  basi: 'orange',
  celah: 'yellow',
  ok: 'green',
};

/** Satu angka KPI berlabel. Nilai kosong tampil "—" (alasan diringkas satu baris di atas, bukan per metrik). */
function Kpi({
  judul,
  teks,
  kosong,
  catatan,
}: {
  judul: string;
  teks: string;
  kosong: boolean;
  catatan?: string;
}) {
  return (
    <div style={{ minWidth: 0 }}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600} style={{ whiteSpace: 'nowrap' }}>
        {judul}
      </Text>
      <Text fw={700} fz={{ base: 20, md: 24 }} lh={1.2} c={kosong ? 'dimmed' : undefined}>
        {teks}
      </Text>
      {catatan && (
        <Text size="xs" c="dimmed">
          {catatan}
        </Text>
      )}
    </div>
  );
}

export function LencanaTingkat({
  tingkat,
  alasan,
  size,
}: {
  tingkat: TingkatMacet | null;
  alasan?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  if (!tingkat)
    return (
      <Tooltip label={alasan ?? 'Belum ada data.'} multiline w={260}>
        <Badge color="gray" variant="light" size={size}>
          Tingkat —
        </Badge>
      </Tooltip>
    );
  return (
    <Badge color={warnaTingkat(tingkat)} variant="filled" size={size}>
      {NAMA_TINGKAT[tingkat]}
    </Badge>
  );
}

/** KPI simpang 2x2 (tingkat, kendaraan/jam, indeks, lama macet) + satu baris ringkas bila belum ada angka. */
export function KpiSimpang({ data }: { data: RingkasanPantau }) {
  const i = data.indeks;
  const kosong = ringkasKosong(data);
  const kend = nilai(data.arus.kendaraanPerJam);
  const idx = nilai(i.nilai);
  const lama = lamaMacet(i.lamaMacetMenit);
  return (
    <Paper withBorder radius="md" p="sm">
      <Stack gap="xs">
        <Group justify="space-between" gap="xs" wrap="wrap">
          <Text fw={700}>Ringkasan simpang</Text>
          <Group gap={4} wrap="wrap">
            {i.kakiMacetParah > 0 && (
              <Badge color="red" variant="light">
                {i.kakiMacetParah} kaki macet parah
              </Badge>
            )}
            {data.basi && (
              <Badge color="orange" variant="light">
                Basi
              </Badge>
            )}
          </Group>
        </Group>
        <SimpleGrid cols={2} spacing="sm">
          <div style={{ minWidth: 0 }}>
            <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
              Tingkat
            </Text>
            <div style={{ paddingTop: 4 }}>
              <LencanaTingkat
                tingkat={i.tingkat}
                alasan={data.kakiBerdata === 0 ? 'Belum ada kaki berdata.' : null}
                size="lg"
              />
            </div>
          </div>
          <Kpi judul="Kend/jam" teks={kend.teks} kosong={kend.kosong} />
          <Kpi judul="Indeks" teks={idx.teks} kosong={idx.kosong} catatan="0-100, eksperimental" />
          <Kpi judul="Lama macet" teks={lama.teks} kosong={lama.kosong} />
        </SimpleGrid>
        <Text size="xs" c="dimmed">
          {kosong ?? `${data.kakiBerdata} dari ${data.jumlahKaki} kaki berdata.`}
        </Text>
      </Stack>
    </Paper>
  );
}

function StatusKakiLencana({ b }: { b: BarisKakiTabel }) {
  const lencana = (
    <Badge size="sm" variant="light" color={WARNA_STATUS[b.status]}>
      {b.teksStatus}
    </Badge>
  );
  return b.alasanStatus ? (
    <Tooltip
      label={b.alasanStatus}
      multiline
      w={260}
      events={{ hover: true, focus: true, touch: true }}
    >
      {lencana}
    </Tooltip>
  ) : (
    lencana
  );
}

/** Detail per kaki di Popover (ikon i): PCU/jam, total jam ini, komposisi, celah rekaman, catatan antrean. */
function DetailKaki({ b }: { b: BarisKakiTabel }) {
  const d = b.detail;
  return (
    <Popover width={280} position="bottom-end" withArrow shadow="md">
      <Popover.Target>
        <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Detail ${b.judul}`}>
          <FiInfo />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap={4}>
          <Text size="sm" fw={600}>
            {b.judul}
          </Text>
          <Text size="xs">
            PCU/jam: {d.pcuPerJam} (placeholder
            {d.sumberPcu === 'perkiraan-zona' ? ', perkiraan dari kendaraan di zona' : ''})
          </Text>
          <Text size="xs">
            Total jam ini: {d.totalJamIni}
            {d.cakupanMenit !== null ? ` (tercakup ${d.cakupanMenit} mnt)` : ''}
          </Text>
          <Text size="xs">
            Komposisi (kendaraan di zona, 5 mnt):{' '}
            {d.komposisi.length > 0
              ? d.komposisi.join(', ')
              : `— ${d.alasanKomposisi ?? 'Belum ada data.'}`}
          </Text>
          {d.komposisiArus.length > 0 && (
            <Text size="xs">
              Komposisi arus masuk (15 mnt
              {d.cakupanArus === 'sebagian' ? ', sebagian data' : ''}): {d.komposisiArus.join(', ')}
              {d.masukSisi !== null ? `; lewat sisi zona ${d.masukSisi}` : ''}
            </Text>
          )}
          {d.celahDetik > 0 && (
            <Text size="xs">Rekaman sempat putus ±{d.celahDetik} detik; arus perkiraan kasar.</Text>
          )}
          {b.alasanStatus && b.status !== 'celah' && <Text size="xs">{b.alasanStatus}</Text>}
          <Text size="xs" c="dimmed">
            Antrean: {d.antreanCatatan}.
          </Text>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * Tabel kaki: satu baris per kaki (desktop >= sm, `Table.ScrollContainer` untuk layar sempit) dan kartu mini
 * (ponsel < sm; judul + Tingkat/Kend/Antrean) sesuai aturan tabel >= 4 kolom di CLAUDE.md.
 */
export function TabelKaki({ data }: { data: RingkasanPantau }) {
  if (data.kaki.length === 0)
    return (
      <Paper withBorder radius="md" p="md">
        <Text size="sm" c="dimmed" ta="center">
          Simpang ini belum punya kaki.
        </Text>
      </Paper>
    );
  const baris = barisKaki(data.kaki);
  return (
    <>
      <Paper withBorder radius="md" p="xs" visibleFrom="sm">
        <Table.ScrollContainer minWidth={720} type="native">
          <Table verticalSpacing="xs" horizontalSpacing="sm" highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Kaki</Table.Th>
                <Table.Th>Tingkat</Table.Th>
                <Table.Th ta="right">Kend/jam</Table.Th>
                <Table.Th ta="right">Antrean</Table.Th>
                <Table.Th ta="right">Indeks</Table.Th>
                <Table.Th ta="right">Lama macet</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th w={40} aria-label="Detail" />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {baris.map((b) => (
                <Table.Tr key={b.kameraId}>
                  <Table.Td style={{ overflowWrap: 'anywhere' }}>
                    <Text size="sm" fw={600}>
                      {b.judul}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <LencanaTingkat tingkat={b.tingkat} alasan={b.alasanTingkat} size="sm" />
                  </Table.Td>
                  <Table.Td ta="right">{b.kendPerJam}</Table.Td>
                  <Table.Td ta="right">{b.antrean}</Table.Td>
                  <Table.Td ta="right">{b.indeks}</Table.Td>
                  <Table.Td ta="right">{b.lamaMacet}</Table.Td>
                  <Table.Td>
                    <StatusKakiLencana b={b} />
                  </Table.Td>
                  <Table.Td>
                    <DetailKaki b={b} />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Paper>
      <Stack gap="xs" hiddenFrom="sm">
        {baris.map((b) => (
          <Paper key={b.kameraId} withBorder radius="md" p="sm">
            <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
              <Text size="sm" fw={600} style={{ minWidth: 0, flex: 1, overflowWrap: 'anywhere' }}>
                {b.judul}
              </Text>
              <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
                {b.status !== 'ok' && <StatusKakiLencana b={b} />}
                <DetailKaki b={b} />
              </Group>
            </Group>
            <SimpleGrid cols={3} spacing="xs" mt={6}>
              <div>
                <Text size="xs" c="dimmed">
                  Tingkat
                </Text>
                <LencanaTingkat tingkat={b.tingkat} alasan={b.alasanTingkat} size="sm" />
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  Kend/jam
                </Text>
                <Text size="sm" fw={600}>
                  {b.kendPerJam}
                </Text>
              </div>
              <div>
                <Text size="xs" c="dimmed">
                  Antrean
                </Text>
                <Text size="sm" fw={600}>
                  {b.antrean}
                </Text>
              </div>
            </SimpleGrid>
          </Paper>
        ))}
      </Stack>
    </>
  );
}

/** Footer satu baris (kecil) + Popover "Ambang dan catatan". */
export function FooterCatatan({ data }: { data: RingkasanPantau }) {
  return (
    <Group gap="xs" wrap="wrap" align="center">
      <Text size="xs" c="dimmed" style={{ minWidth: 0, flex: '1 1 260px' }}>
        Simulasi, hitungan mesin (bukan hitungan manual). PCU placeholder. Antrean = persen pita,
        bukan meter.
      </Text>
      <Popover width={320} position="top-end" withArrow shadow="md">
        <Popover.Target>
          <ActionIcon variant="subtle" color="gray" size="sm" aria-label="Ambang dan catatan">
            <FiInfo />
          </ActionIcon>
        </Popover.Target>
        <Popover.Dropdown>
          <Stack gap={4}>
            <Text size="sm" fw={600}>
              Ambang dan catatan
            </Text>
            <Text size="xs">{CATATAN_PCU} Hitungan mesin, bukan hitungan manual.</Text>
            <Text size="xs">{teksAmbang(data.ambang)}</Text>
            {data.catatan.map((c) => (
              <Text key={c} size="xs">
                {c}
              </Text>
            ))}
          </Stack>
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}
