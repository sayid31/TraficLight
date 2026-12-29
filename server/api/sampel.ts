/**
 * Deret sampel angka per kamera: GET /api/app/kamera/:id/sampel?rentang=10m|1h|24h (semua peran yang login).
 * Hanya angka (antrean % pita, total di zona, masuk/keluar, menunggu); tanpa video, kotak, atau alamat kamera.
 */
import { Elysia, t } from 'elysia';
import { resolveActor } from '../guard';
import { bacaDeret } from '../sampel/penyimpanan';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/;

export const sampelApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .get(
    '/kamera/:id/sampel',
    ({ params, query, set, status }) => {
      if (!ID_RE.test(params.id))
        return status(400, { error: 'ID kamera tidak valid.', code: 'KAMERA_TIDAK_VALID' });
      set.headers['cache-control'] = 'no-store';
      return bacaDeret(params.id, query.rentang ?? '10m');
    },
    {
      query: t.Object({
        rentang: t.Optional(t.Union([t.Literal('10m'), t.Literal('1h'), t.Literal('24h')])),
      }),
    },
  );
