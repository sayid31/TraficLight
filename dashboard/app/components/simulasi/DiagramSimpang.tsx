import type { KodeKaki } from '~/lib/simulasi/api';
import {
  type KakiBerlabel,
  type TahapFase,
  TEKS_LAMPU,
  tahapPada,
  type WarnaLampu,
  warnaLampu,
} from '~/lib/simulasi/diagram';
import { namaAlgoritma } from '~/lib/simulasi/format';

export const WARNA: Record<WarnaLampu, string> = {
  hijau: '#2f9e44',
  kuning: '#f59f00',
  merah: '#e03131',
};

export interface Tata {
  /** Persegi jalan kaki. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pusat kolom teks kaki dan y baris (nama, lencana, lampu). */
  cx: number;
  nama: number;
  lencana: number;
  lampu: number;
}

/** Tata letak kaki dalam viewBox 360x360 (dipakai ulang diagram lampu bayangan di Layar pantau). */
export const TATA: Record<KodeKaki, Tata> = {
  U: { x: 130, y: 0, w: 100, h: 130, cx: 180, nama: 20, lencana: 44, lampu: 94 },
  T: { x: 230, y: 130, w: 130, h: 100, cx: 295, nama: 150, lencana: 174, lampu: 208 },
  S: { x: 130, y: 230, w: 100, h: 130, cx: 180, nama: 340, lencana: 316, lampu: 266 },
  B: { x: 0, y: 130, w: 130, h: 100, cx: 65, nama: 150, lencana: 174, lampu: 208 },
};

const KODE: KodeKaki[] = ['U', 'T', 'S', 'B'];

export function Lampu({ cx, cy, warna }: { cx: number; cy: number; warna: WarnaLampu }) {
  return (
    <g>
      <rect
        x={cx - 42}
        y={cy - 13}
        width={84}
        height={26}
        rx={13}
        fill="var(--mantine-color-body)"
        stroke="var(--mantine-color-default-border)"
      />
      <circle cx={cx - 28} cy={cy} r={8} fill={WARNA[warna]} />
      <text
        x={cx - 14}
        y={cy + 4}
        fontSize={12}
        fontWeight={600}
        fill="var(--mantine-color-text)"
        data-lampu={warna}
      >
        {TEKS_LAMPU[warna]}
      </text>
    </g>
  );
}

export function Lencana({ cx, cy, teks }: { cx: number; cy: number; teks: string }) {
  const w = teks.length * 5.8 + 14;
  return (
    <g>
      <rect
        x={cx - w / 2}
        y={cy - 9}
        width={w}
        height={18}
        rx={9}
        fill="var(--mantine-color-default-hover)"
        stroke="var(--mantine-color-default-border)"
      />
      <text x={cx} y={cy + 4} fontSize={10} textAnchor="middle" fill="var(--mantine-color-text)">
        {teks}
      </text>
    </g>
  );
}

/** Diagram simpang 4 kaki. Lampu tiap kaki bergantung pada tahap aktif di waktu `t`; teks menyertai warna. */
export function DiagramSimpang({
  fase,
  t,
  kaki,
  algoritma,
}: {
  fase: TahapFase[];
  t: number;
  kaki: KakiBerlabel[];
  algoritma: string;
}) {
  const tahap = tahapPada(fase, t);
  const warna = KODE.map((_, i) => warnaLampu(i, tahap));
  const ringkas = KODE.map((k, i) => `${kaki[i]?.nama ?? k} ${TEKS_LAMPU[warna[i]]}`).join(', ');
  return (
    <svg
      viewBox="0 0 360 360"
      width="100%"
      role="img"
      aria-label={`Diagram simpang, algoritma ${namaAlgoritma(algoritma)}. Lampu: ${ringkas}.`}
      style={{ display: 'block', maxWidth: 420, margin: '0 auto' }}
    >
      <rect x={130} y={130} width={100} height={100} fill="var(--mantine-color-default-hover)" />
      {KODE.map((k, i) => {
        const tt = TATA[k];
        const kb = kaki[i];
        return (
          <g key={k}>
            <rect
              x={tt.x}
              y={tt.y}
              width={tt.w}
              height={tt.h}
              fill="var(--mantine-color-default-hover)"
              stroke="var(--mantine-color-dimmed)"
              strokeWidth={2}
              strokeDasharray={kb?.hipotesis ? '7 5' : undefined}
            />
            <text
              x={tt.cx}
              y={tt.nama + 4}
              fontSize={13}
              fontWeight={700}
              textAnchor="middle"
              fill="var(--mantine-color-text)"
            >
              {kb?.nama ?? k}
            </text>
            {kb?.label ? <Lencana cx={tt.cx} cy={tt.lencana} teks={kb.label} /> : null}
            <Lampu cx={tt.cx} cy={tt.lampu} warna={warna[i]} />
          </g>
        );
      })}
    </svg>
  );
}
