import { pageTitle } from '@server/brand';
import { requireAnyRole } from '@server/guard';
import { ROLES } from '@server/permissions';
import { HalamanLatih } from '~/components/latih/HalamanLatih';

export function meta() {
  return [{ title: pageTitle('Latih') }];
}

export async function loader({ request }: { request: Request }) {
  // Hanya super-admin (admin dan user dialihkan ke /app). Penegakan sebenarnya juga di setiap endpoint.
  await requireAnyRole(request, [ROLES.SUPER_ADMIN]);
  return null;
}

export default function HalamanAlatLatih() {
  return <HalamanLatih />;
}
