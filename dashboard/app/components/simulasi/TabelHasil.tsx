import { Alert, Badge, Card, Group, Progress, Stack, Table, Text } from '@mantine/core';
import { type DetailHasil, KODE_KAKI, type MetrikKaki } from '~/lib/simulasi/api';
import {
  angkaMutu,
  formatMetrik,
  METRIK,
  NAMA_KAKI,
  namaAlgoritma,
  PERINGATAN_HASIL,
  teksDurasiUkur,
} from '~/lib/simulasi/format';

interface Baris {
  kaki: string;
  algoritma: string;
  m: MetrikKaki;
}

function kumpulBaris(h: DetailHasil): Baris[] {
  const baris: Baris[] = [];
  for (const k of KODE_KAKI) {
    for (const [alg, data] of Object.entries(h.algoritma)) {
      const m = data.perKaki?.[k];
      if (m) baris.push({ kaki: k, algoritma: alg, m });
    }
  }
  return baris;
}

function BarTundaan({ nilai, maks }: { nilai: number; maks: number }) {
  const v = maks > 0 && Number.isFinite(nilai) ? (nilai / maks) * 100 : 0;
  return <Progress value={v} size="sm" aria-label="Tundaan relatif" />;
}

/** Hasil per kaki x algoritma (rata ± selang 95%) dan penanda mutu. Tabel di desktop, kartu di ponsel. */
export function TabelHasil({ hasil }: { hasil: DetailHasil }) {
  const baris = kumpulBaris(hasil);
  const maks = Math.max(0, ...baris.map((b) => b.m.tundaanRataS?.rata ?? 0));
  const algoritma = Object.keys(hasil.algoritma);
  return (
    <Stack gap="sm">
      <Alert color="yellow" variant="light" title="Baca dengan hati-hati">
        {PERINGATAN_HASIL}
      </Alert>
      <Text size="sm" c="dimmed">
        {hasil.nama} - {algoritma.map(namaAlgoritma).join(', ')} - {hasil.param.jumlahSeed} seed -
        pemanasan {teksDurasiUkur(hasil.param.pemanasanS)}, ukur {teksDurasiUkur(hasil.param.ukurS)}
        . Angka: rata-rata ± setengah lebar selang 95% antarseed.
      </Text>

      <Stack gap="xs">
        <Text fw={600}>Mutu simulasi</Text>
        <Group gap="xs" wrap="wrap">
          {algoritma.map((a) => {
            const mu = hasil.algoritma[a].mutu;
            const tele = angkaMutu(mu?.teleport);
            const tab = angkaMutu(mu?.tabrakan);
            const buruk = tele > 0 || tab > 0;
            return (
              <Badge key={a} color={buruk ? 'red' : 'green'} variant="light" size="lg" tt="none">
                {namaAlgoritma(a)}: teleport {tele}, tabrakan {tab}, selisih kekekalan{' '}
                {angkaMutu(mu?.kekekalanSelisih)}
              </Badge>
            );
          })}
        </Group>
        <Text size="xs" c="dimmed">
          Teleport atau tabrakan di atas 0 berarti hasil perlu dicurigai.
        </Text>
      </Stack>

      <Table.ScrollContainer minWidth={760} visibleFrom="sm">
        <Table withTableBorder striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Kaki</Table.Th>
              <Table.Th>Algoritma</Table.Th>
              {METRIK.map((m) => (
                <Table.Th key={m.kunci}>{m.label}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {baris.map((b) => (
              <Table.Tr key={`${b.kaki}-${b.algoritma}`}>
                <Table.Td>{NAMA_KAKI[b.kaki as keyof typeof NAMA_KAKI]}</Table.Td>
                <Table.Td>{namaAlgoritma(b.algoritma)}</Table.Td>
                {METRIK.map((m) => (
                  <Table.Td key={m.kunci}>
                    {formatMetrik(b.m[m.kunci], m.satuan, m.desimal)}
                    {m.kunci === 'tundaanRataS' ? (
                      <BarTundaan nilai={b.m.tundaanRataS?.rata ?? 0} maks={maks} />
                    ) : null}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>

      <Stack gap="xs" hiddenFrom="sm">
        {baris.map((b) => (
          <Card key={`${b.kaki}-${b.algoritma}`} withBorder radius="md" p="sm">
            <Stack gap={4}>
              <Group justify="space-between" gap="xs">
                <Text fw={600}>Kaki {NAMA_KAKI[b.kaki as keyof typeof NAMA_KAKI]}</Text>
                <Badge variant="light">{namaAlgoritma(b.algoritma)}</Badge>
              </Group>
              <BarTundaan nilai={b.m.tundaanRataS?.rata ?? 0} maks={maks} />
              {METRIK.map((m) => (
                <Group
                  key={m.kunci}
                  justify="space-between"
                  gap="xs"
                  wrap="nowrap"
                  align="flex-start"
                >
                  <Text size="sm" c="dimmed">
                    {m.label}
                  </Text>
                  <Text size="sm" ta="right">
                    {formatMetrik(b.m[m.kunci], m.satuan, m.desimal)}
                  </Text>
                </Group>
              ))}
            </Stack>
          </Card>
        ))}
      </Stack>
      {baris.length === 0 ? (
        <Text size="sm" c="dimmed">
          Hasil ini tidak punya data per kaki (simulasi gagal atau dibatalkan).
        </Text>
      ) : null}
    </Stack>
  );
}
