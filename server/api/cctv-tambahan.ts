/**
 * Kelola semua kamera CCTV (/api/app/cctv/tambahan...; GET semua kamera, POST, PATCH, DELETE): HANYA super-admin (anonim 401, lainnya 403), `no-store`.
 * Body diterima sebagai `unknown` dan divalidasi manual (tanpa skema Elysia agar galat validasi tidak memantulkan
 * nilai). Respons dan galat TIDAK pernah memuat alamat atau host; galat = pesan generik + kode. Didaftarkan di
 * server/api/app.ts sebelum cctvApi (rute statis `tambahan` didahulukan atas `/cctv/:id/...`).
 */
import { Elysia } from 'elysia';
import { AUDIT_ACTIONS, audit } from '../audit';
import { GalatTambahan } from '../cctv/tambahan';
import { layananTambahan } from '../cctv/tambahan-bawaan';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { ROLES } from '../permissions';

type Jawab = (kode: number, isi: { error: string; code: string }) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatTambahan) return status(e.status, { error: e.message, code: e.code });
  // Hanya nama galat: pesan asli bisa memuat alamat.
  logger.error(
    { galat: e instanceof Error ? e.name : 'galat' },
    'cctv tambahan: galat tak terduga',
  );
  return status(500, {
    error: 'Terjadi kesalahan saat memproses CCTV tambahan. Coba lagi.',
    code: 'CCTV_GALAT',
  });
}

export const cctvTambahanApi = new Elysia({ prefix: '/cctv/tambahan' })
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .onBeforeHandle(({ actor, status }) => {
    if (actor?.role !== ROLES.SUPER_ADMIN)
      return status(403, {
        error: 'Hanya pengelola (super-admin) yang boleh melakukan ini.',
        code: 'FORBIDDEN',
      });
  })
  .onBeforeHandle(({ set }) => {
    set.headers['cache-control'] = 'no-store';
  })
  .get('/', ({ status }) => {
    try {
      return { kamera: layananTambahan().daftar() };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/', async ({ actor, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const k = await layananTambahan().tambah(body as unknown, a.user);
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.CCTV_TAMBAH,
        targetType: 'kamera',
        targetId: k.id,
        summary: `CCTV ${k.id} ditambah`,
        meta: { kameraId: k.id },
      });
      return status(201, { kamera: k });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Probe alamat yang belum disimpan: hanya status/angka. */
  .post('/uji', async ({ actor, body, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return { hasil: await layananTambahan().ujiUrl(body as unknown, a.user) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .patch('/:id', async ({ actor, params, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const k = await layananTambahan().ubah(params.id, body as unknown);
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.CCTV_UBAH,
        targetType: 'kamera',
        targetId: k.id,
        summary: `CCTV ${k.id} diubah`,
        meta: { kameraId: k.id },
      });
      return { kamera: k };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/:id', ({ actor, params, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      layananTambahan().hapus(params.id);
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.CCTV_HAPUS,
        targetType: 'kamera',
        targetId: params.id,
        summary: `CCTV ${params.id} dihapus`,
        meta: { kameraId: params.id },
      });
      return { dihapus: true };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Probe kamera tersimpan: hanya status/angka. */
  .post('/:id/uji', async ({ actor, params, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return { hasil: await layananTambahan().ujiTersimpan(params.id, a.user) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  });
