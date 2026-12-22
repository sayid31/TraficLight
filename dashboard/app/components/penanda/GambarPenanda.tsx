/**
 * Gambar satu penanda (zona/garis) dengan react-konva. Dipakai tab Penanda (`KanvasPenanda`) dan sebagai
 * lapisan samar di tab Label (`KanvasLabel`). Hanya klien (konva).
 */

import type { Titik } from '@server/lalin/penanda/operasi';
import { Arrow, Circle, Label, Line, Tag, Text as TeksKonva } from 'react-konva';
import {
  type ItemPenanda,
  type JenisItem,
  panahArah,
  sisiItem,
  type Titik2,
  WARNA_TEPI_ZONA,
} from '~/lib/penanda/kanvas';

export const GAYA: Record<
  JenisItem,
  { warna: string; isi?: string; dash?: number[]; tebal: number }
> = {
  // T4: garis tepi tipis tanpa isian biru; isian nyaris transparan hanya agar area zona tetap bisa diklik/diseret.
  zonaAntrean: { warna: WARNA_TEPI_ZONA, isi: 'rgba(255,255,255,0.02)', tebal: 1.5 },
  garisBerhenti: { warna: '#e03131', tebal: 4 },
  garisMasuk: { warna: '#2f9e44', dash: [10, 6], tebal: 3 },
  areaLain: { warna: '#adb5bd', isi: 'rgba(173,181,189,0.15)', dash: [3, 5], tebal: 2 },
  zonaKeluar: { warna: '#f08c00', isi: 'rgba(240,140,0,0.15)', dash: [8, 4, 2, 4], tebal: 2 },
  garisLain: { warna: '#adb5bd', dash: [3, 5], tebal: 2 },
};

export function GambarItem({
  item,
  acuan,
  pilih,
  datar,
  L,
  bolehEdit,
  titikTerpilih,
}: {
  item: ItemPenanda;
  acuan: { lebar: number; tinggi: number };
  pilih: boolean;
  datar: (p: readonly Titik[]) => number[];
  L: (t: Titik) => Titik2;
  bolehEdit: boolean;
  titikTerpilih: number | null;
}) {
  const g = GAYA[item.jenis];
  const garis = item.bentuk === 'garis';
  const titikBentuk = garis ? item.titik.slice(0, 2) : item.titik;
  const pts = datar(titikBentuk);
  const panah = garis
    ? panahArah(
        { a: item.titik[0] as Titik, b: item.titik[1] as Titik, dari: item.titik[2] as Titik },
        acuan,
      )
    : null;
  const [lx, ly] = garis
    ? L([
        (item.titik[0] as Titik)[0] / 2 + (item.titik[1] as Titik)[0] / 2,
        Math.min((item.titik[0] as Titik)[1], (item.titik[1] as Titik)[1]),
      ])
    : L([
        item.titik.reduce((s, t) => s + t[0], 0) / item.titik.length,
        Math.min(...item.titik.map((t) => t[1])),
      ]);
  const editable = bolehEdit && pilih && !item.bacaSaja;
  return (
    <>
      {pilih && (
        <Line
          points={pts}
          closed={!garis}
          stroke="#ffffff"
          strokeWidth={g.tebal + 4}
          opacity={0.85}
          lineJoin="round"
          lineCap="round"
        />
      )}
      <Line
        points={pts}
        closed={!garis}
        stroke={g.warna}
        strokeWidth={g.tebal}
        fill={g.isi}
        dash={g.dash}
        lineJoin="round"
        lineCap="round"
      />
      {panah && (
        <Arrow
          points={[...L(panah.mulai), ...L(panah.ke)]}
          stroke={g.warna}
          fill={g.warna}
          strokeWidth={3}
          pointerLength={9}
          pointerWidth={9}
        />
      )}
      {garis && (
        <Circle
          x={L(item.titik[2] as Titik)[0]}
          y={L(item.titik[2] as Titik)[1]}
          radius={editable ? 7 : 4}
          fill={editable && titikTerpilih === 2 ? g.warna : '#ffffff'}
          stroke={g.warna}
          strokeWidth={2}
        />
      )}
      <Label x={lx} y={Math.max(0, ly - 20)} opacity={pilih ? 1 : 0.9}>
        <Tag fill="rgba(0,0,0,0.7)" cornerRadius={3} />
        <TeksKonva
          text={`${item.label} · ${item.nama}${item.bacaSaja ? ' (baca saja)' : ''}`}
          fill="#ffffff"
          fontSize={12}
          padding={3}
        />
      </Label>
      {!pilih &&
        !item.bacaSaja &&
        bolehEdit &&
        titikBentuk.map((t, i) => (
          <Circle
            // biome-ignore lint/suspicious/noArrayIndexKey: indeks titik = identitas titik
            key={i}
            x={L(t)[0]}
            y={L(t)[1]}
            radius={3}
            fill={g.warna}
          />
        ))}
      {editable &&
        titikBentuk.map((t, i) => (
          <Circle
            // biome-ignore lint/suspicious/noArrayIndexKey: indeks titik = identitas titik
            key={i}
            x={L(t)[0]}
            y={L(t)[1]}
            radius={7}
            fill={titikTerpilih === i ? g.warna : '#ffffff'}
            stroke={g.warna}
            strokeWidth={2}
          />
        ))}
      {editable &&
        !garis &&
        sisiItem(item).map(([a, b], i) => {
          const [ax, ay] = L(a);
          const [bx, by] = L(b);
          return (
            <Circle
              // biome-ignore lint/suspicious/noArrayIndexKey: indeks sisi = identitas sisi
              key={`m${i}`}
              x={(ax + bx) / 2}
              y={(ay + by) / 2}
              radius={5}
              fill="#ffffff"
              stroke={g.warna}
              strokeWidth={1.5}
              opacity={0.9}
            />
          );
        })}
      {editable &&
        !garis &&
        sisiItem(item).map(([a, b], i) => {
          const [ax, ay] = L(a);
          const [bx, by] = L(b);
          return (
            <TeksKonva
              // biome-ignore lint/suspicious/noArrayIndexKey: indeks sisi = identitas sisi
              key={`p${i}`}
              x={(ax + bx) / 2 - 4}
              y={(ay + by) / 2 - 7}
              text="+"
              fontSize={13}
              fontStyle="bold"
              fill={g.warna}
            />
          );
        })}
    </>
  );
}
