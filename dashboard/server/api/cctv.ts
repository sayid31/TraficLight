/**
 * Endpoint CCTV (/api/app/cctv...): daftar kamera + status, periksa ulang, dan satu snapshot JPEG.
 * Daftar: semua peran yang login (anonim 401). Periksa ulang, snapshot, acuan, dan latar: HANYA super-admin
 * (lainnya 403).
 * Alamat CCTV tidak pernah masuk respons/log:
 * klien hanya mengirim id yang divalidasi terhadap daftar di server. Didaftarkan di server/api/app.ts.
 */
import { existsSync, readFileSync } from 'node:fs';
import { Elysia } from 'elysia';
import { AUDIT_ACTIONS, audit } from '../audit';
import { simpanAcuan, statusAcuan, UMUR_MAKS_CACHE_ACUAN_MS } from '../cctv/acuan';
import { jalurLatar, opsiLatarDariEnv, statusLatar } from '../cctv/latar';
import { GalatCctv, layananCctv } from '../cctv/layanan';
import { pesanGalatAman } from '../cctv/penyamaran';
import type { KeadaanStatus } from '../cctv/status';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { ROLES } from '../permissions';

type Jawab = (kode: number, isi: { error: string; code: string }) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatCctv) return status(e.status, { error: e.message, code: e.code });
  // Galat tak terduga: hanya nama dan pesan tersamar yang dicatat; respons generik.
  logger.error({ galat: pesanGalatAman(e) }, 'cctv: galat tak terduga');
  return status(500, {
    error: 'Terjadi kesalahan saat memproses CCTV. Coba lagi.',
    code: 'CCTV_GALAT',
  });
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

function publik(
  k: { id: string; lokasi: string; nama: string; asal: 'berkas' | 'ui' },
  s: KeadaanStatus,
) {
  return {
    id: k.id,
    asal: k.asal,
    lokasi: k.lokasi,
    nama: k.nama,
    status: s.status,
    memeriksa: s.memeriksa,
    alasan: s.alasan,
    kodeHttp: s.kodeHttp,
    diperiksaPada: iso(s.diperiksaMs),
    periksaBerikutnya: iso(s.berikutnyaMs),
  };
}

const tidakAda = () => new GalatCctv(404, 'KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');

/** Periksa ulang dan snapshot hanya super-admin (daftar boleh untuk semua peran yang login). */
const hanyaSuperAdmin = ({
  actor,
  status,
}: {
  actor: { role?: string | null } | null | undefined;
  status: Jawab;
}) => {
  if (actor?.role !== ROLES.SUPER_ADMIN)
    return status(403, {
      error: 'Hanya pengelola (super-admin) yang boleh melakukan ini.',
      code: 'FORBIDDEN',
    });
};

export const cctvApi = new Elysia()
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .get('/cctv', ({ status }) => {
    try {
      const { daftar, status: pantau } = layananCctv();
      const isi = daftar.muat();
      pantau.jadwalkan(isi.kamera.map((k) => k.id));
      return {
        pilihanAda: isi.pilihanAda,
        csvAda: isi.csvAda,
        kamera: isi.kamera.map((k) => publik(k, pantau.keadaan(k.id))),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post(
    '/cctv/:id/periksa',
    async ({ params, status }) => {
      try {
        const { daftar, status: pantau } = layananCctv();
        const k = daftar.cari(params.id);
        if (!k) throw tidakAda();
        return { kamera: publik(k, await pantau.periksaSekarang(k.id)) };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /** Satu gambar diam (JPEG). Bisa memuat wajah/plat: privat, tidak boleh di-cache bersama. */
  .get(
    '/cctv/:id/snapshot',
    async ({ actor, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const { daftar, snapshot } = layananCctv();
        const k = daftar.cari(params.id);
        if (!k) throw tidakAda();
        const h = await snapshot.ambil(k.id);
        if (!h.dariCache)
          void audit({
            actor: a.user,
            headers: request.headers,
            action: AUDIT_ACTIONS.CCTV_SNAPSHOT,
            targetType: 'kamera',
            targetId: k.id,
            summary: `Snapshot CCTV ${k.id} dibuka`,
            meta: { kameraId: k.id, lebar: h.lebar, tinggi: h.tinggi },
          });
        return new Response(h.jpeg as BodyInit, {
          headers: {
            'content-type': 'image/jpeg',
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
            'x-snapshot-diambil': new Date(h.diambilMs).toISOString(),
            'x-snapshot-lebar': String(h.lebar),
            'x-snapshot-tinggi': String(h.tinggi),
          },
        });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /** Jadikan snapshot kamera ini gambar acuan editor penanda (cache < 60 dtk dipakai; kalau tidak, ambil segar). */
  .post(
    '/cctv/:id/acuan',
    async ({ actor, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const { daftar, snapshot } = layananCctv();
        const k = daftar.cari(params.id);
        if (!k) throw tidakAda();
        const h = await snapshot.ambil(k.id, UMUR_MAKS_CACHE_ACUAN_MS);
        const m = simpanAcuan({
          kameraId: k.id,
          jpeg: h.jpeg,
          diambilMs: h.diambilMs,
          penulis: { id: a.user.id, nama: a.user.name },
        });
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.CCTV_ACUAN,
          targetType: 'kamera',
          targetId: k.id,
          summary: `Gambar acuan kamera ${k.id} diganti dari snapshot`,
          meta: { kameraId: k.id, lebar: m.lebar, tinggi: m.tinggi, sha256: m.sha256 },
        });
        return { lebar: m.lebar, tinggi: m.tinggi, sha256: m.sha256, diambil: m.diambil };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /**
   * Gambar latar antrean: mulai pembuatan (proses latar belakang; progres lewat GET). 409 bila kamera lain sedang
   * ditayangkan/dipakai atau pembuatan lain berjalan. Gambar latar sendiri tidak dilayani ke browser.
   */
  .post(
    '/cctv/:id/latar',
    async ({ actor, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const k = layananCctv().daftar.cari(params.id);
        if (!k) throw tidakAda();
        const { pembuatLatar } = await import('../cctv/latar-bawaan');
        const proses = pembuatLatar().mulai(
          k.id,
          { id: a.user.id, nama: a.user.name },
          { actor: a.user, headers: request.headers },
        );
        return status(202, { proses });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .post(
    '/cctv/:id/latar/batal',
    async ({ params, status }) => {
      try {
        const k = layananCctv().daftar.cari(params.id);
        if (!k) throw tidakAda();
        const { pembuatLatar } = await import('../cctv/latar-bawaan');
        return { dibatalkan: pembuatLatar().batal(k.id) };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /** Keadaan gambar latar (ada, waktu, ukuran, basi > 6 jam) + proses pembuatan (n/N, sisa waktu). */
  .get(
    '/cctv/:id/latar',
    async ({ params, status }) => {
      try {
        const k = layananCctv().daftar.cari(params.id);
        if (!k) throw tidakAda();
        const { pembuatLatar } = await import('../cctv/latar-bawaan');
        const o = opsiLatarDariEnv();
        return {
          latar: statusLatar(k.id),
          proses: pembuatLatar().status(k.id),
          pengaturan: { frame: o.frame, durasiDetik: Math.round(o.durasiMs / 1000) },
        };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /** Gambar latar (PNG) untuk pratinjau super-admin. Bisa memuat wajah/plat: privat, tidak boleh di-cache. */
  .get(
    '/cctv/:id/latar/gambar',
    ({ params, status }) => {
      try {
        const k = layananCctv().daftar.cari(params.id);
        if (!k) throw tidakAda();
        const { png } = jalurLatar(k.id);
        if (!existsSync(png))
          throw new GalatCctv(404, 'LATAR_TIDAK_ADA', 'Gambar latar kamera ini belum ada.');
        return new Response(new Uint8Array(readFileSync(png)), {
          headers: {
            'content-type': 'image/png',
            'cache-control': 'private, no-store',
            'x-content-type-options': 'nosniff',
          },
        });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  /** Keadaan gambar acuan (tanpa gambar; gambar dilayani GET /api/app/kamera/:id/frame). */
  .get(
    '/cctv/:id/acuan',
    ({ params, status }) => {
      try {
        const k = layananCctv().daftar.cari(params.id);
        if (!k) throw tidakAda();
        return statusAcuan(k.id);
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  );
