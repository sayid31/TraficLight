import { requireUser } from '@server/guard';
import { redirect } from 'react-router';
import type { Route } from './+types/briefing-lama';

/** Tautan lama `/app/briefing` (nama fitur sebelum diganti "Layar pantau"): diarahkan ke `/app/pantau`. */
export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  return redirect('/app/pantau', 301);
}
