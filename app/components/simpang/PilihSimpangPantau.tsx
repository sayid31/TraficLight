import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
} from '@mantine/core';
import { useEffect, useState } from 'react';
import { FiAlertTriangle, FiMonitor } from 'react-icons/fi';
import { Link } from 'react-router';
import { apiSimpang, labelArah, type Simpang, teksGalat } from '~/lib/simpang/api';
import { tampilkanFilterDaerah } from '~/lib/simpang/layar';
import {
  berjalanOtomatis,
  teksStatusPantau,
  usePantauOtomatis,
} from '~/lib/simpang/pantau-otomatis';

/**
 * Pemilih simpang Layar pantau: kartu simpang saja (nama, daerah, arah, kamera hidup, tombol Pantau; seluruh kartu
 * bisa diklik). Filter daerah hanya tampil bila ada dua daerah atau lebih.
 */
export function PilihSimpangPantau() {
  const pantauOto = usePantauOtomatis();
  const [daerah, setDaerah] = useState<string | null>(null);
  const [data, setData] = useState<{ daerah: string[]; simpang: Simpang[] } | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [muat, setMuat] = useState(true);

  useEffect(() => {
    let batal = false;
    setMuat(true);
    apiSimpang
      .daftar(daerah ?? undefined)
      .then((d) => {
        if (batal) return;
        setData((lama) => ({
          daerah: lama && daerah ? lama.daerah : d.daerah,
          simpang: d.simpang,
        }));
        setGalat(null);
      })
      .catch((e) => {
        if (!batal) setGalat(teksGalat(e));
      })
      .finally(() => {
        if (!batal) setMuat(false);
      });
    return () => {
      batal = true;
    };
  }, [daerah]);

  return (
    <Stack gap="sm">
      {(tampilkanFilterDaerah(data?.daerah) || daerah !== null) && (
        <Group gap="xs" wrap="wrap" align="flex-end">
          <Select
            label="Daerah"
            placeholder="Semua daerah"
            data={data?.daerah ?? []}
            value={daerah}
            onChange={setDaerah}
            clearable
            w={{ base: '100%', xs: 260 }}
          />
          {muat && <Loader size="sm" />}
        </Group>
      )}
      {muat && !tampilkanFilterDaerah(data?.daerah) && daerah === null && <Loader size="sm" />}
      {galat && (
        <Alert color="red" variant="light" icon={<FiAlertTriangle />} title="Gagal memuat simpang">
          {galat}
        </Alert>
      )}
      {data && data.simpang.length === 0 && !muat && (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <Text fw={600}>Belum ada simpang{daerah ? ` di ${daerah}` : ''}</Text>
            <Text size="sm" c="dimmed">
              Simpang dan kakinya diatur pengelola di halaman Kamera.
            </Text>
          </Stack>
        </Paper>
      )}
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
        {(data?.simpang ?? []).map((s) => {
          const berarah = [...s.kaki].filter((k) => k.arah).sort((a, b) => a.urutan - b.urutan);
          const hidup = s.kaki.filter((k) => k.kamera.status === 'hidup').length;
          const mati = s.kaki.filter((k) => k.kamera.status === 'mati').length;
          return (
            <Paper
              key={s.id}
              component={Link}
              to={`/app/pantau/${encodeURIComponent(s.id)}`}
              withBorder
              radius="md"
              p="sm"
              style={{ color: 'inherit', textDecoration: 'none' }}
              aria-label={`Pantau ${s.nama}`}
            >
              <Stack gap="xs">
                <div style={{ minWidth: 0 }}>
                  <Text fw={600} style={{ overflowWrap: 'anywhere' }}>
                    {s.nama}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {s.daerah}
                  </Text>
                </div>
                <Group gap={4} wrap="wrap">
                  {berarah.length === 0 ? (
                    <Badge color="gray" variant="light">
                      Belum ada kaki berarah
                    </Badge>
                  ) : (
                    berarah.map((k) => (
                      <Badge key={k.kameraId} variant="outline" size="sm">
                        {labelArah(k.arah)}
                      </Badge>
                    ))
                  )}
                </Group>
                {teksStatusPantau(pantauOto, s.id) && (
                  <Badge
                    w="fit-content"
                    variant={berjalanOtomatis(pantauOto, s.id) ? 'light' : 'filled'}
                    color={berjalanOtomatis(pantauOto, s.id) ? 'green' : 'orange'}
                  >
                    {teksStatusPantau(pantauOto, s.id)}
                  </Badge>
                )}
                <Text size="xs" c="dimmed">
                  {s.kaki.length} kamera · {hidup} hidup{mati > 0 ? ` · ${mati} mati` : ''}
                </Text>
                <Button
                  component="span"
                  size="sm"
                  variant="light"
                  leftSection={<FiMonitor />}
                  tabIndex={-1}
                >
                  Pantau
                </Button>
              </Stack>
            </Paper>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
