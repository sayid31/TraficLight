/**
 * Nonton bareng: banyak penonton untuk SATU sesi live (satu sumber, satu detektor), dengan sumber/detektor PALSU.
 * Yang diuji: siaran sama ke 3 klien, penonton terlambat menerima init + GOP sejak keyframe, henti satu penonton,
 * kamera lain ditolak (tanpa alamat), super-admin mengganti kamera untuk semua, berhenti tanpa penonton, klien lambat
 * tidak memperlambat yang lain, campuran penonton JPEG + mse, serta `fragmenKunci` dan dua klien WebSocket nyata.
 */
import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { turunanRahasia } from '../../server/cctv/penyamaran';
import type { PenerimaMse, SumberMse } from '../../server/deteksi/aliran-mse';
import type { Detektor } from '../../server/deteksi/detektor';
import { fragmenKunci } from '../../server/deteksi/fmp4';
import {
  type DataWsLive,
  JALUR_WS_LIVE,
  upgradeBun,
  websocketBun,
} from '../../server/deteksi/gerbang-live';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import { kameraLiveAktif } from '../../server/deteksi/kunci-kamera';
import {
  type DepPengelola,
  GalatLive,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
  type PeristiwaAuditLive,
} from '../../server/deteksi/pengelola';
import { AntreanBingkai, type InfoSumber } from '../../server/deteksi/sumber';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const W = 64;
const H = 48;
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function tunggu(kondisi: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await tidur(5);
  }
}

// ------------------------------------------------------------------------------- fragmen fMP4 sintetis

function kotak(tipe: string, ...isi: Uint8Array[]): Uint8Array {
  const n = 8 + isi.reduce((a, b) => a + b.length, 0);
  const out = new Uint8Array(n);
  new DataView(out.buffer).setUint32(0, n);
  out.set(new TextEncoder().encode(tipe), 4);
  let o = 8;
  for (const b of isi) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
const u32 = (...v: number[]) => {
  const b = new Uint8Array(v.length * 4);
  const d = new DataView(b.buffer);
  v.forEach((x, i) => {
    d.setUint32(i * 4, x >>> 0);
  });
  return b;
};
const SINKRON = 0x02000000;
const BUKAN_SINKRON = 0x01010000;
/** Fragmen moof(traf(tfhd default flags bukan-sinkron, trun first_sample_flags)) + mdat berisi `id`. */
function fragmen(id: number, kunci: boolean): Uint8Array {
  const tfhd = kotak('tfhd', u32(0x000020, 1, BUKAN_SINKRON));
  const trun = kunci ? kotak('trun', u32(0x000004, 3, SINKRON)) : kotak('trun', u32(0, 3));
  return new Uint8Array([
    ...kotak('moof', kotak('traf', tfhd, trun)),
    ...kotak('mdat', new Uint8Array([id & 0xff, (id >> 8) & 0xff])),
  ]);
}
const idFragmen = (f: Uint8Array) =>
  (f[f.length - 2] as number) + ((f[f.length - 1] as number) << 8);
const INIT = new Uint8Array([1, 2, 3]);

describe('fragmenKunci', () => {
  test('first_sample_flags, flag sampel pertama, default tfhd, dan tak terbaca', () => {
    expect(fragmenKunci(fragmen(1, true))).toBe(true);
    expect(fragmenKunci(fragmen(2, false))).toBe(false);
    // flag per sampel (0x400) + durasi (0x100) dan ukuran (0x200)
    const trun = kotak('trun', u32(0x000701, 1, 0, 40, 100, SINKRON));
    const f = kotak('moof', kotak('traf', kotak('tfhd', u32(0, 1)), trun));
    expect(fragmenKunci(f)).toBe(true);
    // tanpa flag apa pun (bawaan trex tidak dibaca) = null
    expect(fragmenKunci(kotak('moof', kotak('traf', kotak('tfhd', u32(0, 1)))))).toBeNull();
    expect(fragmenKunci(new Uint8Array([9, 1]))).toBeNull();
  });
});

// ------------------------------------------------------------------------------- palsu

type Kejadian = { jenis: 'json'; p: PesanServer } | { jenis: 'biner'; data: Uint8Array };

class KlienPalsu implements KlienLive {
  kejadian: Kejadian[] = [];
  lambat = false;
  hidup = true;
  teks = 0;
  constructor(readonly bisaBiner = true) {
    if (!bisaBiner) this.kirimBiner = undefined;
  }
  kirim(p: PesanServer) {
    this.kejadian.push({ jenis: 'json', p });
  }
  kirimTeks(t: string) {
    this.teks++;
    this.kejadian.push({ jenis: 'json', p: JSON.parse(t) as PesanServer });
  }
  kirimBiner?: (d: Uint8Array) => void = (d) => {
    this.kejadian.push({ jenis: 'biner', data: d });
  };
  tutup() {}
  tersambung() {
    return this.hidup;
  }
  sibuk() {
    return this.lambat;
  }
  json() {
    return this.kejadian.flatMap((k) => (k.jenis === 'json' ? [k.p] : []));
  }
  jenis(t: PesanServer['t']) {
    return this.json().filter((p) => p.t === t);
  }
  biner() {
    return this.kejadian.flatMap((k) => (k.jenis === 'biner' ? [k.data] : []));
  }
  /** id fragmen yang diterima (tanpa init). */
  fragmen() {
    return this.biner()
      .filter((b) => b.length > 3)
      .map(idFragmen);
  }
  statusAkhir() {
    return this.jenis('status').at(-1);
  }
}

const info = (): InfoSumber => ({
  label: 'palsu',
  status: 'baru',
  lebar: W,
  tinggi: H,
  fps: 30,
  dibuang: 0,
  sambungUlang: 0,
  tertinggalMs: 0,
  galatTerakhir: null,
});

/** Sumber mse palsu: init lalu fragmen tiap `jedaMs`; keyframe tiap `gop` fragmen. */
class SumberMsePalsu implements SumberMse {
  readonly info: InfoSumber = info();
  penerima: PenerimaMse | null = null;
  ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  constructor(
    private readonly gop = 5,
    private readonly jedaMs = 10,
  ) {}
  pasangPenerima(p: PenerimaMse) {
    this.penerima = p;
  }
  statistik() {
    return {
      fpsSumber: 30,
      kbpsKlien: 1,
      kodek: 'h264' as const,
      encodeUlang: false,
      fragmenKlien: 0,
    };
  }
  async buka() {
    this.info.status = 'berjalan';
    this.penerima?.video(
      {
        mime: 'video/mp4; codecs="avc1.42c01f"',
        lebar: W,
        tinggi: H,
        kodek: 'h264',
        encodeUlang: false,
      },
      INIT,
    );
    void this.produksi();
  }
  private async produksi() {
    for (let i = 0; !this.ditutup; i++) {
      this.penerima?.fragmen(fragmen(i, i % this.gop === 0));
      this.antrean.push({
        pts: i * 0.1,
        lebar: W,
        tinggi: H,
        data: new Uint8Array(W * H * 3),
        seq: i,
        diterimaMs: Date.now(),
      });
      await tidur(this.jedaMs);
    }
  }
  async *bingkai() {
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      yield f;
    }
  }
  async tutup() {
    this.ditutup = true;
    this.info.status = 'ditutup';
    this.antrean.tutup();
  }
}

function rakit(o: { gop?: number; rahasia?: readonly string[] } = {}) {
  const sumber: SumberMsePalsu[] = [];
  const audit: PeristiwaAuditLive[] = [];
  const log: string[] = [];
  let detektorDibuat = 0;
  let pengodeDibuat = 0;
  const detektor: Detektor = {
    muat: async () => {},
    deteksi: async () => ({ dets: [10, 30, 20, 40, 0.9, 3], inferMs: 1 }),
    tutup: async () => {},
  };
  const dep: DepPengelola = {
    periksa: () => {},
    buatSumber: () => {
      throw new Error('jalur JPEG tidak dipakai di tes ini');
    },
    buatSumberMse: () => {
      const s = new SumberMsePalsu(o.gop ?? 5);
      sumber.push(s);
      return { sumber: s, fpsEfektif: () => 10, rahasia: o.rahasia ?? [] };
    },
    fabrikDetektor: () => {
      detektorDibuat++;
      return detektor;
    },
    fabrikPengode: () => {
      pengodeDibuat++;
      return { kode: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), tutup() {} };
    },
    muatPenanda: () => null,
    muatPrivasi: () => null,
    muatLatar: async () => null,
    namaKamera: (id) => (id === 'cam-a' ? 'Simpang A' : id === 'cam-b' ? 'Simpang B' : null),
    audit: (e) => audit.push(e),
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
  };
  return {
    dep,
    sumber,
    audit,
    log,
    detektorDibuat: () => detektorDibuat,
    pengodeDibuat: () => pengodeDibuat,
  };
}

const kx = (role = 'user', id = 'u1'): KonteksLive => ({
  actor: { id, email: `${id}@contoh.test`, role },
  headers: null,
});
const MSE = { kameraId: 'cam-a', sumber: 'cctv', mse: true } as const;
const aktif: PengelolaLive[] = [];
function buat(dep: DepPengelola, o: ConstructorParameters<typeof PengelolaLive>[1] = {}) {
  const p = new PengelolaLive(dep, { jedaStatusMs: 25, fpsMaks: 50, ...o });
  aktif.push(p);
  return p;
}
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
});

describe('nonton bareng (pengelola)', () => {
  test('tiga klien menerima siaran yang sama dari SATU sumber dan SATU detektor; status memuat jumlah penonton', async () => {
    const r = rakit();
    const p = buat(r.dep);
    const k = [new KlienPalsu(), new KlienPalsu(), new KlienPalsu()];
    for (const [i, x] of k.entries()) await p.mulai(x, MSE, kx('user', `u${i}`));
    await tunggu(() => k.every((x) => x.jenis('deteksi').length >= 5));
    expect(r.sumber).toHaveLength(1);
    expect(r.detektorDibuat()).toBe(1);
    expect(p.jumlahPenonton).toBe(3);
    await tunggu(() => k.every((x) => x.statusAkhir()?.t === 'status'));
    for (const x of k)
      expect(x.statusAkhir()).toMatchObject({ penonton: 3, kameraNama: 'Simpang A' });
    // seq deteksi yang diterima bersamaan identik (pesan yang sama disiarkan)
    const seq = k.map(
      (x) => new Set(x.jenis('deteksi').map((d) => (d.t === 'deteksi' ? d.seq : -1))),
    );
    const sama = [...(seq[2] as Set<number>)].filter((v) => seq[0]?.has(v) && seq[1]?.has(v));
    expect(sama.length).toBeGreaterThanOrEqual(3);
    // JSON diserialisasi sekali per siaran: klien dengan kirimTeks tidak memakai kirim() untuk siaran
    expect(k.every((x) => x.teks > 0)).toBe(true);
    // fragmen live sama urutannya pada semua klien sejak klien terakhir bergabung
    const awal = k[2]?.fragmen()[0] as number;
    const potong = (x: KlienPalsu) =>
      x
        .fragmen()
        .filter((v) => v >= awal)
        .slice(0, 5);
    expect(potong(k[0] as KlienPalsu)).toEqual(potong(k[2] as KlienPalsu));
    expect(r.audit.filter((a) => a.aksi === 'mulai')).toHaveLength(1); // audit per sesi
  });

  test('penonton terlambat: pesan video + init + GOP sejak keyframe terakhir, lalu fragmen live tanpa celah', async () => {
    const r = rakit({ gop: 6 });
    const p = buat(r.dep);
    const a = new KlienPalsu();
    await p.mulai(a, MSE, kx());
    // bergabung di tengah GOP (bukan tepat di keyframe)
    await tunggu(() => a.fragmen().length >= 9 && a.fragmen().length % 6 >= 2);
    const b = new KlienPalsu();
    await p.mulai(b, MSE, kx('user', 'u2'));
    await tunggu(() => b.fragmen().length >= 10);
    const urut = b.kejadian.map((e) =>
      e.jenis === 'biner' ? (e.data.length > 3 ? 'frag' : 'init') : e.p.t,
    );
    expect(urut.indexOf('video')).toBeLessThan(urut.indexOf('init'));
    expect(urut.indexOf('init')).toBeLessThan(urut.indexOf('frag'));
    const id = b.fragmen();
    expect((id[0] as number) % 6).toBe(0); // fragmen pertama = keyframe
    expect(fragmenKunci(b.biner().find((x) => x.length > 3) as Uint8Array)).toBe(true);
    // berurutan tanpa celah (GOP tersimpan + live)
    for (let i = 1; i < id.length; i++) expect(id[i]).toBe((id[i - 1] as number) + 1);
    // GOP yang dikirim memuat fragmen yang sudah lewat (penonton bisa langsung memutar)
    expect(id[0] as number).toBeLessThan(a.fragmen()[a.fragmen().length - 1] as number);
  });

  test('henti satu penonton tidak memutus yang lain; henti penonton terakhir menghentikan sesi', async () => {
    const r = rakit();
    const p = buat(r.dep);
    const a = new KlienPalsu();
    const b = new KlienPalsu();
    await p.mulai(a, MSE, kx());
    await p.mulai(b, MSE, kx('user', 'u2'));
    await tunggu(() => b.fragmen().length >= 3);
    p.henti(a);
    expect(a.statusAkhir()).toMatchObject({ keadaan: 'diam' });
    const nA = a.fragmen().length;
    const nB = b.fragmen().length;
    await tunggu(() => b.fragmen().length >= nB + 5);
    expect(a.fragmen().length).toBe(nA);
    expect(p.aktif).not.toBeNull();
    await tunggu(
      () =>
        b.statusAkhir()?.t === 'status' &&
        (b.statusAkhir() as { penonton?: number }).penonton === 1,
    );
    p.henti(b);
    await tunggu(() => p.aktif === null);
    expect(r.sumber[0]?.ditutup).toBe(true);
    expect(r.audit.map((x) => x.aksi)).toEqual(['mulai', 'henti']);
    expect(r.audit[1]).toMatchObject({ alasan: 'klien-henti', penontonMaks: 2 });
    expect(kameraLiveAktif()).toBeNull();
  });

  test('kamera lain ditolak dengan nama/id kamera aktif dan tanpa alamat; user/admin tidak bisa mengganti', async () => {
    const url = 'https://kamera-RAHASIA42.invalid:8443/jalur-RAHASIA43/index.m3u8?token=RAHASIA44';
    const r = rakit({ rahasia: turunanRahasia(url) });
    const p = buat(r.dep);
    const a = new KlienPalsu();
    await p.mulai(a, MSE, kx());
    for (const role of ['user', 'admin']) {
      let g: unknown;
      try {
        await p.mulai(
          new KlienPalsu(),
          { kameraId: 'cam-b', sumber: 'cctv', ganti: true },
          kx(role),
        );
      } catch (e) {
        g = e;
      }
      expect(g).toBeInstanceOf(GalatLive);
      const galat = g as GalatLive;
      expect(galat.kode).toBe('KAMERA_LAIN_AKTIF');
      expect(galat.message).toContain('Simpang A');
      expect(galat.message).toContain('cam-a');
      expect(galat.kameraAktif).toEqual({ id: 'cam-a', sumber: 'cctv', nama: 'Simpang A' });
      for (const m of ['RAHASIA', 'http', 'm3u8']) expect(galat.message).not.toContain(m);
    }
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
    expect(r.sumber).toHaveLength(1);
    // super-admin tanpa `ganti` juga ditolak (UI meminta konfirmasi dulu), pesannya menawarkan penggantian
    let g: GalatLive | null = null;
    try {
      await p.mulai(new KlienPalsu(), { kameraId: 'cam-b', sumber: 'cctv' }, kx('super-admin'));
    } catch (e) {
      g = e as GalatLive;
    }
    expect(g?.kode).toBe('KAMERA_LAIN_AKTIF');
    expect(g?.message).toContain('super-admin');
    const semua = JSON.stringify(a.json()) + r.log.join('\n');
    for (const m of ['RAHASIA42', 'RAHASIA43', 'RAHASIA44', 'https://'])
      expect(semua).not.toContain(m);
  });

  test('super-admin mengganti kamera untuk semua: sesi lama berhenti, semua penonton ikut pindah', async () => {
    const r = rakit();
    const p = buat(r.dep);
    const a = new KlienPalsu();
    const b = new KlienPalsu();
    await p.mulai(a, MSE, kx());
    await p.mulai(b, MSE, kx('admin', 'u2'));
    await tunggu(() => b.fragmen().length >= 2);
    const sa = new KlienPalsu();
    await p.mulai(
      sa,
      { kameraId: 'cam-b', sumber: 'cctv', mse: true, ganti: true },
      kx('super-admin', 's1'),
    );
    expect(p.aktif).toEqual({ kameraId: 'cam-b', sumber: 'cctv' });
    expect(p.jumlahPenonton).toBe(3);
    expect(kameraLiveAktif()).toBe('cam-b');
    expect(r.sumber[0]?.ditutup).toBe(true);
    await tunggu(() =>
      [a, b, sa].every((x) => x.jenis('deteksi').length >= 1 && x.statusAkhir()?.t === 'status'),
    );
    for (const x of [a, b, sa])
      expect(x.statusAkhir()).toMatchObject({
        kameraId: 'cam-b',
        kameraNama: 'Simpang B',
        penonton: 3,
      });
    // penonton yang dipindah tidak menerima status diam dari sesi lama
    expect(a.jenis('status').some((s) => s.t === 'status' && s.keadaan === 'diam')).toBe(false);
    // init sesi baru dikirim ulang ke penonton yang pindah
    expect(a.jenis('video').length).toBe(2);
    expect(r.audit.map((x) => [x.aksi, x.kameraId, x.alasan ?? null])).toEqual([
      ['mulai', 'cam-a', null],
      ['henti', 'cam-a', 'ganti-kamera'],
      ['mulai', 'cam-b', null],
    ]);
    expect(r.audit[2]?.konteks.actor?.id).toBe('s1');
  });

  test('tanpa penonton: berhenti setelah batas; bergabung lagi sebelum batas = sesi berlanjut', async () => {
    const r = rakit();
    const p = buat(r.dep, { batasTanpaKlienMs: 200 });
    const a = new KlienPalsu();
    await p.mulai(a, MSE, kx());
    await tunggu(() => a.fragmen().length >= 2);
    p.lepas(a);
    await tidur(60);
    const b = new KlienPalsu();
    await p.mulai(b, MSE, kx()); // mis. halaman dimuat ulang
    await tidur(300);
    expect(p.aktif).not.toBeNull();
    expect(r.sumber).toHaveLength(1);
    b.hidup = false; // sambungan mati tanpa event tutup: dilepas oleh pengawas
    await tunggu(() => p.aktif === null, 2000);
    expect(r.audit.at(-1)?.alasan).toBe('tanpa-klien');
  });

  test('klien lambat dilewati (menunggu keyframe berikutnya), klien lain tetap menerima semua fragmen', async () => {
    const r = rakit({ gop: 4 });
    const p = buat(r.dep);
    const cepat = new KlienPalsu();
    const lambat = new KlienPalsu();
    await p.mulai(cepat, MSE, kx());
    await p.mulai(lambat, MSE, kx('user', 'u2'));
    await tunggu(() => lambat.fragmen().length >= 4);
    lambat.lambat = true;
    const nCepat = cepat.fragmen().length;
    await tunggu(() => cepat.fragmen().length >= nCepat + 12);
    // klien cepat: berurutan tanpa celah
    const c = cepat.fragmen();
    for (let i = 1; i < c.length; i++) expect(c[i]).toBe((c[i - 1] as number) + 1);
    const nLambat = lambat.fragmen().length;
    lambat.lambat = false;
    await tunggu(() => lambat.fragmen().length >= nLambat + 4);
    // setelah pulih, fragmen pertama yang diterima lagi adalah keyframe
    const sesudah = lambat.fragmen().slice(nLambat);
    expect((sesudah[0] as number) % 4).toBe(0);
    expect(lambat.fragmen()[nLambat] as number).toBeGreaterThan(
      (lambat.fragmen()[nLambat - 1] as number) + 1,
    );
  });

  test('campuran: penonton tanpa mse di sesi mse menerima frame JPEG; penonton mse tetap tanpa JPEG', async () => {
    const r = rakit();
    const p = buat(r.dep);
    const m = new KlienPalsu();
    const j = new KlienPalsu(false);
    await p.mulai(m, MSE, kx());
    expect(r.pengodeDibuat()).toBe(0);
    await p.mulai(j, { kameraId: 'cam-a', sumber: 'cctv' }, kx('user', 'u2'));
    await tunggu(() => j.jenis('frame').length >= 2 && m.jenis('deteksi').length >= 2);
    expect(r.pengodeDibuat()).toBe(1);
    expect(m.jenis('frame')).toHaveLength(0);
    expect(j.jenis('deteksi')).toHaveLength(0);
    expect(j.biner()).toHaveLength(0);
  });
});

// ------------------------------------------------------------------------------- dua klien WebSocket nyata

describe('nonton bareng lewat WebSocket (adapter Bun.serve)', () => {
  const ASAL = 'http://localhost:3005';
  const superIds = new Set<string>();
  const spy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
    id: string;
    role?: string | null;
  }) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
  const dibuat: PenggunaUji[] = [];
  const r = rakit();
  const pengelola = new PengelolaLive(r.dep, { jedaStatusMs: 25, fpsMaks: 50 });
  let server: ReturnType<typeof Bun.serve<DataWsLive, never>> | null = null;

  beforeAll(async () => {
    for (let i = 0; i < 3; i++)
      dibuat.push(await buatPengguna({ peran: i === 1 ? 'admin' : 'user' }));
    superIds.add((dibuat[2] as PenggunaUji).id);
    server = Bun.serve<DataWsLive, never>({
      port: 0,
      hostname: '127.0.0.1',
      websocket: websocketBun(() => pengelola),
      fetch(request, srv) {
        if (new URL(request.url).pathname === JALUR_WS_LIVE)
          return upgradeBun(request, srv) as Promise<Response | undefined> as never;
        return new Response('tidak ada', { status: 404 });
      },
    });
  });
  afterAll(async () => {
    await pengelola.tutupSemua();
    void server?.stop(true);
    for (const p of dibuat) await hapusPengguna(p);
    spy.mockRestore();
  });

  function klien(cookie: string) {
    return new Promise<{ ws: WebSocket; pesan: PesanServer[]; biner: Uint8Array[] }>(
      (resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${server?.port}${JALUR_WS_LIVE}`, {
          headers: { Cookie: cookie, Origin: ASAL },
        } as never);
        ws.binaryType = 'arraybuffer';
        const pesan: PesanServer[] = [];
        const biner: Uint8Array[] = [];
        ws.onmessage = (e) => {
          if (typeof e.data === 'string') pesan.push(JSON.parse(e.data) as PesanServer);
          else biner.push(new Uint8Array(e.data as ArrayBuffer));
        };
        ws.onopen = () => resolve({ ws, pesan, biner });
        ws.onerror = () => reject(new Error('koneksi ditolak'));
      },
    );
  }

  test('user + admin menonton bersama; kamera lain ditolak; super-admin mengganti untuk semua', async () => {
    const [u, a, s] = dibuat as [PenggunaUji, PenggunaUji, PenggunaUji];
    const k1 = await klien(u.cookie);
    const k2 = await klien(a.cookie);
    k1.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'cam-a', sumber: 'cctv', mse: true }));
    await tunggu(() => k1.biner.length >= 3);
    k2.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'cam-a', sumber: 'cctv', mse: true }));
    await tunggu(() => k2.biner.length >= 3 && k2.pesan.some((p) => p.t === 'deteksi'));
    expect(pengelola.jumlahPenonton).toBe(2);
    expect(r.sumber).toHaveLength(1);
    expect(Array.from(k2.biner[0] as Uint8Array)).toEqual(Array.from(INIT));
    expect(fragmenKunci(k2.biner[1] as Uint8Array)).toBe(true);
    // penonton ketiga (user) meminta kamera lain: ditolak, sesi tidak terganggu
    const k3 = await klien(u.cookie);
    k3.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'cam-b', sumber: 'cctv', ganti: true }));
    await tunggu(() => k3.pesan.some((p) => p.t === 'galat'));
    expect(k3.pesan.find((p) => p.t === 'galat')).toMatchObject({
      kode: 'KAMERA_LAIN_AKTIF',
      kameraAktif: { id: 'cam-a', nama: 'Simpang A' },
    });
    k3.ws.close();
    // super-admin mengganti untuk semua
    const k4 = await klien(s.cookie);
    k4.ws.send(
      JSON.stringify({ t: 'mulai', kameraId: 'cam-b', sumber: 'cctv', mse: true, ganti: true }),
    );
    await tunggu(() => pengelola.aktif?.kameraId === 'cam-b');
    await tunggu(() =>
      [k1, k2, k4].every((k) =>
        k.pesan.some((p) => p.t === 'status' && p.kameraId === 'cam-b' && p.penonton === 3),
      ),
    );
    const semua = JSON.stringify([k1.pesan, k2.pesan, k3.pesan, k4.pesan]);
    expect(semua).not.toContain('http');
    for (const k of [k1, k2, k4]) k.ws.close();
  });
});
