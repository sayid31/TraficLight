/**
 * Analisis pola (Tahap 5): jam lokal WIB/WITA termasuk tengah malam, menit berdata, sel valid, median, episode macet
 * dan celah, komposisi null/terisi, kalimat tiap keadaan. Data sintetis, tanpa DB.
 */
import { describe, expect, test } from 'bun:test';
import {
  hitungPola,
  jamLokal,
  jendelaPuncak,
  type KakiPola,
  labelZonaWaktu,
  type MenitPola,
  median,
  persentil,
  susunKalimat,
} from '../../server/analisis/pola';
import { AMBANG_BAWAAN, indeksMenit } from '../../server/simpang/ringkasan';

const MENIT = 60_000;
const JAM = 3_600_000;
const HARI = 24 * JAM;
const WIB = 'Asia/Jakarta';
const WITA = 'Asia/Makassar';
/** 2026-12-10 00:00 UTC. */
const T0 = Date.UTC(2026, 11, 10, 0, 0, 0);
const SEKARANG = Date.UTC(2026, 11, 20, 0, 0, 0);

function menit(
  awal: number,
  n: number,
  o: { masuk?: number; idx?: number | null; jenis?: Record<string, number> | null } = {},
): MenitPola[] {
  return Array.from({ length: n }, (_, i) => ({
    waktu: awal + i * MENIT,
    antreanKotakRata: o.idx === undefined ? null : o.idx,
    antreanRata: null,
    masuk: o.masuk ?? 0,
    masukJenis: o.jenis === undefined ? null : o.jenis,
  }));
}
const kaki = (id: string, m: MenitPola[]): KakiPola => ({
  kameraId: id,
  arah: 'T',
  nama: id,
  menit: m,
});
const opsi = (zona = WIB, hari = 14) => ({ zonaWaktu: zona, hari, sekarang: SEKARANG });

describe('jam lokal', () => {
  test('WIB dan WITA di sekitar tengah malam', () => {
    const t = Date.UTC(2026, 11, 10, 16, 30); // 23:30 WIB, 00:30 WITA berikutnya
    expect(jamLokal(t, WIB)).toEqual({ hari: '2026-12-10', jam: 23 });
    expect(jamLokal(t, WITA)).toEqual({ hari: '2026-12-11', jam: 0 });
    const u = Date.UTC(2026, 11, 10, 17, 0);
    expect(jamLokal(u, WIB)).toEqual({ hari: '2026-12-11', jam: 0 });
    expect(jamLokal(u - 1, WIB)).toEqual({ hari: '2026-12-10', jam: 23 });
  });
  test('zona waktu tak sah jatuh ke WIB dengan catatan, tidak melempar', () => {
    const m = [0, 1].flatMap((h) => menit(T0 + h * HARI + JAM, 60, { masuk: 1 }));
    const p = hitungPola([kaki('a', m)], opsi('Bukan/Zona'));
    expect(p.zonaWaktu).toBe('Asia/Jakarta');
    expect(p.labelZona).toBe('WIB');
    expect(p.profil[8]?.arus).toBe(60);
    expect(p.catatan.join(' ')).toContain('Zona waktu simpang tidak dikenal');
    expect(hitungPola([kaki('a', m)], opsi(WIB)).catatan.join(' ')).not.toContain('tidak dikenal');
  });
  test('label zona', () => {
    expect(labelZonaWaktu(WIB)).toBe('WIB');
    expect(labelZonaWaktu(WITA)).toBe('WITA');
    expect(labelZonaWaktu('Asia/Jayapura')).toBe('WIT');
  });
  test('data tengah malam jatuh ke jam berbeda menurut zona', () => {
    // 60 menit mulai 16:30 UTC: WIB 23:30-00:30 (jam 23 dan 0), WITA 00:30-01:30 (jam 0 dan 1).
    const m = menit(Date.UTC(2026, 11, 10, 16, 30), 60, { masuk: 1 });
    const kk = [kaki('a', m)];
    const wib = hitungPola(kk, { ...opsi(WIB), hari: 30 });
    const wita = hitungPola(kk, { ...opsi(WITA), hari: 30 });
    // Satu hari saja: tidak ada jam berprofil (butuh >= 2 hari), tetapi menit berdata tercatat.
    expect(wib.cakupan.menitBerdata).toBe(60);
    expect(wib.cakupan.jamBerdata).toBe(0);
    expect(wita.cakupan.jamBerdata).toBe(0);
  });
});

describe('statistik', () => {
  test('median dan persentil', () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(persentil([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(persentil([1, 2, 3, 4, 5], 0.75)).toBe(4);
  });
  test('indeksMenit: kotak, cadangan latar, tak sah null', () => {
    expect(indeksMenit({ antreanKotakRata: 40, antreanRata: 10 })).toBe(40);
    expect(indeksMenit({ antreanKotakRata: null, antreanRata: 10 })).toBe(10);
    expect(indeksMenit({ antreanKotakRata: null, antreanRata: null })).toBeNull();
    expect(indeksMenit({ antreanKotakRata: Number.NaN, antreanRata: null })).toBeNull();
  });
});

describe('profil arus per jam', () => {
  /** Jam 08 lokal (WIB) selama `hari` hari: masuk per menit tertentu. */
  function jam08(hariKe: number, n: number, masuk: number): MenitPola[] {
    // 08:00 WIB = 01:00 UTC.
    return menit(T0 + hariKe * HARI + JAM, n, { masuk });
  }

  test('menit berdata menormalkan: 45 menit x 2 = 120 kend/jam; sel < 30 menit tidak valid', () => {
    const m = [...jam08(0, 45, 2), ...jam08(1, 45, 2), ...jam08(2, 10, 50)];
    const p = hitungPola([kaki('a', m)], opsi());
    const j = p.profil[8] as (typeof p.profil)[number];
    expect(j.arus).toBe(120);
    expect(j.jumlahHari).toBe(2); // hari ke-2 hanya 10 menit
    expect(j.p25).toBeNull(); // < 5 hari
    expect(p.profil[9]?.arus).toBeNull();
    expect(p.profil[9]?.jumlahHari).toBe(0);
  });

  test('satu hari valid = jam kosong (bukan nol)', () => {
    const p = hitungPola([kaki('a', jam08(0, 60, 1))], opsi());
    expect(p.profil[8]?.arus).toBeNull();
    expect(p.cakupan.status).toBe('kosong');
  });

  test('median antarhari tahan pencilan; rata-rata ikut; P25-P75 pada >= 5 hari', () => {
    const nilai = [1, 1, 1, 1, 10];
    const m = nilai.flatMap((v, i) => jam08(i, 60, v));
    const j = hitungPola([kaki('a', m)], opsi()).profil[8] as ReturnType<
      typeof hitungPola
    >['profil'][number];
    expect(j.arus).toBe(60); // median 1/menit x 60
    expect(j.rata).toBe(168); // (4 x 60 + 600) / 5
    expect(j.p25).toBe(60);
    expect(j.p75).toBe(60);
  });

  test('celah bukan nol: menit tanpa baris tidak menurunkan rata-rata', () => {
    // 40 menit berdata dalam jam yang sama dengan celah di tengah.
    const m = (h: number) => [
      ...menit(T0 + h * HARI + JAM, 20, { masuk: 3 }),
      ...menit(T0 + h * HARI + JAM + 40 * MENIT, 20, { masuk: 3 }),
    ];
    const p = hitungPola([kaki('a', [...m(0), ...m(1)])], opsi());
    expect(p.profil[8]?.arus).toBe(180);
  });

  test('rentang hari: data lebih tua dari jendela diabaikan', () => {
    const tua = menit(SEKARANG - 20 * HARI + JAM, 60, { masuk: 1 });
    const p = hitungPola([kaki('a', tua)], opsi(WIB, 7));
    expect(p.cakupan.menitBerdata).toBe(0);
  });

  test('gabungan = jumlah median kaki; sebagian kaki ditandai tidak penuh', () => {
    const a = [0, 1].flatMap((h) => jam08(h, 60, 1)); // 60/jam
    const b = [0, 1].flatMap((h) => jam08(h, 60, 2)); // 120/jam
    const c = [0, 1].flatMap((h) => menit(T0 + h * HARI + 2 * JAM, 60, { masuk: 5 })); // jam 09 saja
    const p = hitungPola([kaki('a', a), kaki('b', b), kaki('c', c)], opsi());
    expect(p.profil[8]?.arus).toBe(180);
    expect(p.profil[8]?.kakiBerdata).toBe(2);
    expect(p.profil[8]?.penuh).toBe(false);
    expect(p.profil[9]?.arus).toBe(300);
    expect(p.profil[9]?.kakiBerdata).toBe(1);
    const satu = hitungPola([kaki('a', a), kaki('b', b)], { ...opsi(), kameraId: 'b' });
    expect(satu.mode).toBe('kaki');
    expect(satu.profil[8]?.arus).toBe(120);
    expect(satu.profil[8]?.penuh).toBe(true);
  });

  test('PCU opsional dari masuk_jenis (placeholder); null bila data jenis tak ada', () => {
    const tanpa = hitungPola(
      [
        kaki(
          'a',
          [0, 1].flatMap((h) => jam08(h, 60, 1)),
        ),
      ],
      opsi(),
    );
    expect(tanpa.profil[8]?.pcu).toBeNull();
    const m = [0, 1].flatMap((h) =>
      menit(T0 + h * HARI + JAM, 60, { masuk: 4, jenis: { motor: 4 } }),
    );
    const p = hitungPola([kaki('a', m)], opsi());
    expect(p.profil[8]?.arus).toBe(240);
    expect(p.profil[8]?.pcu).toBe(60); // 4 motor x 0,25 x 60
  });

  test('zona waktu menggeser jam: 01:00 UTC = 08 WIB = 09 WITA', () => {
    const m = [0, 1].flatMap((h) => jam08(h, 60, 1));
    expect(hitungPola([kaki('a', m)], opsi(WIB)).profil[8]?.arus).toBe(60);
    const wita = hitungPola([kaki('a', m)], opsi(WITA));
    expect(wita.profil[8]?.arus).toBeNull();
    expect(wita.profil[9]?.arus).toBe(60);
    expect(wita.labelZona).toBe('WITA');
  });
});

describe('jam macet dan episode', () => {
  const ambang = AMBANG_BAWAAN; // macet >= 50, menitMacet 3
  /** Pola harian di jam 16 WIB (09:00 UTC): 60 menit berdata, menit [dari, dari+len) macet. */
  function hariMacet(h: number, dari: number, len: number, jam = 16): MenitPola[] {
    const awal = T0 + h * HARI + (jam - 7) * JAM;
    return Array.from({ length: 60 }, (_, i) => ({
      waktu: awal + i * MENIT,
      antreanKotakRata: i >= dari && i < dari + len ? ambang.macet + 10 : 5,
      antreanRata: null,
      masuk: 1,
      masukJenis: null,
    }));
  }

  test('frekuensi, menit per hari, median dan terpanjang', () => {
    const m = [
      ...hariMacet(0, 10, 10),
      ...hariMacet(1, 20, 30),
      ...hariMacet(2, 0, 0),
      ...hariMacet(3, 5, 4),
    ];
    const j = hitungPola([kaki('a', m)], opsi()).macet[16] as ReturnType<
      typeof hitungPola
    >['macet'][number];
    expect(j.hariValid).toBe(4);
    expect(j.hariMacet).toBe(3);
    expect(j.frekuensi).toBe(0.75);
    expect(j.menitPerHari).toBe(11); // (10+30+0+4)/4
    expect(j.jumlahEpisode).toBe(3);
    expect(j.durasiMedian).toBe(10);
    expect(j.durasiMaks).toBe(30);
  });

  test('episode lebih pendek dari menitMacet tidak dihitung episode', () => {
    const p = hitungPola(
      [
        kaki(
          'a',
          [0, 1, 2].flatMap((h) => hariMacet(h, 10, 2)),
        ),
      ],
      opsi(),
    );
    expect(p.macet[16]?.jumlahEpisode).toBe(0);
  });

  test('celah > 2 menit memutus episode; celah 2 menit tidak', () => {
    const dasar = T0 + 9 * JAM; // 09:00 UTC = 16:00 WIB
    const buat = (h: number, celahMenit: number): MenitPola[] => {
      const baris: MenitPola[] = [];
      // 30 menit awal data, tanpa baris pada celah, lalu 30 menit sisanya; semua macet.
      for (let i = 0; i < 60; i++) {
        if (i >= 10 && i < 10 + celahMenit) continue;
        baris.push({
          waktu: dasar + h * HARI + i * MENIT,
          antreanKotakRata: 80,
          antreanRata: null,
          masuk: 1,
          masukJenis: null,
        });
      }
      return baris;
    };
    const putus = hitungPola([kaki('a', [...buat(0, 5), ...buat(1, 5)])], opsi()).macet[16];
    expect(putus?.jumlahEpisode).toBe(4); // dua episode per hari
    const sambung = hitungPola([kaki('a', [...buat(0, 1), ...buat(1, 1)])], opsi()).macet[16];
    expect(sambung?.jumlahEpisode).toBe(2);
    expect(sambung?.durasiMaks).toBe(59);
  });

  test('waktu tak sah (NaN) dilewati tanpa melempar', () => {
    const m = [{ ...hariMacet(0, 0, 0)[0], waktu: Number.NaN } as MenitPola];
    expect(hitungPola([kaki('a', m)], opsi()).cakupan.menitBerdata).toBe(0);
  });

  test('baris tanpa angka antrean memutus episode dan tidak dianggap macet', () => {
    const m = hariMacet(0, 0, 60).map((x, i) => (i === 30 ? { ...x, antreanKotakRata: null } : x));
    const p = hitungPola([kaki('a', [...m, ...hariMacet(1, 0, 0)])], opsi());
    expect(p.macet[16]?.jumlahEpisode).toBe(2);
  });

  test('sel dengan 1 menit di atas ambang BUKAN hari macet (episode butuh >= menitMacet)', () => {
    const m = [0, 1, 2].flatMap((h) => hariMacet(h, 10, 1));
    const j = hitungPola([kaki('a', m)], opsi()).macet[16];
    expect(j?.hariValid).toBe(3);
    expect(j?.hariMacet).toBe(0);
    expect(j?.frekuensi).toBe(0);
    expect(j?.menitPerHari).toBe(0);
    expect(j?.jumlahEpisode).toBe(0);
    // 2 menit (di bawah menitMacet = 3) juga bukan; 3 menit sudah macet.
    expect(
      hitungPola(
        [
          kaki(
            'a',
            [0, 1, 2].flatMap((h) => hariMacet(h, 10, 2)),
          ),
        ],
        opsi(),
      ).macet[16]?.hariMacet,
    ).toBe(0);
    expect(
      hitungPola(
        [
          kaki(
            'a',
            [0, 1, 2].flatMap((h) => hariMacet(h, 10, 3)),
          ),
        ],
        opsi(),
      ).macet[16]?.hariMacet,
    ).toBe(3);
  });

  test('episode dari sel tidak valid (< 30 menit berdata) tidak dihitung', () => {
    const pendek = (h: number) =>
      Array.from({ length: 10 }, (_, i) => ({
        waktu: T0 + h * HARI + 9 * JAM + i * MENIT,
        antreanKotakRata: 90,
        antreanRata: null,
        masuk: 1,
        masukJenis: null,
      }));
    const p = hitungPola([kaki('a', [0, 1, 2].flatMap(pendek))], opsi());
    expect(p.macet[16]?.hariValid).toBe(0);
    expect(p.macet[16]?.jumlahEpisode).toBe(0);
    expect(p.macet[16]?.frekuensi).toBeNull();
  });

  test('episode melewati batas jam: menit dibagi per jam, durasi utuh di jam mulai', () => {
    // Jam 16 WIB menit 40-59 dan jam 17 menit 0-19 macet (40 menit), masing-masing jam berdata penuh.
    const buat = (h: number): MenitPola[] =>
      Array.from({ length: 120 }, (_, i) => ({
        waktu: T0 + h * HARI + 9 * JAM + i * MENIT,
        antreanKotakRata: i >= 40 && i < 80 ? 80 : 5,
        antreanRata: null,
        masuk: 1,
        masukJenis: null,
      }));
    const p = hitungPola([kaki('a', [0, 1, 2].flatMap(buat))], opsi());
    expect(p.macet[16]?.jumlahEpisode).toBe(3);
    expect(p.macet[16]?.durasiMaks).toBe(40);
    expect(p.macet[17]?.jumlahEpisode).toBe(0);
    expect(p.macet[16]?.menitPerHari).toBe(20);
    expect(p.macet[17]?.menitPerHari).toBe(20);
    expect(p.macet[17]?.hariMacet).toBe(3);
  });

  test('jendela macet mengabaikan jam dengan hari valid < 3', () => {
    const m = [0, 1].flatMap((h) => hariMacet(h, 0, 40)); // hanya 2 hari
    const dua = hitungPola([kaki('a', m)], opsi());
    expect(dua.macet[16]?.frekuensi).toBe(1);
    expect(dua.jendelaMacet).toEqual([]);
    const tiga = hitungPola(
      [
        kaki(
          'a',
          [0, 1, 2].flatMap((h) => hariMacet(h, 0, 40)),
        ),
      ],
      opsi(),
    );
    expect(tiga.jendelaMacet[0]?.dari).toBe(16);
  });

  test('gabungan: hari macet bila salah satu kaki macet; menit per hari = terburuk antar kaki', () => {
    const a = [0, 1].flatMap((h) => hariMacet(h, 0, 20));
    const b = [0, 1].flatMap((h) => hariMacet(h, 0, 0));
    const p = hitungPola([kaki('a', a), kaki('b', b)], opsi());
    expect(p.macet[16]?.hariValid).toBe(2);
    expect(p.macet[16]?.hariMacet).toBe(2);
    expect(p.macet[16]?.menitPerHari).toBe(20);
    const hanyaB = hitungPola([kaki('a', a), kaki('b', b)], { ...opsi(), kameraId: 'b' });
    expect(hanyaB.macet[16]?.frekuensi).toBe(0);
  });
});

describe('komposisi per jam', () => {
  test('null di bawah 200 kendaraan; persen bila cukup; kolom null diabaikan', () => {
    const jam = T0 + JAM; // 08 WIB
    const terisi = menit(jam, 30, { masuk: 10, jenis: { motor: 7, mobil: 2, truk: 1 } }); // 300 kendaraan
    const lama = menit(jam + 30 * MENIT, 30, { masuk: 10, jenis: null });
    const p = hitungPola([kaki('a', [...terisi, ...lama])], opsi());
    const k = p.komposisi[8] as ReturnType<typeof hitungPola>['komposisi'][number];
    expect(k.menitJenis).toBe(30);
    expect(k.total).toBe(300);
    expect(k.persen).toEqual({ motor: 70, mobil: 20, bus: 0, truk: 10, lain: 0 });
    const sedikit = hitungPola(
      [kaki('a', menit(jam, 10, { masuk: 5, jenis: { motor: 5 } }))],
      opsi(),
    );
    expect(sedikit.komposisi[8]?.total).toBe(50);
    expect(sedikit.komposisi[8]?.persen).toBeNull();
  });
  test('jenis di luar daftar masuk ke lain; semua null = menitJenis 0', () => {
    const m = menit(T0 + JAM, 40, { masuk: 6, jenis: { sepeda: 3, motor: 3 } });
    const p = hitungPola([kaki('a', m)], opsi());
    expect(p.komposisi[8]?.persen?.lain).toBe(50);
    expect(p.komposisi[9]?.menitJenis).toBe(0);
    const tanpa = hitungPola([kaki('a', menit(T0 + JAM, 40, { masuk: 6 }))], opsi());
    expect(tanpa.komposisi[8]?.menitJenis).toBe(0);
  });
});

describe('jendela dan kalimat', () => {
  test('jendelaPuncak menggabungkan jam berurutan dan mengurutkan nilai', () => {
    const v = Array<number | null>(24).fill(null);
    v[7] = 100;
    v[8] = 110;
    v[16] = 120;
    v[12] = 10;
    const w = jendelaPuncak(v);
    expect(w).toEqual([
      { dari: 16, sampai: 17, nilai: 120 },
      { dari: 7, sampai: 9, nilai: 110 },
    ]);
    expect(jendelaPuncak(Array(24).fill(null))).toEqual([]);
    const akhir = Array<number | null>(24).fill(null);
    akhir[23] = 5;
    expect(jendelaPuncak(akhir)[0]).toEqual({ dari: 23, sampai: 0, nilai: 5 });
  });

  const kosongProfil = Array.from({ length: 24 }, (_, jam) => ({
    jam,
    arus: null,
    rata: null,
    p25: null,
    p75: null,
    jumlahHari: 0,
    kakiBerdata: 0,
    penuh: false,
    pcu: null,
  }));
  const dasar = {
    profil: kosongProfil,
    macet: [],
    puncakArus: [
      { dari: 7, sampai: 8, nilai: 100 },
      { dari: 16, sampai: 17, nilai: 90 },
    ],
    jendelaMacet: [{ dari: 16, sampai: 17, nilai: 0.8 }],
    jenisDominan: 'motor' as const,
    hariBerdata: 5,
    adaEpisode: true,
    jamPenuh: 10,
  };
  test('semua syarat terpenuhi: tiga klausa', () => {
    const k = susunKalimat(dasar);
    expect(k.alasan).toBeNull();
    expect(k.kalimat).toBe(
      'Puncak arus 07 sampai 08 dan 16 sampai 17; macet paling sering 16 sampai 17 (eksperimental); motor mendominasi.',
    );
  });
  test('klausa puncak butuh >= 6 jam dan >= 2 hari', () => {
    const k = susunKalimat({ ...dasar, jamPenuh: 5 });
    expect(k.kalimat).not.toContain('Puncak');
    expect(k.kalimat).toContain('acet paling sering');
  });
  test('klausa macet butuh >= 3 hari dan >= 1 episode', () => {
    expect(susunKalimat({ ...dasar, hariBerdata: 2 }).kalimat).not.toContain('macet');
    expect(susunKalimat({ ...dasar, adaEpisode: false }).kalimat).not.toContain('macet');
  });
  test('tanpa klausa: kalimat null dengan alasan', () => {
    const k = susunKalimat({
      ...dasar,
      jamPenuh: 0,
      hariBerdata: 1,
      jenisDominan: null,
      puncakArus: [],
      jendelaMacet: [],
    });
    expect(k.kalimat).toBeNull();
    expect(k.alasan).toContain('Belum ada kesimpulan');
  });
});

describe('hitungPola menyeluruh', () => {
  test('tanpa data: status kosong, pesan jujur, tanpa kalimat', () => {
    const p = hitungPola([kaki('a', [])], opsi());
    expect(p.cakupan.status).toBe('kosong');
    expect(p.cakupan.pesan).toContain('Data hanya terkumpul saat live menyala');
    expect(p.kalimat).toBeNull();
    expect(p.profil).toHaveLength(24);
    expect(p.profil.every((j) => j.arus === null)).toBe(true);
    expect(p.ambang.eksperimental).toBe(true);
  });
  test('tanpa kaki sama sekali tidak melempar', () => {
    const p = hitungPola([], opsi());
    expect(p.cakupan.kakiDiminta).toBe(0);
    expect(p.cakupan.status).toBe('kosong');
  });
  test('data cukup: "Baru N dari 24 jam" dan kalimat berisi puncak', () => {
    // jam 07..12 (6 jam) di 3 hari, puncak di jam 09.
    const baris: MenitPola[] = [];
    for (let h = 0; h < 3; h++)
      for (let j = 7; j <= 12; j++)
        baris.push(...menit(T0 + h * HARI + (j - 7) * JAM, 60, { masuk: j === 9 ? 5 : 1 }));
    const p = hitungPola([kaki('a', baris)], opsi());
    expect(p.cakupan.jamBerdata).toBe(6);
    expect(p.cakupan.status).toBe('cukup');
    expect(p.cakupan.pesan).toContain('Baru 6 dari 24 jam');
    expect(p.cakupan.hariBerdata).toBe(3);
    expect(p.kalimat).toBe('Puncak arus 09 sampai 10.');
  });
  test('hari dibatasi 1..90', () => {
    expect(hitungPola([], { ...opsi(), hari: 500 }).hari).toBe(90);
  });
});
