/**
 * Penjadwal murni + supervisor pemantauan otomatis. Semua sintetis: koleksi palsu dalam memori, tanpa ONNX/ffmpeg,
 * tanpa menghubungi CCTV.
 */
import { describe, expect, test } from 'bun:test';
import { teksStatusPantau } from '../../app/lib/simpang/pantau-otomatis';
import {
  type DepPantau,
  JEDA_HENTI_MANUAL_MS,
  type KoleksiPantau,
  PantauOtomatis,
  pantauOtomatisAktif,
} from '../../server/deteksi/pantau-otomatis';
import {
  BATAS_RENDAH_MS,
  JEDA_ULANG_MS,
  rencanaPantau,
  type SimpangPantau,
} from '../../server/deteksi/penjadwal-pantau';

const sp = (id: string, kamera: number, urutan: number): SimpangPantau => ({ id, kamera, urutan });
const dasar = {
  anggaranFps: 20,
  kameraMaks: 4,
  dibuka: null as string | null,
  terukur: new Map(),
  tunda: new Map<string, number>(),
  sekarang: 1_000_000,
};

describe('rencanaPantau (murni)', () => {
  test('muat: simpang 4 kamera di DML (20 fps, lantai 3 x 4 = 12)', () => {
    const r = rencanaPantau({ ...dasar, simpang: [sp('a', 4, 0)] });
    expect(r.jalan).toEqual(['a']);
    expect(r.status.get('a')).toBe('berjalan');
  });

  test('tidak muat: CPU (4 fps, 1 kamera) menolak simpang 4 kaki seluruhnya (utuh atau tidak)', () => {
    const r = rencanaPantau({ ...dasar, anggaranFps: 4, kameraMaks: 1, simpang: [sp('a', 4, 0)] });
    expect(r.jalan).toEqual([]);
    expect(r.status.get('a')).toBe('kapasitas-penuh');
  });

  test('simpang melebihi kameraMaks tidak jalan sebagian walau anggaran cukup', () => {
    const r = rencanaPantau({ ...dasar, kameraMaks: 3, simpang: [sp('a', 4, 0)] });
    expect(r.status.get('a')).toBe('kapasitas-penuh');
  });

  test('prioritas: urutan terdaftar; simpang dibuka didahulukan', () => {
    const simpang = [sp('a', 4, 0), sp('b', 4, 1)];
    expect(rencanaPantau({ ...dasar, anggaranFps: 12, simpang }).jalan).toEqual(['a']);
    const r = rencanaPantau({ ...dasar, anggaranFps: 12, simpang, dibuka: 'b' });
    expect(r.jalan).toEqual(['b']);
    expect(r.status.get('a')).toBe('kapasitas-penuh');
  });

  test('banyak simpang muat bila anggaran cukup; maksSimpang membatasi', () => {
    const simpang = [sp('a', 2, 0), sp('b', 2, 1), sp('c', 2, 2)];
    expect(rencanaPantau({ ...dasar, simpang }).jalan).toEqual(['a', 'b', 'c']);
    expect(rencanaPantau({ ...dasar, simpang, maksSimpang: 1 }).jalan).toEqual(['a']);
  });

  test('anti kedip: masukan sama = hasil sama berulang, urutan masukan tidak berpengaruh', () => {
    const a = rencanaPantau({ ...dasar, anggaranFps: 12, simpang: [sp('b', 4, 1), sp('a', 4, 0)] });
    const b = rencanaPantau({ ...dasar, anggaranFps: 12, simpang: [sp('a', 4, 0), sp('b', 4, 1)] });
    expect(a.jalan).toEqual(b.jalan);
    expect(a.jalan).toEqual(['a']);
  });

  test('tanpa kamera berarah: tidak dijalankan', () => {
    expect(rencanaPantau({ ...dasar, simpang: [sp('a', 0, 0)] }).status.get('a')).toBe(
      'tanpa-kamera',
    );
  });

  test('rendah < 60 dtk: tetap jalan; >= 60 dtk: berprioritas terendah dihentikan + jeda 10 menit', () => {
    const simpang = [sp('a', 2, 0), sp('b', 2, 1)];
    const rendah = (detik: number) =>
      new Map([
        ['b', { fpsPerKamera: 2, rendahSejakMs: dasar.sekarang - detik * 1000 }],
        ['a', { fpsPerKamera: 2, rendahSejakMs: dasar.sekarang - detik * 1000 }],
      ]);
    const awal = rencanaPantau({ ...dasar, simpang, terukur: rendah(59) });
    expect(awal.hentikan).toEqual([]);
    expect(awal.jalan).toEqual(['a', 'b']);
    const r = rencanaPantau({ ...dasar, simpang, terukur: rendah(BATAS_RENDAH_MS / 1000) });
    expect(r.hentikan).toEqual(['b']);
    expect(r.jalan).toEqual(['a']);
    expect(r.status.get('b')).toBe('tunda');
    expect(r.tundaBaru.get('b')).toBe(dasar.sekarang + JEDA_ULANG_MS);
  });

  test('tunda: tidak dicoba selama jeda, dicoba lagi setelahnya', () => {
    const simpang = [sp('a', 2, 0)];
    const tunda = new Map([['a', dasar.sekarang + 1000]]);
    const r1 = rencanaPantau({ ...dasar, simpang, tunda });
    expect(r1.jalan).toEqual([]);
    expect(r1.status.get('a')).toBe('tunda');
    const r2 = rencanaPantau({ ...dasar, simpang, tunda, sekarang: dasar.sekarang + 1001 });
    expect(r2.jalan).toEqual(['a']);
    expect(r2.tundaBaru.size).toBe(0);
  });

  test('teks status jujur, bukan BASI', () => {
    const r = { aktif: true, simpang: { a: 'kapasitas-penuh', b: 'berjalan' } } as const;
    expect(teksStatusPantau(r, 'a')).toBe('Tidak berjalan: kapasitas penuh');
    expect(teksStatusPantau(r, 'b')).toBe('Dipantau otomatis');
    expect(teksStatusPantau(r, 'x')).toBeNull();
    expect(teksStatusPantau({ aktif: false, simpang: {} }, 'a')).toBe(
      'Pemantauan otomatis dimatikan',
    );
  });
});

describe('pantauOtomatisAktif', () => {
  test('bawaan aktif; hanya 0/false/off/no mematikan', () => {
    expect(pantauOtomatisAktif({})).toBe(true);
    expect(pantauOtomatisAktif({ DETEKSI_PANTAU_OTOMATIS: '' })).toBe(true);
    expect(pantauOtomatisAktif({ DETEKSI_PANTAU_OTOMATIS: '1' })).toBe(true);
    for (const v of ['0', 'false', 'OFF', ' no '])
      expect(pantauOtomatisAktif({ DETEKSI_PANTAU_OTOMATIS: v })).toBe(false);
  });

  test('env tes mematikan auto-start (preload)', () => {
    expect(pantauOtomatisAktif()).toBe(false);
  });
});

/** Koleksi palsu: satu simpang aktif, fps diatur tes. */
function koleksiPalsu(opsi: { fpsTotal: number; kameraMaks: number }, waktu: () => number) {
  let aktif: string | null = null;
  const catatan: string[] = [];
  let fpsKam = [5, 5];
  let mulaiMs = 0;
  const kameraDari = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      kameraId: `k${i}`,
      arah: 'U',
      keadaan: 'berjalan',
      berhenti: false,
      gagal: false,
      fps: fpsKam[i] ?? 5,
      peringatanFps: false,
      percobaanSambung: 0,
      penonton: 0,
    }));
  const k = {
    get aktif() {
      return aktif ? { simpangId: aktif, nama: aktif, kameraIds: [] } : null;
    },
    fpsTotal: () => opsi.fpsTotal,
    kameraMaks: () => opsi.kameraMaks,
    status: () => ({
      aktif: aktif !== null,
      simpangId: aktif,
      mulai: aktif ? new Date(mulaiMs).toISOString() : null,
      kamera: kameraDari(2),
    }),
    perpanjang: (id?: string) => {
      catatan.push(`perpanjang:${id}`);
      return aktif === id;
    },
    mulai: async (id: unknown) => {
      catatan.push(`mulai:${String(id)}`);
      aktif = String(id);
      mulaiMs = waktu();
      return {};
    },
    henti: async (id?: string) => {
      catatan.push(`henti:${id}`);
      aktif = null;
      return true;
    },
  };
  return {
    koleksi: k as unknown as KoleksiPantau,
    catatan,
    setFps: (v: number) => {
      fpsKam = [v, v];
    },
    setFpsKamera: (v: number[]) => {
      fpsKam = v;
    },
    /** Live dimulai manual oleh pengguna (bukan oleh supervisor). */
    aktifkanManual: (id: string) => {
      aktif = id;
      mulaiMs = waktu();
    },
    putus: () => {
      aktif = null;
    },
  };
}

function buat(opsi: {
  fpsTotal: number;
  kameraMaks: number;
  env?: boolean;
  tanpaKamera?: boolean;
}) {
  let waktu = 1_000_000;
  const p = koleksiPalsu(opsi, () => waktu);
  const dep: DepPantau = {
    aktif: () => opsi.env ?? true,
    daftarSimpang: () => [
      {
        id: 'b',
        dibuatPada: '2026-01-02',
        kaki: opsi.tanpaKamera ? [{ arah: null }] : [{ arah: 'U' }, { arah: 'S' }],
      },
      {
        id: 'a',
        dibuatPada: '2026-01-01',
        kaki: opsi.tanpaKamera ? [{ arah: null }] : [{ arah: 'U' }, { arah: 'S' }],
      },
    ],
    koleksi: () => p.koleksi,
    sekarang: () => waktu,
  };
  return { ...p, pantau: new PantauOtomatis(dep), maju: (ms: number) => (waktu += ms) };
}

describe('PantauOtomatis (supervisor)', () => {
  test('menyala sendiri tanpa halaman: simpang paling awal terdaftar, sisanya kapasitas penuh', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    expect(t.catatan).toEqual(['mulai:a']);
    expect(t.pantau.ringkasan().simpang).toEqual({ a: 'berjalan', b: 'kapasitas-penuh' });
  });

  test('jangkar: tick berikutnya memperpanjang sewa, tidak memulai ulang', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    await t.pantau.tick();
    expect(t.catatan).toEqual(['mulai:a', 'perpanjang:a']);
  });

  test('sesi putus total: tick berikutnya menyalakan lagi', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    t.putus();
    await t.pantau.tick();
    expect(t.catatan).toEqual(['mulai:a', 'mulai:a']);
  });

  test('tidak muat (CPU): tidak menyalakan apa pun, status kapasitas penuh', async () => {
    const t = buat({ fpsTotal: 4, kameraMaks: 1 });
    await t.pantau.tick();
    expect(t.catatan).toEqual([]);
    expect(t.pantau.ringkasan().simpang).toEqual({ a: 'kapasitas-penuh', b: 'kapasitas-penuh' });
  });

  test('kecepatan terukur < 3 selama 60 dtk: dihentikan, tidak dicoba 10 menit', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    t.setFps(1);
    await t.pantau.tick(); // mulai menghitung rendah
    t.maju(59_000);
    await t.pantau.tick();
    expect(t.catatan.includes('henti:a')).toBe(false);
    t.maju(1_000);
    await t.pantau.tick();
    expect(t.catatan.at(-1)).toBe('henti:a');
    expect(t.pantau.ringkasan().simpang.a).toBe('tunda');
    t.maju(60_000);
    t.setFps(5);
    await t.pantau.tick();
    // a masih dijeda: simpang berikutnya yang menyala (bukan bergantian kembali ke a)
    expect(t.catatan.filter((c) => c === 'mulai:a')).toHaveLength(1);
    expect(t.catatan.at(-1)).toBe('mulai:b');
  });

  test('henti manual: tidak dinyalakan lagi otomatis selama jeda', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    t.pantau.tundaManual('a');
    await t.pantau.tick();
    expect(t.catatan).toEqual(['mulai:b']);
  });

  test('jeda henti manual 60 menit (konstanta bernama), lalu boleh lagi', async () => {
    expect(JEDA_HENTI_MANUAL_MS).toBe(3_600_000);
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    t.pantau.tundaManual('a');
    t.maju(JEDA_HENTI_MANUAL_MS - 1);
    await t.pantau.tick();
    expect(t.catatan).toEqual(['mulai:b']);
    t.pantau.batalTundaManual('a');
    expect(t.pantau.ringkasan().simpang.a).toBeUndefined();
  });

  test('FPS minimum (bukan rata-rata): satu kamera lambat cukup untuk menghentikan', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    t.setFpsKamera([20, 1]); // rata-rata 10,5 tetapi minimum 1
    await t.pantau.tick();
    t.maju(60_000);
    await t.pantau.tick();
    expect(t.catatan).toContain('henti:a');
  });

  test('kamera fps 0: masa tenggang 30 dtk, sesudahnya dihitung lambat', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    t.setFpsKamera([5, 0]);
    t.maju(10_000);
    await t.pantau.tick(); // dalam tenggang: tidak dihitung
    t.maju(30_000);
    await t.pantau.tick(); // lewat tenggang: mulai dihitung lambat
    t.maju(60_000);
    await t.pantau.tick();
    expect(t.catatan).toContain('henti:a');
    expect(t.catatan.filter((c) => c === 'henti:a')).toHaveLength(1);
  });

  test('kamera fps 0 dalam tenggang awal tidak dihentikan', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4 });
    await t.pantau.tick();
    t.setFpsKamera([5, 0]);
    t.maju(20_000);
    await t.pantau.tick();
    t.maju(5_000);
    await t.pantau.tick();
    expect(t.catatan).not.toContain('henti:a');
  });

  test('dibuka diutamakan: simpang yang dibuka manual tetap, b tidak digeser a', async () => {
    const t = buat({ fpsTotal: 12, kameraMaks: 4 }); // dua simpang muat anggaran, tetapi maks satu berjalan
    t.aktifkanManual('b');
    await t.pantau.tick();
    expect(t.catatan).toEqual(['perpanjang:b']);
    expect(t.pantau.ringkasan().simpang.b).toBe('berjalan');
    expect(t.pantau.ringkasan().simpang.a).toBe('kapasitas-penuh');
  });

  test('perpanjang tidak dipanggil bila simpang tidak muat; status mengikuti kenyataan (berjalan)', async () => {
    const t = buat({ fpsTotal: 4, kameraMaks: 1 });
    t.aktifkanManual('b');
    await t.pantau.tick();
    expect(t.catatan).toEqual([]);
    expect(t.pantau.ringkasan().simpang.b).toBe('berjalan');
  });

  test('simpang tanpa kamera berarah: status tanpa-kamera dan tidak dinyalakan', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4, tanpaKamera: true });
    await t.pantau.tick();
    expect(t.catatan).toEqual([]);
    expect(t.pantau.ringkasan().simpang).toEqual({ a: 'tanpa-kamera', b: 'tanpa-kamera' });
  });

  test('dimatikan lewat env: tidak menyentuh koleksi dan ringkasan kosong', async () => {
    const t = buat({ fpsTotal: 20, kameraMaks: 4, env: false });
    await t.pantau.tick();
    expect(t.catatan).toEqual([]);
    expect(t.pantau.ringkasan()).toEqual({ aktif: false, simpang: {} });
  });
});
