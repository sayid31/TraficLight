/**
 * Endpoint penanda berversi per kamera (/api/app/kamera/:id/penanda...). HANYA super-admin;
 * user dan admin mendapat 403, anonim 401. Didaftarkan di server/api/app.ts.
 */
import { Elysia } from 'elysia';
import { AUDIT_ACTIONS, audit } from '../audit';
import { resolveActor } from '../guard';
import { ambilFrame } from '../penanda/frame';
import {
  ambilVersi,
  GalatPenanda,
  pastikanKameraId,
  riwayat,
  rollbackVersi,
  simpanVersi,
  versiAktif,
} from '../penanda/layanan';
import { ROLES } from '../permissions';

type Jawab = (kode: number, isi: { error: string; code: string; galat?: unknown }) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatPenanda)
    return status(e.status, {
      error: e.message,
      code: e.code,
      ...(e.galat ? { galat: e.galat } : {}),
    });
  throw e;
}

function bodyObjek(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new GalatPenanda(422, 'BODY_TIDAK_VALID', 'Isi permintaan harus berupa objek JSON.');
  return body as Record<string, unknown>;
}

export const penandaApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
    if (actor.role !== ROLES.SUPER_ADMIN)
      return status(403, {
        error: 'Hanya pengelola (super-admin) yang boleh mengubah penanda.',
        code: 'FORBIDDEN',
      });
  })
  .get('/kamera/:id/penanda', ({ params, status }) => {
    try {
      return { versi: versiAktif(params.id) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .put('/kamera/:id/penanda', async ({ actor, params, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const b = bodyObjek(body);
      if (!('versiDasar' in b))
        throw new GalatPenanda(
          422,
          'VERSI_DASAR_TIDAK_VALID',
          'versiDasar wajib diisi (angka atau null).',
        );
      const { nomor } = simpanVersi({
        kameraId: params.id,
        konfig: b.konfig,
        catatan: b.catatan,
        versiDasar: b.versiDasar,
        penulis: { id: a.user.id, nama: a.user.name, email: a.user.email },
      });
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.PENANDA_SIMPAN,
        targetType: 'kamera',
        targetId: params.id,
        summary: `Penanda kamera ${params.id} disimpan sebagai versi ${nomor}`,
        meta: { kameraId: params.id, nomor },
      });
      return { nomor, versi: ambilVersi(params.id, nomor) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Gambar acuan (JPEG) untuk kanvas editor. Bisa memuat wajah/plat: privat, tidak boleh di-cache bersama. */
  .get('/kamera/:id/frame', async ({ params, status }) => {
    try {
      const berkas = await ambilFrame(params.id);
      if (!berkas)
        return status(404, {
          error: 'Gambar acuan untuk kamera ini belum ada.',
          code: 'FRAME_TIDAK_ADA',
        });
      return new Response(berkas, {
        headers: {
          'content-type': 'image/jpeg',
          'cache-control': 'private, no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/kamera/:id/penanda/riwayat', ({ params, status }) => {
    try {
      return { riwayat: riwayat(params.id) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/kamera/:id/penanda/versi/:nomor', ({ params, status }) => {
    try {
      pastikanKameraId(params.id);
      const n = Number(params.nomor);
      if (!Number.isInteger(n) || n < 1)
        throw new GalatPenanda(422, 'VERSI_TIDAK_VALID', 'Nomor versi harus angka bulat positif.');
      return { versi: ambilVersi(params.id, n) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/kamera/:id/penanda/rollback', async ({ actor, params, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const b = bodyObjek(body);
      const { nomor, dariVersi } = rollbackVersi({
        kameraId: params.id,
        versi: b.versi,
        catatan: b.catatan,
        penulis: { id: a.user.id, nama: a.user.name, email: a.user.email },
      });
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.PENANDA_ROLLBACK,
        targetType: 'kamera',
        targetId: params.id,
        summary: `Penanda kamera ${params.id} dikembalikan ke versi ${dariVersi} (versi baru ${nomor})`,
        meta: { kameraId: params.id, nomor, dariVersi },
      });
      return { nomor, dariVersi, versi: ambilVersi(params.id, nomor) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  });
