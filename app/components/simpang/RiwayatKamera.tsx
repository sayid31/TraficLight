import { Accordion, ScrollArea, SegmentedControl, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { FiActivity } from 'react-icons/fi';
import type { KakiPilihan } from '~/components/analisis/PolaSimpang';
import { GrafikSampel } from '~/components/sampel/GrafikSampel';
import { labelKaki } from '~/lib/simpang/pola';

/**
 * Riwayat angka tersimpan per kamera (dipindah dari halaman Kamera, 28 Des 2026). Berupa accordion tertutup
 * di bawah "Pola per jam" supaya halaman tidak bertambah panjang; grafik baru dimuat (dan polling jalan) saat dibuka.
 * Satu kaki: langsung grafiknya. Beberapa kaki: pilihan kaki di atas grafik. Tanpa kaki: keadaan kosong.
 */
export function RiwayatKamera({
  kaki,
  bolehRekaman,
  bukaAwal = false,
}: {
  kaki: KakiPilihan[];
  bolehRekaman: boolean;
  /** Hanya untuk tes render; bawaan tertutup. */
  bukaAwal?: boolean;
}) {
  const [buka, setBuka] = useState<string | null>(bukaAwal ? 'riwayat' : null);
  const [pilih, setPilih] = useState<string>('');
  const terpilih = kaki.find((k) => k.kameraId === pilih) ?? kaki[0] ?? null;

  return (
    <Accordion
      variant="separated"
      radius="md"
      value={buka}
      onChange={setBuka}
      data-testid="riwayat-kamera"
    >
      <Accordion.Item value="riwayat">
        <Accordion.Control icon={<FiActivity size={16} />}>
          Riwayat angka per kamera
        </Accordion.Control>
        <Accordion.Panel>
          {buka === 'riwayat' &&
            (terpilih ? (
              <Stack gap="sm">
                {kaki.length > 1 && (
                  <ScrollArea type="auto" offsetScrollbars>
                    <SegmentedControl
                      size="xs"
                      value={terpilih.kameraId}
                      onChange={setPilih}
                      data={kaki.map((k) => ({ value: k.kameraId, label: labelKaki(k) }))}
                      aria-label="Pilih kamera riwayat"
                    />
                  </ScrollArea>
                )}
                <GrafikSampel
                  key={terpilih.kameraId}
                  kameraId={terpilih.kameraId}
                  bolehRekaman={bolehRekaman}
                  tanpaBingkai
                />
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Simpang ini belum punya kamera, jadi belum ada riwayat angka.
              </Text>
            ))}
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  );
}
