import { Alert, SegmentedControl, SimpleGrid, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import type { DetailHasil } from '~/lib/simulasi/api';
import { durasiDeret, kakiBerlabel } from '~/lib/simulasi/diagram';
import { namaAlgoritma } from '~/lib/simulasi/format';
import { DiagramSimpang } from './DiagramSimpang';
import { GrafikAntrean } from './GrafikAntrean';
import { KartuBanding } from './KartuBanding';
import { PemutarFase } from './PemutarFase';

/** Kartu banding, lalu diagram simpang + pemutar (kiri) dan grafik antrean (kanan). Pakai `key={hid}` agar waktu ulang. */
export function DiagramHasil({ hasil }: { hasil: DetailHasil }) {
  const denganDeret = Object.keys(hasil.algoritma).filter((n) => hasil.algoritma[n].deret);
  const [pilihan, setPilihan] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const aktif = pilihan && denganDeret.includes(pilihan) ? pilihan : (denganDeret[0] ?? null);
  const deret = aktif ? hasil.algoritma[aktif].deret : undefined;
  const kaki = kakiBerlabel(hasil.skenario.kaki);
  const durasi = deret ? durasiDeret(deret) : 0;
  return (
    <Stack gap="md">
      <KartuBanding hasil={hasil} />
      {deret && aktif ? (
        <Stack gap="xs">
          <Text size="xs" c="dimmed">
            Ilustrasi dari satu seed (seed pertama), bukan bukti kinerja nyata. Garis putus dan
            lencana "hipotesis" menandai kaki yang bukan data kamera.
          </Text>
          {deret.terpotong ? (
            <Text size="xs" c="orange">
              Ditampilkan sebagian: deret terlalu panjang sehingga dipotong ke bagian awal masa
              ukur.
            </Text>
          ) : null}
          {denganDeret.length > 1 ? (
            <SegmentedControl
              fullWidth
              size="xs"
              aria-label="Algoritma untuk diagram"
              value={aktif}
              onChange={setPilihan}
              data={denganDeret.map((n) => ({ value: n, label: namaAlgoritma(n) }))}
            />
          ) : null}
          <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
            <Stack gap="sm" w="100%">
              <DiagramSimpang fase={deret.fase} t={t} kaki={kaki} algoritma={aktif} />
              <PemutarFase durasi={durasi} t={t} onT={setT} fase={deret.fase} />
            </Stack>
            <GrafikAntrean deret={deret} algoritma={aktif} kaki={kaki} t={t} />
          </SimpleGrid>
        </Stack>
      ) : (
        <Alert color="gray" variant="light">
          Hasil ini dibuat sebelum fitur diagram; jalankan ulang untuk diagram
        </Alert>
      )}
    </Stack>
  );
}
