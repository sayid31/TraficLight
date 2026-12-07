/**
 * Endpoint penanda berversi (/api/app/kamera/:id/penanda...): hanya super-admin, versi tambah-saja,
 * penguncian optimis, rollback, audit. Peran super-admin disimulasikan lewat spyOn resolveUserRole
 * (sumber aslinya env SUPER_ADMIN_EMAILS).
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { eq } from 'drizzle-orm';
import { api } from '../server/api';
import { db } from '../server/db';
import { auditLog, penandaVersi } from '../server/db/schema';
import type { KonfigKamera } from '../server/lalin/konfig';
import { PARAMETER_BAWAAN } from '../server/lalin/konfig';
import * as rolesMod from '../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

const kamera = `cam-${crypto.randomUUID().slice(0, 8)}`;
afterAll(async () => {
  roleSpy.mockRestore();
  await db.delete(penandaVersi).where(eq(penandaVersi.kameraId, kamera));
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

function konfigContoh(id = kamera, geser = 0): KonfigKamera {
  return {
    versi: 1,
    kameraId: id,
    ukuranAcuan: { lebar: 1280, tinggi: 574 },
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.5 + geser, 0.2],
            [0.9, 0.2],
            [0.9, 0.6],
            [0.5 + geser, 0.6],
          ],
        },
        garisBerhenti: {
          id: 'g1',
          nama: 'Garis berhenti',
          a: [0.45, 0.7],
          b: [0.95, 0.7],
          dari: [0.7, 0.65],
        },
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

const panggil = (method: string, jalur: string, cookie?: string, body?: unknown) =>
  api.handle(
    new Request(`http://localhost/api/app/kamera/${jalur}`, {
      method,
      headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

const j = async (r: Response) => (await r.json()) as Record<string, any>;

describe('otorisasi', () => {
  test('anonim 401, user 403, admin 403, super-admin 200', async () => {
    expect((await panggil('GET', `${kamera}/penanda`)).status).toBe(401);
    const u = await pengguna('user');
    const a = await pengguna('admin');
    const s = await pengguna('super');
    for (const p of [u, a]) {
      expect((await panggil('GET', `${kamera}/penanda`, p.cookie)).status).toBe(403);
      expect((await panggil('GET', `${kamera}/penanda/riwayat`, p.cookie)).status).toBe(403);
      const put = await panggil('PUT', `${kamera}/penanda`, p.cookie, {
        konfig: konfigContoh(),
        versiDasar: null,
      });
      expect(put.status).toBe(403);
      expect((await j(put)).code).toBe('FORBIDDEN');
      expect(
        (await panggil('POST', `${kamera}/penanda/rollback`, p.cookie, { versi: 1 })).status,
      ).toBe(403);
    }
    const r = await panggil('GET', `${kamera}/penanda`, s.cookie);
    expect(r.status).toBe(200);
    expect((await j(r)).versi).toBeNull();
  });
});

describe('versi, bentrok, rollback, riwayat, audit', () => {
  test('alur lengkap', async () => {
    const s = await pengguna('super');
    // versi 1
    const r1 = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: konfigContoh(),
      versiDasar: null,
      catatan: 'awal',
    });
    expect(r1.status).toBe(200);
    expect((await j(r1)).nomor).toBe(1);
    // versi 2
    const r2 = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: konfigContoh(kamera, 0.05),
      versiDasar: 1,
    });
    expect((await j(r2)).nomor).toBe(2);
    // versiDasar basi
    const basi = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: konfigContoh(),
      versiDasar: 1,
    });
    expect(basi.status).toBe(409);
    const gb = await j(basi);
    expect(gb.code).toBe('VERSI_BENTROK');
    expect(typeof gb.error).toBe('string');
    expect(typeof gb.requestId).toBe('string');
    expect(gb.status).toBe(409);
    // aktif = 2
    const aktif = await j(await panggil('GET', `${kamera}/penanda`, s.cookie));
    expect(aktif.versi.nomor).toBe(2);
    // pratinjau
    const v1 = await j(await panggil('GET', `${kamera}/penanda/versi/1`, s.cookie));
    expect(v1.versi.konfig.kaki[0].zonaAntrean.titik[0][0]).toBe(0.5);
    expect((await panggil('GET', `${kamera}/penanda/versi/9`, s.cookie)).status).toBe(404);
    // rollback ke 1 -> versi 3
    const rb = await panggil('POST', `${kamera}/penanda/rollback`, s.cookie, {
      versi: 1,
      catatan: 'balik',
    });
    expect(rb.status).toBe(200);
    const rbj = await j(rb);
    expect(rbj.nomor).toBe(3);
    expect(rbj.dariVersi).toBe(1);
    expect(rbj.versi.konfig.kaki[0].zonaAntrean.titik[0][0]).toBe(0.5);
    expect(
      (await panggil('POST', `${kamera}/penanda/rollback`, s.cookie, { versi: 77 })).status,
    ).toBe(404);
    // riwayat
    const rw = (await j(await panggil('GET', `${kamera}/penanda/riwayat`, s.cookie))) as {
      riwayat: Record<string, any>[];
    };
    expect(rw.riwayat.map((x) => x.nomor)).toEqual([3, 2, 1]);
    expect(rw.riwayat[0]?.dariVersi).toBe(1);
    expect(rw.riwayat[0]?.penulis.nama).toBeTruthy();
    expect(rw.riwayat[0]?.penulis.id).toBe(s.id);
    expect(Number.isNaN(Date.parse(rw.riwayat[0]?.dibuatPada))).toBe(false);
    expect(rw.riwayat[0]?.konfig).toBeUndefined();
    expect(rw.riwayat[2]?.catatan).toBe('awal');
    // audit
    await Bun.sleep(50);
    const log = await db.select().from(auditLog).where(eq(auditLog.targetId, kamera));
    const aksi = log.map((l) => l.action).sort();
    expect(aksi).toEqual(['penanda.rollback', 'penanda.simpan', 'penanda.simpan']);
    expect(JSON.stringify(log.map((l) => l.meta))).not.toContain('ukuranAcuan');
  });
});

describe('validasi masukan', () => {
  test('kameraId tidak valid 400', async () => {
    const s = await pengguna('super');
    expect((await panggil('GET', 'CAM_BESAR/penanda', s.cookie)).status).toBe(400);
    expect((await panggil('GET', '-awal/penanda', s.cookie)).status).toBe(400);
  });

  test('catatan > 200 karakter 422', async () => {
    const s = await pengguna('super');
    const r = await panggil('PUT', `${kamera}-x/penanda`, s.cookie, {
      konfig: konfigContoh(`${kamera}-x`),
      versiDasar: null,
      catatan: 'a'.repeat(201),
    });
    expect(r.status).toBe(422);
    expect((await j(r)).code).toBe('CATATAN_TERLALU_PANJANG');
  });

  test('konfig bentuk salah atau kameraId beda 422; tidak tersimpan', async () => {
    const s = await pengguna('super');
    const r = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: { sembarang: true },
      versiDasar: 3,
    });
    expect(r.status).toBe(422);
    const b = await j(r);
    expect(b.code).toBe('KONFIG_TIDAK_VALID');
    expect(Array.isArray(b.galat)).toBe(true);
    const beda = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: konfigContoh('cam-lain'),
      versiDasar: 3,
    });
    expect(beda.status).toBe(422);
  });

  test('versiDasar wajib ada', async () => {
    const s = await pengguna('super');
    const r = await panggil('PUT', `${kamera}/penanda`, s.cookie, { konfig: konfigContoh() });
    expect(r.status).toBe(422);
  });

  test('konfig terlalu besar ditolak (413)', async () => {
    const s = await pengguna('super');
    const besar = konfigContoh();
    besar.privasi.catatan = 'x'.repeat(110 * 1024);
    const r = await panggil('PUT', `${kamera}/penanda`, s.cookie, {
      konfig: besar,
      versiDasar: 3,
    });
    expect(r.status).toBe(413);
    expect((await j(r)).code).toBe('KONFIG_TERLALU_BESAR');
  });

  test('kamera lain tidak terpengaruh', async () => {
    const s = await pengguna('super');
    const lain = `${kamera}-lain`;
    const r = await j(await panggil('GET', `${lain}/penanda`, s.cookie));
    expect(r.versi).toBeNull();
  });
});
