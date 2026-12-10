/**
 * Logika klien Layar pantau simpang (S6, `app/lib/simpang/layar.ts`): peta kode galat, tata letak tile per arah,
 * format angka/null, warna tingkat, tile basi, penjadwal poll (berhenti saat tab tersembunyi), klien HTTP live
 * simpang (fetch palsu), dan pesan `mulai` tile dari KlienLive (soket palsu). Tanpa server, tanpa CCTV.
 */
import { describe, expect, test } from 'bun:test';
import { KlienLive } from '../app/lib/live/klien-live';
import { GalatApp } from '../app/lib/simpang/api';
import {
  buatApiLiveSimpang,
  type DokumenMini,
  idTileDialirkan,
  JEDA_SEWA_MS,
  jumlahKolom,
  lamaMacet,
  nilai,
  PenjadwalPoll,
  persen,
  STRIP,
  susunTileDesktop,
  susunTileSeluler,
  teksGalatDari,
  teksGalatLive,
  teksKomposisi,
  tileBasi,
  warnaTingkat,
} from '../app/lib/simpang/layar';

describe('teksGalatLive', () => {
  test.each([
    'SIMPANG_AKTIF',
    'SIMPANG_LAIN_AKTIF',
    'LIVE_KAMERA_AKTIF',
    'LIVE_SIBUK',
    'HOST_DILARANG',
    'SIMPANG_TANPA_KAMERA',
    'MODEL_TIDAK_ADA',
    'BATAS_KAMERA',
    'SESI_SIBUK',
    'SERVER_SIBUK',
    'KAMERA_SIBUK',
    'SIMPANG_TIDAK_ADA',
    'SIMPANG_TIDAK_AKTIF',
    'KAMERA_BUKAN_SIMPANG',
    'KAMERA_BERHENTI',
    'TIDAK_AKTIF',
    'FORBIDDEN',
  ])('%s punya teks Indonesia sendiri', (kode) => {
    const t = teksGalatLive(kode);
    expect(t).not.toBe('Permintaan gagal. Coba lagi.');
    expect(t).not.toMatch(/https?:/);
  });

  test('kode asing memakai status atau pesan umum; pesan server tidak dipantulkan', () => {
    expect(teksGalatLive('ZZZ')).toBe('Permintaan gagal. Coba lagi.');
    expect(teksGalatLive(null, 401)).toContain('masuk lagi');
    expect(teksGalatLive('ZZZ', 403)).toContain('tidak berhak');
    expect(teksGalatLive(undefined, 429)).toContain('Terlalu sering');
    expect(teksGalatDari(new GalatApp(409, 'LIVE_SIBUK', 'http://rahasia/x'))).toContain('sibuk');
    expect(teksGalatDari(new Error('http://rahasia/x'))).toBe('Permintaan gagal. Coba lagi.');
  });
});

describe('tata letak tile', () => {
  const kaki = [
    { arah: 'B', kameraId: 'barat', nama: 'Barat' },
    { arah: 'T', kameraId: 'timur', nama: 'Timur' },
    { arah: null, kameraId: 'ptz', nama: 'PTZ' },
    { arah: 'S', kameraId: 'selatan', nama: null },
    { arah: 'T', kameraId: 'timur-2', nama: 'Ganda' },
  ];

  test('desktop: hanya kaki yang ada (3 kaki = 3 tile), posisi mengikuti arah; tanpa slot kosong', () => {
    const s = susunTileDesktop(kaki);
    expect(s.map((x) => [x.arah, x.kaki.kameraId, x.baris, x.kolom])).toEqual([
      ['T', 'timur', 1, 2],
      ['B', 'barat', 2, 1],
      ['S', 'selatan', 2, 2],
    ]);
    expect(jumlahKolom(s)).toBe(2);
  });

  test('desktop 4 kaki = 2x2 searah jarum jam (U kiri atas, T kanan atas, B kiri bawah, S kanan bawah)', () => {
    const s = susunTileDesktop([...kaki, { arah: 'U', kameraId: 'utara', nama: 'Gempol' }]);
    expect(s.map((x) => [x.arah, x.baris, x.kolom])).toEqual([
      ['U', 1, 1],
      ['T', 1, 2],
      ['B', 2, 1],
      ['S', 2, 2],
    ]);
  });

  test('desktop: baris/kolom yang seluruhnya kosong dirapatkan; tanpa kaki = kosong', () => {
    const ts = susunTileDesktop([
      { arah: 'S', kameraId: 's', nama: null },
      { arah: 'T', kameraId: 't', nama: null },
    ]);
    expect(ts.map((x) => [x.arah, x.baris, x.kolom])).toEqual([
      ['T', 1, 1],
      ['S', 2, 1],
    ]);
    expect(jumlahKolom(ts)).toBe(1);
    const ut = susunTileDesktop([
      { arah: 'T', kameraId: 't', nama: null },
      { arah: 'U', kameraId: 'u', nama: null },
    ]);
    expect(ut.map((x) => [x.arah, x.baris, x.kolom])).toEqual([
      ['U', 1, 1],
      ['T', 1, 2],
    ]);
    expect(susunTileDesktop([])).toEqual([]);
    expect(jumlahKolom([])).toBe(0);
  });

  test('ponsel satu kolom urut U, T, S, B tanpa slot kosong; PTZ tanpa arah tidak tampil', () => {
    expect(susunTileSeluler(kaki).map((k) => k.kameraId)).toEqual(['timur', 'selatan', 'barat']);
    expect(susunTileSeluler([])).toEqual([]);
  });
});

describe('kamera yang dialirkan (WebSocket tile)', () => {
  const k = (arah: string | null, kameraId: string, disesi: boolean) => ({
    arah,
    kameraId,
    nama: kameraId,
    live: { disesi },
  });
  const kaki = [
    k('T', 'timur', true),
    k('S', 'selatan', true),
    k('B', 'barat', false), // tidak bersesi (mis. dilewati karena batas kamera)
    k(null, 'ptz', true), // tanpa arah: tidak digambar
    k('T', 'timur-2', true), // arah ganda: tidak digambar
  ];

  test('desktop: hanya kamera di slot 2x2 yang bersesi', () => {
    expect(idTileDialirkan(kaki, { seluler: false, terpilih: null })).toEqual(['timur', 'selatan']);
  });

  test('ponsel: hanya kamera terpilih (bawaan kaki pertama), dan hanya bila bersesi', () => {
    expect(idTileDialirkan(kaki, { seluler: true, terpilih: null })).toEqual(['timur']);
    expect(idTileDialirkan(kaki, { seluler: true, terpilih: 'selatan' })).toEqual(['selatan']);
    expect(idTileDialirkan(kaki, { seluler: true, terpilih: 'barat' })).toEqual([]);
    expect(idTileDialirkan(kaki, { seluler: true, terpilih: 'ptz' })).toEqual(['timur']);
  });
});

describe('format angka', () => {
  test('null/NaN = "—" dengan alasan; angka dibulatkan gaya Indonesia', () => {
    expect(nilai(null, { alasan: 'Data basi.' })).toEqual({
      teks: STRIP,
      kosong: true,
      alasan: 'Data basi.',
    });
    expect(nilai(Number.NaN).alasan).toBe('Belum ada data.');
    expect(nilai(1234.6).teks).toBe('1.235');
    expect(nilai(12.34, { desimal: 1, satuan: 'kend/jam' }).teks).toBe('12,3 kend/jam');
    expect(nilai(0).kosong).toBe(false);
    expect(persen(42.6).teks).toBe('43%');
    expect(persen(null, 'x').alasan).toBe('x');
    expect(lamaMacet(0).teks).toBe('0 mnt');
    expect(lamaMacet(65).teks).toBe('1 j 5 mnt');
    expect(lamaMacet(null).teks).toBe(STRIP);
  });

  test('komposisi urut menurun, nilai nol/rusak dibuang', () => {
    expect(teksKomposisi({ motor: 0.25, mobil: 0.7, bus: 0, truk: Number.NaN })).toEqual([
      'mobil 70%',
      'motor 25%',
    ]);
    expect(teksKomposisi(null)).toEqual([]);
  });

  test('warna tingkat', () => {
    expect(warnaTingkat('lancar')).toBe('green');
    expect(warnaTingkat('padat')).toBe('yellow');
    expect(warnaTingkat('macet')).toBe('orange');
    expect(warnaTingkat('macet-parah')).toBe('red');
    expect(warnaTingkat(null)).toBe('gray');
  });

  test('tile basi', () => {
    expect(tileBasi(null, 1000)).toBe(true);
    expect(tileBasi(0, 10_000)).toBe(false);
    expect(tileBasi(0, 10_001)).toBe(true);
    expect(tileBasi(0, 5000, 4000)).toBe(true);
  });
});

/** Jam dan dokumen palsu untuk penjadwal. */
function rakitJam() {
  let t = 0;
  let id = 0;
  const timer = new Map<number, { saat: number; f: () => void }>();
  const pendengar = new Set<() => void>();
  const dok: DokumenMini & { hidden: boolean } = {
    hidden: false,
    addEventListener: (_t, f) => pendengar.add(f),
    removeEventListener: (_t, f) => pendengar.delete(f),
  };
  return {
    dok,
    pendengar,
    timer,
    setTimeout: (f: () => void, ms: number) => {
      id++;
      timer.set(id, { saat: t + ms, f });
      return id;
    },
    clearTimeout: (x: unknown) => {
      timer.delete(x as number);
    },
    async maju(ms: number) {
      const akhir = t + ms;
      for (;;) {
        const berikut = [...timer.entries()].sort((a, b) => a[1].saat - b[1].saat)[0];
        if (!berikut || berikut[1].saat > akhir) break;
        t = berikut[1].saat;
        timer.delete(berikut[0]);
        berikut[1].f();
        for (let i = 0; i < 10; i++) await Promise.resolve();
      }
      t = akhir;
    },
    async ubahTerlihat(terlihat: boolean) {
      dok.hidden = !terlihat;
      for (const f of pendengar) f();
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('PenjadwalPoll', () => {
  test('langsung sekali, lalu tiap jeda; berhenti saat tersembunyi; terlihat lagi = langsung; henti melepas', async () => {
    const j = rakitJam();
    let n = 0;
    const p = new PenjadwalPoll({
      jedaMs: JEDA_SEWA_MS,
      tugas: () => {
        n++;
      },
      dokumen: j.dok,
      setTimeout: j.setTimeout,
      clearTimeout: j.clearTimeout,
    });
    p.mulai();
    await Promise.resolve();
    await Promise.resolve();
    expect(n).toBe(1);
    await j.maju(JEDA_SEWA_MS * 2);
    expect(n).toBe(3);
    await j.ubahTerlihat(false);
    expect(j.timer.size).toBe(0); // tidak ada permintaan selama tersembunyi (sewa dibiarkan habis)
    await j.maju(JEDA_SEWA_MS * 5);
    expect(n).toBe(3);
    await j.ubahTerlihat(true);
    expect(n).toBe(4);
    await j.maju(JEDA_SEWA_MS);
    expect(n).toBe(5);
    p.henti();
    expect(j.timer.size).toBe(0);
    expect(j.pendengar.size).toBe(0);
    await j.maju(JEDA_SEWA_MS * 3);
    expect(n).toBe(5);
    expect(JEDA_SEWA_MS).toBeLessThanOrEqual(60_000);
  });

  test('mulai saat tab tersembunyi tidak memanggil; `boleh` false melewati putaran tetapi tetap terjadwal', async () => {
    const j = rakitJam();
    j.dok.hidden = true;
    let n = 0;
    let boleh = false;
    const p = new PenjadwalPoll({
      jedaMs: 1000,
      tugas: () => {
        n++;
      },
      boleh: () => boleh,
      dokumen: j.dok,
      setTimeout: j.setTimeout,
      clearTimeout: j.clearTimeout,
    });
    p.mulai();
    await Promise.resolve();
    expect(n).toBe(0);
    await j.ubahTerlihat(true);
    expect(n).toBe(0); // boleh false
    await j.maju(3000);
    expect(n).toBe(0);
    boleh = true;
    await j.maju(1000);
    expect(n).toBe(1);
    p.segera();
    await Promise.resolve();
    await Promise.resolve();
    expect(n).toBe(2);
    p.henti();
  });

  test('tugas yang gagal tidak menghentikan jadwal', async () => {
    const j = rakitJam();
    let n = 0;
    const p = new PenjadwalPoll({
      jedaMs: 1000,
      tugas: async () => {
        n++;
        throw new Error('jaringan');
      },
      dokumen: j.dok,
      setTimeout: j.setTimeout,
      clearTimeout: j.clearTimeout,
    });
    p.mulai();
    for (let i = 0; i < 10; i++) await Promise.resolve();
    await j.maju(2000);
    expect(n).toBe(3);
    p.henti();
  });
});

describe('klien HTTP live simpang', () => {
  test('jalur, metode, badan ganti; galat membawa kode', async () => {
    const panggilan: Array<{ url: string; method?: string; body?: unknown }> = [];
    const f = async (url: string, init?: RequestInit) => {
      panggilan.push({ url, method: init?.method, body: init?.body });
      if (url.endsWith('/gagal'))
        return new Response(JSON.stringify({ error: 'x', code: 'SIMPANG_LAIN_AKTIF' }), {
          status: 409,
        });
      return new Response(JSON.stringify({ aktif: true, ok: true }), { status: 200 });
    };
    const a = buatApiLiveSimpang(f);
    await a.status();
    await a.mulai('cacaban');
    await a.mulai('cacaban', true);
    await a.henti('cac aban');
    expect(panggilan.map((p) => [p.method, p.url, p.body ?? null])).toEqual([
      ['GET', '/api/app/live-simpang', null],
      ['POST', '/api/app/live-simpang/cacaban', '{}'],
      ['POST', '/api/app/live-simpang/cacaban', '{"ganti":true}'],
      ['DELETE', '/api/app/live-simpang/cac%20aban', null],
    ]);
    const g = await a.mulai('gagal').catch((e) => e);
    expect(g).toBeInstanceOf(GalatApp);
    expect((g as GalatApp).code).toBe('SIMPANG_LAIN_AKTIF');
    expect(teksGalatDari(g)).toContain('Simpang lain');
  });
});

describe('KlienLive mode tile', () => {
  test('pesan mulai memuat simpangId, sumber cctv, tanpa mse/ganti', () => {
    const terkirim: string[] = [];
    const soket = {
      readyState: 1,
      onopen: null as ((e: unknown) => void) | null,
      onmessage: null,
      onclose: null,
      onerror: null,
      send: (d: string) => terkirim.push(d),
      close() {},
    };
    const k = new KlienLive({
      url: 'ws://x/api/app/live/ws',
      onStatus: () => {},
      onFrame: () => {},
      buatSoket: () => soket,
    });
    k.mulai('cac-timur', 'rekaman', true, true, 'cacaban');
    soket.onopen?.({});
    expect(JSON.parse(terkirim[0] as string)).toEqual({
      t: 'mulai',
      kameraId: 'cac-timur',
      sumber: 'cctv',
      simpangId: 'cacaban',
    });
    k.putus();
  });
});
