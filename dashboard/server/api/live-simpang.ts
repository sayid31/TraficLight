/**
 * Live simpang (/api/app/live-simpang..., S4 plan simpang). Semua peran yang login (sama seperti live satu kamera):
 *  - `GET /live-simpang`: status koleksi (simpang aktif, kamera, anggaran FPS); memperpanjang sewa simpang aktif
 *    (yang memantau menjaga live tetap hidup). `provider` hanya untuk super-admin. `bolehHenti` = peminta boleh
 *    menghentikan (super-admin atau pemulai; identitas pemulai tidak dikirim). POST mengembalikan bentuk yang sama.
 *  - `POST /live-simpang/:simpangId` body `{ ganti?: boolean, kameraIds?: string[] }`: mulai atau bergabung.
 *    `ganti: true` (mengganti simpang lain yang aktif) hanya untuk super-admin.
 *  - `POST /live-simpang/:simpangId/lanjutkan`: batalkan jeda pemantauan otomatis simpang itu (409 `PANTAU_MATI` bila
 *    pemantauan otomatis dimatikan, 409 `PANTAU_MENYALAKAN` bila server sedang menyalakan simpang).
 *  - `DELETE /live-simpang/:simpangId`: hentikan seluruh simpang. Hanya super-admin atau pengguna yang memulainya.
 * Galat `{ error, code }` tanpa alamat CCTV. Body `unknown`, validasi manual. `no-store`.
 */
import { Elysia } from 'elysia';
import { konteksDari } from '../deteksi/gerbang-live';
import { koleksiLive, pantauOtomatis } from '../deteksi/koleksi-bawaan';
import type { KoleksiLive } from '../deteksi/koleksi-live';
import { GalatLive } from '../deteksi/pengelola';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { ROLES } from '../permissions';

type Jawab = (kode: number, isi: { error: string; code: string }) => unknown;

/** Status HTTP untuk kode GalatLive. */
export function statusGalatLive(kode: string): number {
  if (kode === 'SIMPANG_TIDAK_ADA') return 404;
  if (kode === 'HOST_DILARANG' || kode === 'FORBIDDEN') return 403;
  if (kode.endsWith('_TIDAK_VALID') || kode === 'KAMERA_BUKAN_SIMPANG') return 400;
  if (kode === 'MODEL_TIDAK_ADA') return 503;
  if (kode === 'SIMPANG_TANPA_KAMERA') return 422;
  return 409; // *_AKTIF, SESI_SIBUK, SERVER_SIBUK, KAMERA_SIBUK, BATAS_KAMERA
}

/**
 * Supervisor sedang menyalakan simpang: rantai koleksi tersita (bisa sampai `LIVE_SIBUK` 120 dtk), jadi Mulai/Lanjutkan
 * yang masuk akan menggantung di belakangnya. Jawab 409 yang jelas saja; sesi segera tampil lewat status.
 */
function tolakBilaPantauMenyalakan(status: Jawab) {
  if (pantauOtomatis().sedangMenyalakan() === null) return null;
  return status(409, {
    error:
      'Server sedang menyalakan live simpang secara otomatis. Tunggu sebentar, lalu muat ulang.',
    code: 'PANTAU_MENYALAKAN',
  });
}

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatLive)
    return status(statusGalatLive(e.kode), { error: e.message, code: e.kode });
  logger.error({ galat: e instanceof Error ? e.name : 'galat' }, 'live simpang: galat tak terduga');
  return status(500, { error: 'Live simpang tidak bisa diproses. Coba lagi.', code: 'LIVE_GALAT' });
}

/**
 * Status + `bolehHenti` (S6): true bila ada simpang aktif dan peminta super-admin atau yang memulainya. Identitas
 * pemulai tidak pernah dikirim.
 */
function denganIzin(
  k: KoleksiLive,
  a: { role: string; user: { id: string } },
): ReturnType<KoleksiLive['status']> & { bolehHenti: boolean } {
  const sa = a.role === ROLES.SUPER_ADMIN;
  const st = k.status(sa);
  return { ...st, bolehHenti: st.aktif && (sa || k.pemulai === a.user.id) };
}

type G = typeof globalThis & { __koleksiLiveApi?: () => KoleksiLive };
/** Untuk tes: koleksi palsu. */
export function gantiKoleksiApi(f: (() => KoleksiLive) | null): void {
  (globalThis as G).__koleksiLiveApi = f ?? undefined;
}
export const koleksiApi = (): KoleksiLive =>
  (globalThis as G).__koleksiLiveApi?.() ?? koleksiLive();

export const liveSimpangApi = new Elysia({ prefix: '/live-simpang' })
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .onBeforeHandle(({ set }) => {
    set.headers['cache-control'] = 'no-store';
  })
  .get('/', ({ actor }) => {
    const k = koleksiApi();
    k.perpanjang();
    return denganIzin(k, actor as NonNullable<typeof actor>);
  })
  .get('/pantau-otomatis', () => pantauOtomatis().ringkasan())
  .post('/:simpangId', async ({ actor, params, body, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    const b = (body ?? {}) as Record<string, unknown>;
    if (typeof b !== 'object' || Array.isArray(b))
      return status(400, { error: 'Data tidak valid.', code: 'DATA_TIDAK_VALID' });
    if (b.ganti === true && a.role !== ROLES.SUPER_ADMIN)
      return status(403, {
        error: 'Hanya pengelola (super-admin) yang boleh mengganti simpang yang sedang dipantau.',
        code: 'FORBIDDEN',
      });
    const sibukPantau = tolakBilaPantauMenyalakan(status as Jawab);
    if (sibukPantau) return sibukPantau;
    try {
      const k = koleksiApi();
      await k.mulai(params.simpangId, konteksDari(a, request.headers), {
        ganti: b.ganti,
        kameraIds: b.kameraIds,
      });
      // Mulai manual yang BERHASIL membatalkan jeda (henti manual / FPS rendah); bila gagal jeda tetap.
      pantauOtomatis().lanjutkan(params.simpangId);
      return denganIzin(k, a);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/:simpangId/lanjutkan', ({ params, status }) => {
    const po = pantauOtomatis();
    if (!po.ringkasan().aktif)
      return status(409, {
        error: 'Pemantauan otomatis sedang dimatikan; gunakan Mulai live simpang.',
        code: 'PANTAU_MATI',
      });
    const sibukPantau = tolakBilaPantauMenyalakan(status as Jawab);
    if (sibukPantau) return sibukPantau;
    const ada = po.lanjutkan(params.simpangId);
    if (ada) {
      logger.info({ simpangId: params.simpangId }, 'live simpang: jeda dilanjutkan');
      // Nyalakan segera (tanpa menunggu tick berikutnya); hasilnya terbaca dari status pantau-otomatis.
      void po.tick();
    }
    return { ok: true, dilanjutkan: ada };
  })
  .delete('/:simpangId', async ({ actor, params, status }) => {
    const a = actor as NonNullable<typeof actor>;
    const k = koleksiApi();
    const aktif = k.aktif;
    if (!aktif || aktif.simpangId !== params.simpangId)
      return status(404, { error: 'Simpang ini tidak sedang dipantau.', code: 'TIDAK_AKTIF' });
    if (a.role !== ROLES.SUPER_ADMIN && k.pemulai !== a.user.id)
      return status(403, {
        error:
          'Hanya pengelola (super-admin) atau yang memulai yang boleh menghentikan live simpang.',
        code: 'FORBIDDEN',
      });
    // Jeda DULU: supervisor tidak boleh menyalakan lagi selagi proses henti berjalan; dibatalkan bila henti gagal.
    pantauOtomatis().tundaManual(params.simpangId);
    try {
      await k.henti(params.simpangId);
      return { ok: true };
    } catch (e) {
      pantauOtomatis().batalTundaManual(params.simpangId);
      return keGalat(e, status as Jawab);
    }
  });
