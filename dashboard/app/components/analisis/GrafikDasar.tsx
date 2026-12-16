import { Popover, Stack, Text } from '@mantine/core';
import type { ReactElement, ReactNode, SVGProps } from 'react';
import { dua } from '~/lib/simpang/pola';

/** Pola garis untuk jam kosong; satu pola bersama di tiap SVG (id unik per grafik). */
export function PolaKosong({ id }: { id: string }) {
  return (
    <defs>
      <pattern
        id={id}
        width="5"
        height="5"
        patternUnits="userSpaceOnUse"
        patternTransform="rotate(45)"
      >
        <line x1="0" y1="0" x2="0" y2="5" stroke="var(--mantine-color-gray-5)" strokeWidth="1.2" />
      </pattern>
    </defs>
  );
}

/** Sumbu jam: label tiap 3 jam. `lebarBatang` dan `x0` dalam satuan viewBox. */
export function LabelJam({ x0, lebarBatang, y }: { x0: number; lebarBatang: number; y: number }) {
  return (
    <>
      {Array.from({ length: 8 }, (_, i) => i * 3).map((j) => (
        <text
          key={j}
          x={x0 + j * lebarBatang + lebarBatang / 2}
          y={y}
          textAnchor="middle"
          fontSize="10"
          fill="var(--mantine-color-dimmed)"
        >
          {dua(j)}
        </text>
      ))}
    </>
  );
}

/** Popover per batang: target SVG yang bisa difokus dan diklik/ditap; isi teks ringkas. */
export function PopoverBatang({
  target,
  judul,
  children,
}: {
  target: ReactElement;
  judul: string;
  children: ReactNode;
}) {
  return (
    <Popover width={240} position="top" withArrow shadow="md" withinPortal>
      <Popover.Target>{target}</Popover.Target>
      <Popover.Dropdown p="xs">
        <Stack gap={2}>
          <Text size="sm" fw={600}>
            {judul}
          </Text>
          {children}
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

export function Baris({ k, v }: { k: string; v: string }) {
  return (
    <Text size="xs">
      <Text span c="dimmed">
        {k}:{' '}
      </Text>
      {v}
    </Text>
  );
}

/**
 * Target interaktif di dalam SVG: bisa difokus dengan papan ketik dan diklik/ditap (Popover.Target menyuntik `ref`
 * dan penangan lewat props). Satu tempat untuk pengecualian lint a11y: elemen `<button>` tidak bisa memuat SVG.
 */
export function BatangFokus(props: SVGProps<SVGGElement>) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: <button> tidak valid di dalam <svg>
    <g tabIndex={0} role="button" style={{ cursor: 'pointer' }} {...props} />
  );
}
