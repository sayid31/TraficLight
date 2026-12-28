/**
 * API produk di /api/app/* - rumah endpoint fitur app. Setiap rute di sini butuh
 * pengguna yang sudah masuk (peran apa pun, sesi cookie). Batas per peran: cek
 * `actor.role` di handler dan balas 403.
 */
import { Elysia, t } from 'elysia';
import { cariKamera, daftarKartu } from '../../app/lib/mock-kamera';
import { AUDIT_ACTIONS, audit } from '../audit';
import { resolveActor } from '../guard';
import {
  daftarIzinLengkap,
  emailBerlevelAdmin,
  hapusIzin,
  normalisasiEmail,
  tambahIzin,
} from '../izin';
import { isAdminRole, ROLES } from '../permissions';
import { cctvApi } from './cctv';
import { cctvTambahanApi } from './cctv-tambahan';
import { latihApi } from './latih';
import { liveApi } from './live';
import { liveSimpangApi } from './live-simpang';
import { logServerApi } from './log-server';
import { pantauApi } from './pantau';
import { penandaApi } from './penanda';
import { sampelApi } from './sampel';
import { simpangApi } from './simpang';
import { simulasiApi } from './simulasi';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const appApi = new Elysia({ prefix: '/app' })
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  /** Penanda berversi per kamera (khusus super-admin). */
  .use(penandaApi)
  /** CCTV: daftar, status, snapshot (khusus super-admin). */
  .use(cctvTambahanApi)
  .use(cctvApi)
  /** Server log: baca-saja atas logBuffer (khusus super-admin). */
  .use(logServerApi)
  /** Simpang dan kaki (baca: semua peran login; tulis: super-admin). */
  .use(simpangApi)
  /** Alat latih: rekam klip CCTV, daftar, hapus (khusus super-admin). */
  .use(latihApi)
  /** Simulasi lampu lalu lintas di SUMO (khusus super-admin). */
  .use(simulasiApi)
  /** Tampilan live (WebSocket dicegat di prod.ts/dev.ts; rute ini untuk non-upgrade). Khusus super-admin. */
  .use(liveApi)
  .use(liveSimpangApi)
  /** Deret sampel angka per kamera (semua peran yang login). */
  .use(sampelApi)
  /** Ringkasan Layar pantau: angka terakhir per kamera (semua peran yang login). */
  .use(pantauApi)
  /** Siapa yang memanggil. */
  .get('/whoami', ({ actor }) => {
    const a = actor as NonNullable<typeof actor>;
    return { userId: a.user.id, name: a.user.name, role: a.role };
  })
  /** DATA CONTOH: daftar kamera palsu (ganti dengan data nyata pada tahap berikutnya). */
  .get('/kamera', () => ({ contoh: true, kamera: daftarKartu() }))
  .get('/kamera/:id', ({ params, status }) => {
    const k = cariKamera(params.id);
    return k
      ? { contoh: true, kamera: k }
      : status(404, { error: 'Kamera tidak ditemukan.', code: 'KAMERA_TIDAK_ADA' });
  })
  /** Daftar izin masuk (khusus admin/super-admin; dipakai halaman /app/pengguna). */
  .get('/izin', async ({ actor, status }) => {
    const a = actor as NonNullable<typeof actor>;
    if (!isAdminRole(a.role))
      return status(403, {
        error: 'Hanya admin yang boleh melihat daftar izin.',
        code: 'FORBIDDEN',
      });
    return { izin: await daftarIzinLengkap() };
  })
  /** Tambah/ubah izin masuk (khusus admin). peran: user (viewer) atau admin. */
  .post(
    '/izin',
    async ({ actor, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      if (!isAdminRole(a.role))
        return status(403, {
          error: 'Hanya admin yang boleh mengubah daftar izin.',
          code: 'FORBIDDEN',
        });
      const email = normalisasiEmail(body.email);
      if (!EMAIL_RE.test(email))
        return status(400, { error: 'Format email tidak valid.', code: 'EMAIL_TIDAK_VALID' });
      const peran = body.peran ?? ROLES.USER;
      // Memberi peran admin hanya boleh oleh super-admin.
      if (peran === ROLES.ADMIN && a.role !== ROLES.SUPER_ADMIN)
        return status(403, {
          error: 'Hanya pengelola (super-admin) yang boleh memberi peran admin.',
          code: 'FORBIDDEN',
        });
      // Admin tidak boleh menimpa (mis. menurunkan) izin admin/super-admin.
      if (a.role !== ROLES.SUPER_ADMIN && (await emailBerlevelAdmin(email)))
        return status(403, {
          error: 'Hanya pengelola (super-admin) yang boleh mengubah izin admin.',
          code: 'FORBIDDEN',
        });
      await tambahIzin({ email, peran, catatan: body.catatan ?? null, dibuatOleh: a.user.email });
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.IZIN_TAMBAH,
        targetType: 'izin',
        targetId: email,
        summary: `Email ${email} diizinkan masuk (${peran})`,
      });
      return { email, peran };
    },
    {
      body: t.Object({
        email: t.String({ maxLength: 254 }),
        peran: t.Optional(t.Union([t.Literal('user'), t.Literal('admin')])),
        catatan: t.Optional(t.String({ maxLength: 200 })),
      }),
    },
  )
  /** Cabut izin masuk (khusus admin). Akun yang sudah ada ditolak guard pada permintaan berikutnya. */
  .delete(
    '/izin',
    async ({ actor, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      if (!isAdminRole(a.role))
        return status(403, {
          error: 'Hanya admin yang boleh mengubah daftar izin.',
          code: 'FORBIDDEN',
        });
      const email = normalisasiEmail(body.email);
      if (email === normalisasiEmail(a.user.email))
        return status(400, {
          error: 'Tidak bisa mencabut izin akun sendiri.',
          code: 'AKUN_SENDIRI',
        });
      if (a.role !== ROLES.SUPER_ADMIN && (await emailBerlevelAdmin(email)))
        return status(403, {
          error: 'Hanya pengelola (super-admin) yang boleh mencabut izin admin.',
          code: 'FORBIDDEN',
        });
      const ada = await hapusIzin(email);
      if (!ada) return status(404, { error: 'Email tidak ada di daftar izin.', code: 'TIDAK_ADA' });
      void audit({
        actor: a.user,
        headers: request.headers,
        action: AUDIT_ACTIONS.IZIN_HAPUS,
        targetType: 'izin',
        targetId: email,
        summary: `Izin masuk ${email} dicabut`,
      });
      return { email };
    },
    { body: t.Object({ email: t.String({ maxLength: 254 }) }) },
  );
