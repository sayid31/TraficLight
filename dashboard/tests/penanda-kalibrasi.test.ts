/**
 * Kalibrasi kamera di editor dan video langsung (T2c): fungsi murni editor, pita berperspektif (kanvas palsu),
 * logika "skala ada", dan render server panel Kalibrasi.
 */
import { describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { PanelKalibrasi } from '../app/components/penanda/PanelKalibrasi';
import {
  KETERANGAN_KALIBRASI_AKTIF,
  PanelSkalaMeter,
} from '../app/components/penanda/PanelSkalaMeter';
import {
  adaSkalaLive,
  gambarPitaLive,
  kakiBerSkala,
  kakiTanpaSkala,
  penandaEfektif,
  rencanaPitaLive,
  TEKS_KALIBRASI_BASI,
  teksSkalaBelum,
} from '../app/lib/live/pita-live';
import {
  bacaMeter,
  geserTitikKalibrasi,
  jarakPenggaris,
  kalibrasiBasi,
  NAMA_SUDUT,
  PILIHAN_PANJANG,
  petunjukKalibrasi,
  susunKalibrasi,
  TEKS_URUTAN,
  teksJarak,
  titikKalibrasiTerdekat,
} from '../app/lib/penanda/kalibrasi-editor';
import { rencanaMistar } from '../app/lib/penanda/mistar';
import type { KalibrasiEditor } from '../app/lib/penanda/pakai-kalibrasi';
import { MAKS_ELEMEN, MAKS_UJUNG_M, rencanaKalibrasi } from '../app/lib/penanda/pita-kalibrasi';
import type { PenandaLive } from '../server/deteksi/kontrak-live';
import {
  BATAS_KALIBRASI,
  bidangKaki,
  homografiKalibrasi,
  pikselKeMeter,
} from '../server/lalin/kalibrasi';
import { type KonfigKamera, PARAMETER_BAWAAN } from '../server/lalin/konfig';
import { AMBANG_BAWAAN } from '../server/lalin/tingkat-meter';

const UKURAN = { lebar: 1280, tinggi: 574 };
const KAL = {
  titik: [
    [0.3, 0.95],
    [0.7, 0.95],
    [0.58, 0.45],
    [0.42, 0.45],
  ] as [number, number][],
  lebarM: 3.5,
  panjangM: 12,
};
const GEOM = {
  zona: [
    [0.42, 0.15],
    [0.58, 0.15],
    [0.7, 0.9],
    [0.3, 0.9],
  ] as [number, number][],
  garis: {
    a: [0.3, 0.9] as [number, number],
    b: [0.7, 0.9] as [number, number],
    dari: [0.5, 0.6] as [number, number],
  },
};

describe('fungsi murni editor kalibrasi', () => {
  test('bacaMeter: koma atau titik, kosong/negatif/bukan angka = null', () => {
    expect(bacaMeter('3,5')).toBe(3.5);
    expect(bacaMeter(' 3.5 ')).toBe(3.5);
    expect(bacaMeter(8)).toBe(8);
    for (const x of ['', '  ', 'abc', '-2', '0', 0, -1, Number.NaN])
      expect(bacaMeter(x)).toBeNull();
  });

  test('pilihan cepat panjang: 8 m dan 13 m dengan sumber; tidak ada angka bawaan lebar lajur', () => {
    expect(PILIHAN_PANJANG.map((p) => p.meter)).toEqual([8, 13]);
    for (const p of PILIHAN_PANJANG) expect(p.sumber).toContain('PM 34/2014');
    expect(PILIHAN_PANJANG.some((p) => /lebar/i.test(p.label))).toBe(false);
  });

  test('urutan sudut dan teks petunjuk menyebut keempat sudut', () => {
    expect(NAMA_SUDUT).toEqual(['kiri-dekat', 'kanan-dekat', 'kanan-jauh', 'kiri-jauh']);
    for (const s of NAMA_SUDUT) expect(TEKS_URUTAN).toContain(s);
    expect(petunjukKalibrasi('klik', 0, 0)).toContain('sudut 1 dari 4');
    expect(petunjukKalibrasi('klik', 2, 0)).toContain('kanan-jauh');
    expect(petunjukKalibrasi('penggaris', 0, 1)).toContain('titik kedua');
    expect(petunjukKalibrasi('tidak', 0, 0)).toBe('');
  });

  test('susunKalibrasi: sah, ukuran kosong, titik rusak (pesan Indonesia)', () => {
    const ok = susunKalibrasi(KAL.titik, 3.5, 12, UKURAN);
    expect('kalibrasi' in ok && ok.kalibrasi.ukuranAcuan).toEqual(UKURAN);
    const kosong = susunKalibrasi(KAL.titik, null, 12, UKURAN);
    expect('galat' in kosong && kosong.galat).toContain('Lebar');
    const lurus = susunKalibrasi(
      [
        [0.1, 0.1],
        [0.2, 0.2],
        [0.3, 0.3],
        [0.4, 0.4],
      ],
      3,
      8,
      UKURAN,
    );
    expect('galat' in lurus && lurus.galat).toContain('segaris');
    const besar = susunKalibrasi(KAL.titik, 3.5, 900, UKURAN);
    expect('galat' in besar && besar.galat).toContain('meter');
  });

  test('geserTitikKalibrasi memindahkan satu titik (dijepit) tanpa mengubah masukan', () => {
    const asal = { ...KAL, ukuranAcuan: UKURAN };
    const baru = geserTitikKalibrasi(asal, 2, [1.4, -0.2]);
    expect(baru.titik[2]).toEqual([1, 0]);
    expect(baru.titik[0]).toEqual(KAL.titik[0]);
    expect(asal.titik[2]).toEqual([0.58, 0.45]);
  });

  test('titikKalibrasiTerdekat memakai toleransi layar', () => {
    const keLayar = (p: readonly [number, number]): [number, number] => [p[0] * 1000, p[1] * 500];
    expect(titikKalibrasiTerdekat(KAL.titik, keLayar, [300, 475], 12)).toBe(0);
    expect(titikKalibrasiTerdekat(KAL.titik, keLayar, [320, 475], 12)).toBe(-1);
  });

  test('penggaris: jarak dari kalibrasi, simetris, null tanpa kalibrasi, tak ada meter di cakrawala', () => {
    const a = [0.5, 0.9] as const;
    const b = [0.5, 0.5] as const;
    const d = jarakPenggaris(KAL, UKURAN, a, b);
    expect(d).not.toBeNull();
    expect(jarakPenggaris(KAL, UKURAN, b, a)).toBeCloseTo(d as number, 9);
    expect(jarakPenggaris(null, UKURAN, a, b)).toBeNull();
    expect(jarakPenggaris(KAL, UKURAN, a, a)).toBe(0);
    // sepanjang sumbu tengah dari sudut dekat ke sudut jauh = panjang acuan (tengah sisi 2-3 -> 1-4)
    expect(jarakPenggaris(KAL, UKURAN, [0.5, 0.95], [0.5, 0.45])).toBeCloseTo(12, 4);
    expect(teksJarak(12.34)).toContain('12,3');
    expect(teksJarak(null)).toContain('tidak ada meter');
  });

  test('kalibrasiBasi: ukuran frame acuan berubah', () => {
    const k: KonfigKamera = {
      versi: 1,
      kameraId: 'c',
      ukuranAcuan: UKURAN,
      kaki: [],
      garisLain: [],
      zonaLain: [],
      privasi: { lingkaranWajah: [] },
      parameter: PARAMETER_BAWAAN,
      kalibrasi: { ...KAL, ukuranAcuan: UKURAN },
    };
    expect(kalibrasiBasi(k)).toBe(false);
    expect(
      kalibrasiBasi({ ...k, kalibrasi: { ...KAL, ukuranAcuan: { lebar: 640, tinggi: 360 } } }),
    ).toBe(true);
    expect(kalibrasiBasi({ ...k, kalibrasi: undefined })).toBe(false);
  });
});

describe('pita berperspektif (rencanaKalibrasi)', () => {
  test('garis jarak 10 m di bidang jalan, berwarna tingkat; null tanpa kalibrasi sah', () => {
    const r = rencanaKalibrasi(KAL, GEOM, AMBANG_BAWAAN, UKURAN);
    expect(r).not.toBeNull();
    expect(r?.mode).toBe('proyektif');
    expect(r?.garis.length).toBeGreaterThan(0);
    expect(r?.garis[0]?.label).toBe('10 m');
    expect(r?.bagian.length).toBeGreaterThan(1);
    // tingkat naik seiring jarak
    const urut = ['lancar', 'padat', 'macet', 'macet-parah'];
    const idx = (r?.bagian ?? []).map((b) => urut.indexOf(b.tingkat));
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(rencanaKalibrasi(null, GEOM, AMBANG_BAWAAN, UKURAN)).toBeNull();
    expect(rencanaKalibrasi({ ...KAL, lebarM: 0 }, GEOM, AMBANG_BAWAAN, UKURAN)).toBeNull();
  });

  test('perspektif: jarak antar garis di layar mengecil ke arah jauh (tidak sejajar sama rata)', () => {
    const r = rencanaKalibrasi(KAL, GEOM, AMBANG_BAWAAN, UKURAN);
    const y = (i: number) => ((r?.garis[i]?.a[1] as number) + (r?.garis[i]?.b[1] as number)) / 2;
    expect(r?.garis.length).toBeGreaterThan(2);
    const d1 = Math.abs(y(0) - y(1));
    const d2 = Math.abs(y(1) - y(2));
    expect(d2).toBeLessThan(d1);
    // garis lebih jauh lebih pendek
    const lebarGaris = (i: number) =>
      Math.abs((r?.garis[i]?.b[0] as number) - (r?.garis[i]?.a[0] as number));
    expect(lebarGaris(1)).toBeLessThan(lebarGaris(0));
  });

  test('berbeda dari pita T2b (tanpa kalibrasi tetap jalur lama)', () => {
    const skala = [
      { pita: 0, meter: 0 },
      { pita: 1, meter: 40 },
    ];
    const lama = rencanaMistar(GEOM, skala, AMBANG_BAWAAN, UKURAN);
    const baru = rencanaKalibrasi(KAL, GEOM, AMBANG_BAWAAN, UKURAN);
    expect(lama?.garis[0]?.label).toBe('10 m');
    expect(JSON.stringify(lama?.garis[0])).not.toBe(JSON.stringify(baru?.garis[0]));
  });
});

function penanda(
  extra: Partial<PenandaLive['kaki'][number]> = {},
  kal?: PenandaLive['kalibrasi'],
): PenandaLive {
  const kaki = (nama: string, ekstra = {}): PenandaLive['kaki'][number] => ({
    nama,
    zonaAntrean: GEOM.zona,
    garisBerhenti: GEOM.garis,
    ...ekstra,
  });
  return {
    kaki: [kaki('Timur', extra), kaki('Barat')],
    areaLain: [],
    ...(kal ? { kalibrasi: kal } : {}),
  };
}
const SKALA = [
  { pita: 0, meter: 0 },
  { pita: 1, meter: 40 },
];

describe('video langsung: skala ada (kalibrasi ATAU skala kaki)', () => {
  test('tanpa keduanya = belum; skala satu kaki = ada hanya kaki itu; kalibrasi = semua kaki', () => {
    expect(adaSkalaLive(penanda())).toBe(false);
    expect(kakiTanpaSkala(penanda())).toEqual(['Timur', 'Barat']);
    const satu = penanda({ skalaMeter: SKALA });
    expect(adaSkalaLive(satu)).toBe(true);
    expect(kakiTanpaSkala(satu)).toEqual(['Barat']);
    const kal = penanda({}, KAL);
    expect(adaSkalaLive(kal)).toBe(true);
    expect(kakiBerSkala(kal).length).toBe(2);
    expect(kakiTanpaSkala(kal)).toEqual([]);
  });

  test('kalibrasi tak sah pada pesan tidak dihitung', () => {
    const rusak = penanda({}, { ...KAL, panjangM: 0 });
    expect(adaSkalaLive(rusak)).toBe(false);
    expect(kakiTanpaSkala(rusak)).toEqual(['Timur', 'Barat']);
    expect(rencanaPitaLive(rusak, UKURAN)).toEqual([]);
  });

  test('teks petunjuk menyebut kaki dan cara memperbaiki; kosong bila semua terisi', () => {
    const t = teksSkalaBelum(['Timur', 'Barat']);
    expect(t).toContain('Skala belum diisi: Timur, Barat');
    expect(t).toContain('kalibrasi kamera');
    expect(teksSkalaBelum([])).toBe('');
  });

  test('rencana pita: kalibrasi memakai perspektif untuk semua kaki, tanpa kalibrasi jalur T2b', () => {
    const dgnKal = rencanaPitaLive(penanda({ skalaMeter: SKALA }, KAL), UKURAN);
    expect(dgnKal.length).toBe(2); // kedua kaki, termasuk yang tanpa skala
    expect(dgnKal.every((r) => r.mode === 'proyektif' && r.acuan.length === 0)).toBe(true);
    const lama = rencanaPitaLive(penanda({ skalaMeter: SKALA }), UKURAN);
    expect(lama.length).toBe(1); // hanya kaki bersekala
    expect(lama[0]?.mode).toBe('linear');
  });

  test('gambar: pita perspektif berupa segiempat tidak persegi panjang, label 10 m dan seterusnya', () => {
    const r = rencanaPitaLive(penanda({}, KAL), UKURAN);
    const isi: [number, number][][] = [];
    const teks: string[] = [];
    let jalur: [number, number][] = [];
    const dasar: Record<string, unknown> = {
      beginPath: () => {
        jalur = [];
      },
      moveTo: (x: number, y: number) => jalur.push([x, y]),
      lineTo: (x: number, y: number) => jalur.push([x, y]),
      fill: () => isi.push([...jalur]),
      fillText: (t: string) => teks.push(t),
    };
    const g = new Proxy(dasar, {
      get: (t, k: string) => (k in t ? t[k] : () => {}),
      set: (t, k: string, v) => {
        t[k] = v;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    gambarPitaLive(g, r, UKURAN, 1, new Map([['Timur', 100]]));
    expect(isi.length).toBeGreaterThan(0);
    expect(teks).toContain('10 m');
    // setidaknya satu bagian trapesium: sisi dekat dan jauh tidak sama panjang
    const trapesium = isi.some((q) => {
      const a = Math.hypot(
        (q[1] as number[])[0] - (q[0] as number[])[0],
        (q[1] as number[])[1] - (q[0] as number[])[1],
      );
      const b = Math.hypot(
        (q[2] as number[])[0] - (q[3] as number[])[0],
        (q[2] as number[])[1] - (q[3] as number[])[1],
      );
      return Math.abs(a - b) > 1;
    });
    expect(trapesium).toBe(true);
  });
});

function konfigUji(kal?: KonfigKamera['kalibrasi'], skala = false): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: UKURAN,
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: { id: 'z1', nama: 'Antrean', titik: GEOM.zona },
        garisBerhenti: { id: 'g1', nama: 'G', ...GEOM.garis },
        ...(skala ? { skalaMeter: SKALA } : {}),
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
    ...(kal ? { kalibrasi: kal } : {}),
  };
}

const kalPalsu = (alat: KalibrasiEditor['alat'] = 'tidak'): KalibrasiEditor =>
  ({
    alat,
    draft: [],
    penggaris: [],
    kisi: 0,
    setKisi: () => {},
    lebarTeks: '',
    setLebarTeks: () => {},
    panjangTeks: '',
    setPanjangTeks: () => {},
    setAlat: () => {},
    berhenti: () => {},
    mulai: () => {},
    klik: () => {},
    geser: () => {},
    terapkanUkuran: () => {},
    pilihPanjang: () => {},
    terapkanZona: () => true,
    hapus: () => {},
    pilihPenggaris: () => {},
  }) as KalibrasiEditor;

const render = (el: React.ReactElement) => renderToString(createElement(MantineProvider, null, el));

describe('PanelKalibrasi (render server)', () => {
  test('tanpa kalibrasi: urutan sudut, peringatan, pilihan cepat bersumber, tanpa angka lebar bawaan', () => {
    const h = render(
      createElement(PanelKalibrasi, { konfig: konfigUji(), bolehEdit: true, kal: kalPalsu() }),
    );
    expect(h).toContain('Kalibrasi kamera');
    expect(h).toContain('1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh');
    expect(h).toContain('1 pasang marka putus-putus = 8 m');
    expect(h).toContain('1 pasang marka putus-putus = 13 m');
    expect(h).toContain('PM 34/2014');
    expect(h).toContain('asumsi, periksa di lokasi');
    expect(h).toContain('Jalan harus datar');
    expect(h).toContain('tidak membuktikan skala benar');
    expect(h).toContain('Kalibrasi belum diisi');
    expect(h).not.toContain('Hapus kalibrasi');
    expect(h).not.toContain('kalibrasi-basi');
  });

  test('dengan kalibrasi: aktif, tombol hapus, kisi dan penggaris tersedia', () => {
    const h = render(
      createElement(PanelKalibrasi, {
        konfig: konfigUji({ ...KAL, ukuranAcuan: UKURAN }),
        bolehEdit: true,
        kal: kalPalsu(),
      }),
    );
    expect(h).toContain('Hapus kalibrasi');
    expect(h).toContain('Kalibrasi aktif');
    expect(h).toContain('Ulangi 4 titik');
    expect(h).toContain('Kisi 1 m');
    expect(h).toContain('Kisi 10 m');
    expect(h).toContain('Penggaris');
    expect(h).not.toContain('kalibrasi-basi');
  });

  test('tanda mungkin basi bila ukuran frame acuan berubah', () => {
    const h = render(
      createElement(PanelKalibrasi, {
        konfig: konfigUji({ ...KAL, ukuranAcuan: { lebar: 640, tinggi: 360 } }),
        bolehEdit: true,
        kal: kalPalsu(),
      }),
    );
    expect(h).toContain('kalibrasi-basi');
    expect(h).toContain('Mungkin basi');
  });

  test('mode lihat: tombol utama nonaktif dan ada petunjuk masuk mode edit', () => {
    const h = render(
      createElement(PanelKalibrasi, { konfig: konfigUji(), bolehEdit: false, kal: kalPalsu() }),
    );
    expect(h).toContain('Masuk mode edit');
  });

  test('alat aktif menampilkan petunjuk status', () => {
    const h = render(
      createElement(PanelKalibrasi, {
        konfig: konfigUji(),
        bolehEdit: true,
        kal: kalPalsu('klik'),
      }),
    );
    expect(h).toContain('klik sudut 1 dari 4');
  });
});

describe('zona di dekat cakrawala tidak membekukan (P1)', () => {
  // Homografi untuk KAL pada UKURAN: cari baris piksel cakrawala di x = tengah, lalu taruh sisi jauh zona di
  // atasnya dengan selisih sangat kecil.
  const h = homografiKalibrasi(KAL, UKURAN) as NonNullable<ReturnType<typeof homografiKalibrasi>>;
  const yHor = -(h.h[6] * (UKURAN.lebar / 2) + h.h[8]) / h.h[7];

  for (const eps of [1e-3, 1e-5, 1e-7]) {
    test(`sisi jauh ${eps} piksel dari cakrawala: selesai < 50 ms, jarak dan jumlah garis terbatas`, () => {
      const yj = (yHor + eps) / UKURAN.tinggi;
      const geom = {
        zona: [
          [0.4, yj],
          [0.6, yj],
          [0.7, 0.9],
          [0.3, 0.9],
        ] as [number, number][],
        garis: GEOM.garis,
      };
      const t0 = performance.now();
      const r = rencanaKalibrasi(KAL, geom, AMBANG_BAWAAN, UKURAN);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(50);
      expect(r).not.toBeNull();
      expect(r?.ujungM).toBeLessThanOrEqual(MAKS_UJUNG_M);
      expect((r?.garis.length ?? 0) <= MAKS_ELEMEN).toBe(true);
      expect((r?.bagian.length ?? 0) <= MAKS_ELEMEN).toBe(true);
      expect((r?.garis.length ?? 0) <= 25).toBe(true); // 10 m, <= 200 m
    });
  }

  test('T4: pita melewati tepi jauh zona sampai batas ambang/andal, lebar jalan diteruskan', () => {
    const geom = {
      ...GEOM,
      zona: [
        [0.42, 0.7],
        [0.58, 0.7],
        [0.7, 0.9],
        [0.3, 0.9],
      ] as [number, number][],
    };
    const h = homografiKalibrasi(KAL, UKURAN);
    const b = h ? bidangKaki(h, geom, UKURAN) : null;
    expect(b).not.toBeNull();
    const r = rencanaKalibrasi(KAL, geom, AMBANG_BAWAAN, UKURAN);
    // ujung = min(ambang tertinggi 200, andal 150), bukan tepi zona
    expect(r?.ujungM).toBe(Math.min(AMBANG_BAWAAN[2], BATAS_KALIBRASI.andalM));
    expect(r?.ujungM as number).toBeGreaterThan((b?.jarakMaks ?? 0) + 10);
    const lewat = (r?.garis ?? []).filter((j) => j.meter > (b?.jarakMaks ?? 0) + 1);
    expect(lewat.length).toBeGreaterThan(0);
    // pita di luar zona bukan potongan kosong: ada bagian bersudut empat dengan lebar > 0
    const bagianLuar = (r?.bagian ?? []).filter((x) => x.dariM > (b?.jarakMaks ?? 0) + 1);
    expect(bagianLuar.length).toBeGreaterThan(0);
    for (const x of bagianLuar) expect(Math.abs(x.sudut[0][0] - x.sudut[1][0])).toBeGreaterThan(0);
    // ambang kaki lebih rendah memangkas ujung pita
    expect(rencanaKalibrasi(KAL, geom, [10, 20, 40], UKURAN)?.ujungM).toBe(40);
  });

  test('T4: zona segitiga atau tepi miring tidak membuat pita di luar zona jadi sliver', () => {
    const lebarRata = (zona: [number, number][]) => {
      const r = rencanaKalibrasi(KAL, { ...GEOM, zona }, AMBANG_BAWAAN, UKURAN);
      const luar = (r?.bagian ?? []).filter((x) => x.dariM > 100);
      expect(luar.length).toBeGreaterThan(0);
      return luar.map((x) => Math.abs(x.sudut[0][0] - x.sudut[1][0]));
    };
    const segitiga = lebarRata([
      [0.5, 0.5],
      [0.7, 0.9],
      [0.3, 0.9],
    ]);
    const miring = lebarRata([
      [0.3, 0.5],
      [0.45, 0.5],
      [0.7, 0.9],
      [0.3, 0.9],
    ]);
    for (const w of [...segitiga, ...miring]) expect(w).toBeGreaterThan(1e-4);
  });

  test('batas elemen menahan langkah 1 m pada zona panjang', () => {
    const r = rencanaKalibrasi(KAL, GEOM, AMBANG_BAWAAN, UKURAN, 1);
    expect(r).not.toBeNull();
    expect((r?.garis.length ?? 0) <= MAKS_ELEMEN).toBe(true);
  });
});

describe('kalibrasi basi karena aspek video (P3, klien)', () => {
  const dgnKal = penanda({}, { ...KAL, ukuranAcuan: { lebar: 1280, tinggi: 574 } });
  test('aspek sama: penanda tidak berubah; beda > 2%: tanpa kalibrasi dan skala kaki, basi = true', () => {
    const sama = penandaEfektif(dgnKal, { lebar: 2560, tinggi: 1148 });
    expect(sama.basi).toBe(false);
    expect(sama.penanda).toBe(dgnKal);
    const beda = penandaEfektif(
      penanda({ skalaMeter: SKALA }, { ...KAL, ukuranAcuan: { lebar: 1280, tinggi: 574 } }),
      { lebar: 1280, tinggi: 720 },
    );
    expect(beda.basi).toBe(true);
    expect(beda.penanda?.kalibrasi).toBeUndefined();
    expect(beda.penanda?.kaki.every((k) => k.skalaMeter === undefined)).toBe(true);
    expect(adaSkalaLive(beda.penanda)).toBe(false);
    expect(rencanaPitaLive(beda.penanda, { lebar: 1280, tinggi: 720 })).toEqual([]);
    expect(kakiTanpaSkala(beda.penanda)).toEqual(['Timur', 'Barat']);
    expect(TEKS_KALIBRASI_BASI).toContain('Kalibrasi basi');
  });
  test('tanpa kalibrasi, tanpa ukuran, atau tanpa ukuranAcuan: tidak pernah basi', () => {
    expect(penandaEfektif(null, UKURAN)).toEqual({ penanda: null, basi: false });
    expect(penandaEfektif(penanda(), UKURAN).basi).toBe(false);
    expect(penandaEfektif(dgnKal, null).basi).toBe(false);
    expect(penandaEfektif(penanda({}, KAL), { lebar: 100, tinggi: 900 }).basi).toBe(false);
  });
});

describe('ukuran kalibrasi dan alat periksa (P5)', () => {
  test('bacaMeter menolak notasi ilmiah, heksadesimal, tanda, spasi; "8.0" sama dengan 8', () => {
    for (const x of ['1e2', '0x10', '+3', '-3', '3 5', '1,2,3', '..5', 'Infinity', '1_0'])
      expect(bacaMeter(x)).toBeNull();
    expect(bacaMeter('8.0')).toBe(8);
    expect(bacaMeter('8,0')).toBe(8);
    expect(bacaMeter('.5')).toBe(0.5);
    expect(bacaMeter(' 12 ')).toBe(12);
  });

  const kalPanel = (lebar: string, panjang: string): KalibrasiEditor => ({
    ...kalPalsu(),
    lebarTeks: lebar,
    panjangTeks: panjang,
  });
  const panel = (kal: KalibrasiEditor, bolehEdit = true) =>
    render(
      createElement(PanelKalibrasi, {
        konfig: konfigUji({ ...KAL, ukuranAcuan: UKURAN }),
        bolehEdit,
        kal,
      }),
    );

  test('"8.0" vs 8 dan nilai sama: tanpa tombol Terapkan palsu', () => {
    const h = panel(kalPanel('3,5', '12.0'));
    expect(h).not.toContain('Terapkan ukuran');
    expect(h).not.toContain('ukuran-belum-diterapkan');
  });

  test('ukuran diubah: tombol Terapkan dan peringatan "belum diterapkan"', () => {
    const h = panel(kalPanel('3,5', '8'));
    expect(h).toContain('Terapkan ukuran');
    expect(h).toContain('BELUM diterapkan');
  });

  test('isian tak sah: peringatan, tanpa tombol Terapkan', () => {
    const h = panel(kalPanel('1e2', '12'));
    expect(h).toContain('ukuran-belum-diterapkan');
    expect(h).toContain('tidak diterapkan dan tidak ikut tersimpan');
    expect(h).not.toContain('Terapkan ukuran');
  });

  test('penggaris dan kisi tersedia di mode lihat (tombol Penggaris tidak dinonaktifkan)', () => {
    const h = panel(kalPanel('3,5', '12'), false);
    const tombol = h.split('<button').find((t) => t.includes('Penggaris</span>')) ?? '';
    expect(tombol).not.toBe('');
    expect(tombol.slice(0, tombol.indexOf('>'))).not.toContain('disabled');
    expect(h).toContain('tetap bisa dipakai di mode lihat');
  });
});

describe('PanelSkalaMeter: keterangan bila kalibrasi aktif', () => {
  const panel = (k: KonfigKamera) =>
    render(createElement(PanelSkalaMeter, { konfig: k, bolehEdit: true, dispatch: () => {} }));
  test('kalibrasi sah: "tidak dipakai"; tanpa kalibrasi: tidak ada keterangan', () => {
    expect(panel(konfigUji({ ...KAL, ukuranAcuan: UKURAN }, true))).toContain(
      'Tidak dipakai selama kalibrasi kamera aktif',
    );
    expect(KETERANGAN_KALIBRASI_AKTIF).toContain('skala kamera');
    expect(panel(konfigUji(undefined, true))).not.toContain('skala-tak-dipakai');
    expect(panel(konfigUji({ ...KAL, lebarM: 0 }, true))).not.toContain('skala-tak-dipakai');
  });
});

describe('garis pita menempel di bidang jalan', () => {
  test('semua garis pita sejajar satu sama lain dan sejajar garis berhenti di meter (bukan garis miring di bidang)', () => {
    const h = homografiKalibrasi(KAL, UKURAN);
    const r = rencanaKalibrasi(KAL, GEOM, AMBANG_BAWAAN, UKURAN);
    expect(h).not.toBeNull();
    expect(r?.garis.length).toBeGreaterThan(2);
    const m = (p: readonly [number, number]) =>
      pikselKeMeter(h as NonNullable<typeof h>, [p[0] * UKURAN.lebar, p[1] * UKURAN.tinggi]);
    const arah = (g: { a: readonly [number, number]; b: readonly [number, number] }) => {
      const a = m(g.a) as [number, number];
      const b = m(g.b) as [number, number];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
    };
    const garisBerhenti = arah({ a: GEOM.garis.a, b: GEOM.garis.b });
    for (const g of r?.garis ?? []) {
      const d = arah(g);
      const silang =
        (d[0] as number) * (garisBerhenti[1] as number) -
        (d[1] as number) * (garisBerhenti[0] as number);
      expect(Math.abs(silang)).toBeLessThan(0.02);
    }
  });
});
