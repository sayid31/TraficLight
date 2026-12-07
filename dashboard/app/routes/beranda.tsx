import { resolveActor } from '@server/guard';
import { redirect } from 'react-router';
import type { Route } from './+types/beranda';

/** "/" tidak punya halaman pemasaran: sudah masuk -> /app, belum -> /login. (Landing makuro: routes/home.tsx, tidak didaftarkan.) */
export async function loader({ request }: Route.LoaderArgs) {
  const actor = await resolveActor(request);
  throw redirect(actor ? '/app' : '/login');
}
