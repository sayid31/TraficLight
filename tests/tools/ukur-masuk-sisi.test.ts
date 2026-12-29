import { describe, expect, test } from 'bun:test';
import { AntreanIo, type PeristiwaIo } from '../../server/lalin/antrean-io';
import {
  bandingkan,
  csvKejadian,
  csvUkur,
  jenisGt,
  type Kejadian,
  parseGt,
  ringkasMenit,
  uraiCsv,
} from '../../tools/ukur-masuk-sisi-logika';

const GT_BARU = `klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan
k1,0,motor,10,2,8,5,"ragu, hujan"
k1,0,mobil,3,0,2,1,
k1,1,motor,4,1,3,
k2,0,motor,1,1,1,1,
`;
const GT_LAMA = `klip,menit,jenis,masuk,keluar,antre,catatan
k1,0,pikap,2,1,1,
`;

const kej = (p: Partial<Kejadian>): Kejadian => ({
  detik: 5,
  menit: 0,
  arah: 'masuk',
  via: 'garis',
  jenis: 'motor',
  id: 1,
  zona: 'z',
  ...p,
});

describe('parser GT', () => {
  test('format baru dengan kutip dan nilai kosong', () => {
    const g = parseGt(GT_BARU);
    expect(g.adaMasukSisi).toBe(true);
    expect(g.baris).toHaveLength(4);
    expect(g.baris[0]).toMatchObject({ masuk: 10, masukSisi: 2, antre: 5, catatan: 'ragu, hujan' });
    expect(g.baris[2]?.antre).toBeNull();
  });
  test('format lama tanpa masuk_sisi; pikap = mobil; BOM dan CRLF', () => {
    const g = parseGt(`﻿${GT_LAMA.replace(/\n/g, '\r\n')}`);
    expect(g.adaMasukSisi).toBe(false);
    expect(g.baris[0]).toMatchObject({ jenis: 'mobil', masukSisi: null, masuk: 2 });
  });
  test('galat: kolom hilang, jenis tak dikenal, bukan angka, ganda', () => {
    expect(() => parseGt('klip,menit,jenis\nk,0,motor')).toThrow('kolom wajib');
    expect(() => parseGt('klip,menit,jenis,masuk,keluar,antre\nk,0,kereta,1,1,1')).toThrow(
      'jenis tidak dikenal',
    );
    expect(() => parseGt('klip,menit,jenis,masuk,keluar,antre\nk,0,motor,x,1,1')).toThrow(
      'baris 2',
    );
    expect(() =>
      parseGt('klip,menit,jenis,masuk,keluar,antre\nk,0,motor,1,1,1\nk,0,motor,1,1,1'),
    ).toThrow('ganda');
  });
  test('uraiCsv: kutip ganda di dalam sel', () => {
    expect(uraiCsv('a,"b ""c"" d",e\n')).toEqual([['a', 'b "c" d', 'e']]);
  });
  test('jenisGt', () => {
    expect(jenisGt('Pikap')).toBe('mobil');
    expect(jenisGt('lainnya')).toBeNull();
  });
});

describe('ringkas dan banding', () => {
  const kejadian: Kejadian[] = [
    kej({}),
    kej({ id: 2, via: 'sisi' }),
    kej({ id: 3, via: 'tepi', jenis: 'mobil' }),
    kej({ id: 4, arah: 'keluar', detik: 20 }),
    kej({ id: 5, menit: 1, detik: 70, jenis: 'lainnya' }),
  ];
  const sampel = new Map([[0, { motor: 4, mobil: 1 }]]);
  const tabel = ringkasMenit(kejadian, sampel, 90);

  test('per menit per jenis', () => {
    const motor0 = tabel.baris.find((b) => b.menit === 0 && b.jenis === 'motor');
    expect(motor0).toMatchObject({
      masukGaris: 1,
      masukSisi: 1,
      masukTepi: 0,
      keluar: 1,
      antre: 4,
    });
    expect(tabel.baris.find((b) => b.jenis === 'mobil')).toMatchObject({ masukTepi: 1, antre: 1 });
    expect(tabel.menitPenuh).toEqual([0]);
    expect(tabel.menitParsial).toEqual([1]);
  });

  test('selisih dan ringkasan format baru', () => {
    const b = bandingkan(parseGt(GT_BARU), tabel, 'k1');
    expect(b.ringkas.masuk).toMatchObject({ n: 3, totalGt: 17, totalUkur: 1, selisihTotal: -16 });
    // masuk_sisi: motor 2 vs 1, mobil 0 vs 1 (tepi), motor menit 1 1 vs 0
    expect(b.ringkas.masukSisi).toMatchObject({ n: 3, totalGt: 3, totalUkur: 2, galatAbsolut: 3 });
    expect(b.ringkas.masukSisi?.rasioTerdeteksi).toBeCloseTo(0.667, 3);
    expect(b.ringkas.keluar?.totalUkur).toBe(1);
    // antre hanya menit 0 (menit 1 tidak disampel)
    expect(b.ringkas.antre).toMatchObject({ n: 2, totalGt: 6, totalUkur: 5 });
    expect(b.menitParsial).toEqual([1]);
    expect(b.diluarGt).toEqual({ masuk: 1, keluar: 0 });
    expect(b.baris.every((x) => x.klip === 'k1')).toBe(true);
  });

  test('format lama: tanpa metrik masukSisi; GT di luar klip dilewati', () => {
    const b = bandingkan(parseGt(GT_LAMA), tabel, 'k1');
    expect(b.ringkas.masukSisi).toBeUndefined();
    expect(b.ringkas.masukTotal?.totalGt).toBe(2);
    const luar = bandingkan(
      parseGt('klip,menit,jenis,masuk,keluar,antre\nk1,5,motor,1,1,1'),
      tabel,
      'k1',
    );
    expect(luar.barisGtDiluarKlip).toBe(1);
    expect(luar.baris).toHaveLength(0);
  });

  test('csv keluaran', () => {
    const c = csvUkur([{ nama: 'sisi-nyala', tabel }]);
    expect(c.split('\n')[0]).toBe(
      'varian,menit,jenis,masuk_garis,masuk_sisi,masuk_tepi,keluar,antre',
    );
    expect(c).toContain('sisi-nyala,0,motor,1,1,0,1,4');
    expect(csvKejadian([{ nama: 'v', kejadian }])).toContain('v,0:05.0,5,0,masuk,sisi,motor,2,z');
  });
});

describe('AntreanIo.catat hanya baca (kesetaraan)', () => {
  const poligon = [
    [10, 10],
    [60, 10],
    [60, 60],
    [10, 60],
  ] as const;
  const kaki = [{ zona: 'z', poligon, adaGarisMasuk: true }];
  const kotak = (x: number, y: number) => [x, y, x + 8, y + 8] as [number, number, number, number];
  function jalan(catat: boolean) {
    const io = new AntreanIo(kaki, { opsi: { awalDetik: 0.3 } });
    const log: unknown[] = [];
    if (catat) io.catat = (e) => log.push(e);
    const hasil: unknown[] = [];
    // track 1 masuk dari luar (kiri) ke zona; track 2 melintasi garis (peristiwa mesin) lalu keluar
    for (let f = 0; f < 30; f++) {
      const peristiwa: PeristiwaIo[] = [];
      if (f === 15) peristiwa.push({ zona: 'z', arah: 'masuk', id: 2 });
      if (f === 25) peristiwa.push({ zona: 'z', arah: 'keluar', id: 2 });
      hasil.push(
        io.perbarui({
          waktuMs: f * 100,
          deteksi: [
            { id: 1, kelas: 'motor', kotak: kotak(f * 3 - 20, 30) },
            { id: 2, kelas: 'mobil', kotak: kotak(f < 15 ? 200 : 30, 30) },
          ],
          peristiwa,
        }),
      );
    }
    return { hasil, log };
  }
  test('hasil sama dengan dan tanpa pencatat; pencatat menerima kejadian', () => {
    const a = jalan(false);
    const b = jalan(true);
    expect(JSON.stringify(b.hasil)).toBe(JSON.stringify(a.hasil));
    expect(a.log).toHaveLength(0);
    const vias = (b.log as { via: string; arah: string }[]).map((e) => `${e.arah}:${e.via}`);
    expect(vias).toContain('masuk:sisi');
    expect(vias).toContain('masuk:garis');
    expect(vias).toContain('keluar:garis');
  });
});
