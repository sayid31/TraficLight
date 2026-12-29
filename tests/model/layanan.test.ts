/**
 * LayananModel dengan dependensi PALSU (tanpa onnxruntime/ffmpeg): unggah + validasi latar, versi lama utuh saat
 * validasi gagal, sha sama 409, batas 10 versi, 409 saat live/tugas, aktifkan + kembalikan, mulai ulang live,
 * env mengunci, hapus (aktif/sebelumnya/bawaan ditolak), gerbang tugas berat (live SERVER_SIBUK, pra-label), kunci
 * klip, dan banding dengan detektor + sumber palsu.
 */
import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GalatCctv } from '../../server/cctv/galat';
import type { Detektor } from '../../server/deteksi/detektor';
import { GalatLive } from '../../server/deteksi/pengelola';
import { buatDepBawaan } from '../../server/deteksi/pengelola-bawaan';
import type { FrameMentah, InfoSumber, SumberVideo } from '../../server/deteksi/sumber';
import {
  ambilGerbangBerat,
  gerbangBerat,
  klipTerkunci,
  lepasGerbangBerat,
} from '../../server/deteksi/tugas-berat';
import { Pralabel } from '../../server/latih/pralabel';
import { type DepModel, type KlipBanding, LayananModel } from '../../server/model/layanan';
import { bacaAktif, sapuSisaModel } from '../../server/model/simpan';
import { GalatModel, type InfoOnnx, samarkanJalur } from '../../server/model/validasi';

const NAMA4 = "{0: 'motor', 1: 'mobil', 2: 'bus', 3: 'truk'}";
const INFO_OK: InfoOnnx = {
  masukan: [1, 3, 448, 960],
  keluaran: [1, 8, 8820],
  metadata: { names: NAMA4 },
  inferMs: 20,
};
const KX = { actor: { id: 'u1', email: 'admin@contoh.test' }, headers: null };

class SumberPalsu implements SumberVideo {
  readonly info: InfoSumber = {
    label: 'palsu',
    status: 'baru',
    lebar: 64,
    tinggi: 48,
    fps: 30,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  ditutup = false;
  constructor(private readonly n: number) {}
  async buka() {
    this.info.status = 'berjalan';
  }
  async *bingkai(): AsyncIterable<FrameMentah> {
    for (let i = 0; i < this.n; i++)
      yield {
        pts: i * 0.1,
        lebar: 64,
        tinggi: 48,
        data: new Uint8Array(64 * 48 * 3),
        seq: i,
        diterimaMs: 0,
      };
  }
  async tutup() {
    this.ditutup = true;
  }
}

let dir = '';
let jam = Date.UTC(2026, 11, 3, 8, 0, 0);
let isiBerkas = 0;
const keadaan = {
  live: false,
  pralabel: false,
  latih: false,
  infoPeriksa: INFO_OK as InfoOnnx | Error,
  tahanPeriksa: null as Promise<void> | null,
  tahanLive: null as Promise<void> | null,
  latar: false,
  urutan: [] as string[],
  audit: [] as string[],
  dimuat: [] as string[],
  ditutup: [] as string[],
  sumber: [] as SumberPalsu[],
};

function detektorPalsu(id: string): Detektor {
  return {
    muat: async () => {
      keadaan.dimuat.push(id);
    },
    // satu motor (id internal 3) + satu sepeda (id 1, hanya terhitung bila model punya kelas sepeda)
    deteksi: async () => ({ dets: [10, 10, 20, 20, 0.9, 3, 30, 10, 40, 20, 0.8, 1], inferMs: 5 }),
    tutup: async () => {
      keadaan.ditutup.push(id);
    },
  };
}

function buat(env: Record<string, string> = {}): LayananModel {
  const dep: DepModel = {
    dir,
    env,
    async pemeriksa() {
      if (keadaan.tahanPeriksa) await keadaan.tahanPeriksa;
      if (keadaan.infoPeriksa instanceof Error) throw keadaan.infoPeriksa;
      return keadaan.infoPeriksa;
    },
    fabrikDetektor: (m) => detektorPalsu(m.id),
    async bukaKlip(klip): Promise<KlipBanding> {
      if (klip !== 'klip-uji') throw new GalatModel(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
      const s = new SumberPalsu(25);
      keadaan.sumber.push(s);
      return {
        sumber: s,
        fpsVideo: 30,
        stride: 3,
        perkiraanFrame: 25,
        penanda: null,
        versiPenanda: null,
        latar: async () => null,
      };
    },
    liveAktif: () => keadaan.live,
    async mulaiUlangLive(antara) {
      if (keadaan.tahanLive) await keadaan.tahanLive;
      keadaan.urutan.push('henti-live');
      keadaan.live = false;
      antara();
      keadaan.urutan.push(`tulis:${bacaAktif(dir).id}`);
      keadaan.live = true;
      keadaan.urutan.push('mulai-live');
      return true;
    },
    pralabelSibuk: () => keadaan.pralabel,
    tutupPralabel: async () => {
      keadaan.urutan.push('tutup-pralabel');
    },
    latihSibuk: () => keadaan.latih,
    latarBerjalan: () => keadaan.latar,
    audit: (e) => keadaan.audit.push(`${e.aksi}:${e.targetId}`),
    sekarang: () => jam,
  };
  return new LayananModel(dep);
}

const berkas = (nama = 'eks0-448x960-nms.onnx', ukuran?: number) => {
  isiBerkas++;
  const data = new Uint8Array(64);
  data[0] = 0x08;
  data[1] = isiBerkas & 0xff;
  data[2] = (isiBerkas >> 8) & 0xff;
  const f = new File([data], nama);
  // ukuran palsu (tanpa membuat berkas 120 MB): hanya untuk uji penolakan ukuran sebelum isi dibaca
  return ukuran === undefined
    ? f
    : ({ name: nama, size: ukuran, slice: () => f.slice(0, 1) } as unknown as File);
};

async function galat(p: Promise<unknown> | (() => unknown)): Promise<GalatModel> {
  try {
    await (typeof p === 'function' ? p() : p);
  } catch (e) {
    expect(e).toBeInstanceOf(GalatModel);
    return e as GalatModel;
  }
  throw new Error('tidak melempar');
}

async function unggahSelesai(l: LayananModel): Promise<string> {
  jam += 1000;
  await l.unggah(berkas(), 'uji', KX);
  await l.tungguTugas();
  const t = l.statusTugas();
  expect(t?.keadaan).toBe('selesai');
  return t?.modelId as string;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'model-layanan-'));
  Object.assign(keadaan, {
    live: false,
    pralabel: false,
    latih: false,
    infoPeriksa: INFO_OK,
    tahanPeriksa: null,
    tahanLive: null,
    latar: false,
    urutan: [],
    audit: [],
    dimuat: [],
    ditutup: [],
    sumber: [],
  });
});
afterEach(() => {
  lepasGerbangBerat();
  rmSync(dir, { recursive: true, force: true });
});
afterAll(() => lepasGerbangBerat());

describe('unggah dan validasi', () => {
  test('valid: tugas 202 -> selesai, versi tersimpan, meta lengkap, sementara bersih, audit', async () => {
    const l = buat();
    const t0 = await l.unggah(berkas(), ' catatan ', KX);
    expect(t0).toMatchObject({ jenis: 'validasi', keadaan: 'berjalan' });
    expect(gerbangBerat()?.jenis).toBe('validasi');
    await l.tungguTugas();
    expect(gerbangBerat()).toBeNull();
    const t = l.statusTugas();
    expect(t?.keadaan).toBe('selesai');
    expect(t?.modelId).toMatch(/^m20261203-080000-[0-9a-f]{8}$/);
    const d = l.daftar();
    expect(d.aktif).toBe('bawaan');
    expect(d.versi.map((v) => v.id)).toEqual(['bawaan', t?.modelId as string]);
    expect(d.versi[1]).toMatchObject({
      nc: 4,
      kelas: ['motor', 'mobil', 'bus', 'truk'],
      tinggi: 448,
      lebar: 960,
      catatan: 'catatan',
      oleh: 'admin@contoh.test',
      bawaan: false,
      validasi: { ok: true, inferMs: 20 },
      banding: [],
    });
    expect(d.versi[0]).toMatchObject({ id: 'bawaan', bawaan: true, nc: 80 });
    expect(readdirSync(join(dir, '.sementara'))).toEqual([]);
    expect(keadaan.audit).toEqual([`unggah:${t?.modelId}`]);
  });

  test('jenis/ukuran salah: 415 dan 413 tanpa menyentuh disk', async () => {
    const l = buat();
    expect((await galat(l.unggah(berkas('model.pt'), undefined, KX))).status).toBe(415);
    expect((await galat(l.unggah(berkas('a.onnx', 121 * 1024 * 1024), undefined, KX))).code).toBe(
      'BERKAS_TERLALU_BESAR',
    );
    const bukanOnnx = new File([new Uint8Array(64).fill(7)], 'x.onnx');
    expect((await galat(l.unggah(bukanOnnx, undefined, KX))).code).toBe('JENIS_BERKAS');
    expect(existsSync(join(dir, 'versi'))).toBe(false);
  });

  test('validasi gagal: tugas gagal dengan rincian, versi lama utuh, berkas sementara dihapus', async () => {
    const l = buat();
    const lama = await unggahSelesai(l);
    keadaan.infoPeriksa = { ...INFO_OK, keluaran: [1, 9, 8820] };
    await l.unggah(berkas(), undefined, KX);
    await l.tungguTugas();
    expect(l.statusTugas()).toMatchObject({ keadaan: 'gagal', kode: 'NC_SALAH' });
    keadaan.infoPeriksa = new GalatModel(422, 'MODEL_TIDAK_VALID', 'rusak', 'MUAT_GAGAL');
    await l.unggah(berkas(), undefined, KX);
    await l.tungguTugas();
    expect(l.statusTugas()).toMatchObject({ keadaan: 'gagal', kode: 'MUAT_GAGAL' });
    expect(l.daftar().versi.map((v) => v.id)).toEqual(['bawaan', lama]);
    expect(readdirSync(join(dir, '.sementara'))).toEqual([]);
  });

  test('sha sama 409 MODEL_SUDAH_ADA; batas 10 versi 409 BATAS_VERSI', async () => {
    const l = buat();
    const b = berkas();
    await l.unggah(b, undefined, KX);
    await l.tungguTugas();
    expect((await galat(l.unggah(b, undefined, KX))).code).toBe('MODEL_SUDAH_ADA');
    for (let i = 0; i < 9; i++) await unggahSelesai(l);
    expect(l.daftar().versi).toHaveLength(11);
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('BATAS_VERSI');
  });

  test('409 saat live, pra-label, alat latih, atau tugas lain; batal tugas', async () => {
    const l = buat();
    keadaan.live = true;
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('LIVE_AKTIF');
    keadaan.live = false;
    keadaan.pralabel = true;
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('TUGAS_BERJALAN');
    keadaan.pralabel = false;
    keadaan.latih = true;
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('TUGAS_BERJALAN');
    keadaan.latih = false;
    let lepas = () => {};
    keadaan.tahanPeriksa = new Promise<void>((r) => {
      lepas = r;
    });
    await l.unggah(berkas(), undefined, KX);
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('TUGAS_BERJALAN');
    expect(l.batalTugas()).toBe(true);
    lepas();
    await l.tungguTugas();
    expect(l.statusTugas()?.keadaan).toBe('batal');
    expect(l.daftar().versi).toHaveLength(1);
    expect(readdirSync(join(dir, '.sementara'))).toEqual([]);
  });
});

describe('gerbang tugas berat', () => {
  test('selama gerbang dipegang: live baru SERVER_SIBUK, pra-label SERVER_SIBUK', async () => {
    expect(ambilGerbangBerat('banding')).toBe(true);
    expect(ambilGerbangBerat('validasi')).toBe(false);
    try {
      buatDepBawaan().periksa('klip-uji', 'rekaman');
      throw new Error('tidak ditolak');
    } catch (e) {
      expect(e).toBeInstanceOf(GalatLive);
      expect((e as GalatLive).kode).toBe('SERVER_SIBUK');
    }
    const p = new Pralabel({
      fabrikDetektor: () => detektorPalsu('pl'),
      dekode: async () => ({ rgb: new Uint8Array(100 * 100 * 3), lebar: 100, tinggi: 100 }),
      liveAktif: () => false,
      gerbangDipegang: () => gerbangBerat() !== null,
    });
    try {
      await p.usulkan('x.jpg', 0.25);
      throw new Error('tidak ditolak');
    } catch (e) {
      expect(e).toBeInstanceOf(GalatCctv);
      expect((e as GalatCctv).code).toBe('SERVER_SIBUK');
    }
    lepasGerbangBerat();
    expect((await p.usulkan('x.jpg', 0.25)).kotak.length).toBeGreaterThan(0);
    await p.tutup();
  });
});

describe('aktifkan, kembalikan, hapus', () => {
  test('aktifkan + kembalikan menukar aktif/sebelumnya; konfirmasi salah 400; tidak ada 404', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    expect((await galat(l.aktifkan(a, 'salah', false, KX))).code).toBe('KONFIRMASI_SALAH');
    expect(
      (await galat(l.aktifkan('m20261203-000000-00000000', 'm20261203-000000-00000000', false, KX)))
        .status,
    ).toBe(404);
    expect((await galat(l.aktifkan('../x', '../x', false, KX))).code).toBe('NAMA_TIDAK_VALID');
    expect(await l.aktifkan(a, a, false, KX)).toEqual({
      aktif: a,
      sebelumnya: 'bawaan',
      liveDimulaiUlang: false,
    });
    expect(l.daftar()).toMatchObject({ aktif: a, sebelumnya: 'bawaan' });
    expect(await l.kembalikan(false, KX)).toEqual({
      aktif: 'bawaan',
      sebelumnya: a,
      liveDimulaiUlang: false,
    });
    expect(await l.kembalikan(false, KX)).toMatchObject({ aktif: a, sebelumnya: 'bawaan' });
    expect(keadaan.audit.filter((x) => !x.startsWith('unggah'))).toEqual([
      `aktifkan:${a}`,
      'kembalikan:bawaan',
      `kembalikan:${a}`,
    ]);
    expect(keadaan.urutan.filter((x) => x === 'tutup-pralabel')).toHaveLength(3);
  });

  test('live aktif: tanpa mulaiUlangLive 409 LIVE_AKTIF; dengan flag live dihentikan, model ditulis, live dimulai', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    keadaan.live = true;
    expect((await galat(l.aktifkan(a, a, false, KX))).code).toBe('LIVE_AKTIF');
    expect(bacaAktif(dir).id).toBe('bawaan');
    expect(await l.aktifkan(a, a, true, KX)).toEqual({
      aktif: a,
      sebelumnya: 'bawaan',
      liveDimulaiUlang: true,
    });
    expect(keadaan.urutan.slice(0, 3)).toEqual(['henti-live', `tulis:${a}`, 'mulai-live']);
  });

  test('env DETEKSI_MODEL mengunci aktifkan/kembalikan', async () => {
    const l0 = buat();
    const a = await unggahSelesai(l0);
    const l = buat({ DETEKSI_MODEL: 'C:/x.onnx' });
    expect(l.daftar().dikunciEnv).toBe(true);
    expect((await galat(l.aktifkan(a, a, false, KX))).code).toBe('MODEL_DIKUNCI_ENV');
    expect((await galat(l.kembalikan(false, KX))).status).toBe(404);
  });

  test('hapus: bawaan/aktif/sebelumnya 409; versi lain terhapus; catatan diubah', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    const b = await unggahSelesai(l);
    const c = await unggahSelesai(l);
    await l.aktifkan(a, a, false, KX);
    await l.aktifkan(b, b, false, KX);
    expect((await galat(() => l.hapus('bawaan', KX))).code).toBe('MODEL_AKTIF');
    expect((await galat(() => l.hapus(b, KX))).code).toBe('MODEL_AKTIF');
    expect((await galat(() => l.hapus(a, KX))).code).toBe('MODEL_AKTIF');
    expect(l.ubahCatatan(c, ' baru ').catatan).toBe('baru');
    expect(l.hapus(c, KX)).toEqual({ dihapus: c });
    expect((await galat(() => l.hapus(c, KX))).status).toBe(404);
    expect(
      l
        .daftar()
        .versi.map((v) => v.id)
        .sort(),
    ).toEqual([a, b, 'bawaan'].sort());
  });
});

describe('banding', () => {
  test('dua model berurutan pada frame yang sama; kelas yang tidak dimiliki tidak ada; klip dikunci', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    const t = await l.banding(a, 'klip-uji', 'bawaan', KX);
    expect(t).toMatchObject({ jenis: 'banding', keadaan: 'berjalan', modelId: a });
    expect(klipTerkunci('klip-uji')).toBe(true);
    await l.tungguTugas();
    expect(klipTerkunci('klip-uji')).toBe(false);
    const s = l.statusTugas();
    expect(s?.keadaan).toBe('selesai');
    expect(keadaan.dimuat).toEqual([a, 'bawaan']);
    expect(keadaan.ditutup.sort()).toEqual([a, 'bawaan'].sort());
    expect(keadaan.sumber).toHaveLength(1); // dekode sekali
    expect(keadaan.sumber[0]?.ditutup).toBe(true);
    const h = l.bacaBanding(a, s?.bid as string);
    expect(h).toMatchObject({
      klip: 'klip-uji',
      stride: 3,
      fps: 10,
      catatan: 'Angka pembanding, bukan akurasi',
    });
    expect(h.model.map((m) => m.id)).toEqual([a, 'bawaan']);
    const [ma] = h.model;
    expect(ma?.frame).toBe(25);
    expect(ma?.deteksiPerKelas.motor).toEqual({ total: 25, rataPerFrame: 1 });
    expect(ma?.deteksiPerKelas.sepeda).toBeUndefined(); // model 4 kelas tidak punya sepeda
    expect(ma?.trackUnikPerKelas.motor).toBeGreaterThanOrEqual(1);
    expect(ma?.rataAntrean).toBeNull(); // tanpa penanda
    expect(ma?.inferMsMedian).toBe(5);
    expect(l.daftar().versi.find((v) => v.id === a)?.banding).toEqual([
      expect.objectContaining({
        bid: s?.bid,
        klip: 'klip-uji',
        pembanding: 'bawaan',
        selesai: true,
      }),
    ]);
    expect(keadaan.audit).toContain(`banding:${a}`);
  });

  test('klip tidak ada 404; live aktif 409; banding tidak ada 404; bid tidak sah 400', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    expect((await galat(l.banding(a, 'tidak-ada', undefined, KX))).status).toBe(404);
    keadaan.live = true;
    expect((await galat(l.banding(a, 'klip-uji', undefined, KX))).code).toBe('LIVE_AKTIF');
    expect(klipTerkunci('klip-uji')).toBe(false);
    expect((await galat(() => l.bacaBanding(a, 'b20261203-080000-abcdef'))).status).toBe(404);
    expect((await galat(() => l.bacaBanding(a, '../x'))).status).toBe(400);
  });

  test('pembanding "aktif" = model aktif; sama dengan id = satu model saja', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    await l.aktifkan(a, a, false, KX);
    await l.banding(a, 'klip-uji', undefined, KX);
    await l.tungguTugas();
    const h = l.bacaBanding(a, l.statusTugas()?.bid as string);
    expect(h.model.map((m) => m.id)).toEqual([a]);
  });

  test('folder banding versi ikut terhapus bersama versi', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    await l.banding(a, 'klip-uji', 'bawaan', KX);
    await l.tungguTugas();
    l.hapus(a, KX);
    expect(existsSync(join(dir, 'versi', a))).toBe(false);
    mkdirSync(join(dir, 'banding-bawaan'), { recursive: true });
    writeFileSync(join(dir, 'banding-bawaan', 'rusak.json'), '{');
    expect(l.daftar().versi[0]?.banding).toEqual([]);
  });
});

describe('perbaikan tinjauan H', () => {
  test('gerbang diambil sinkron sebelum await (live mulai di sela persiapan ditolak); gagal = gerbang dilepas', async () => {
    const l = buat();
    const p = l.unggah(berkas(), undefined, KX);
    // belum ada await yang selesai: gerbang sudah dipegang, sesi live baru ditolak SERVER_SIBUK
    expect(gerbangBerat()?.jenis).toBe('validasi');
    expect(() => buatDepBawaan().periksa('klip-uji', 'rekaman')).toThrow(GalatLive);
    await p;
    await l.tungguTugas();
    expect(gerbangBerat()).toBeNull();
    keadaan.live = true;
    expect((await galat(l.unggah(berkas(), undefined, KX))).code).toBe('LIVE_AKTIF');
    expect(gerbangBerat()).toBeNull();
    keadaan.live = false;
    const a = l.daftar().versi[1]?.id as string;
    const b = l.banding(a, 'klip-uji', 'bawaan', KX);
    expect(gerbangBerat()?.jenis).toBe('banding');
    expect(klipTerkunci('klip-uji')).toBe(true); // dikunci sebelum klip dibuka
    await b;
    await l.tungguTugas();
    expect(gerbangBerat()).toBeNull();
    // klip gagal dibuka: gerbang dan kunci dilepas
    expect((await galat(l.banding(a, 'tidak-ada', undefined, KX))).status).toBe(404);
    expect(gerbangBerat()).toBeNull();
    expect(klipTerkunci('tidak-ada')).toBe(false);
  });

  test('dua aktifkan bersamaan diserialkan: yang kedua 409, rantai sebelumnya utuh', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    const b = await unggahSelesai(l);
    keadaan.live = true;
    let lepas = () => {};
    keadaan.tahanLive = new Promise<void>((r) => {
      lepas = r;
    });
    const p1 = l.aktifkan(a, a, true, KX);
    const e2 = await galat(l.aktifkan(b, b, true, KX));
    expect(e2.code).toBe('TUGAS_BERJALAN');
    expect((await galat(l.kembalikan(true, KX))).code).toBe('TUGAS_BERJALAN');
    lepas();
    expect(await p1).toMatchObject({ aktif: a, sebelumnya: 'bawaan' });
    keadaan.tahanLive = null;
    expect(await l.aktifkan(b, b, true, KX)).toMatchObject({ aktif: b, sebelumnya: a });
    expect(await l.kembalikan(true, KX)).toMatchObject({ aktif: a, sebelumnya: b });
  });

  test('gambar latar menumpang live: aktifkan dengan mulai ulang 409 LATAR_BERJALAN', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    keadaan.live = true;
    keadaan.latar = true;
    expect((await galat(l.aktifkan(a, a, true, KX))).code).toBe('LATAR_BERJALAN');
    expect(bacaAktif(dir).id).toBe('bawaan');
  });

  test('sapuSisaModel: sisa .sementara dan versi tanpa meta dibuang, versi sah utuh', async () => {
    const l = buat();
    const a = await unggahSelesai(l);
    mkdirSync(join(dir, '.sementara'), { recursive: true });
    writeFileSync(join(dir, '.sementara', 'sisa.onnx'), 'x');
    mkdirSync(join(dir, 'versi', 'm20261203-000000-deadbeef'), { recursive: true });
    writeFileSync(join(dir, 'versi', 'm20261203-000000-deadbeef', 'model.onnx'), 'x');
    expect(sapuSisaModel(dir)).toBe(2);
    expect(readdirSync(join(dir, 'versi'))).toEqual([a]);
  });

  test('samarkanJalur: jalur model dan jalur absolut lain tidak bocor', () => {
    const j = 'C:\\Users\\Rahasia\\storage\\model\\.sementara\\x.onnx';
    const t = samarkanJalur(
      `Load model from ${j} failed: protobuf parsing; lihat D:/data/a.txt dan /home/u/b.onnx`,
      j,
    );
    expect(t).not.toContain('Rahasia');
    expect(t).not.toContain('D:/data');
    expect(t).not.toContain('/home/u');
    expect(t).toContain('<model>');
  });
});
