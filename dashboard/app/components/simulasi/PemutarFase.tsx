import { Button, Group, Slider, Stack, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { KODE_KAKI } from '~/lib/simulasi/api';
import {
  formatWaktu,
  type TahapFase,
  tahapPada,
  waktuFaseBerikut,
  waktuFaseSebelum,
} from '~/lib/simulasi/diagram';
import { NAMA_KAKI } from '~/lib/simulasi/format';

const TEKS_TAHAP = { hijau: 'hijau', kuning: 'kuning', semua_merah: 'semua merah' } as const;

/** Slider waktu, tombol fase sebelum/berikut, dan putar x10 (satu detik simulasi per 100 ms). Timer dibersihkan saat unmount. */
export function PemutarFase({
  durasi,
  t,
  onT,
  fase,
}: {
  durasi: number;
  t: number;
  onT: (t: number) => void;
  fase: TahapFase[];
}) {
  const [main, setMain] = useState(false);
  const tRef = useRef(t);
  tRef.current = t;
  const onTRef = useRef(onT);
  onTRef.current = onT;

  useEffect(() => {
    if (!main) return;
    const id = setInterval(() => {
      const baru = Math.min(durasi, tRef.current + 1);
      onTRef.current(baru);
      if (baru >= durasi) setMain(false);
    }, 100);
    return () => clearInterval(id);
  }, [main, durasi]);

  const tahap = tahapPada(fase, t);
  const berikut = waktuFaseBerikut(fase, t);
  const sebelum = waktuFaseSebelum(fase, t);
  const teksTahap = tahap
    ? `Kaki ${NAMA_KAKI[KODE_KAKI[tahap.fase] ?? 'U']}: ${TEKS_TAHAP[tahap.tahap]}`
    : 'Tanpa data fase';
  const mulaiPutar = () => {
    if (t >= durasi) onT(0);
    setMain(true);
  };
  return (
    <Stack gap="xs" w="100%">
      <Group justify="space-between" gap="xs">
        <Text size="sm" fw={600}>
          Waktu {formatWaktu(t)} / {formatWaktu(durasi)}
        </Text>
        <Text size="sm" c="dimmed" aria-live="polite">
          {teksTahap}
        </Text>
      </Group>
      <Slider
        min={0}
        max={Math.max(1, durasi)}
        step={1}
        value={Math.min(t, durasi)}
        onChange={(v) => {
          setMain(false);
          onT(v);
        }}
        label={(v) => formatWaktu(v)}
        thumbLabel="Waktu simulasi"
        thumbValueText={`${formatWaktu(t)} dari ${formatWaktu(durasi)}; ${teksTahap}`}
      />
      <Group gap="xs" wrap="wrap">
        <Button
          size="xs"
          variant="default"
          disabled={sebelum == null}
          onClick={() => {
            setMain(false);
            if (sebelum != null) onT(sebelum);
          }}
        >
          Fase sebelum
        </Button>
        <Button
          size="xs"
          variant={main ? 'filled' : 'light'}
          onClick={() => (main ? setMain(false) : mulaiPutar())}
        >
          {main ? 'Jeda' : 'Putar x10'}
        </Button>
        <Button
          size="xs"
          variant="default"
          disabled={berikut == null}
          onClick={() => {
            setMain(false);
            if (berikut != null) onT(berikut);
          }}
        >
          Fase berikut
        </Button>
      </Group>
    </Stack>
  );
}
