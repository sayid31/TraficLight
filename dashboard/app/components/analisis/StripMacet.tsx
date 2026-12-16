import { Text } from '@mantine/core';
import { useId } from 'react';
import {
  angka,
  type JamMacet,
  opasitasFrekuensi,
  persenTeks,
  rentangJam,
} from '~/lib/simpang/pola';
import { Baris, BatangFokus, LabelJam, PolaKosong, PopoverBatang } from './GrafikDasar';

const LEBAR = 15;
const TINGGI = 34;
const TOTAL_W = 24 * LEBAR;

/** Strip 24 jam: warna = frekuensi macet (% hari valid yang punya episode). EKSPERIMENTAL. Jam kosong berpola garis. */
export function StripMacet({ macet, zona }: { macet: readonly JamMacet[]; zona: string }) {
  const idPola = useId();
  return (
    <svg
      viewBox={`0 0 ${TOTAL_W} ${TINGGI + 16}`}
      width="100%"
      role="img"
      aria-label={`Frekuensi macet per jam (${zona}), eksperimental`}
      style={{ display: 'block', maxHeight: 90 }}
    >
      <PolaKosong id={idPola} />
      {macet.map((m) => {
        const x = m.jam * LEBAR;
        const judul = `Jam ${rentangJam(m.jam)} (${zona})`;
        const kosong = m.frekuensi === null;
        return (
          <PopoverBatang
            key={m.jam}
            judul={judul}
            target={
              <BatangFokus aria-label={`${judul}: macet ${persenTeks(m.frekuensi)} hari`}>
                <rect
                  x={x + 0.75}
                  y={0}
                  width={LEBAR - 1.5}
                  height={TINGGI}
                  rx="2"
                  fill={kosong ? `url(#${idPola})` : 'var(--mantine-color-red-6)'}
                  fillOpacity={kosong ? 1 : opasitasFrekuensi(m.frekuensi as number)}
                  stroke="var(--mantine-color-gray-4)"
                  strokeWidth="0.5"
                />
              </BatangFokus>
            }
          >
            {kosong ? (
              <Text size="xs" c="dimmed">
                Belum ada hari berdata di jam ini.
              </Text>
            ) : (
              <>
                <Baris
                  k="Macet"
                  v={`${persenTeks(m.frekuensi)} dari ${m.hariValid} hari (${m.hariMacet} hari)`}
                />
                <Baris k="Menit macet per hari" v={angka(m.menitPerHari)} />
                <Baris k="Episode" v={String(m.jumlahEpisode)} />
                <Baris
                  k="Durasi median / terpanjang"
                  v={`${angka(m.durasiMedian)} / ${angka(m.durasiMaks)} menit`}
                />
                <Text size="xs" c="dimmed">
                  Indeks macet eksperimental; ambang belum disepakati.
                </Text>
              </>
            )}
          </PopoverBatang>
        );
      })}
      <LabelJam x0={0} lebarBatang={LEBAR} y={TINGGI + 12} />
    </svg>
  );
}
