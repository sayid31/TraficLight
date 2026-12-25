/**
 * Simpang dan kaki (/api/app/simpang...). Baca (daftar, satu simpang): semua peran yang login (anonim 401).
 * Tulis (buat, ubah, hapus simpang; tambah, ubah, lepas kaki): HANYA super-admin (403), dengan audit
 * `simpang.buat|ubah|hapus`. Respons memuat info kamera tanpa alamat. `no-store`. Body `unknown`, validasi manual.
 */
import { Elysia } from 'elysia';
import { HARI_POLA_SAH, polaCache } from '../analisis/muat-pola';
import { AUDIT_ACTIONS, audit } from '../audit';
import { koordinatorBayangan } from '../bayangan';
import { type BayanganPantau, bayanganMati, LABEL_SIMULASI } from '../bayangan/kontrak';
import type { KoordinatorBayangan } from '../bayangan/koordinator';
import { keCsv, ringkas } from '../bayangan/log-keputusan';
import { BATAS_BACA_MAKS, bacaKeputusan, bacaUntukRingkasan } from '../bayangan/log-penyimpanan';
import { layananCctv } from '../cctv/layanan';
import type { StatusKoleksi } from '../deteksi/koleksi-live';
import { resolveActor } from '../guard';
import { logger } from '../logger';
import { ROLES } from '../permissions';
import { repoSimpang } from '../simpang/bawaan';
import { ringkasanSimpangCache } from '../simpang/muat-pantau';
import type { SimpangLengkap } from '../simpang/repo';
import {
  GalatSimpang,
  idSimpang,
  parseBuat,
  parseKaki,
  parseUbah,
  parseUbahKaki,
} from '../simpang/validasi';
import { koleksiApi } from './live-simpang';

type G = typeof globalThis & {
  __koordinatorBayanganApi?: () => Pick<KoordinatorBayangan, 'potret'>;
};
/** Untuk tes: koordinator bayangan palsu. */
export function gantiKoordinatorBayanganApi(
  f: (() => Pick<KoordinatorBayangan, 'potret'>) | null,
): void {
  (globalThis as G).__koordinatorBayanganApi = f ?? undefined;
}

/** Potret bayangan; galat apa pun = bagian bayangan mati dengan alasan umum (ringkasan tetap tersaji). */
function potretBayangan(simpangId: string): BayanganPantau {
  try {
    return ((globalThis as G).__koordinatorBayanganApi?.() ?? koordinatorBayangan()).potret(
      simpangId,
    );
  } catch (e) {
    logger.error({ galat: e instanceof Error ? e.name : 'galat' }, 'bayangan: potret gagal');
    return bayanganMati('Lampu simulasi tidak tersedia saat ini.');
  }
}

/** Waktu query: epoch ms atau tanggal ISO. Bawaan: 24 jam terakhir. Tidak sah / dari > sampai = DATA_TIDAK_VALID (400). */
function rentangLog(dariQ: unknown, sampaiQ: unknown, sekarang = Date.now()) {
  const baca = (v: unknown, bawaan: number): number => {
    if (v === undefined || v === '') return bawaan;
    const s = String(v);
    const n = /^\d{1,15}$/.test(s) ? Number(s) : Date.parse(s);
    if (!Number.isFinite(n)) throw new GalatSimpang('DATA_TIDAK_VALID');
    return n;
  };
  const sampai = baca(sampaiQ, sekarang);
  const dari = baca(dariQ, sampai - 24 * 3600_000);
  if (dari > sampai) throw new GalatSimpang('DATA_TIDAK_VALID');
  return { dari, sampai };
}

type Jawab = (kode: number, isi: { error: string; code: string }) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatSimpang) return status(e.status, { error: e.message, code: e.code });
  logger.error({ galat: e instanceof Error ? e.name : 'galat' }, 'simpang: galat tak terduga');
  return status(500, {
    error: 'Terjadi kesalahan saat memproses simpang. Coba lagi.',
    code: 'SIMPANG_GALAT',
  });
}

/** Tambahkan info kamera publik (nama, ada di daftar, status terakhir) tanpa alamat dan tanpa memicu pemeriksaan. */
function perkaya(s: SimpangLengkap) {
  const { daftar, status } = layananCctv();
  return {
    ...s,
    kaki: s.kaki.map((k) => {
      const kam = daftar.cari(k.kameraId);
      return {
        ...k,
        kamera: {
          ada: kam !== null,
          nama: kam?.nama ?? null,
          asal: kam?.asal ?? null,
          status: kam ? status.keadaan(k.kameraId).status : null,
        },
      };
    }),
  };
}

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

export const simpangApi = new Elysia({ prefix: '/simpang' })
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .onBeforeHandle(({ set }) => {
    set.headers['cache-control'] = 'no-store';
  })
  .get('/', ({ query, status }) => {
    try {
      const daerah =
        typeof query.daerah === 'string' && query.daerah.trim() ? query.daerah : undefined;
      const semua = repoSimpang().daftar();
      const dipilih = daerah
        ? semua.filter((s) => s.daerah.toLowerCase() === daerah.toLowerCase())
        : semua;
      return {
        daerah: [...new Set(semua.map((s) => s.daerah))].sort(),
        simpang: dipilih.map(perkaya),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/:id/pantau', ({ params, status }) => {
    // Hanya BACA: tidak memulai atau memperpanjang sewa live simpang (itu tugas GET /live-simpang).
    try {
      const s = repoSimpang().ambil(idSimpang(params.id));
      if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
      const { daftar } = layananCctv();
      const ringkasan = ringkasanSimpangCache(
        s,
        (): StatusKoleksi | null => {
          try {
            return koleksiApi().status(false);
          } catch {
            return null;
          }
        },
        { namaKamera: (id) => daftar.cari(id)?.nama ?? null },
      );
      // S7: lampu bayangan (simulasi), tidak di-cache: potret jam server terbaru tiap permintaan.
      return { ...ringkasan, bayangan: potretBayangan(s.id) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/:id/bayangan/keputusan/ringkasan', ({ params, query, status }) => {
    // L2: ringkasan log keputusan bayangan (jumlah, persen waktu per mode, distribusi fase). Tanpa URL kamera.
    try {
      const s = repoSimpang().ambil(idSimpang(params.id));
      if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
      const { dari, sampai } = rentangLog(query.dari, query.sampai);
      return {
        simpangId: s.id,
        dari,
        sampai,
        satuan: 'kendaraan',
        ...ringkas(bacaUntukRingkasan(s.id, dari, sampai)),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/:id/bayangan/keputusan', ({ params, query, status }) => {
    // L2: log keputusan bayangan (simulasi), json atau csv. Maks 5000 baris (yang terbaru). Tanpa URL kamera.
    try {
      const s = repoSimpang().ambil(idSimpang(params.id));
      if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
      const { dari, sampai } = rentangLog(query.dari, query.sampai);
      const batasMentah = query.batas === undefined ? '500' : String(query.batas);
      if (!/^\d{1,5}$/.test(batasMentah) || Number(batasMentah) < 1)
        throw new GalatSimpang('DATA_TIDAK_VALID');
      const batas = Math.min(BATAS_BACA_MAKS, Number(batasMentah));
      const format = query.format === undefined ? 'json' : String(query.format);
      if (format !== 'json' && format !== 'csv') throw new GalatSimpang('DATA_TIDAK_VALID');
      const baris = bacaKeputusan(s.id, dari, sampai, batas);
      if (format === 'csv')
        return new Response(keCsv(baris), {
          headers: {
            'content-type': 'text/csv; charset=utf-8',
            'content-disposition': `attachment; filename="keputusan-bayangan-${s.id}.csv"`,
            'cache-control': 'no-store',
          },
        });
      return {
        simpangId: s.id,
        label: LABEL_SIMULASI,
        satuan: 'kendaraan',
        dari,
        sampai,
        batas,
        jumlah: baris.length,
        keputusan: baris,
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/:id/pola', ({ params, query, status }) => {
    // Hanya BACA `sampel_menit`; semua peran login. Tanpa URL kamera dan tanpa frame.
    try {
      const s = repoSimpang().ambil(idSimpang(params.id));
      if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
      const hariMentah = query.hari === undefined ? '7' : String(query.hari);
      const hari = /^\d{1,3}$/.test(hariMentah) ? Number(hariMentah) : Number.NaN;
      if (!HARI_POLA_SAH.includes(hari)) throw new GalatSimpang('DATA_TIDAK_VALID');
      let kameraId: string | null = null;
      if (query.kaki !== undefined && query.kaki !== '') {
        if (typeof query.kaki !== 'string' || !s.kaki.some((k) => k.kameraId === query.kaki))
          throw new GalatSimpang('DATA_TIDAK_VALID');
        kameraId = query.kaki;
      }
      const { daftar } = layananCctv();
      return polaCache(s, hari, kameraId, { namaKamera: (id) => daftar.cari(id)?.nama ?? null });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/:id', ({ params, status }) => {
    try {
      const s = repoSimpang().ambil(idSimpang(params.id));
      if (!s) throw new GalatSimpang('SIMPANG_TIDAK_ADA');
      return { simpang: perkaya(s) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post(
    '/',
    ({ actor, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const s = repoSimpang().buat(parseBuat(body as unknown), a.user.email ?? a.user.id);
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_BUAT,
          targetType: 'simpang',
          targetId: s.id,
          summary: `Simpang ${s.id} dibuat`,
          meta: { simpangId: s.id, jumlahKaki: s.kaki.length },
        });
        return status(201, { simpang: perkaya(s) });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .put(
    '/:id',
    ({ actor, params, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const s = repoSimpang().ubah(idSimpang(params.id), parseUbah(body as unknown));
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_UBAH,
          targetType: 'simpang',
          targetId: s.id,
          summary: `Simpang ${s.id} diubah`,
          meta: { simpangId: s.id },
        });
        return { simpang: perkaya(s) };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .delete(
    '/:id',
    ({ actor, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const id = idSimpang(params.id);
        repoSimpang().hapus(id);
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_HAPUS,
          targetType: 'simpang',
          targetId: id,
          summary: `Simpang ${id} dihapus`,
          meta: { simpangId: id },
        });
        return { dihapus: true };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .post(
    '/:id/kaki',
    ({ actor, params, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const id = idSimpang(params.id);
        const k = parseKaki(body as unknown);
        const s = repoSimpang().tambahKaki(id, k);
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_UBAH,
          targetType: 'simpang',
          targetId: id,
          summary: `Kaki ${k.kameraId} ditambahkan ke simpang ${id}`,
          meta: { simpangId: id, kameraId: k.kameraId, arah: k.arah },
        });
        return status(201, { simpang: perkaya(s) });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .put(
    '/:id/kaki/:kameraId',
    ({ actor, params, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const id = idSimpang(params.id);
        const s = repoSimpang().ubahKaki(id, params.kameraId, parseUbahKaki(body as unknown));
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_UBAH,
          targetType: 'simpang',
          targetId: id,
          summary: `Kaki ${params.kameraId} pada simpang ${id} diubah`,
          meta: { simpangId: id, kameraId: params.kameraId },
        });
        return { simpang: perkaya(s) };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  )
  .delete(
    '/:id/kaki/:kameraId',
    ({ actor, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const id = idSimpang(params.id);
        const s = repoSimpang().hapusKaki(id, params.kameraId);
        void audit({
          actor: a.user,
          headers: request.headers,
          action: AUDIT_ACTIONS.SIMPANG_UBAH,
          targetType: 'simpang',
          targetId: id,
          summary: `Kaki ${params.kameraId} dilepas dari simpang ${id}`,
          meta: { simpangId: id, kameraId: params.kameraId },
        });
        return { simpang: perkaya(s) };
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { beforeHandle: hanyaSuperAdmin },
  );
