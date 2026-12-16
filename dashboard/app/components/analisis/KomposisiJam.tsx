import { Group, Text } from '@mantine/core';
import { useId } from 'react';
import {
  angka,
  type JamKomposisi,
  NAMA_JENIS,
  rentangJam,
  URUTAN_JENIS,
  WARNA_JENIS,
} from '~/lib/simpang/pola';
import { Baris, BatangFokus, LabelJam, PolaKosong, PopoverBatang } from './GrafikDasar';

const LEBAR = 15;
const TINGGI = 100;
const TOTAL_W = 24 * LEBAR;

/**
 * Komposisi jenis kendaraan masuk per jam: batang bertumpuk 100%. Jam tanpa persen (kurang dari 200 kendaraan
 * tercatat, atau tanpa data per jenis) berpola garis, bukan nol. Data per jenis baru ada sejak 15 Des 2026.
 */
export function KomposisiJam({
  komposisi,
  zona,
}: {
  komposisi: readonly JamKomposisi[];
  zona: string;
}) {
  const idPola = useId();
  return (
    <>
      <svg
        viewBox={`0 0 ${TOTAL_W} ${TINGGI + 18}`}
        width="100%"
        role="img"
        aria-label={`Komposisi jenis kendaraan per jam (${zona})`}
        style={{ display: 'block', maxHeight: 220 }}
      >
        <PolaKosong id={idPola} />
        {komposisi.map((k) => {
          const x = k.jam * LEBAR;
          const judul = `Jam ${rentangJam(k.jam)} (${zona})`;
          let y = TINGGI;
          return (
            <PopoverBatang
              key={k.jam}
              judul={judul}
              target={
                <BatangFokus aria-label={`${judul}: komposisi jenis`}>
                  {k.persen === null ? (
                    <rect
                      x={x + 1.5}
                      y={0}
                      width={LEBAR - 3}
                      height={TINGGI}
                      fill={`url(#${idPola})`}
                    />
                  ) : (
                    URUTAN_JENIS.map((j) => {
                      const h = ((k.persen?.[j] ?? 0) / 100) * TINGGI;
                      y -= h;
                      return h > 0 ? (
                        <rect
                          key={j}
                          x={x + 1.5}
                          y={y}
                          width={LEBAR - 3}
                          height={h}
                          fill={WARNA_JENIS[j]}
                        />
                      ) : null;
                    })
                  )}
                  <rect x={x} y={0} width={LEBAR} height={TINGGI} fill="transparent" />
                </BatangFokus>
              }
            >
              {k.persen === null ? (
                <Text size="xs" c="dimmed">
                  {k.menitJenis === 0
                    ? 'Belum ada data per jenis di jam ini.'
                    : `Baru ${angka(k.total)} kendaraan tercatat (butuh minimal 200), jadi persen belum ditampilkan.`}
                </Text>
              ) : (
                <>
                  {URUTAN_JENIS.map((j) => (
                    <Baris key={j} k={NAMA_JENIS[j] ?? j} v={`${angka(k.persen?.[j])}%`} />
                  ))}
                  <Text size="xs" c="dimmed">
                    {angka(k.total)} kendaraan dari {k.menitJenis} menit berdata jenis. Deteksi
                    motor dan truk bias.
                  </Text>
                </>
              )}
            </PopoverBatang>
          );
        })}
        <LabelJam x0={0} lebarBatang={LEBAR} y={TINGGI + 14} />
      </svg>
      <Group gap="sm" mt={4} wrap="wrap">
        {URUTAN_JENIS.map((j) => (
          <Group key={j} gap={4} wrap="nowrap">
            <span
              aria-hidden
              style={{
                width: 10,
                height: 10,
                borderRadius: 2,
                background: WARNA_JENIS[j],
                display: 'inline-block',
              }}
            />
            <Text size="xs">{NAMA_JENIS[j]}</Text>
          </Group>
        ))}
      </Group>
    </>
  );
}
