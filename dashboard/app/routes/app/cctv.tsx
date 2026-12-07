import { requireUser } from '@server/guard';
import { redirect } from 'react-router';
import type { Route } from './+types/cctv';

/** Tautan lama `/app/cctv` (menu CCTV sudah digabung ke halaman Kamera): diarahkan ke `/app`. */
export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  return redirect('/app', 301);
}
