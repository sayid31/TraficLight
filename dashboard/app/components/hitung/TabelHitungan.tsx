/** Penghitung 7 jenis x 3 tipe. Tiap sel adalah tombol: klik menambah 1 untuk jenis dan tipe sel itu. */
import { Box, Button, Table, Text } from '@mantine/core';
import { type Hitungan, jumlahTipe } from '~/lib/hitung/agregasi';
import { WARNA_MODE } from '~/lib/hitung/pintasan';
import { JENIS, type Jenis, LABEL_TIPE, TIPE, type TipeKejadian } from '~/lib/hitung/tipe';

export function TabelHitungan({
  menit,
  total,
  menitAktif,
  onCatat,
  nonaktif,
}: {
  menit: Hitungan;
  total: Hitungan;
  menitAktif: number;
  onCatat(jenis: Jenis, tipe: TipeKejadian): void;
  nonaktif?: boolean;
}) {
  return (
    <Box style={{ overflowX: 'auto' }}>
      <Text size="xs" c="dimmed" mb={4}>
        Klik sel untuk menambah 1 (waktu = posisi video sekarang). Sel: menit {menitAktif} / total.
      </Text>
      <Table withTableBorder verticalSpacing={2} horizontalSpacing={4} fz="sm">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Jenis</Table.Th>
            {TIPE.map((t) => (
              <Table.Th key={t} ta="center">
                {LABEL_TIPE[t]}
              </Table.Th>
            ))}
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {JENIS.map((j, i) => (
            <Table.Tr key={j}>
              <Table.Td style={{ whiteSpace: 'nowrap', textTransform: 'capitalize' }}>
                <Text span fw={700}>
                  {i + 1}
                </Text>{' '}
                {j}
              </Table.Td>
              {TIPE.map((t) => (
                <Table.Td key={t} p={2}>
                  <Button
                    fullWidth
                    variant="light"
                    color={WARNA_MODE[t]}
                    h={{ base: 48, md: 40 }}
                    px={4}
                    disabled={nonaktif}
                    onClick={(e) => {
                      onCatat(j, t);
                      e.currentTarget.blur();
                    }}
                    aria-label={`Catat ${j}, ${LABEL_TIPE[t]}: menit ini ${menit[t][j]}, total ${total[t][j]}`}
                  >
                    {menit[t][j]} / {total[t][j]}
                  </Button>
                </Table.Td>
              ))}
            </Table.Tr>
          ))}
          <Table.Tr fw={700}>
            <Table.Td>Jumlah</Table.Td>
            {TIPE.map((t) => (
              <Table.Td key={t} ta="center">
                {jumlahTipe(menit, t)} / {jumlahTipe(total, t)}
              </Table.Td>
            ))}
          </Table.Tr>
        </Table.Tbody>
      </Table>
    </Box>
  );
}
