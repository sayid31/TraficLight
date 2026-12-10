import {
  Alert,
  Button,
  Code,
  Group,
  Loader,
  Paper,
  Select,
  Stack,
  Tabs,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { requireUser } from '@server/guard';
import { ROLES } from '@server/permissions';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FiVideoOff } from 'react-icons/fi';
import { Link } from 'react-router';
import { KelompokKameraUi } from '~/components/simpang/KameraBerkelompok';
import { KelolaCctvTambahan } from '~/components/simpang/KelolaCctvTambahan';
import { KelolaSimpang } from '~/components/simpang/KelolaSimpang';
import { useDaftarCctv } from '~/lib/cctv/pakai-daftar';
import { apiSimpang, daerahSah, kelompokkanKamera, type Simpang } from '~/lib/simpang/api';
import type { Route } from './+types/home';

export function meta() {
  return [{ title: 'Kamera — Traffic Light' }];
}

export async function loader({ request }: Route.LoaderArgs) {
  const actor = await requireUser(request);
  return { superAdmin: actor.role === ROLES.SUPER_ADMIN };
}

/** Beranda: daftar kamera CCTV nyata (lokasi, nama, status hidup/mati, waktu periksa). */
export default function AppHome({ loaderData }: Route.ComponentProps) {
  const { superAdmin } = loaderData;
  const { daftar, galat, segarkan } = useDaftarCctv();
  const kamera = daftar?.kamera ?? [];
  const [simpang, setSimpang] = useState<Simpang[]>([]);
  const [daerahAda, setDaerahAda] = useState<string[]>([]);
  const [daerahPilih, setDaerahPilih] = useState<string | null>(null);
  const daerah = daerahSah(daerahPilih, daerahAda);
  const [galatSimpang, setGalatSimpang] = useState(false);

  const muatSimpang = useCallback(async () => {
    try {
      const d = await apiSimpang.daftar();
      setSimpang(d.simpang);
      setDaerahAda(d.daerah);
      setGalatSimpang(false);
    } catch {
      setGalatSimpang(true);
    }
  }, []);
  useEffect(() => {
    void muatSimpang();
  }, [muatSimpang]);
  useEffect(() => {
    const saatKembali = () => {
      if (!document.hidden) void muatSimpang();
    };
    document.addEventListener('visibilitychange', saatKembali);
    window.addEventListener('focus', saatKembali);
    return () => {
      document.removeEventListener('visibilitychange', saatKembali);
      window.removeEventListener('focus', saatKembali);
    };
  }, [muatSimpang]);
  const segarkanSemua = useCallback(() => {
    void muatSimpang();
    void segarkan();
  }, [muatSimpang, segarkan]);

  const kelompok = useMemo(
    () => kelompokkanKamera(kamera, simpang, daerah),
    [kamera, simpang, daerah],
  );

  const daftarUi = (
    <>
      {galat && (
        <Alert color="red" title="Daftar kamera gagal dimuat">
          {galat}
        </Alert>
      )}

      {!daftar && !galat && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">Memuat daftar kamera...</Text>
        </Group>
      )}

      {superAdmin && daftar && !daftar.pilihanAda && (
        <Alert color="yellow" title="Daftar kamera belum dibuat">
          Berkas <Code>storage/cctv-pilihan.json</Code> belum ada. Buat dengan menjalankan{' '}
          <Code>bun tools/pilih-cctv.ts</Code> dari folder <Code>dashboard</Code> (butuh{' '}
          <Code>urlcctv.csv</Code> di root proyek), lalu muat ulang halaman ini.
        </Alert>
      )}

      {superAdmin && daftar?.pilihanAda && !daftar.csvAda && (
        <Alert color="red" title="Berkas alamat tidak ditemukan">
          Server tidak menemukan <Code>urlcctv.csv</Code>, jadi status dan snapshot tidak tersedia.
        </Alert>
      )}

      {daftar && kamera.length === 0 && (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <ThemeIcon size={48} radius="xl" variant="light">
              <FiVideoOff size={24} />
            </ThemeIcon>
            <Text fw={600}>Belum ada kamera</Text>
            <Text size="sm" c="dimmed" maw={420}>
              Kamera akan tampil di sini setelah ditambahkan oleh pengelola.
            </Text>
          </Stack>
        </Paper>
      )}

      {galatSimpang && (
        <Alert color="yellow" title="Pengelompokan simpang gagal dimuat">
          Kamera ditampilkan tanpa kelompok simpang.
        </Alert>
      )}

      {daerahAda.length > 0 && (
        <Select
          aria-label="Filter daerah"
          placeholder="Semua daerah"
          data={daerahAda}
          value={daerah}
          onChange={setDaerahPilih}
          clearable
          maw={280}
        />
      )}

      {kamera.length > 0 && (
        <Stack gap="lg">
          {kelompok.map((g) => (
            <KelompokKameraUi key={g.kunci} kelompok={g} />
          ))}
        </Stack>
      )}
    </>
  );

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} maw={1200} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={3}>Kamera</Title>
          <Text size="sm" c="dimmed">
            Pantau kamera CCTV dan status hidup atau matinya. Buka satu kamera untuk detailnya.
          </Text>
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Button component={Link} to="/app/pantau" variant="light" size="sm">
            Buka layar pantau
          </Button>
        </Group>
      </Group>

      {superAdmin ? (
        <Tabs defaultValue="kamera" keepMounted={false}>
          <Tabs.List style={{ flexWrap: 'wrap' }}>
            <Tabs.Tab value="kamera">Kamera</Tabs.Tab>
            <Tabs.Tab value="tambahan">Tambah CCTV</Tabs.Tab>
            <Tabs.Tab value="simpang">Kelola simpang</Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="kamera" pt="md">
            <Stack gap="md">{daftarUi}</Stack>
          </Tabs.Panel>
          <Tabs.Panel value="tambahan" pt="md">
            <KelolaCctvTambahan onBerubah={segarkanSemua} />
          </Tabs.Panel>
          <Tabs.Panel value="simpang" pt="md">
            <KelolaSimpang simpang={simpang} kamera={kamera} onBerubah={segarkanSemua} />
          </Tabs.Panel>
        </Tabs>
      ) : (
        daftarUi
      )}
    </Stack>
  );
}
