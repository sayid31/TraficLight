/**
 * Pratinjau pita 10 m berwarna tingkat macet di kanvas editor (T2b), dengan react-konva. Hanya klien. Geometri dan
 * warna dari `rencanaMistar` (murni, diuji). Bagian di luar titik acuan terjauh digambar putus-putus bertanda `*`
 * (perkiraan). Kaki dengan mistar aktif memperlihatkan titik acuannya.
 */

import { kalibrasiSah } from '@server/lalin/kalibrasi';
import type { KonfigKamera } from '@server/lalin/konfig';
import { ambangEfektif, WARNA_TINGKAT, warnaTingkatRgba } from '@server/lalin/tingkat-meter';
import { Fragment as Fragmen, useMemo } from 'react';
import { Circle, Label, Line, Tag, Text as TeksKonva } from 'react-konva';
import { geometriDariKaki, labelTanpaTumpang, rencanaMistar } from '~/lib/penanda/mistar';
import { rencanaKalibrasi } from '~/lib/penanda/pita-kalibrasi';

type P = readonly [number, number];

/** Jarak vertikal minimum antar label meter di kanvas editor (piksel layar). */
const JARAK_LABEL_EDITOR_PX = 14;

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
  // Tinggi layar kanvas (piksel) untuk menyaring label meter yang bertumpuk.
  const ukuranLayar = { lebar: 1, tinggi: L([0, 1])[1] - L([0, 0])[1] };
  return (
    <>
      {rencana.map(({ kaki, r }) => {
        const bolehLabel = labelTanpaTumpang(r.garis, ukuranLayar, JARAK_LABEL_EDITOR_PX);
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
              const [x, y] = L(j.a);
              return (
                <Fragmen key={`j${j.meter}`}>
                  <Line
                    points={flat([j.a, j.b])}
                    stroke="rgba(255,255,255,0.85)"
                    strokeWidth={1}
                    dash={j.perkiraan ? [5, 4] : undefined}
                    listening={false}
                  />
                  {bolehLabel.has(j.meter) && (
                    <Label x={x + 2} y={y - 14} listening={false}>
                      <Tag fill="rgba(0,0,0,0.6)" cornerRadius={2} />
                      <TeksKonva
                        text={j.perkiraan ? `${j.label}*` : j.label}
                        fill="#ffffff"
                        fontSize={11}
                        padding={2}
                      />
                    </Label>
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
