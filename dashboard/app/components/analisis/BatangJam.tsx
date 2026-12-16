import { Text } from '@mantine/core';
import { useId } from 'react';
import { angka, type JamProfil, rentangJam, skala } from '~/lib/simpang/pola';
import { Baris, BatangFokus, LabelJam, PolaKosong, PopoverBatang } from './GrafikDasar';

const LEBAR = 15;
const TINGGI = 100;
const TOTAL_W = 24 * LEBAR;
const TOTAL_H = TINGGI + 18;

/**
 * Profil arus per jam (24 batang, SVG sendiri). Tinggi = median kend/jam antarhari. Jam kosong berpola garis
 * (bukan nol). Jam yang hanya sebagian kaki berdata diberi garis putus-putus. Klik/tap batang = rincian.
 */
export function BatangJam({
  profil,
  zona,
  jumlahKaki,
}: {
  profil: readonly JamProfil[];
  zona: string;
  jumlahKaki: number;
}) {
  const idPola = useId();
  const maks = Math.max(0, ...profil.map((p) => p.p75 ?? p.arus ?? 0));
  return (
    <svg
      viewBox={`0 0 ${TOTAL_W} ${TOTAL_H}`}
      width="100%"
      role="img"
      aria-label={`Profil arus kendaraan per jam (${zona}), median antarhari`}
      style={{ display: 'block', maxHeight: 220 }}
    >
      <PolaKosong id={idPola} />
      <line x1="0" y1={TINGGI} x2={TOTAL_W} y2={TINGGI} stroke="var(--mantine-color-gray-4)" />
      {profil.map((p) => {
        const x = p.jam * LEBAR;
        const judul = `Jam ${rentangJam(p.jam)} (${zona})`;
        if (p.arus === null)
          return (
            <PopoverBatang
              key={p.jam}
              judul={judul}
              target={
                <BatangFokus aria-label={`${judul}: belum ada data cukup`}>
                  <rect
                    x={x + 1.5}
                    y={TINGGI - 14}
                    width={LEBAR - 3}
                    height={14}
                    fill={`url(#${idPola})`}
                  />
                  <rect x={x} y={0} width={LEBAR} height={TINGGI} fill="transparent" />
                </BatangFokus>
              }
            >
              <Text size="xs" c="dimmed">
                Belum ada data cukup (butuh minimal 2 hari dengan 30 menit berdata di jam ini).
              </Text>
            </PopoverBatang>
          );
        const h = Math.max(1.5, skala(p.arus, maks) * (TINGGI - 6));
        const sebagian = !p.penuh;
        return (
          <PopoverBatang
            key={p.jam}
            judul={judul}
            target={
              <BatangFokus aria-label={`${judul}: ${angka(p.arus)} kendaraan per jam`}>
                <rect
                  x={x + 1.5}
                  y={TINGGI - h}
                  width={LEBAR - 3}
                  height={h}
                  rx="1.5"
                  fill="var(--mantine-color-blue-6)"
                  fillOpacity={sebagian ? 0.45 : 0.9}
                  stroke={sebagian ? 'var(--mantine-color-blue-6)' : 'none'}
                  strokeDasharray={sebagian ? '2 2' : undefined}
                />
                {p.p25 !== null && p.p75 !== null && (
                  <line
                    x1={x + LEBAR / 2}
                    x2={x + LEBAR / 2}
                    y1={TINGGI - skala(p.p75, maks) * (TINGGI - 6)}
                    y2={TINGGI - skala(p.p25, maks) * (TINGGI - 6)}
                    stroke="var(--mantine-color-dark-4)"
                    strokeWidth="1.5"
                  />
                )}
                <rect x={x} y={0} width={LEBAR} height={TINGGI} fill="transparent" />
              </BatangFokus>
            }
          >
            <Baris k="Arus (median)" v={`${angka(p.arus)} kend/jam`} />
            <Baris k="Rata-rata" v={`${angka(p.rata)} kend/jam`} />
            {p.p25 !== null && p.p75 !== null && (
              <Baris k="P25-P75" v={`${angka(p.p25)} - ${angka(p.p75)}`} />
            )}
            <Baris k="Hari berdata" v={String(p.jumlahHari)} />
            {sebagian && (
              <Text size="xs" c="orange">
                Sebagian kaki saja ({p.kakiBerdata} dari {jumlahKaki}); angka lebih rendah dari arus
                sebenarnya.
              </Text>
            )}
            {p.pcu !== null && <Baris k="PCU/jam (placeholder)" v={angka(p.pcu)} />}
            <Text size="xs" c="dimmed">
              Hitungan mesin, belum dikoreksi.
            </Text>
          </PopoverBatang>
        );
      })}
      <LabelJam x0={0} lebarBatang={LEBAR} y={TOTAL_H - 4} />
    </svg>
  );
}
