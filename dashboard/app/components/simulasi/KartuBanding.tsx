import { Badge, Card, Group, SimpleGrid, Stack, Text } from '@mantine/core';
import type { DetailHasil } from '~/lib/simulasi/api';
import {
  algoritmaTerbaik,
  kakiBerlabel,
  kakiKameraBerlabel,
  type RingkasKartu,
  ringkasKartu,
} from '~/lib/simulasi/diagram';
import { formatAngka, NAMA_KAKI, namaAlgoritma } from '~/lib/simulasi/format';

const angka = (v: number | null, d: number, satuan: string) =>
  v == null ? '-' : `${formatAngka(v, d)} ${satuan}`;

function Baris({ k, v }: { k: string; v: string }) {
  return (
    <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
      <Text size="sm" c="dimmed">
        {k}
      </Text>
      <Text size="sm" ta="right">
        {v}
      </Text>
    </Group>
  );
}

/** Kartu per algoritma: tundaan rata-rata (utama), antrean terpanjang, lolos/jam, mutu; baris khusus kaki kamera. */
export function KartuBanding({ hasil }: { hasil: DetailHasil }) {
  const kaki = hasil.skenario.kaki;
  const kamera = kakiKameraBerlabel(kaki);
  const label = kakiBerlabel(kaki);
  const nama = Object.keys(hasil.algoritma);
  const ringkas: Record<string, RingkasKartu> = Object.fromEntries(
    nama.map((n) => [n, ringkasKartu(hasil.algoritma[n], kamera)]),
  );
  const terbaik = algoritmaTerbaik(ringkas);
  return (
    <Stack gap="xs">
      <SimpleGrid cols={{ base: 1, sm: 2, lg: Math.min(4, Math.max(1, nama.length)) }} spacing="sm">
        {nama.map((n) => {
          const r = ringkas[n];
          const kb = kamera ? label.find((l) => l.kode === kamera) : null;
          return (
            <Card key={n} withBorder radius="md" p="sm">
              <Stack gap={6}>
                <Group justify="space-between" gap="xs">
                  <Text fw={700}>{namaAlgoritma(n)}</Text>
                  {terbaik === n ? (
                    <Badge color="green" variant="light" tt="none">
                      tundaan rata-rata terendah, gabungan 4 kaki
                    </Badge>
                  ) : null}
                </Group>
                <div>
                  <Text fz={26} fw={700} lh={1.1}>
                    {angka(r.tundaanRataS, 1, 'dtk')}
                  </Text>
                  <Text size="xs" c="dimmed">
                    tundaan rata-rata (rata-rata sederhana 4 kaki, termasuk kaki hipotesis)
                  </Text>
                </div>
                <Baris k="Antrean terpanjang" v={angka(r.antreanTerpanjangM, 1, 'm')} />
                <Baris k="Lolos per jam (semua kaki)" v={angka(r.lolosPerJam, 0, 'kend/jam')} />
                <Group gap="xs">
                  <Badge color={r.mutuBaik ? 'green' : 'red'} variant="light" tt="none">
                    {r.mutuBaik
                      ? 'mutu baik'
                      : `perlu dicurigai: teleport ${r.teleport}, tabrakan ${r.tabrakan}`}
                  </Badge>
                </Group>
                {r.kamera ? (
                  <Stack
                    gap={2}
                    pt={4}
                    style={{ borderTop: '1px solid var(--mantine-color-default-border)' }}
                  >
                    <Group gap={6}>
                      <Text size="sm" fw={600}>
                        Kaki kamera: {NAMA_KAKI[r.kamera.kode]}
                      </Text>
                      {kb?.label ? (
                        <Badge size="xs" variant="outline" tt="none">
                          {kb.label}
                        </Badge>
                      ) : null}
                    </Group>
                    {kb?.sumber === 'manual' ? (
                      <Text size="xs" c="dimmed">
                        Arus kaki ini diisi manual (dari hitungan), bukan deteksi kamera otomatis.
                      </Text>
                    ) : null}
                    <Baris k="Tundaan" v={angka(r.kamera.tundaanRataS, 1, 'dtk')} />
                    <Baris k="Antrean terpanjang" v={angka(r.kamera.antreanTerpanjangM, 1, 'm')} />
                    <Baris k="Lolos" v={angka(r.kamera.lolosPerJam, 0, 'kend/jam')} />
                  </Stack>
                ) : null}
              </Stack>
            </Card>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
