/** Koordinator lampu bayangan dengan dep palsu (tanpa DB, tanpa CCTV, tanpa timer nyata). */
import { describe, expect, test } from 'bun:test';
import { PARAM_BAYANGAN_BAWAAN } from '../../server/bayangan/konfig';
import { LABEL_SIMULASI, teksKeputusan } from '../../server/bayangan/kontrak';
import {
  type DepKoordinator,
  type KakiSimpangBayangan,
  KoordinatorBayangan,
  kakiFase,
  teeSampel,
} from '../../server/bayangan/koordinator';
import type { KaitSampel, MasukanSampel } from '../../server/sampel/penulis';

const KAKI_UJI: KakiSimpangBayangan[] = [
  { arah: 'T', kameraId: 'cacaban-timur' },
  { arah: 'U', kameraId: 'gempol' },
  { arah: 'S', kameraId: 'kenyeri' },
  { arah: 'B', kameraId: 'puputan' },
  { arah: null, kameraId: 'ptz' },
];

function buat(kaki: KakiSimpangBayangan[] = KAKI_UJI) {
  const keadaan = {
    aktif: 'simpang-uji' as string | null,
    mulai: 'm1',
    dilewati: [] as Array<{ kameraId: string; alasan: string }>,
    kaki,
    t: 1_000_000,
    jadwal: 0,
    henti: 0,
  };
  const dep: DepKoordinator = {
    aktif: () =>
      keadaan.aktif
        ? {
            simpangId: keadaan.aktif,
            mulai: keadaan.mulai,
            kameraMaks: 1,
            dilewati: keadaan.dilewati,
          }
        : null,
    ambilKaki: (id) => (id === keadaan.aktif ? keadaan.kaki : null),
    namaKamera: (id) => `Kamera ${id}`,
    param: () => PARAM_BAYANGAN_BAWAAN,
    sekarang: () => keadaan.t,
    jadwal: () => {
      keadaan.jadwal++;
      return () => {
        keadaan.henti++;
      };
    },
  };
  return { k: new KoordinatorBayangan(dep), keadaan };
}

/** Semua kamera mengirim frame; `masuk` kumulatif per kamera bertambah sesuai `tambah`. */
function frameSemua(
  k: KoordinatorBayangan,
  t: number,
  kumulatif: Record<string, number>,
  tambah: Record<string, number>,
  kecuali: string[] = [],
) {
  for (const id of Object.keys(kumulatif)) {
    if (kecuali.includes(id)) continue;
    kumulatif[id] += tambah[id] ?? 0;
    k.catat(id, t, { masuk: kumulatif[id], adaPenanda: id !== 'kenyeri' });
  }
}

describe('kakiFase', () => {
  test('hanya kaki berarah, urut U, T, S, B (fase = jumlah kaki); arah ganda = yang pertama', () => {
    expect(kakiFase(KAKI_UJI).map((x) => x.arah)).toEqual(['U', 'T', 'S', 'B']);
    expect(
      kakiFase([
        { arah: 'S', kameraId: 'a' },
        { arah: 'T', kameraId: 'b' },
        { arah: 'S', kameraId: 'c' },
      ]),
    ).toEqual([
      { arah: 'T', kameraId: 'b' },
      { arah: 'S', kameraId: 'a' },
    ]);
  });
});

describe('KoordinatorBayangan', () => {
  test('mati bila live simpang tidak berjalan atau simpang lain; tick tidak dijadwalkan', () => {
    const { k, keadaan } = buat();
    keadaan.aktif = null;
    k.catat('gempol', keadaan.t, { masuk: 1, adaPenanda: true });
    expect(k.berjalan).toBe(false);
    const p = k.potret('simpang-uji');
    expect(p).toMatchObject({ aktif: false, label: LABEL_SIMULASI, kaki: [] });
    expect(p.alasan).toContain('tidak berjalan');
    keadaan.aktif = 'lain';
    expect(k.potret('simpang-uji').alasan).toContain('Simpang lain');
  });

  test('menyala otomatis bersama live (catat/potret), satu instans; mati bersama live', () => {
    const { k, keadaan } = buat();
    k.catat('gempol', keadaan.t, { masuk: 0, adaPenanda: true });
    expect(k.berjalan).toBe(true);
    expect(keadaan.jadwal).toBe(1);
    k.potret('simpang-uji');
    expect(keadaan.jadwal).toBe(1);
    k.tick();
    expect(k.instans?.kaki.length).toBe(4);
    const inst = k.instans;
    k.tick();
    expect(k.instans).toBe(inst);
    keadaan.aktif = null;
    k.tick();
    expect(k.instans).toBeNull();
    expect(k.berjalan).toBe(false);
    expect(keadaan.henti).toBe(1);
  });

  test('3 kaki: 3 fase dan 3 kaki di potret', () => {
    const { k, keadaan } = buat(KAKI_UJI.filter((x) => x.arah !== 'U'));
    k.tick();
    const p = k.potret('simpang-uji');
    expect(p.aktif).toBe(true);
    expect(p.kaki.map((x) => x.arah)).toEqual(['T', 'S', 'B']);
    expect(keadaan.jadwal).toBe(1);
  });

  test('simpang tanpa kaki berarah: mati dengan alasan; tick tidak dijadwalkan ulang terus-menerus', () => {
    const { k, keadaan } = buat([{ arah: null, kameraId: 'ptz' }]);
    expect(k.potret('simpang-uji')).toMatchObject({ aktif: false });
    expect(k.potret('simpang-uji').alasan).toContain('kaki berarah');
    expect(keadaan.jadwal).toBe(0);
    for (let i = 0; i < 20; i++) k.catat('ptz', keadaan.t + i, { masuk: i, adaPenanda: true });
    expect(keadaan.jadwal).toBe(0);
    // kaki baru diatur saat live: potret memeriksa ulang dan menyalakan tick
    keadaan.kaki = [{ arah: 'T', kameraId: 'ptz' }];
    expect(k.potret('simpang-uji').aktif).toBe(true);
    expect(keadaan.jadwal).toBe(1);
  });

  test('kaki tidak dijalankan (batas kamera): alasan per kaki + spanduk, tetap mode timer', () => {
    const { k, keadaan } = buat();
    keadaan.dilewati = [
      { kameraId: 'kenyeri', alasan: 'BATAS_KAMERA' },
      { kameraId: 'puputan', alasan: 'BATAS_KAMERA' },
    ];
    const kum: Record<string, number> = { gempol: 0, 'cacaban-timur': 0 };
    k.potret('simpang-uji');
    for (let s = 0; s < 200; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { gempol: 1, 'cacaban-timur': 1 });
      k.tick();
    }
    const p = k.potret('simpang-uji');
    expect(p.mode).toBe('timer');
    expect(p.spanduk).toBe(
      'Mode timer: kamera Selatan, Barat tidak dijalankan: batas kamera server 1; Max Pressure butuh semua kaki',
    );
    const s = p.kaki.find((x) => x.arah === 'S');
    expect(s).toMatchObject({ kamera: 'dilewati', sumber: 'tanpa-data' });
    expect(s?.alasan).toContain('batas kamera server 1');
    expect(p.kaki.find((x) => x.arah === 'U')).toMatchObject({ kamera: 'sehat', sumber: 'kamera' });
  });

  test('live berhenti lalu mulai lagi: kamera "belum" (bukan sisa sehat); map kamera dipangkas', () => {
    const { k, keadaan } = buat();
    const kum: Record<string, number> = { gempol: 0, 'cacaban-timur': 0, kenyeri: 0, puputan: 0 };
    k.potret('simpang-uji');
    keadaan.t += 1000;
    frameSemua(k, keadaan.t, kum, {});
    k.tick();
    expect(k.potret('simpang-uji').kaki.every((x) => x.kamera === 'sehat')).toBe(true);
    // kamera di luar simpang tidak diingat
    k.catat('kamera-lain', keadaan.t, { masuk: 1, adaPenanda: true });
    expect(k.jumlahKamera).toBe(4);
    // live berhenti
    keadaan.aktif = null;
    k.tick();
    expect(k.jumlahKamera).toBe(0);
    // mulai lagi (sesi baru) dalam < 5 dtk
    keadaan.aktif = 'simpang-uji';
    keadaan.mulai = 'm2';
    keadaan.t += 1000;
    const p = k.potret('simpang-uji');
    expect(p.kaki.every((x) => x.kamera === 'belum')).toBe(true);
    // sesi baru tanpa jeda tick (cap mulai berbeda) juga instans baru
    const inst = k.instans;
    keadaan.mulai = 'm3';
    k.tick();
    expect(k.instans).not.toBe(inst);
  });

  test('kedatangan = selisih masuk kumulatif (reset sesi = nilai baru), hanya kamera berpenanda', () => {
    const { k, keadaan } = buat();
    const kum: Record<string, number> = { gempol: 0, 'cacaban-timur': 0, kenyeri: 0, puputan: 0 };
    k.potret('simpang-uji'); // instans dibuat tanpa tick
    for (let s = 0; s < 40; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { gempol: 1, 'cacaban-timur': 0, kenyeri: 5, puputan: s % 2 });
      k.tick();
    }
    let p = k.potret('simpang-uji');
    const per = Object.fromEntries(p.kaki.map((x) => [x.arah, x]));
    expect(per.U.datangTotal).toBe(40);
    expect(per.T.datangTotal).toBe(0);
    expect(per.B.datangTotal).toBe(20);
    expect(per.U.datangPerMenit).toBe(60);
    // kenyeri tanpa penanda: tanpa data, kedatangan tidak dihitung
    expect(per.S).toMatchObject({ sumber: 'tanpa-data', datangTotal: 0, datangPerMenit: null });
    expect(per.S.alasan).toContain('penanda');
    expect(per.U).toMatchObject({
      sumber: 'kamera',
      kamera: 'sehat',
      alasan: null,
      nama: 'Kamera gempol',
    });
    // sesi gempol berhenti lalu mulai lagi dari 0: selisih = nilai baru (3), bukan negatif
    k.selesai('gempol');
    keadaan.t += 1000;
    k.catat('gempol', keadaan.t, { masuk: 3, adaPenanda: true });
    k.tick();
    p = k.potret('simpang-uji');
    expect(p.kaki.find((x) => x.arah === 'U')?.datangTotal).toBe(43);
  });

  test('kamera putus > 5 dtk -> spanduk timer berarah; pulih 30 dtk -> kembali Max Pressure', () => {
    const { k, keadaan } = buat();
    const kum: Record<string, number> = { gempol: 0, 'cacaban-timur': 0, kenyeri: 0, puputan: 0 };
    // awal: kamera belum mengirim frame
    k.tick();
    let p = k.potret('simpang-uji');
    expect(p.mode).toBe('timer');
    expect(p.spanduk).toContain('menunggu kamera');
    // semua sehat sampai Max Pressure aktif
    for (let s = 0; s < 120; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { gempol: 1, 'cacaban-timur': 1, puputan: 1 });
      k.tick();
    }
    p = k.potret('simpang-uji');
    expect(p.mode).toBe('max-pressure');
    expect(p.spanduk).toBeNull();
    // Gempol (Utara) berhenti mengirim frame
    for (let s = 0; s < 5; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { 'cacaban-timur': 1, puputan: 1 }, ['gempol']);
      k.tick();
    }
    expect(k.potret('simpang-uji').modeBerikut).toBeNull(); // tepat 5 dtk: belum putus
    for (let s = 0; s < 70; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { 'cacaban-timur': 1, puputan: 1 }, ['gempol']);
      k.tick();
    }
    p = k.potret('simpang-uji');
    expect(p.mode).toBe('timer');
    expect(p.spanduk).toBe('Mode timer: kamera Utara putus');
    expect(p.kaki.find((x) => x.arah === 'U')).toMatchObject({
      kamera: 'putus',
      sumber: 'tanpa-data',
    });
    // pulih
    for (let s = 0; s < 31; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { gempol: 1, 'cacaban-timur': 1, puputan: 1 });
      k.tick();
    }
    p = k.potret('simpang-uji');
    expect(p.mode === 'max-pressure' || p.modeBerikut === 'max-pressure').toBe(true);
    for (let s = 0; s < 80; s++) {
      keadaan.t += 1000;
      frameSemua(k, keadaan.t, kum, { gempol: 1, 'cacaban-timur': 1, puputan: 1 });
      k.tick();
    }
    p = k.potret('simpang-uji');
    expect(p.mode).toBe('max-pressure');
    expect(p.riwayat.length).toBeGreaterThan(0);
    expect(p.keputusan?.teks).toContain('dipilih: tekanan');
  });

  test('kaki simpang berubah saat live -> instans baru', () => {
    const { k, keadaan } = buat();
    k.tick();
    const lama = k.instans;
    keadaan.kaki = KAKI_UJI.filter((x) => x.arah !== 'B');
    k.tick();
    expect(k.instans).not.toBe(lama);
    expect(k.instans?.kaki.length).toBe(3);
  });

  test('galat dep saat tick ditelan dan dicatat', () => {
    const log: string[] = [];
    const k = new KoordinatorBayangan({
      aktif: () => ({ simpangId: 'x' }),
      ambilKaki: () => {
        throw new Error('db');
      },
      param: () => PARAM_BAYANGAN_BAWAAN,
      sekarang: () => 0,
      jadwal: () => () => {},
      log: (p) => log.push(p),
    });
    expect(() => k.tick()).not.toThrow();
    expect(log).toEqual(['bayangan: galat tick']);
  });
});

describe('teeSampel', () => {
  const m = (kameraId: string, masuk: number): MasukanSampel => ({
    kameraId,
    sumber: 'cctv',
    waktuMs: 1,
    fps: 4,
    hitungan: {
      perKelasDiZona: {},
      totalDiZona: 0,
      masuk,
      keluar: 0,
      menunggu: 0,
      antreanPersen: null,
      adaPenanda: true,
    },
  });
  test('meneruskan ke penulis dan bayangan; galat bayangan tidak mengganggu penulis', () => {
    const catatan: string[] = [];
    const asli: KaitSampel = {
      catat: (x) => catatan.push(`asli:${x.kameraId}`),
      selesai: (id) => catatan.push(`asli-selesai:${id}`),
    };
    const tee = teeSampel(asli, () => ({
      catat: (id) => {
        catatan.push(`bayangan:${id}`);
        throw new Error('rusak');
      },
      selesai: (id) => catatan.push(`bayangan-selesai:${id}`),
    }));
    expect(() => tee.catat(m('a', 1))).not.toThrow();
    tee.selesai('a');
    expect(catatan).toEqual(['asli:a', 'bayangan:a', 'asli-selesai:a', 'bayangan-selesai:a']);
  });
  test('tanpa penulis asli tetap meneruskan ke bayangan', () => {
    const ids: string[] = [];
    teeSampel(undefined, () => ({ catat: (id) => ids.push(id), selesai: () => {} })).catat(
      m('b', 2),
    );
    expect(ids).toEqual(['b']);
  });
});

describe('teks keputusan', () => {
  test('Max Pressure dan timer berarah, angka gaya Indonesia', () => {
    const arah = ['U', 'T', 'S'];
    expect(
      teksKeputusan(
        {
          algoritma: 'max-pressure',
          pindah: true,
          fase: 1,
          tekanan: [7.25, 4, 0],
          jMaks: 0,
          selisih: 3.25,
          ambang: 2,
          aturan: 'selisih',
        },
        arah,
      ),
    ).toBe(
      'Max Pressure: Timur 4 vs terbesar lain Utara 7,3 kend, selisih 3,3, ambang 2 -> pindah',
    );
    expect(
      teksKeputusan(
        { algoritma: 'waktu-tetap', pindah: false, fase: 2, lamaHijau: 15, rencana: 20 },
        arah,
      ),
    ).toBe('Timer: hijau Selatan 15 dtk < rencana 20 dtk -> pertahankan');
  });
});
