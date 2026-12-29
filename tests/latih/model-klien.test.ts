/** Logika murni klien langkah 6 (model): validasi berkas, status, hasil banding, pesan galat, dan bentuk permintaan. */
import { afterEach, describe, expect, test } from 'bun:test';
import { GalatLatihApi } from '../../app/lib/latih/api';
import type { HasilBanding, VersiModel } from '../../app/lib/latih/model-api';
import {
  aktifkanModel,
  kembalikanModel,
  mulaiBanding,
  unggahModel,
} from '../../app/lib/latih/model-api';
import {
  angka,
  BATAS_BERKAS_BYTE,
  bolehAktifkan,
  bolehHapus,
  namaVersi,
  periksaBerkasModel,
  perkiraanBanding,
  persenProgres,
  pesanGalatModel,
  pesanModel,
  pesanTugasGagal,
  ringkasBanding,
  statusVersi,
  teksSelisih,
  urutkanKelas,
} from '../../app/lib/latih/model-format';

const v = (o: Partial<VersiModel>): VersiModel => ({
  id: 'm1',
  namaAsli: 'a.onnx',
  kelas: ['motor'],
  nc: 1,
  tinggi: 448,
  lebar: 960,
  kepala: 'nms',
  ukuranByte: 1,
  sha256: 'x',
  dibuat: '2026-12-03T00:00:00Z',
  oleh: 'a',
  catatan: '',
  bawaan: false,
  validasi: { ok: true, inferMs: 100 },
  banding: [],
  ...o,
});

describe('berkas unggah', () => {
  test('hanya .onnx, tidak kosong, maks 120 MB', () => {
    expect(periksaBerkasModel({ name: 'a.onnx', size: 1000 })).toBeNull();
    expect(periksaBerkasModel({ name: 'A.ONNX', size: BATAS_BERKAS_BYTE })).toBeNull();
    expect(periksaBerkasModel({ name: 'best.pt', size: 1000 })).toContain('.onnx');
    expect(periksaBerkasModel({ name: 'a.onnx', size: 0 })).toContain('kosong');
    expect(periksaBerkasModel({ name: 'a.onnx', size: BATAS_BERKAS_BYTE + 1 })).toContain(
      'melebihi',
    );
  });
});

describe('status dan aksi versi', () => {
  const info = { aktif: 'm1', sebelumnya: 'm2', dikunciEnv: false };
  test('status aktif, sebelumnya, bawaan', () => {
    expect(statusVersi(v({ id: 'm1' }), info)).toEqual(['aktif']);
    expect(statusVersi(v({ id: 'm2' }), info)).toEqual(['sebelumnya']);
    expect(statusVersi(v({ id: 'bawaan', bawaan: true }), info)).toEqual(['bawaan']);
    expect(statusVersi(v({ id: 'm3' }), info)).toEqual([]);
  });
  test('hapus ditolak untuk bawaan, aktif, sebelumnya', () => {
    expect(bolehHapus(v({ id: 'm3' }), info)).toBe(true);
    for (const x of [v({ id: 'm1' }), v({ id: 'm2' }), v({ id: 'b', bawaan: true })])
      expect(bolehHapus(x, info)).toBe(false);
  });
  test('aktifkan: tidak bila dikunci env, sudah aktif, atau tidak valid', () => {
    expect(bolehAktifkan(v({ id: 'm3' }), info)).toBe(true);
    expect(bolehAktifkan(v({ id: 'm3' }), { ...info, dikunciEnv: true })).toBe(false);
    expect(bolehAktifkan(v({ id: 'm1' }), info)).toBe(false);
    expect(bolehAktifkan(v({ id: 'm3', validasi: { ok: false, inferMs: null } }), info)).toBe(
      false,
    );
  });
});

describe('pesan galat', () => {
  test('kode model dan rincian validasi', () => {
    expect(pesanModel('LIVE_AKTIF')).toContain('Live sedang berjalan');
    expect(pesanModel('MODEL_TIDAK_VALID', 'NC_SALAH')).toContain('Jumlah kelas');
    expect(pesanModel('MODEL_TIDAK_VALID', 'ASING')).toBe(pesanModel('MODEL_TIDAK_VALID'));
    expect(pesanModel('BATAS_VERSI')).toContain('10');
    for (const k of [
      'KONFIRMASI_SALAH',
      'BANDING_TIDAK_ADA',
      'KLIP_TIDAK_ADA',
      'KLIP_DIPAKAI',
      'CATATAN_TERLALU_PANJANG',
      'LATAR_BERJALAN',
      'PANJANG_DIBUTUHKAN',
      'KLIP_SEDANG_DIREKAM',
    ])
      expect(pesanModel(k)).not.toBe('Permintaan gagal. Coba lagi.');
    expect(pesanModel('PANJANG_DIBUTUHKAN')).toContain('ukuran berkas tidak terbaca');
    expect(pesanModel('KLIP_SEDANG_DIREKAM')).toBe('Klip masih direkam; tunggu rekaman selesai.');
    expect(pesanModel('IMGSZ')).toContain('kelipatan 32');
    expect(
      pesanTugasGagal({ jenis: 'validasi', keadaan: 'gagal', progres: 1, kode: 'BENTUK_SALAH' }),
    ).toContain('NMS');
    expect(namaVersi(undefined, 'env')).toContain('env');
    expect(pesanModel('KODE_ASING')).toBe('Permintaan gagal. Coba lagi.');
    expect(pesanGalatModel(new GalatLatihApi(409, 'MODEL_SUDAH_ADA', 'rahasia'))).not.toContain(
      'rahasia',
    );
    expect(pesanGalatModel(new Error('x'))).toBe('Permintaan gagal. Coba lagi.');
  });
  test('persen progres dijepit', () => {
    expect(persenProgres(0.456)).toBe(46);
    expect(persenProgres(2)).toBe(100);
    expect(persenProgres(Number.NaN)).toBe(0);
  });
});

describe('format dan hasil banding', () => {
  test('angka, selisih, urutan kelas', () => {
    expect(angka(1.234, 2)).toBe('1,23');
    expect(angka(null)).toBe('—');
    expect(teksSelisih(3)).toBe('+3');
    expect(teksSelisih(-2)).toBe('-2');
    expect(teksSelisih(0)).toBe('0');
    expect(teksSelisih(null)).toBe('—');
    expect(urutkanKelas(['becak', 'zzz', 'motor', 'bus', 'aaa'])).toEqual([
      'motor',
      'bus',
      'becak',
      'aaa',
      'zzz',
    ]);
  });
  const hasil: Pick<HasilBanding, 'model'> = {
    model: [
      {
        id: 'bawaan',
        frame: 100,
        deteksiPerKelas: {
          motor: { total: 50, rataPerFrame: 0.5 },
          mobil: { total: 20, rataPerFrame: 0.2 },
        },
        trackUnikPerKelas: { motor: 5, mobil: 2 },
        masukKeluarPerMenit: [
          { menit: 0, kelas: 'motor', masuk: 2, keluar: 1 },
          { menit: 1, kelas: 'motor', masuk: 1, keluar: 0 },
          { menit: 0, kelas: 'mobil', masuk: 1, keluar: 1 },
        ],
        rataAntrean: null,
        inferMsMedian: 300,
        inferMsP95: 420.4,
        durasiDetik: 60,
      },
      {
        id: 'm9',
        frame: 100,
        deteksiPerKelas: {
          motor: { total: 80, rataPerFrame: 0.8 },
          mobil: { total: 15, rataPerFrame: 0.15 },
          becak: { total: 4, rataPerFrame: 0.04 },
        },
        trackUnikPerKelas: { motor: 8, mobil: 2, becak: 1 },
        masukKeluarPerMenit: [{ menit: 0, kelas: 'becak', masuk: 1, keluar: 0 }],
        rataAntrean: 12.34,
        inferMsMedian: 350,
        inferMsP95: 500,
        durasiDetik: 60,
      },
    ],
  };
  test('kelas tak ada di satu model jadi null, selisih = kedua - pertama', () => {
    const r = ringkasBanding(hasil);
    expect(r.baris.map((b) => b.kelas)).toEqual(['motor', 'mobil', 'becak']);
    const motor = r.baris[0];
    expect(motor?.selisihTotal).toBe(30);
    expect(motor?.sel[0]).toEqual({
      total: 50,
      rataPerFrame: 0.5,
      trackUnik: 5,
      masuk: 3,
      keluar: 1,
    });
    expect(r.baris[1]?.selisihTotal).toBe(-5);
    const becak = r.baris[2];
    expect(becak?.sel[0]).toBeNull();
    expect(becak?.selisihTotal).toBeNull();
    expect(becak?.sel[1]?.masuk).toBe(1);
  });
  test('per menit, infer, antrean', () => {
    const r = ringkasBanding(hasil);
    expect(r.perMenit).toEqual([
      {
        menit: 0,
        sel: [
          { masuk: 3, keluar: 2 },
          { masuk: 1, keluar: 0 },
        ],
      },
      {
        menit: 1,
        sel: [
          { masuk: 1, keluar: 0 },
          { masuk: 0, keluar: 0 },
        ],
      },
    ]);
    expect(r.infer[0]).toBe('300 ms (p95 420 ms)');
    expect(r.antrean).toEqual(['—', '12,3%']);
  });
  test('satu model: tanpa selisih', () => {
    const r = ringkasBanding({ model: [hasil.model[0] as never] });
    expect(r.baris.every((b) => b.selisihTotal === null)).toBe(true);
  });
  test('perkiraan durasi', () => {
    expect(perkiraanBanding(60)).toContain('3-4 menit');
    expect(perkiraanBanding(300)).toContain('15-20');
    expect(perkiraanBanding(null)).toContain('±3-4 menit per menit klip');
  });
});

describe('bentuk permintaan', () => {
  const asli = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = asli;
  });
  function tangkap() {
    const panggilan: { url: string; init: RequestInit }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      panggilan.push({ url, init });
      return new Response(
        JSON.stringify({
          tugas: { jenis: 'validasi' },
          aktif: 'm1',
          sebelumnya: null,
          liveDimulaiUlang: true,
        }),
        {
          status: 200,
        },
      );
    }) as never;
    return panggilan;
  }
  test('aktifkan kirim konfirmasi id dan mulaiUlangLive', async () => {
    const p = tangkap();
    await aktifkanModel('m/1', true);
    expect(p[0]?.url).toBe('/api/app/latih/model/m%2F1/aktifkan');
    expect(JSON.parse(p[0]?.init.body as string)).toEqual({
      konfirmasi: 'm/1',
      mulaiUlangLive: true,
    });
    await kembalikanModel(false);
    expect(p[1]?.url).toBe('/api/app/latih/model/kembalikan');
    expect(JSON.parse(p[1]?.init.body as string)).toEqual({ mulaiUlangLive: false });
  });
  test('unggah multipart: berkas dan catatan (kosong dilewati)', async () => {
    const p = tangkap();
    await unggahModel(new File(['x'], 'a.onnx'), '  ');
    const f = p[0]?.init.body as FormData;
    expect(f.get('berkas')).toBeInstanceOf(File);
    expect(f.has('catatan')).toBe(false);
    expect(
      (p[0]?.init.headers as Record<string, string> | undefined)?.['content-type'],
    ).toBeUndefined();
  });
  test('banding: pembanding opsional', async () => {
    const p = tangkap();
    await mulaiBanding('m1', { klip: 'klip-uji', pembanding: 'aktif' });
    expect(JSON.parse(p[0]?.init.body as string)).toEqual({
      klip: 'klip-uji',
      pembanding: 'aktif',
    });
  });
});
