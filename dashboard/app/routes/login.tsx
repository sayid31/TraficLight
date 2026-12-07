import { Box, Paper, SimpleGrid } from '@mantine/core';
import { APP_NAME } from '@server/brand';
import { hasGoogleAuth } from '@server/env';
import { redirectIfSignedIn } from '@server/guard';
import { getBranding } from '@server/settings-branding';
import { LoginForm } from '~/components/login/LoginForm';
import { LoginShowcase } from '~/components/login/LoginShowcase';
import type { Route } from './+types/login';

export function meta({ loaderData }: Route.MetaArgs) {
  return [{ title: `Masuk — ${loaderData?.branding.appName ?? APP_NAME}` }];
}

export async function loader({ request }: Route.LoaderArgs) {
  await redirectIfSignedIn(request);
  const branding = await getBranding();
  // Google saja: email+password dan demo dimatikan, jadi tidak ada yang lain untuk dikirim ke form.
  return { googleEnabled: hasGoogleAuth, branding };
}

export default function Login({ loaderData }: Route.ComponentProps) {
  const { branding, ...auth } = loaderData;
  return (
    <Box
      mih="100dvh"
      p={{ base: 'sm', sm: 'xl' }}
      bg="light-dark(var(--mantine-color-gray-1), var(--mantine-color-dark-8))"
      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
    >
      <Paper radius="lg" shadow="xl" maw={1080} w="100%" style={{ overflow: 'hidden' }}>
        <SimpleGrid cols={{ base: 1, md: 2 }} spacing={0}>
          <Box p={{ base: 'lg', sm: 'xl' }} style={{ alignSelf: 'center' }}>
            <LoginForm
              appName={branding.appName}
              supportUrl={branding.supportUrl}
              googleEnabled={auth.googleEnabled}
            />
          </Box>
          <Box visibleFrom="md" p="sm" mih={640}>
            <LoginShowcase appName={branding.appName} tagline={branding.appTagline} />
          </Box>
        </SimpleGrid>
      </Paper>
    </Box>
  );
}
