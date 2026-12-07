/**
 * Endpoint simulasi lampu (`/api/app/simulasi...`): HANYA super-admin (anonim 401, lainnya 403), galat
 * `{error, code, rincian?}`, `no-store`. Status + skenario CRUD + rencana (Webster) + jalankan (202) + tugas + hasil.
 * Jalur berkas dan keluaran mentah Python tidak pernah masuk respons. Didaftarkan di server/api/app.ts.
 */
import { Elysia } from 'elysia';
import { AUDIT_ACTIONS, audit } from '../audit';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { ROLES } from '../permissions';
import { GalatSimulasi } from '../simulasi/galat';
import type { LayananSimulasi } from '../simulasi/layanan';
import { layananSimulasi } from '../simulasi/nyata';

type Jawab = (
  kode: number,
  isi: { error: string; code: string; rincian?: unknown } & Record<string, unknown>,
) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatSimulasi)
    return status(e.status, {
      error: e.message,
      code: e.code,
      ...(e.rincian !== undefined && e.rincian !== null ? { rincian: e.rincian } : {}),
    });
  logger.error({ galat: e instanceof Error ? e.name : 'galat' }, 'simulasi: galat tak terduga');
  return status(500, {
    error: 'Terjadi kesalahan pada simulasi. Coba lagi.',
    code: 'SIMULASI_GALAT',
  });
}

export const simulasiApi = new Elysia({ prefix: '/simulasi' })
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
  .get('/status', async ({ status }) => {
    try {
      return await layananSimulasi().status();
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/skenario', ({ status }) => {
    try {
      return { skenario: layananSimulasi().daftarSkenario() };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/skenario', ({ actor, body, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return { skenario: layananSimulasi().buatSkenario(body, { oleh: a.user.email ?? null }) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .put('/skenario/:id', ({ actor, params, body, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return {
        skenario: layananSimulasi().ubahSkenario(params.id, body, { oleh: a.user.email ?? null }),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/skenario/:id', ({ actor, params, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const s = layananSimulasi().hapusSkenario(params.id);
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.SIMULASI_HAPUS,
        targetType: 'simulasi',
        targetId: s.id,
        summary: `Skenario simulasi "${s.nama}" dihapus`,
        meta: { jenis: 'skenario' },
      });
      return { id: s.id };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/rencana', async ({ body, status }) => {
    try {
      return await layananSimulasi().rencana(body);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/jalankan', async ({ actor, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    const l: LayananSimulasi = layananSimulasi();
    try {
      const tugas = await l.mulai(body, { oleh: a.user.email ?? null });
      const h = tugas.hid ? l.bacaHasil(tugas.hid) : null;
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.SIMULASI_JALANKAN,
        targetType: 'simulasi',
        targetId: tugas.hid ?? null,
        summary: `Simulasi "${h?.nama ?? ''}" dimulai (${tugas.totalRun} run)`,
        meta: h
          ? {
              algoritma: h.param.algoritma,
              jumlahSeed: h.param.jumlahSeed,
              ukurS: h.param.ukurS,
              skenarioId: h.skenario.skenarioId,
            }
          : undefined,
      });
      return status(202, { tugas });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/tugas', () => ({ tugas: layananSimulasi().statusTugas() }))
  .post('/tugas/batal', () => {
    const l = layananSimulasi();
    const dibatalkan = l.batal();
    return { dibatalkan, tugas: l.statusTugas() };
  })
  .get('/hasil', ({ status }) => {
    try {
      return { hasil: layananSimulasi().daftarHasil() };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/hasil/:hid', ({ params, status }) => {
    try {
      return layananSimulasi().bacaHasil(params.hid);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/hasil/:hid', ({ actor, params, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const h = layananSimulasi().hapusHasil(params.hid);
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.SIMULASI_HAPUS,
        targetType: 'simulasi',
        targetId: h.hid,
        summary: `Hasil simulasi "${h.nama}" dihapus`,
        meta: { jenis: 'hasil' },
      });
      return { hid: h.hid };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  });
