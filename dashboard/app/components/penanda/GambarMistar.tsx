/**
 * Pratinjau pita 10 m berwarna tingkat macet di kanvas editor (T2b), dengan react-konva. Hanya klien. Geometri dan
 * warna dari `rencanaMistar` (murni, diuji). Bagian di luar titik acuan terjauh digambar putus-putus bertanda `*`
 * (perkiraan). Kaki dengan mistar aktif memperlihatkan titik acuannya.
 */

import { kalibrasiSah } from '@server/lalin/kalibrasi';
import type { KonfigKamera } from '@server/lalin/konfig';
import { ambangEfektif, WARNA_TINGKAT, warnaTingkatRgba } from '@server/lalin/tingkat-meter';
import { Fragment as Fragmen, useMemo } from 'react';
import { Circle, Line, Text as TeksKonva } from 'react-konva';
import {
  geometriDariKaki,
  JARAK_LABEL_MIN_PX,
  type LabelPita,
  rencanaLabelPita,
  rencanaMistar,
} from '~/lib/penanda/mistar';
import { rencanaKalibrasi } from '~/lib/penanda/pita-kalibrasi';

type P = readonly [number, number];

/** Teks transparan berpusat di (x, y): putih bertepi gelap tipis, tanpa kotak, supaya garis di bawahnya tetap tampak. */
export function TeksTempel({
  x,
  y,
  teks,
  font,
}: {
  x: number;
  y: number;
  teks: string;
  font: number;
}) {
  const lebar = 120;
  return (
    <TeksKonva
      x={x}
      y={y}
      offsetX={lebar / 2}
      offsetY={font / 2}
      width={lebar}
      height={font}
      align="center"
      verticalAlign="middle"
      text={teks}
      fontSize={font}
      fontStyle="bold"
      fill="rgba(255,255,255,0.95)"
      stroke="rgba(0,0,0,0.55)"
      strokeWidth={2}
      fillAfterStrokeEnabled
      listening={false}
    />
  );
}

export function GambarMistar({
  konfig,
  L,
  aktifKakiId,
}: {
  konfig: KonfigKamera;
  L: (t: P) => [number, number];
  aktifKakiId?: string | null;
}) {
  const rencana = useMemo(
    () =>
      konfig.kaki.flatMap((k) => {
        // Kalibrasi kamera sah (T2c): pita berperspektif di bidang jalan menggantikan pita sejajar garis berhenti.
        const r = kalibrasiSah(konfig.kalibrasi)
          ? rencanaKalibrasi(
              konfig.kalibrasi,
              geometriDariKaki(k),
              ambangEfektif(k),
              konfig.ukuranAcuan,
            )
          : rencanaMistar(geometriDariKaki(k), k.skalaMeter, ambangEfektif(k), konfig.ukuranAcuan);
        return r ? [{ kaki: k, r }] : [];
      }),
    [konfig.kaki, konfig.ukuranAcuan, konfig.kalibrasi],
  );
  const flat = (pts: readonly P[]) => pts.flatMap((t) => L(t));
  // Ukuran layar kanvas (piksel): label dipusatkan di tengah garis, disaring bila bertumpuk, huruf mengikuti perspektif.
  const ukuranLayar = {
    lebar: L([1, 0])[0] - L([0, 0])[0],
    tinggi: L([0, 1])[1] - L([0, 0])[1],
  };
  return (
    <>
      {rencana.map(({ kaki, r }) => {
        const o = L([0, 0]);
        const label = rencanaLabelPita(r.garis, ukuranLayar, JARAK_LABEL_MIN_PX).map((l) => ({
          ...l,
          x: l.x + o[0],
          y: l.y + o[1],
        }));
        const labelDi = new Map(label.map((l) => [l.meter, l]));
        return (
          <Fragmen key={kaki.id}>
            {r.bagian.map((b) => (
              <Line
                key={`b${b.dariM}`}
                points={flat(b.sudut)}
                closed
                fill={warnaTingkatRgba(b.tingkat, b.perkiraan ? 0.22 : 0.42)}
                stroke={b.perkiraan ? WARNA_TINGKAT[b.tingkat].hex : undefined}
                strokeWidth={b.perkiraan ? 1 : 0}
                dash={b.perkiraan ? [5, 4] : undefined}
                listening={false}
              />
            ))}
            {r.garis.map((j) => {
              return (
                <Fragmen key={`j${j.meter}`}>
                  <Line
                    points={flat([j.a, j.b])}
                    stroke="rgba(255,255,255,0.85)"
                    strokeWidth={1}
                    dash={j.perkiraan ? [5, 4] : undefined}
                    listening={false}
                  />
                  {labelDi.get(j.meter) && (
                    <TeksTempel
                      x={(labelDi.get(j.meter) as LabelPita).x}
                      y={(labelDi.get(j.meter) as LabelPita).y}
                      teks={j.perkiraan ? `${j.label}*` : j.label}
                      font={(labelDi.get(j.meter) as LabelPita).font}
                    />
                  )}
                </Fragmen>
              );
            })}
            {aktifKakiId === kaki.id &&
              r.acuan.map((t) => {
                const [ax, ay] = L(t.a);
                const [bx, by] = L(t.b);
                return (
                  <Circle
                    key={`a${t.pita}`}
                    x={(ax + bx) / 2}
                    y={(ay + by) / 2}
                    radius={6}
                    fill="#ffffff"
                    stroke="#1c7ed6"
                    strokeWidth={2}
                    listening={false}
                  />
                );
              })}
          </Fragmen>
        );
      })}
    </>
  );
}
