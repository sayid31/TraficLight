/** Logika murni ringkasan pantau simpang (S5), data sintetis. */
import { describe, expect, test } from 'bun:test';
import {
  AMBANG_BAWAAN,
  bacaAmbang,
  hitungArusPerJenis,
  hitungKomposisi,
  lamaMacetMenit,
  type MasukanKaki,
  petaKelas,
  ringkasKaki,
  type SampelDetikMin,
  type SampelMenitMin,
  susunRingkasanSimpang,
  tingkatAkhir,
  tingkatSesaat,
} from '../../server/simpang/ringkasan';

const T = 10_000_000_000;
const hidup = { disesi: true, hidup: true, keadaan: 'berjalan', fps: 4, galatKode: null };
const mati = { disesi: false, hidup: false, keadaan: null, fps: null, galatKode: null };

function detik(n: number, akhir: number, o: Partial<SampelDetikMin> = {}): SampelDetikMin[] {
  return Array.from({ length: n }, (_, i) => ({
    waktu: akhir - (n - 1 - i) * 1000,
    antreanPersen: null,
    antreanKotak: 10,
    totalDiZona: 3,
    perKelas: { mobil: 1, motor: 3 },
    masuk: 0,
    keluar: 0,
    antreanIo: null,
    ...o,
  }));
}
function menit(n: number, akhir: number, p: number | null): SampelMenitMin[] {
  return Array.from({ length: n }, (_, i) => ({
    waktu: akhir - (n - 1 - i) * 60_000,
    antreanRata: null,
    antreanKotakRata: p,
  }));
}
const kaki = (o: Partial<MasukanKaki> = {}): MasukanKaki => ({
  arah: 'T',
  kameraId: 'k1',
  nama: 'Timur',
  live: hidup,
  detik: [],
  menit: [],
  jamIni: null,
  ...o,
});

describe('ambang dan tingkat', () => {
  test('bacaAmbang: bawaan, override sah, tak sah kembali ke bawaan', () => {
    expect(bacaAmbang({})).toEqual(AMBANG_BAWAAN);
    expect(bacaAmbang({ PANTAU_AMBANG_PADAT: '20', PANTAU_AMBANG_MACET: '60' }).macet).toBe(60);
    expect(bacaAmbang({ PANTAU_AMBANG_PADAT: '70' })).toEqual(AMBANG_BAWAAN); // padat > macet
    expect(bacaAmbang({ PANTAU_AMBANG_MACET: 'abc' })).toEqual(AMBANG_BAWAAN);
  });
  test('tingkat sesaat dan aturan durasi', () => {
    const a = AMBANG_BAWAAN;
    expect(tingkatSesaat(10, a)).toBe('lancar');
    expect(tingkatSesaat(30, a)).toBe('padat');
    expect(tingkatSesaat(50, a)).toBe('macet');
    expect(tingkatSesaat(80, a)).toBe('macet-parah');
    expect(tingkatAkhir(60, 1, a)).toBe('padat'); // belum 3 menit
    expect(tingkatAkhir(60, 3, a)).toBe('macet');
    expect(tingkatAkhir(60, 10, a)).toBe('macet-parah');
    expect(tingkatAkhir(80, 3, a)).toBe('macet-parah');
    expect(tingkatAkhir(80, 1, a)).toBe('padat');
  });
  test('lama macet: berturut-turut, celah memutus, menit terakhir rendah = 0', () => {
    expect(lamaMacetMenit(menit(5, T, 70), 50)).toBe(5);
    expect(lamaMacetMenit([...menit(3, T - 600_000, 70), ...menit(2, T, 70)], 50)).toBe(2);
    expect(lamaMacetMenit([...menit(4, T - 60_000, 70), ...menit(1, T, 20)], 50)).toBe(0);
    expect(lamaMacetMenit([], 50)).toBe(0);
  });
});

describe('komposisi', () => {
  test('bagian dan rata-rata; kosong = null', () => {
    const k = hitungKomposisi(detik(4, T));
    expect(k?.bagian).toEqual({ mobil: 0.25, motor: 0.75 });
    expect(k?.rataDiZona.motor).toBe(3);
    expect(hitungKomposisi(detik(4, T, { perKelas: {} }))).toBeNull();
    expect(hitungKomposisi([])).toBeNull();
  });
});

describe('ringkasKaki', () => {
  test('arus diproyeksikan per jam dan PCU placeholder dari komposisi', () => {
    // 120 detik, 1 masuk per 6 detik -> 20 masuk dalam 119 detik ~ 605/jam
    const d = detik(120, T).map((s, i) => ({
      ...s,
      masuk: i % 6 === 0 ? 1 : 0,
      keluar: i % 12 === 0 ? 1 : 0,
    }));
    const r = ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN);
    expect(r.basi).toBe(false);
    expect(r.arus.jendelaDetik).toBe(120);
    expect(r.arus.adaCelah).toBe(false);
    expect(r.arus.kendaraanPerJam).toBe(Math.round((20 * 3_600_000) / 120_000));
    // bobot rata = .25*1 + .75*.25 = .4375
    expect(r.arus.pcuPerJam).toBe(Math.round((r.arus.kendaraanPerJam as number) * 0.4375));
    expect(r.arus.rasioKeluarMasuk).toBe(0.5);
    expect(r.komposisi.masukPerJenis).toBeNull();
    expect((r.komposisi.alasanMasukPerJenis ?? '').length).toBeGreaterThan(10);
  });
  test('rentang pendek: arus null dengan alasan', () => {
    const r = ringkasKaki(kaki({ detik: detik(20, T) }), T, AMBANG_BAWAAN);
    expect(r.arus.kendaraanPerJam).toBeNull();
    expect(r.arus.alasan).toContain('1 menit');
  });
  test('live mati: basi, arus null, indeks tetap tampil dari nilai terakhir + alasan', () => {
    const r = ringkasKaki(kaki({ live: mati, detik: detik(120, T - 5000) }), T, AMBANG_BAWAAN);
    expect(r.basi).toBe(true);
    expect(r.arus.kendaraanPerJam).toBeNull();
    expect(r.indeks.nilai).toBe(10);
    expect(r.indeks.alasan).toContain('basi');
    expect(r.indeks.lamaMacetMenit).toBe(0);
  });
  test('sampel terlalu lama = basi walau live hidup', () => {
    const r = ringkasKaki(kaki({ detik: detik(100, T - 120_000) }), T, AMBANG_BAWAAN);
    expect(r.basi).toBe(true);
    expect(r.usiaDetik).toBe(120);
  });
  test('tanpa data sama sekali: semua null dengan alasan, tanpa mengarang', () => {
    const r = ringkasKaki(kaki(), T, AMBANG_BAWAAN);
    expect(r.waktuData).toBeNull();
    expect(r.basi).toBe(true);
    expect(r.indeks.nilai).toBeNull();
    expect(r.indeks.tingkat).toBeNull();
    expect(r.komposisi.data).toBeNull();
    expect(r.arus.totalJamIni).toBeNull();
  });
  test('tanpa zona antrean: indeks null, arus tetap ada', () => {
    const d = detik(120, T, { antreanKotak: null, antreanPersen: null, masuk: 1 });
    const r = ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN);
    expect(r.indeks.nilai).toBeNull();
    expect(r.indeks.alasan).toContain('zona antrean');
    expect(r.arus.kendaraanPerJam).toBeGreaterThan(0);
  });
  test('cadangan antrean dari latar bila kotak null', () => {
    const r = ringkasKaki(
      kaki({ detik: detik(60, T, { antreanKotak: null, antreanPersen: 42 }) }),
      T,
      AMBANG_BAWAAN,
    );
    expect(r.antrean.sumber).toBe('latar');
    expect(r.indeks.nilai).toBe(42);
  });
  test('macet berjalan: indeks tinggi + 12 menit data menit = macet-parah, lama 12', () => {
    const r = ringkasKaki(
      kaki({ detik: detik(120, T, { antreanKotak: 60 }), menit: menit(12, T, 60) }),
      T,
      AMBANG_BAWAAN,
    );
    expect(r.indeks.lamaMacetMenit).toBe(12);
    expect(r.indeks.tingkat).toBe('macet-parah');
  });
  test('macet baru 1 menit = padat; total jam ini dan cakupan', () => {
    const r = ringkasKaki(
      kaki({
        detik: detik(120, T, { antreanKotak: 60 }),
        menit: menit(1, T, 60),
        jamIni: { masuk: 77, keluar: 70, pertama: T - 600_000, terakhir: T },
      }),
      T,
      AMBANG_BAWAAN,
    );
    expect(r.indeks.tingkatSesaat).toBe('macet');
    expect(r.indeks.tingkat).toBe('padat');
    expect(r.arus.totalJamIni).toBe(77);
    expect(r.arus.cakupanJamIniMenit).toBe(10);
  });
});

describe('perbaikan review S5', () => {
  test('lama macet: baris menit terakhir sudah tua = 0 (episode lama tidak ikut)', () => {
    expect(lamaMacetMenit(menit(5, T - 10 * 60_000, 70), 50, T)).toBe(0);
    expect(lamaMacetMenit(menit(5, T - 60_000, 70), 50, T)).toBe(5);
    // di ringkasKaki: live menyala lagi, detik macet, menit lama -> hanya menit berjalan (1), tingkat padat
    const r = ringkasKaki(
      kaki({ detik: detik(120, T, { antreanKotak: 70 }), menit: menit(8, T - 20 * 60_000, 70) }),
      T,
      AMBANG_BAWAAN,
    );
    expect(r.indeks.lamaMacetMenit).toBe(1);
    expect(r.indeks.tingkat).toBe('padat');
  });
  test('fence-post: 61 sampel per detik = 61 detik; 60 sampel = 60 detik, laju eksak', () => {
    const d = detik(60, T, { masuk: 1 }); // 60 masuk dalam 60 dtk = 3600/jam
    const r = ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN);
    expect(r.arus.jendelaDetik).toBe(60);
    expect(r.arus.kendaraanPerJam).toBe(3600);
  });
  test('celah rekaman: durasi hanya dari bagian berdata + penanda adaCelah', () => {
    const a = detik(60, T - 120_000, { masuk: 1 });
    const b = detik(60, T, { masuk: 1 }); // celah ~60 detik di tengah
    const r = ringkasKaki(kaki({ detik: [...a, ...b] }), T, AMBANG_BAWAAN);
    expect(r.arus.adaCelah).toBe(true);
    expect(r.arus.celahDetik).toBeGreaterThan(55);
    expect(r.arus.jendelaDetik).toBe(120);
    expect(r.arus.kendaraanPerJam).toBe(3600); // 120 masuk / 120 dtk berdata
    expect(r.arus.alasan).toContain('putus');
  });
  test('indeks simpang hanya dari kaki segar; semua basi = pakai nilai basi, basi true', () => {
    const live = {
      aktif: true,
      simpangLainAktif: false,
      sewaSampai: null,
      fpsPerKamera: 4,
      peringatanAnggaran: false,
    };
    const segar = kaki({ kameraId: 'a', detik: detik(120, T, { antreanKotak: 20 }) });
    const basi = kaki({
      kameraId: 'b',
      live: mati,
      detik: detik(120, T - 5000, { antreanKotak: 95 }),
      menit: menit(9, T, 95),
    });
    const r = susunRingkasanSimpang({ id: 's', nama: 'S' }, [segar, basi], live, { sekarang: T });
    expect(r.indeks.nilai).toBe(20);
    expect(r.indeks.kakiMacetParah).toBe(0);
    expect(r.basi).toBe(false);
    const r2 = susunRingkasanSimpang({ id: 's', nama: 'S' }, [basi], live, { sekarang: T });
    expect(r2.basi).toBe(true);
    expect(r2.indeks.nilai).toBe(95);
  });
  test('perKelas rusak: string JSON, string rusak, null, array, nilai bukan angka', () => {
    expect(petaKelas('{"mobil":2}')).toEqual({ mobil: 2 });
    expect(petaKelas('{rusak')).toEqual({});
    expect(petaKelas(null)).toEqual({});
    expect(petaKelas([1, 2])).toEqual({});
    expect(petaKelas({ mobil: 'x', motor: 2, bus: -1, truk: Number.NaN })).toEqual({ motor: 2 });
    const d = detik(3, T).map((s, i) => ({
      ...s,
      perKelas: ['{rusak', null, { mobil: 2 }][i] as never,
    }));
    expect(hitungKomposisi(d)?.bagian).toEqual({ mobil: 1 });
    expect(() => ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN)).not.toThrow();
  });
});

describe('susunRingkasanSimpang', () => {
  const live = {
    aktif: true,
    simpangLainAktif: false,
    sewaSampai: null,
    fpsPerKamera: 4,
    peringatanAnggaran: false,
  };
  test('agregasi: jumlah arus, indeks terburuk, kaki macet parah, tanpa mengarang', () => {
    const a = kaki({
      kameraId: 'a',
      detik: detik(120, T, { antreanKotak: 20, masuk: 1 }),
      menit: menit(2, T, 20),
    });
    const b = kaki({
      kameraId: 'b',
      arah: 'S',
      detik: detik(120, T, { antreanKotak: 90, masuk: 2 }),
      menit: menit(5, T, 90),
    });
    const c = kaki({ kameraId: 'c', arah: 'B', live: mati });
    const r = susunRingkasanSimpang({ id: 's', nama: 'S' }, [a, b, c], live, { sekarang: T });
    expect(r.jumlahKaki).toBe(3);
    expect(r.kakiBerdata).toBe(2);
    expect(r.indeks.nilai).toBe(90);
    expect(r.indeks.tingkat).toBe('macet-parah');
    expect(r.indeks.kakiMacetParah).toBe(1);
    expect(r.indeks.lamaMacetMenit).toBe(5);
    expect(r.arus.kendaraanPerJam).toBe(
      (r.kaki[0]?.arus.kendaraanPerJam as number) + (r.kaki[1]?.arus.kendaraanPerJam as number),
    );
    expect(r.ambang.eksperimental).toBe(true);
    expect(r.catatan.join(' ')).toContain('placeholder');
    expect(r.basi).toBe(false);
  });
  test('simpang tanpa kaki / semua mati = basi, indeks null', () => {
    expect(susunRingkasanSimpang({ id: 's', nama: 'S' }, [], live, { sekarang: T }).basi).toBe(
      true,
    );
    const r = susunRingkasanSimpang({ id: 's', nama: 'S' }, [kaki({ live: mati })], live, {
      sekarang: T,
    });
    expect(r.indeks.nilai).toBeNull();
    expect(r.arus.kendaraanPerJam).toBeNull();
  });
});

describe('arus masuk per jenis (A1)', () => {
  const d120 = (o: Partial<SampelDetikMin> = {}) =>
    detik(120, T, { perKelas: { motor: 3, mobil: 1 }, ...o });

  test('dengan data per jenis: komposisi arus nyata, PCU dari bobot per jenis, alasan null', () => {
    const d = d120().map((x, i) => ({
      ...x,
      masuk: i % 4 === 0 ? 1 : 0,
      masukJenis: (i % 4 === 0 ? (i % 8 === 0 ? { bus: 1 } : { motor: 1 }) : {}) as Record<
        string,
        number
      >,
      keluarJenis: {},
      masukSisi: i === 0 ? 2 : 0,
    }));
    const r = ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN);
    const pj = r.komposisi.masukPerJenis;
    expect(pj).not.toBeNull();
    expect(pj?.jumlah).toEqual({ bus: 15, motor: 15 });
    expect(pj?.bagian).toEqual({ bus: 0.5, motor: 0.5 });
    expect(pj?.masukSisi).toBe(2);
    expect(pj?.cakupan).toBe('penuh');
    expect(pj?.perJam.motor).toBe(Math.round((15 * 3_600_000) / 120_000));
    expect(r.komposisi.alasanMasukPerJenis).toBeNull();
    expect(r.arus.sumberPcu).toBe('per-jenis');
    // 30 masuk / 120 dtk = 900/jam; bobot rata = .5*1.2 + .5*.25 = .725 (bukan komposisi zona .4375)
    expect(r.arus.kendaraanPerJam).toBe(900);
    expect(r.arus.pcuPerJam).toBe(Math.round(900 * 0.725));
  });

  test('data lama (kolom null): masukPerJenis null + alasan, PCU tetap perkiraan komposisi zona', () => {
    const d = d120().map((x, i) => ({
      ...x,
      masuk: i % 4 === 0 ? 1 : 0,
      masukJenis: null,
      keluarJenis: null,
      masukSisi: null,
    }));
    const r = ringkasKaki(kaki({ detik: d }), T, AMBANG_BAWAAN);
    expect(r.komposisi.masukPerJenis).toBeNull();
    expect((r.komposisi.alasanMasukPerJenis ?? '').length).toBeGreaterThan(10);
    expect(r.arus.sumberPcu).toBe('perkiraan-zona');
    expect(r.arus.pcuPerJam).toBe(Math.round(900 * 0.4375));
  });

  test('sebagian baris berdata: cakupan sebagian; direkam tanpa kendaraan: PCU 0', () => {
    const sebagian = d120().map((x, i) =>
      i >= 60 ? { ...x, masuk: 1, masukJenis: { mobil: 1 }, keluarJenis: {} } : { ...x, masuk: 1 },
    );
    const a = hitungArusPerJenis(sebagian, 120_000);
    expect(a?.cakupan).toBe('sebagian');
    expect(a?.jumlah).toEqual({ mobil: 60 });
    // Jendela sebagian berdata: PCU memakai perkiraan zona, perJam = bagian x kend/jam, cakupan sebagian.
    const rs = ringkasKaki(kaki({ detik: sebagian }), T, AMBANG_BAWAAN);
    expect(rs.komposisi.masukPerJenis?.cakupan).toBe('sebagian');
    expect(rs.arus.sumberPcu).toBe('perkiraan-zona');
    expect(rs.komposisi.masukPerJenis?.perJam.mobil).toBe(rs.arus.kendaraanPerJam as number);
    const kosong = d120().map((x) => ({ ...x, masukJenis: {}, keluarJenis: {} }));
    const r = ringkasKaki(kaki({ detik: kosong }), T, AMBANG_BAWAAN);
    expect(r.komposisi.masukPerJenis?.jumlah).toEqual({});
    expect(r.arus.kendaraanPerJam).toBe(0);
    expect(r.arus.pcuPerJam).toBe(0);
    expect(hitungArusPerJenis(d120(), 120_000)).toBeNull();
  });
});
