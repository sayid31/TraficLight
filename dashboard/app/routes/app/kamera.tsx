import { Alert, Button, Group, Loader, Paper, Stack, Text, Title } from '@mantine/core';
import { requireUser } from '@server/guard';
import { ROLES } from '@server/permissions';
import { FiRefreshCw } from 'react-icons/fi';
import { Link } from 'react-router';
import {
  infoWaktu,
  LencanaPenanda,
  LencanaStatus,
  PengaturanKamera,
} from '~/components/cctv/KameraCctvUi';
import { PanelLive } from '~/components/live/PanelLive';
import { GrafikSampel } from '~/components/sampel/GrafikSampel';
import { useDaftarCctv } from '~/lib/cctv/pakai-daftar';
import type { Route } from './+types/kamera';

export function meta() {
  return [{ title: 'Halaman Kamera — Traffic Light' }];
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const actor = await requireUser(request);
  // Live untuk semua peran yang login. Snapshot, periksa ulang, gambar acuan, dan editor penanda hanya untuk
  // super-admin (ditegakkan juga di endpoint).
  return { id: params.id, superAdmin: actor.role === ROLES.SUPER_ADMIN };
}

/** Halaman satu kamera CCTV: status dan live (semua peran); super-admin juga snapshot, periksa ulang, penanda. */
export default function HalamanKamera({ loaderData }: Route.ComponentProps) {
  const { id, superAdmin } = loaderData;
  const { daftar, galat, periksaId, periksaUlang } = useDaftarCctv();
  const k = daftar?.kamera.find((x) => x.id === id) ?? null;
  // Blok super-admin tampil juga saat daftar belum dimuat (SSR); disembunyikan bila kamera tidak ada.
  const tampilLive = k !== null || daftar === null;
  const tampilKelola = superAdmin && tampilLive;

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} maw={1100} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div style={{ minWidth: 0 }}>
          <Title order={3}>{k ? k.nama : 'Kamera'}</Title>
          {k && (
            <Group gap="xs" mt={4} wrap="wrap">
              <LencanaStatus k={k} />
              <Text size="sm" c="dimmed">
                {k.lokasi}
              </Text>
            </Group>
          )}
          {k && (
            <Text size="xs" c="dimmed" mt={4}>
              {infoWaktu(k)}
            </Text>
          )}
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Button component={Link} to="/app" variant="default" size="sm">
            Kembali ke daftar
          </Button>
          {tampilKelola && (
            <>
              <Button
                variant="light"
                size="sm"
                leftSection={<FiRefreshCw size={14} />}
                loading={k ? periksaId === k.id || k.memeriksa : false}
                disabled={!k}
                onClick={() => k && periksaUlang(k)}
              >
                Periksa ulang
              </Button>
              <Button
                component={Link}
                to={`/app/penanda/${encodeURIComponent(id)}`}
                variant="light"
                size="sm"
              >
                Atur penanda
              </Button>
              <LencanaPenanda key={`penanda-${id}`} kameraId={id} />
            </>
          )}
        </Group>
      </Group>

      {galat && (
        <Alert color="red" title="Kamera gagal dimuat">
          {galat}
        </Alert>
      )}

      {!daftar && !galat && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">Memuat kamera...</Text>
        </Group>
      )}

      {daftar && !k && (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <Text fw={600}>Kamera tidak ditemukan</Text>
            <Text size="sm" c="dimmed" maw={420}>
              Kamera ini tidak ada di daftar. Kembali ke daftar dan pilih kamera lain.
            </Text>
          </Stack>
        </Paper>
      )}

      {tampilLive && <PanelLive key={`live-${id}`} kameraId={id} superAdmin={superAdmin} />}
      {k && <GrafikSampel key={`sampel-${id}`} kameraId={id} bolehRekaman={superAdmin} />}
      {tampilKelola && <PengaturanKamera key={`atur-${id}`} kameraId={id} />}
    </Stack>
  );
}
