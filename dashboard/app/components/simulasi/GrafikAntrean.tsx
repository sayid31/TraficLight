import { Group, Stack, Table, Text } from '@mantine/core';
import { type DeretHasil, KODE_KAKI } from '~/lib/simulasi/api';
import {
  durasiDeret,
  formatWaktu,
  type KakiBerlabel,
  maksSumbuY,
  potongSeri,
  ringkasAntrean,
  titikPolyline,
} from '~/lib/simulasi/diagram';
import { formatAngka, NAMA_KAKI, namaAlgoritma } from '~/lib/simulasi/format';

const WARNA_KAKI = { U: '#1c7ed6', T: '#e8590c', S: '#7048e8', B: '#0b7285' } as const;
const KOTAK = { x: 38, y: 10, w: 350, h: 180 };

/** Grafik antrean (m) per kaki dari satu seed. Nilai kosong (null) menjadi celah di garis. */
export function GrafikAntrean({
  deret,
  algoritma,
  kaki,
  t,
}: {
  deret: DeretHasil;
  algoritma: string;
  kaki: KakiBerlabel[];
  t: number;
}) {
  const durasi = durasiDeret(deret);
  const maks = maksSumbuY(deret);
  const ringkas = ringkasAntrean(deret);
  const langkahTick = durasi <= 1800 ? 300 : 600;
  const tick: number[] = [];
  for (let s = 0; s <= durasi; s += langkahTick) tick.push(s);
  const xt = KOTAK.x + (durasi > 0 ? Math.min(t / durasi, 1) : 0) * KOTAK.w;
  const teksKaki = KODE_KAKI.map((k) => {
    const r = ringkas[k];
    return r
      ? `${NAMA_KAKI[k]}: rata-rata ${formatAngka(r.rata)} m, puncak ${formatAngka(r.puncak)} m`
      : `${NAMA_KAKI[k]}: tanpa data`;
  });
  const aria = `Grafik antrean per kaki, algoritma ${namaAlgoritma(algoritma)}, satu seed. ${teksKaki.join('; ')}.`;
  return (
    <Stack gap="xs" w="100%">
      <svg
        viewBox="0 0 400 230"
        width="100%"
        role="img"
        aria-label={aria}
        style={{ display: 'block' }}
      >
        {[0, maks / 2, maks].map((v) => {
          const y = KOTAK.y + KOTAK.h - (v / maks) * KOTAK.h;
          return (
            <g key={v}>
              <line
                x1={KOTAK.x}
                x2={KOTAK.x + KOTAK.w}
                y1={y}
                y2={y}
                stroke="var(--mantine-color-default-border)"
              />
              <text
                x={KOTAK.x - 5}
                y={y + 4}
                fontSize={10}
                textAnchor="end"
                fill="var(--mantine-color-dimmed)"
              >
                {formatAngka(v, 0)}
              </text>
            </g>
          );
        })}
        {tick.map((s) => {
          const x = KOTAK.x + (durasi > 0 ? s / durasi : 0) * KOTAK.w;
          return (
            <text
              key={s}
              x={x}
              y={KOTAK.y + KOTAK.h + 16}
              fontSize={10}
              textAnchor="middle"
              fill="var(--mantine-color-dimmed)"
            >
              {formatWaktu(s)}
            </text>
          );
        })}
        <text x={KOTAK.x} y={226} fontSize={10} fill="var(--mantine-color-dimmed)">
          Sumbu tegak: antrean (m). Sumbu datar: waktu ukur (m:ss).
        </text>
        {KODE_KAKI.map((k, i) =>
          titikPolyline(
            potongSeri(deret.antreanM[k] ?? [], deret.langkahS, durasi),
            deret.langkahS,
            durasi,
            maks,
            KOTAK,
          ).map((p, j) => (
            <polyline
              // biome-ignore lint/suspicious/noArrayIndexKey: segmen berurutan tanpa id lain
              key={`${k}-${j}`}
              points={p}
              fill="none"
              stroke={WARNA_KAKI[k]}
              strokeWidth={2}
              strokeDasharray={kaki[i]?.hipotesis ? '6 4' : undefined}
              strokeLinejoin="round"
            />
          )),
        )}
        <line
          x1={xt}
          x2={xt}
          y1={KOTAK.y}
          y2={KOTAK.y + KOTAK.h}
          stroke="var(--mantine-color-text)"
          strokeWidth={1}
        />
      </svg>
      <Group gap="md" wrap="wrap">
        {KODE_KAKI.map((k, i) => (
          <Group key={k} gap={6} wrap="nowrap">
            <svg width="22" height="8" aria-hidden="true">
              <line
                x1="0"
                x2="22"
                y1="4"
                y2="4"
                stroke={WARNA_KAKI[k]}
                strokeWidth="3"
                strokeDasharray={kaki[i]?.hipotesis ? '6 4' : undefined}
              />
            </svg>
            <Text size="xs">
              {NAMA_KAKI[k]}
              {kaki[i]?.label ? ` (${kaki[i].label})` : ''}
            </Text>
          </Group>
        ))}
      </Group>
      <Table.ScrollContainer minWidth={0}>
        <Table withTableBorder verticalSpacing={2} fz="xs">
          <Table.Caption>
            Ringkasan antrean per kaki, algoritma {namaAlgoritma(algoritma)}, satu seed
          </Table.Caption>
          <Table.Thead>
            <Table.Tr>
              <Table.Th scope="col">Kaki</Table.Th>
              <Table.Th scope="col">Rata-rata (m)</Table.Th>
              <Table.Th scope="col">Puncak (m)</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {KODE_KAKI.map((k) => (
              <Table.Tr key={k}>
                <Table.Td fw={600}>{NAMA_KAKI[k]}</Table.Td>
                <Table.Td>{ringkas[k] ? formatAngka(ringkas[k].rata) : 'tanpa data'}</Table.Td>
                <Table.Td>{ringkas[k] ? formatAngka(ringkas[k].puncak) : '-'}</Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
    </Stack>
  );
}
