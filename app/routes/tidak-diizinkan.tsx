import {
  Alert,
  Button,
  Container,
  Group,
  Paper,
  Stack,
  Text,
  ThemeIcon,
  Title,
} from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { getDitolakIzin, resolveActor } from '@server/guard';
import { getBranding } from '@server/settings-branding';
import { useState } from 'react';
import { FiLogOut, FiShieldOff } from 'react-icons/fi';
import { Link, redirect, useNavigate } from 'react-router';
import { signOut } from '~/lib/auth-client';
import type { Route } from './+types/tidak-diizinkan';

export function meta() {
  return [{ title: 'Tidak diizinkan — Traffic Light' }, { name: 'robots', content: 'noindex' }];
}

/**
 * Tujuan akun yang email-nya tidak ada (atau sudah dicabut) di daftar izin, dan
 * tujuan galat login dari Better Auth. Akun yang masih diizinkan dibawa ke /app.
 */
export async function loader({ request }: Route.LoaderArgs) {
  const actor = await resolveActor(request);
  if (actor) throw redirect('/app');
  const ditolak = getDitolakIzin(request);
  return { email: ditolak?.email ?? null, branding: await getBranding() };
}

export default function TidakDiizinkan({ loaderData }: Route.ComponentProps) {
  const { email, branding } = loaderData;
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const leave = async () => {
    setLeaving(true);
    try {
      await signOut();
      navigate('/login');
    } catch {
      setLeaving(false);
      notifications.show({ color: 'red', message: 'Gagal keluar. Coba lagi.' });
    }
  };

  return (
    <Container size="xs" py={64}>
      <Paper withBorder p={{ base: 'md', md: 'xl' }} radius="md" shadow="sm">
        <Stack gap="md">
          <Group gap="md" wrap="nowrap" align="flex-start">
            <ThemeIcon size={56} radius="md" variant="light" color="red">
              <FiShieldOff size={28} />
            </ThemeIcon>
            <div>
              <Title order={2} lh={1.2}>
                Akun Anda tidak diizinkan
              </Title>
              <Text size="sm" c="dimmed" mt={4}>
                {email
                  ? `${email} tidak ada di daftar izin ${branding.appName}.`
                  : `Email Anda tidak ada di daftar izin ${branding.appName}.`}
              </Text>
            </div>
          </Group>
          <Alert color="yellow" variant="light" title="Yang bisa Anda lakukan">
            Minta admin menambahkan email Google Anda ke daftar izin, lalu masuk lagi. Bila Anda
            merasa ini keliru, hubungi admin dan sebutkan email yang dipakai.
          </Alert>
          <Group gap="xs" wrap="wrap">
            {email && (
              <Button
                size="sm"
                color="red"
                variant="light"
                leftSection={<FiLogOut size={14} />}
                loading={leaving}
                onClick={leave}
              >
                Keluar dari akun ini
              </Button>
            )}
            <Button size="sm" variant="default" component={Link} to="/login">
              Ke halaman masuk
            </Button>
          </Group>
        </Stack>
      </Paper>
    </Container>
  );
}
