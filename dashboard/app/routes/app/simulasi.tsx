import { pageTitle } from '@server/brand';
import { requireAnyRole } from '@server/guard';
import { ROLES } from '@server/permissions';
import { HalamanSimulasi } from '~/components/simulasi/HalamanSimulasi';

export function meta() {
  return [{ title: pageTitle('Simulasi') }];
}

export async function loader({ request }: { request: Request }) {
  // Hanya super-admin (admin dan user dialihkan ke /app). Penegakan sebenarnya juga di setiap endpoint.
  await requireAnyRole(request, [ROLES.SUPER_ADMIN]);
  return null;
}

export default function HalamanSimulasiRute() {
  return <HalamanSimulasi />;
}
