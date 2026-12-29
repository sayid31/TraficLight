import { Stack, Text, Title } from '@mantine/core';
import { pageTitle } from '@server/brand';
import { requireUser } from '@server/guard';
import { PilihSimpangPantau } from '~/components/simpang/PilihSimpangPantau';
import type { Route } from './+types/pantau';

export function meta() {
  return [{ title: pageTitle('Layar pantau') }];
}

/** Loader hanya guard; daftar simpang diambil di klien (`PilihSimpangPantau`). */
export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  return null;
}

/** Daftar simpang saja. Angka per kamera ada di Kamera (`/app`) dan `/app/kamera/:id`. */
export default function LayarPantau() {
  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} w="100%">
      <div>
        <Title order={3}>Layar pantau</Title>
        <Text size="sm" c="dimmed">
          Pilih simpang untuk melihat semua kakinya berbarengan.
        </Text>
      </div>
      <PilihSimpangPantau />
    </Stack>
  );
}
