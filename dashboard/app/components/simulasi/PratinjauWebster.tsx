import { Alert, Group, Loader, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import { KODE_KAKI, type KodeKaki, type RencanaWebster } from '~/lib/simulasi/api';
import { formatAngka, kakiJenuh, NAMA_KAKI } from '~/lib/simulasi/format';

export interface StatusRencana {
  memuat: boolean;
  rencana: RencanaWebster | null;
  jenuh: boolean;
  /** Alasan tidak ada rencana (belok tidak 100, galat server, dll). */
  pesan: string | null;
  /** Y per kaki dari galat LEWAT_JENUH (bila server mengirim). */
  yJenuh?: Record<string, number> | null;
}

function Angka({ label, nilai }: { label: string; nilai: string }) {
  return (
    <Paper withBorder p="xs" radius="md">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600}>{nilai}</Text>
    </Paper>
  );
}

/** Pratinjau rencana Webster: Y per kaki, Y total, siklus, hijau. Perkiraan; PCU placeholder. */
export function PratinjauWebster({ s }: { s: StatusRencana }) {
  const r = s.rencana;
  return (
    <Stack gap="xs">
      <Group gap="xs">
        <Text fw={600}>Pratinjau rencana Webster</Text>
        {s.memuat ? <Loader size="xs" /> : null}
      </Group>
      {s.jenuh ? (
        <Alert color="red" title="Arus melewati kapasitas">
          Y mencapai 1 atau lebih, jadi simulasi tidak bisa dijalankan.{' '}
          {s.yJenuh
            ? `Kurangi arus pada kaki ${kakiJenuh(s.yJenuh)
                .map(
                  (k) =>
                    `${NAMA_KAKI[k as KodeKaki] ?? k} (Y ${formatAngka(s.yJenuh?.[k] ?? 0, 2)})`,
                )
                .join(', ')}.`
            : 'Kurangi arus pada kaki yang terpadat.'}
        </Alert>
      ) : null}
      {s.pesan && !s.jenuh ? (
        <Text size="sm" c="dimmed">
          {s.pesan}
        </Text>
      ) : null}
      {r ? (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
            {KODE_KAKI.map((k) => (
              <Angka key={k} label={`Y kaki ${NAMA_KAKI[k]}`} nilai={formatAngka(r.y[k], 3)} />
            ))}
          </SimpleGrid>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
            {KODE_KAKI.map((k) => (
              <Angka
                key={k}
                label={`Hijau kaki ${NAMA_KAKI[k]}`}
                nilai={`${formatAngka(r.hijauS?.[k] ?? 0, 0)} dtk`}
              />
            ))}
          </SimpleGrid>
          <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">
            <Angka label="Y total" nilai={formatAngka(r.yTotal, 3)} />
            <Angka label="Siklus" nilai={`${formatAngka(r.siklusS, 0)} dtk`} />
          </SimpleGrid>
          {r.dipotong ? (
            <Text size="xs" c="dimmed">
              Siklus dipotong ke batas maksimum.
            </Text>
          ) : null}
          <Text size="xs" c="dimmed">
            Y = arus PCU / 1978 (perkiraan; bobot PCU placeholder).
          </Text>
        </>
      ) : null}
    </Stack>
  );
}
