/**
 * `PengelolaLive.mulaiUlang` (bagian H, keputusan 13): sesi live dihentikan dan DITUNGGU (detektor lama ditutup),
 * lalu `antara` (ganti model) dijalankan, lalu sesi baru dimulai untuk kamera yang sama dengan semua penonton yang
 * masih tersambung, tanpa status "diam" di sela pergantian. Sumber/detektor palsu.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { Detektor } from '../../server/deteksi/detektor';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import {
  type DepPengelola,
  GalatLive,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
  type PeristiwaAuditLive,
} from '../../server/deteksi/pengelola';
import { AntreanBingkai, type InfoSumber, type SumberVideo } from '../../server/deteksi/sumber';

const W = 32;
const H = 24;
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function tunggu(kondisi: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await tidur(5);
  }
}

class KlienPalsu implements KlienLive {
  pesan: PesanServer[] = [];
  hidup = true;
  kirim(p: PesanServer) {
    this.pesan.push(p);
  }
  tutup() {}
  tersambung() {
    return this.hidup;
  }
  jenis(t: PesanServer['t']) {
    return this.pesan.filter((p) => p.t === t);
  }
}

class SumberPalsu implements SumberVideo {
  readonly info: InfoSumber = {
    label: 'palsu',
    status: 'baru',
    lebar: W,
    tinggi: H,
    fps: 30,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  private hidup = true;
  async buka() {
    this.info.status = 'berjalan';
    void (async () => {
      for (let i = 0; this.hidup; i++) {
        this.antrean.push({
          pts: i / 10,
          lebar: W,
          tinggi: H,
          data: new Uint8Array(W * H * 3),
          seq: i,
          diterimaMs: Date.now(),
        });
        await tidur(5);
      }
    })();
  }
  async *bingkai() {
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      yield f;
    }
  }
  async tutup() {
    this.hidup = false;
    this.info.status = 'ditutup';
    this.antrean.tutup();
  }
}

function rakit(model: { id: string }) {
  const kejadian: string[] = [];
  const audit: PeristiwaAuditLive[] = [];
  let tolak: GalatLive | null = null;
  const dep: DepPengelola = {
    periksa: () => {
      if (tolak) throw tolak;
    },
    buatSumber: () => ({ sumber: new SumberPalsu(), fpsEfektif: () => 10, rahasia: [] }),
    fabrikDetektor: (): Detektor => {
      const id = model.id;
      return {
        muat: async () => {
          kejadian.push(`muat:${id}`);
        },
        deteksi: async () => ({ dets: [1, 1, 5, 5, 0.9, 3], inferMs: 1 }),
        tutup: async () => {
          kejadian.push(`tutup:${id}`);
        },
      };
    },
    fabrikPengode: () => ({ kode: async () => new Uint8Array([0xff, 0xd8]), tutup() {} }),
    muatPenanda: () => null,
    muatPrivasi: () => null,
    muatLatar: async () => null,
    audit: (e) => audit.push(e),
  };
  return {
    dep,
    kejadian,
    audit,
    tolak: (g: GalatLive | null) => {
      tolak = g;
    },
  };
}

const kx = (id: string): KonteksLive => ({ actor: { id, role: 'user' }, headers: null });
const REK = { kameraId: 'cam-a', sumber: 'cctv' } as const;
const aktif: PengelolaLive[] = [];
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
});

describe('mulaiUlang', () => {
  test('sesi lama selesai (detektor lama ditutup) sebelum model diganti; penonton tetap menonton sesi baru', async () => {
    const model = { id: 'lama' };
    const r = rakit(model);
    const p = new PengelolaLive(r.dep, { jedaStatusMs: 20, fpsMaks: 50 });
    aktif.push(p);
    const a = new KlienPalsu();
    const b = new KlienPalsu();
    const mati = new KlienPalsu();
    await p.mulai(a, REK, kx('a'));
    await p.mulai(b, REK, kx('b'));
    await p.mulai(mati, REK, kx('m'));
    await tunggu(() => a.jenis('frame').length >= 3);
    mati.hidup = false;
    const ok = await p.mulaiUlang(() => {
      r.kejadian.push('antara');
      model.id = 'baru';
    });
    expect(ok).toBe(true);
    expect(r.kejadian.slice(0, 3)).toEqual(['muat:lama', 'tutup:lama', 'antara']);
    await tunggu(() => r.kejadian.includes('muat:baru'));
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
    expect(p.jumlahPenonton).toBe(2); // penonton yang putus tidak ikut
    const n = a.jenis('frame').length;
    await tunggu(() => a.jenis('frame').length > n + 2 && b.jenis('frame').length > 3);
    // tanpa status "diam" di sela pergantian
    const diam = (k: KlienPalsu) =>
      k.jenis('status').filter((s) => s.t === 'status' && s.keadaan === 'diam').length;
    expect(diam(a)).toBe(0);
    expect(diam(b)).toBe(0);
    expect(r.audit.map((e) => `${e.aksi}:${e.alasan ?? ''}`)).toEqual([
      'mulai:',
      'henti:mulai-ulang',
      'mulai:',
    ]);
  });

  test('tanpa sesi: antara tetap dijalankan, false', async () => {
    const r = rakit({ id: 'x' });
    const p = new PengelolaLive(r.dep, { jedaStatusMs: 20 });
    aktif.push(p);
    let dipanggil = false;
    expect(
      await p.mulaiUlang(() => {
        dipanggil = true;
      }),
    ).toBe(false);
    expect(dipanggil).toBe(true);
  });

  test('sesi baru ditolak: penonton menerima galat + diam, hasil false; galat antara dilempar ulang', async () => {
    const r = rakit({ id: 'x' });
    const p = new PengelolaLive(r.dep, { jedaStatusMs: 20, fpsMaks: 50 });
    aktif.push(p);
    const a = new KlienPalsu();
    await p.mulai(a, REK, kx('a'));
    r.tolak(new GalatLive('SERVER_SIBUK', 'sibuk'));
    expect(await p.mulaiUlang()).toBe(false);
    expect(a.jenis('galat').at(-1)).toMatchObject({ kode: 'SERVER_SIBUK' });
    expect(a.jenis('status').at(-1)).toMatchObject({ keadaan: 'diam' });
    expect(p.aktif).toBeNull();
    r.tolak(null);
    await p.mulai(a, REK, kx('a'));
    await expect(
      p.mulaiUlang(() => {
        throw new Error('tulis gagal');
      }),
    ).rejects.toThrow('tulis gagal');
    expect(p.aktif).not.toBeNull(); // sesi tetap dipulihkan
  });

  test('penonton baru di sela pergantian menunggu model baru; penonton yang henti tidak dimulai ulang', async () => {
    const model = { id: 'lama' };
    const r = rakit(model);
    const p = new PengelolaLive(r.dep, { jedaStatusMs: 20, fpsMaks: 50 });
    aktif.push(p);
    const a = new KlienPalsu();
    const b = new KlienPalsu();
    await p.mulai(a, REK, kx('a'));
    await p.mulai(b, REK, kx('b'));
    await tunggu(() => a.jenis('frame').length >= 2);
    let lepas = () => {};
    const tahan = new Promise<void>((ok) => {
      lepas = ok;
    });
    const ulang = p.mulaiUlang(async () => {
      await tahan;
      model.id = 'baru';
      r.kejadian.push('antara');
    });
    await tunggu(() => r.kejadian.includes('tutup:lama'));
    const c = new KlienPalsu();
    const mulaiC = p.mulai(c, REK, kx('c')); // datang di sela pergantian
    p.henti(b); // menekan henti di sela pergantian
    await tidur(30);
    expect(r.kejadian.filter((k) => k.startsWith('muat:'))).toEqual(['muat:lama']);
    lepas();
    expect(await ulang).toBe(true);
    await mulaiC;
    await tunggu(() => r.kejadian.includes('muat:baru'));
    expect(r.kejadian.filter((k) => k.startsWith('muat:'))).toEqual(['muat:lama', 'muat:baru']);
    expect(r.kejadian.indexOf('antara')).toBeLessThan(r.kejadian.indexOf('muat:baru'));
    expect(p.jumlahPenonton).toBe(2); // a + c, bukan b
    expect(b.jenis('status').at(-1)).toMatchObject({ keadaan: 'diam' });
  });

  test('adaPendengarFrame mengikuti pendengar latar', async () => {
    const r = rakit({ id: 'x' });
    const p = new PengelolaLive(r.dep, { jedaStatusMs: 20, fpsMaks: 50 });
    aktif.push(p);
    await p.mulai(new KlienPalsu(), REK, kx('a'));
    expect(p.adaPendengarFrame).toBe(false);
    const lepas = p.dengarFrame('cam-a', { frame() {}, selesai() {} });
    expect(p.adaPendengarFrame).toBe(true);
    lepas?.();
    expect(p.adaPendengarFrame).toBe(false);
  });
});
