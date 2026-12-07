import { Accordion, Alert, Group, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ambilDaftarKlip,
  ambilGrup,
  ambilInfoDataset,
  ambilInfoFrame,
  ambilTugas,
  type DaftarGrup,
  type DaftarKlipLatih,
  GalatLatihApi,
  type InfoDataset,
  type InfoFrame,
  pesanGalat,
  type Tugas,
  type TugasFrame,
  type TugasRekam,
  tugasAktif,
} from '~/lib/latih/api';
import { DaftarKlip } from './DaftarKlip';
import { DatasetPanel } from './DatasetPanel';
import { GaleriFrame } from './GaleriFrame';
import { LangkahLabel } from './LangkahLabel';
import { LangkahModel } from './LangkahModel';
import { PetunjukColab } from './PetunjukColab';
import { ProgresFrame } from './ProgresFrame';
import { RekamKlip } from './RekamKlip';

const JEDA_POLLING_MS = 2000;

/** Alat latih (super-admin): rekam, ambil frame, label, dataset. Polling GET /tugas selama ada tugas aktif. */
export function HalamanLatih() {
  const [data, setData] = useState<DaftarKlipLatih | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [tugas, setTugas] = useState<Tugas | null>(null);
  const [frame, setFrame] = useState<InfoFrame | null>(null);
  const [grup, setGrup] = useState<DaftarGrup | null>(null);
  const [dataset, setDataset] = useState<InfoDataset | null>(null);
  const tugasRef = useRef<Tugas | null>(null);
  tugasRef.current = tugas;

  const muat = useCallback(async () => {
    try {
      const d = await ambilDaftarKlip();
      setData(d);
      setTugas((lama) => (lama && tugasAktif(lama) ? lama : d.tugas));
      setGalat(null);
    } catch (e) {
      setGalat(e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'));
    }
  }, []);

  /** Muat info frame, grup, dan dataset (terpisah dari daftar klip; galat satu tidak mematikan yang lain). */
  const muatData = useCallback(async () => {
    const [f, g, d] = await Promise.allSettled([ambilInfoFrame(), ambilGrup(), ambilInfoDataset()]);
    if (f.status === 'fulfilled') setFrame(f.value);
    if (g.status === 'fulfilled') setGrup(g.value);
    if (d.status === 'fulfilled') setDataset(d.value);
  }, []);

  useEffect(() => {
    void muat();
    void muatData();
  }, [muat, muatData]);

  const aktif = tugasAktif(tugas);
  useEffect(() => {
    if (!aktif) return;
    const id = setInterval(async () => {
      try {
        const baru = await ambilTugas();
        const lama = tugasRef.current;
        setTugas(baru);
        if (lama && tugasAktif(lama) && !tugasAktif(baru)) {
          if (baru?.jenis === 'frame') {
            if (baru.keadaan === 'selesai')
              notifications.show({
                color: 'green',
                title: 'Frame selesai diambil',
                message: `${baru.jumlahFrame} frame dari ${baru.nama}.`,
              });
            else if (baru.keadaan === 'gagal')
              notifications.show({
                color: 'red',
                title: 'Ambil frame gagal',
                message: baru.pesan ?? pesanGalat(baru.kode ?? 'GALAT'),
              });
          } else if (baru?.keadaan === 'selesai')
            notifications.show({ color: 'green', title: 'Rekam selesai', message: baru.nama });
          else if (baru?.keadaan === 'gagal')
            notifications.show({
              color: 'red',
              title: 'Rekam gagal',
              message: baru.pesan ?? pesanGalat(baru.kode ?? 'REKAM_GAGAL'),
            });
          void muat();
          void muatData();
        }
      } catch {
        // gangguan sesaat: coba lagi pada ketukan berikutnya
      }
    }, JEDA_POLLING_MS);
    return () => clearInterval(id);
  }, [aktif, muat, muatData]);

  const setelahUbahRekam = (t: TugasRekam | null) => {
    setTugas(t);
    void muat();
  };
  const setelahFrame = (t: TugasFrame) => {
    setTugas(t);
    void muat();
  };
  const segarkan = () => {
    void muat();
    void muatData();
  };

  const tugasRekam = tugas?.jenis === 'rekam' ? tugas : null;
  const tugasFrame = tugas?.jenis === 'frame' ? tugas : null;

  return (
    <Stack gap="md" maw={900} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={2}>Alat latih</Title>
          <Text size="sm" c="dimmed">
            Rekam klip CCTV pendek, ambil frame, beri label langsung di editor, lalu buat dataset
            untuk dilatih di Colab. Klip dan frame disimpan sementara di komputer server. Syarat
            pemakaian stream pemda belum dicek.
          </Text>
        </div>
      </Group>
      {galat ? (
        <Alert color="red" variant="light">
          {galat}
        </Alert>
      ) : null}
      <Accordion multiple defaultValue={['rekam', 'daftar']} variant="separated">
        <Accordion.Item value="rekam">
          <Accordion.Control>1. Rekam klip</Accordion.Control>
          <Accordion.Panel>
            <RekamKlip
              tugas={tugasRekam}
              kuotaPenuh={data?.kuota.penuh ?? false}
              sibukLain={tugasFrame !== null && tugasAktif(tugasFrame)}
              onUbah={setelahUbahRekam}
            />
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="daftar">
          <Accordion.Control>2. Ambil frame</Accordion.Control>
          <Accordion.Panel>
            <Stack gap="sm">
              {tugasFrame ? <ProgresFrame tugas={tugasFrame} onUbah={segarkan} /> : null}
              {aktif ? (
                <Text size="xs" c="dimmed">
                  Ada tugas yang berjalan; Ambil Frame aktif lagi setelah selesai.
                </Text>
              ) : null}
              <DaftarKlip
                klip={data?.klip ?? []}
                kuota={data?.kuota ?? null}
                onUbah={segarkan}
                sibuk={aktif}
                onFrame={setelahFrame}
              />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="galeri">
          <Accordion.Control>3. Galeri frame</Accordion.Control>
          <Accordion.Panel>
            <GaleriFrame info={frame} sibuk={aktif} onUbah={segarkan} />
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="label">
          <Accordion.Control>4. Label</Accordion.Control>
          <Accordion.Panel>
            <LangkahLabel info={frame} sibuk={aktif} onUbah={segarkan} />
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="dataset">
          <Accordion.Control>5. Dataset dan latih di Colab</Accordion.Control>
          <Accordion.Panel>
            <Stack gap="md">
              <DatasetPanel grup={grup} dataset={dataset} sibuk={aktif} onUbah={segarkan} />
              <PetunjukColab />
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="model">
          <Accordion.Control>6. Model</Accordion.Control>
          <Accordion.Panel>
            <LangkahModel klip={data?.klip ?? []} sibuk={aktif} />
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </Stack>
  );
}
