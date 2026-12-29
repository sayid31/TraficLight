/**
 * API live simpang (/api/app/live-simpang..., S4) dengan koleksi PALSU: izin (anonim 401, semua peran login boleh
 * status/mulai, `ganti` dan henti milik orang lain hanya super-admin), pemetaan kode galat ke status HTTP,
 * `provider` hanya untuk super-admin, dan tanpa alamat CCTV di respons.
 */
import { afterAll, afterEach, describe, expect, spyOn, test } from 'bun:test';
import { gantiKoleksiApi, statusGalatLive } from '../server/api/live-simpang';
import { pantauOtomatis } from '../server/deteksi/koleksi-bawaan';
import type { KoleksiLive, StatusKoleksi } from '../server/deteksi/koleksi-live';
import { GalatLive, type KonteksLive } from '../server/deteksi/pengelola';
import { panggilJson, siapkanPengguna } from './helpers/cctv-simpang';
import { dibuat, lepasSemuaKunciUji, rakit } from './helpers/koleksi-palsu';

const siap = siapkanPengguna();

class KoleksiPalsu {
  simpang: string | null = null;
  pemulaiId: string | null = null;
  galat: GalatLive | null = null;
  diperpanjang = 0;
  mulaiDipanggil: Array<{ id: unknown; konteks: KonteksLive; opsi: unknown }> = [];
  get aktif() {
    return this.simpang
      ? { simpangId: this.simpang, nama: 'Simpang Uji', kameraIds: ['k1'] }
      : null;
  }
  get pemulai() {
    return this.pemulaiId;
  }
  perpanjang() {
    this.diperpanjang++;
    return this.simpang !== null;
  }
  status(superAdmin = false): StatusKoleksi {
    return {
      aktif: this.simpang !== null,
      simpangId: this.simpang,
      nama: this.simpang ? 'Simpang Uji' : null,
      mulai: null,
      sewaSampai: null,
      kameraMaks: 4,
      fpsTotal: 20,
      fpsPerKamera: 5,
      peringatanAnggaran: false,
      kamera: [],
      dilewati: [],
      ...(superAdmin ? { provider: 'dml' as const } : {}),
    };
  }
  async mulai(id: unknown, konteks: KonteksLive, opsi: unknown) {
    this.mulaiDipanggil.push({ id, konteks, opsi });
    if (this.galat) throw this.galat;
    this.simpang = String(id);
    this.pemulaiId = konteks.actor?.id ?? null;
    return this.status(konteks.actor?.role === 'super-admin');
  }
  async henti(id?: string) {
    if (!this.simpang || (id && id !== this.simpang)) return false;
    this.simpang = null;
    return true;
  }
}

let palsu = new KoleksiPalsu();
/** Koleksi ASLI (PengelolaLive asli, sumber/detektor palsu) untuk tes balapan dan kebocoran alamat. */
let nyata: KoleksiLive | null = null;
gantiKoleksiApi(() => nyata ?? (palsu as unknown as KoleksiLive));
afterEach(async () => {
  palsu = new KoleksiPalsu();
  nyata = null;
  for (const k of dibuat.splice(0)) await k.henti(undefined, 'tutup-server').catch(() => false);
  lepasSemuaKunciUji();
});
afterAll(async () => {
  gantiKoleksiApi(null);
  await siap.bersihkan();
});

describe('API live simpang', () => {
  test('anonim 401 untuk semua jalur', async () => {
    expect((await panggilJson('GET', '/live-simpang')).status).toBe(401);
    expect((await panggilJson('POST', '/live-simpang/cacaban', undefined, {})).status).toBe(401);
    expect((await panggilJson('DELETE', '/live-simpang/cacaban')).status).toBe(401);
  });

  test('status: semua peran; provider hanya super-admin; memperpanjang sewa; no-store', async () => {
    const u = await siap.pengguna('user');
    const s = await siap.pengguna('super');
    const ru = await panggilJson('GET', '/live-simpang', u.cookie);
    expect(ru.status).toBe(200);
    expect(ru.json.provider).toBeUndefined();
    expect(ru.json.fpsPerKamera).toBe(5);
    const rs = await panggilJson('GET', '/live-simpang', s.cookie);
    expect(rs.json.provider).toBe('dml');
    expect(palsu.diperpanjang).toBe(2);
  });

  test('mulai: user boleh; ganti hanya super-admin (403); konteks berisi peran; galat dipetakan ke HTTP', async () => {
    const u = await siap.pengguna('user');
    const s = await siap.pengguna('super');
    const r = await panggilJson('POST', '/live-simpang/cacaban', u.cookie, {});
    expect(r.status).toBe(200);
    expect(r.json.simpangId).toBe('cacaban');
    expect(palsu.mulaiDipanggil[0]?.konteks.actor?.role).toBe('user');
    const g = await panggilJson('POST', '/live-simpang/lain', u.cookie, { ganti: true });
    expect(g.status).toBe(403);
    expect(g.json.code).toBe('FORBIDDEN');
    palsu.galat = new GalatLive(
      'SIMPANG_LAIN_AKTIF',
      'Simpang lain sedang dipantau: "Simpang Uji".',
    );
    const b = await panggilJson('POST', '/live-simpang/lain', s.cookie, {});
    expect(b.status).toBe(409);
    expect(b.json.code).toBe('SIMPANG_LAIN_AKTIF');
    palsu.galat = new GalatLive('HOST_DILARANG', 'Alamat kamera "k1" tidak diizinkan.');
    const h = await panggilJson('POST', '/live-simpang/lain', s.cookie, {});
    expect(h.status).toBe(403);
    expect(h.teks).not.toMatch(/https?:\/\//);
    palsu.galat = new GalatLive('SIMPANG_TIDAK_ADA', 'Simpang tidak ditemukan.');
    expect((await panggilJson('POST', '/live-simpang/x', s.cookie, {})).status).toBe(404);
    palsu.galat = null;
    expect((await panggilJson('POST', '/live-simpang/x', s.cookie, [1])).status).toBe(400);
  });

  test('henti: tidak aktif 404; user lain 403; pemulai atau super-admin boleh', async () => {
    const u1 = await siap.pengguna('user');
    const u2 = await siap.pengguna('user');
    const s = await siap.pengguna('super');
    expect((await panggilJson('DELETE', '/live-simpang/cacaban', u1.cookie)).status).toBe(404);
    await panggilJson('POST', '/live-simpang/cacaban', u1.cookie, {});
    expect((await panggilJson('DELETE', '/live-simpang/cacaban', u2.cookie)).status).toBe(403);
    expect((await panggilJson('DELETE', '/live-simpang/lain', u1.cookie)).status).toBe(404);
    expect((await panggilJson('DELETE', '/live-simpang/cacaban', u1.cookie)).status).toBe(200);
    await panggilJson('POST', '/live-simpang/cacaban', u1.cookie, {});
    expect((await panggilJson('DELETE', '/live-simpang/cacaban', s.cookie)).status).toBe(200);
    expect(palsu.aktif).toBeNull();
  });

  test('GET /pantau-otomatis: 401 tanpa sesi; respons hanya status tanpa URL', async () => {
    expect((await panggilJson('GET', '/live-simpang/pantau-otomatis')).status).toBe(401);
    const u = await siap.pengguna('user');
    const r = await panggilJson('GET', '/live-simpang/pantau-otomatis', u.cookie);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ aktif: false, simpang: {}, lambat: [], jeda: {} }); // env tes mematikan
    expect(r.teks).not.toMatch(/https?:\/\/|rtsp:/i);
  });

  test('DELETE menjeda pemantauan otomatis SEBELUM henti; dibatalkan bila henti gagal', async () => {
    const u = await siap.pengguna('user');
    const urutan: string[] = [];
    const po = pantauOtomatis();
    const s1 = spyOn(po, 'tundaManual').mockImplementation((id: string) => {
      urutan.push(`tunda:${id}`);
    });
    const s2 = spyOn(po, 'batalTundaManual').mockImplementation((id: string) => {
      urutan.push(`batal:${id}`);
    });
    try {
      await panggilJson('POST', '/live-simpang/cacaban', u.cookie, {});
      const asli = palsu.henti.bind(palsu);
      palsu.henti = async (id?: string) => {
        urutan.push('henti');
        return asli(id);
      };
      expect((await panggilJson('DELETE', '/live-simpang/cacaban', u.cookie)).status).toBe(200);
      expect(urutan).toEqual(['tunda:cacaban', 'henti']);
      urutan.length = 0;
      await panggilJson('POST', '/live-simpang/cacaban', u.cookie, {});
      palsu.henti = async () => {
        throw new GalatLive('LIVE_GALAT', 'gagal');
      };
      expect((await panggilJson('DELETE', '/live-simpang/cacaban', u.cookie)).status).toBe(409);
      expect(urutan).toEqual(['tunda:cacaban', 'batal:cacaban']);
    } finally {
      s1.mockRestore();
      s2.mockRestore();
    }
  });

  test('POST lanjutkan: 401 tanpa sesi; 409 PANTAU_MATI saat dimatikan; membatalkan jeda saat hidup', async () => {
    expect((await panggilJson('POST', '/live-simpang/cacaban/lanjutkan')).status).toBe(401);
    const u = await siap.pengguna('user');
    const mati = await panggilJson('POST', '/live-simpang/cacaban/lanjutkan', u.cookie, {});
    expect(mati.status).toBe(409);
    expect((mati.json as { code: string }).code).toBe('PANTAU_MATI');
    const po = pantauOtomatis();
    const s1 = spyOn(po, 'ringkasan').mockReturnValue({
      aktif: true,
      simpang: {},
      lambat: [],
      jeda: {},
    });
    const s2 = spyOn(po, 'lanjutkan').mockReturnValue(true);
    const s3 = spyOn(po, 'tick').mockResolvedValue();
    try {
      const r = await panggilJson('POST', '/live-simpang/cacaban/lanjutkan', u.cookie, {});
      expect(r.status).toBe(200);
      expect(r.json).toEqual({ ok: true, dilanjutkan: true });
      expect(s2).toHaveBeenCalledWith('cacaban');
      expect(s3).toHaveBeenCalledTimes(1);
    } finally {
      s1.mockRestore();
      s2.mockRestore();
      s3.mockRestore();
    }
  });

  test('POST mulai dan lanjutkan saat supervisor sedang menyalakan: 409 jelas, tidak menggantung', async () => {
    const u = await siap.pengguna('user');
    const po = pantauOtomatis();
    const s1 = spyOn(po, 'sedangMenyalakan').mockReturnValue('cacaban');
    const s2 = spyOn(po, 'ringkasan').mockReturnValue({
      aktif: true,
      simpang: {},
      lambat: [],
      jeda: {},
    });
    const sebelum = palsu.mulaiDipanggil.length;
    try {
      for (const jalur of ['/live-simpang/cacaban', '/live-simpang/cacaban/lanjutkan']) {
        const r = await panggilJson('POST', jalur, u.cookie, {});
        expect(r.status).toBe(409);
        expect((r.json as { code: string }).code).toBe('PANTAU_MENYALAKAN');
      }
      expect(palsu.mulaiDipanggil.length).toBe(sebelum);
    } finally {
      s1.mockRestore();
      s2.mockRestore();
    }
  });

  test('POST mulai manual membatalkan jeda simpang itu', async () => {
    const u = await siap.pengguna('user');
    const s = spyOn(pantauOtomatis(), 'lanjutkan').mockReturnValue(true);
    try {
      expect((await panggilJson('POST', '/live-simpang/cacaban', u.cookie, {})).status).toBe(200);
      expect(s).toHaveBeenCalledWith('cacaban');
    } finally {
      s.mockRestore();
    }
  });

  test('pemetaan kode galat', () => {
    expect(statusGalatLive('SESI_SIBUK')).toBe(409);
    expect(statusGalatLive('SERVER_SIBUK')).toBe(409);
    expect(statusGalatLive('BATAS_KAMERA')).toBe(409);
    expect(statusGalatLive('LIVE_KAMERA_AKTIF')).toBe(409);
    expect(statusGalatLive('KAMERA_BUKAN_SIMPANG')).toBe(400);
    expect(statusGalatLive('SIMPANG_TIDAK_VALID')).toBe(400);
    expect(statusGalatLive('SIMPANG_TANPA_KAMERA')).toBe(422);
    expect(statusGalatLive('MODEL_TIDAK_ADA')).toBe(503);
  });
});

describe('API live simpang dengan koleksi asli', () => {
  const HOST_UJI = 'rahasia.example';

  test('dua POST bersamaan untuk simpang berbeda: tepat satu berhasil, lainnya 409 SIMPANG_LAIN_AKTIF', async () => {
    const r = rakit();
    nyata = r.koleksi;
    const u = await siap.pengguna('user');
    const [a, b] = await Promise.all([
      panggilJson('POST', '/live-simpang/cacaban', u.cookie, {}),
      panggilJson('POST', '/live-simpang/lain', u.cookie, {}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect([a.json.code, b.json.code]).toContain('SIMPANG_LAIN_AKTIF');
    const [c, d] = await Promise.all([
      panggilJson('POST', '/live-simpang/lain', u.cookie, {}),
      panggilJson('POST', '/live-simpang/lain', u.cookie, {}),
    ]);
    // simpang yang sudah aktif: keduanya bergabung atau keduanya ditolak bersama, tanpa grup ganda
    expect(c.status).toBe(d.status);
    expect(r.koleksi.aktif).not.toBeNull();
  });

  test('ganti gagal (alamat simpang baru dilarang): 403, simpang lama tetap; respons tanpa host URL uji', async () => {
    const r = rakit({ dilarang: ['lain-u'] });
    nyata = r.koleksi;
    const u = await siap.pengguna('user');
    const s = await siap.pengguna('super');
    const semua: string[] = [];
    const minta = async (m: string, j: string, c: string, b?: unknown) => {
      const x = await panggilJson(m, j, c, b);
      semua.push(x.teks);
      return x;
    };
    expect((await minta('POST', '/live-simpang/cacaban', u.cookie, {})).status).toBe(200);
    const g = await minta('POST', '/live-simpang/lain', s.cookie, { ganti: true });
    expect(g.status).toBe(403);
    expect(g.json.code).toBe('HOST_DILARANG');
    expect(r.koleksi.aktif?.simpangId).toBe('cacaban');
    await minta('GET', '/live-simpang', u.cookie);
    await minta('GET', '/live-simpang', s.cookie);
    await minta('POST', '/live-simpang/lain', u.cookie, {});
    await minta('POST', '/live-simpang/lain', s.cookie, { ganti: 'ya' });
    await minta('DELETE', '/live-simpang/cacaban', s.cookie);
    for (const t of semua) {
      expect(t).not.toContain(HOST_UJI);
      expect(t).not.toMatch(/https?:\/\//);
    }
  });
});

describe('API live simpang: bolehHenti (S6)', () => {
  test('pemulai dan super-admin true, user lain false, tidak aktif false; identitas pemulai tidak dikirim', async () => {
    const u1 = await siap.pengguna('user');
    const u2 = await siap.pengguna('user');
    const s = await siap.pengguna('super');
    expect((await panggilJson('GET', '/live-simpang', u1.cookie)).json.bolehHenti).toBe(false);
    const r = await panggilJson('POST', '/live-simpang/cacaban', u1.cookie, {});
    expect(r.json.bolehHenti).toBe(true);
    const a = await panggilJson('GET', '/live-simpang', u1.cookie);
    const b = await panggilJson('GET', '/live-simpang', u2.cookie);
    const c = await panggilJson('GET', '/live-simpang', s.cookie);
    expect([a.json.bolehHenti, b.json.bolehHenti, c.json.bolehHenti]).toEqual([true, false, true]);
    expect(b.teks).not.toContain(u1.id);
    expect(Object.keys(b.json)).not.toContain('pemulai');
  });
});
