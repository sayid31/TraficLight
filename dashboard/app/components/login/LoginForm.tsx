import { Button, Group, Image, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { FcGoogle } from 'react-icons/fc';
import { useSearchParams } from 'react-router';
import { LoginNotice } from '~/components/login/LoginNotices';
import { signIn } from '~/lib/auth-client';
import { type AuthNotice, describeAuthError, loginNotice } from '~/lib/auth-errors';

type Props = {
  appName: string;
  supportUrl: string | null;
  googleEnabled: boolean;
};

/**
 * Kolom kiri kartu masuk: HANYA "Masuk dengan Google". Login email+password dan demo
 * dimatikan (server menolaknya juga); formnya ada di LoginFormEmail.tsx (tidak dipakai).
 */
export function LoginForm({ appName, supportUrl, googleEnabled }: Props) {
  const [searchParams] = useSearchParams();
  const [notice, setNotice] = useState<AuthNotice | null>(() => loginNotice(searchParams));
  const [googleLoading, setGoogleLoading] = useState(false);

  async function continueWithGoogle() {
    setNotice(null);
    setGoogleLoading(true);
    try {
      // Berhasil -> /go (menuju /app). Gagal (mis. email tidak diizinkan) -> /tidak-diizinkan.
      await signIn.social({
        provider: 'google',
        callbackURL: '/go',
        errorCallbackURL: '/tidak-diizinkan',
      });
    } catch (err) {
      setNotice(describeAuthError({ message: err instanceof Error ? err.message : null }));
      setGoogleLoading(false);
    }
  }

  const banned = notice?.kind === 'banned';

  return (
    <Stack gap="lg">
      <Group gap="xs">
        <Image src="/favicon.svg" alt="" w={28} h={28} />
        <Text fw={700}>{appName}</Text>
      </Group>

      <Stack gap={4}>
        <Title order={2}>Masuk</Title>
        <Text c="dimmed" size="sm">
          Masuk dengan akun Google yang sudah didaftarkan admin.
        </Text>
      </Stack>

      <LoginNotice notice={notice} supportUrl={supportUrl} />

      {googleEnabled ? (
        <Stack gap="lg">
          <Button
            variant="default"
            fullWidth
            size="md"
            radius="md"
            leftSection={<FcGoogle size={18} />}
            loading={googleLoading}
            disabled={banned}
            onClick={continueWithGoogle}
          >
            Masuk dengan Google
          </Button>
          <Text size="xs" c="dimmed" ta="center">
            Hanya email yang ada di daftar izin yang bisa masuk.
          </Text>
        </Stack>
      ) : (
        <Text c="dimmed" size="sm" ta="center">
          Login Google belum diatur. Isi GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di .env, lalu
          jalankan ulang server.
        </Text>
      )}
    </Stack>
  );
}
