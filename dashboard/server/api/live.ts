/**
 * Tampilan live (/api/app/live/...). WebSocket sebenarnya dicegat SEBELUM Elysia di `server/prod.ts`
 * (Bun.serve) dan `server/dev.ts` (node:http), karena aplikasi dilayani lewat `api.handle` yang tidak bisa
 * meng-upgrade (lihat `server/deteksi/gerbang-live.ts`). Rute ini hanya menjawab permintaan biasa (tanpa upgrade)
 * ke jalur yang sama: 401 tanpa sesi, selain itu 426. Semua peran yang login boleh menonton live.
 */
import { Elysia } from 'elysia';
import { resolveActor } from '../guard';

export const liveApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .get('/live/ws', ({ status }) =>
    status(426, {
      error: 'Jalur ini hanya untuk koneksi WebSocket.',
      code: 'UPGRADE_DIBUTUHKAN',
    }),
  );
