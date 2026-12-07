import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  dariKonfigPython,
  galatKonfigKamera,
  type KonfigPython,
  keKonfigPython,
  periksaKonfigPython,
  validKonfigKamera,
} from '../../server/lalin/konfig';

const config = JSON.parse(
  readFileSync(path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'), 'utf-8'),
) as unknown;

const UKURAN = { lebar: 1280, tinggi: 574 };

describe('konfigurasi: config.json <-> normalisasi', () => {
  test('config.json lolos skema Python', () => {
    expect(() => periksaKonfigPython(config)).not.toThrow();
  });

  test('round-trip piksel sama persis (Tingkat 3) dan hasil normalisasi sah', () => {
    const asal = periksaKonfigPython(config);
    const norm = dariKonfigPython(asal, { kameraId: 'cam-uji', ukuran: UKURAN });
    expect(galatKonfigKamera(norm)).toBeNull();
    expect(validKonfigKamera(norm)).toBe(true);
    const balik = keKonfigPython(norm);
    expect(balik).toEqual(asal);
    // JSON serialisasi (disimpan ke DB) tidak mengubah hasil
    const lewatJson = JSON.parse(JSON.stringify(norm));
    expect(keKonfigPython(lewatJson)).toEqual(asal);
  });

  test('koordinat dinormalisasi ke 0..1 dan struktur kaki sesuai', () => {
    const norm = dariKonfigPython(periksaKonfigPython(config), {
      kameraId: 'cam-uji',
      ukuran: UKURAN,
    });
    expect(norm.kaki).toHaveLength(1);
    expect(norm.kaki[0]?.garisBerhenti.nama).toBe('timur');
    expect(norm.kaki[0]?.zonaAntrean.nama).toBe('antrean timur');
    expect(norm.zonaLain.map((z) => z.nama)).toEqual(['area lain']);
    expect(norm.garisLain).toEqual([]);
    expect(norm.kaki[0]?.garisBerhenti.a).toEqual([715 / 1280, 323 / 574]);
    for (const z of [norm.kaki[0]?.zonaAntrean, ...norm.zonaLain]) {
      for (const [x, y] of z?.titik ?? []) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(1);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(1);
      }
    }
    expect(norm.parameter.marginAbuPx).toBe(40);
    expect(norm.privasi.lingkaranWajah[0]?.jari2).toBe(80 / 1280);
  });

  test('pada ukuran lain titik diskalakan dan dibulatkan setengah ke genap', () => {
    const asal: KonfigPython = {
      lines: [{ name: 'g', a: [1, 1], b: [3, 3], from: [1, 3] }],
      zones: [
        {
          name: 'z',
          points: [
            [1, 1],
            [3, 1],
            [3, 3],
          ],
        },
      ],
    };
    const norm = dariKonfigPython(asal, { kameraId: 'k', ukuran: { lebar: 4, tinggi: 4 } });
    // Skala 0,5: 0,5 -> 0 ; 1,5 -> 2 ; (genap)
    const kecil = keKonfigPython(norm, { lebar: 2, tinggi: 2 });
    expect(kecil.lines[0]?.a).toEqual([0, 0]); // 1/4*2 = 0,5 -> 0
    expect(kecil.lines[0]?.b).toEqual([2, 2]); // 3/4*2 = 1,5 -> 2
    expect(kecil.zones[0]?.points[0]).toEqual([0, 0]);
  });

  test('kesalahan konfigurasi dilaporkan', () => {
    expect(() => periksaKonfigPython({ lines: 'x', zones: [] })).toThrow('config.json tidak sah');
    expect(() =>
      dariKonfigPython(
        {
          lines: [],
          zones: [
            {
              name: 'z',
              garis_henti: 'hilang',
              points: [
                [0, 0],
                [1, 0],
                [1, 1],
              ],
            },
          ],
        },
        { kameraId: 'k', ukuran: UKURAN },
      ),
    ).toThrow("garis_henti 'hilang' tidak ada");
    expect(() =>
      dariKonfigPython(
        {
          lines: [
            { name: 'a', a: [0, 0], b: [1, 1], from: [0, 1] },
            { name: 'a', a: [0, 0], b: [1, 1], from: [0, 1] },
          ],
          zones: [],
        },
        { kameraId: 'k', ukuran: UKURAN },
      ),
    ).toThrow('Nama garis ganda');
    expect(validKonfigKamera({ versi: 1 })).toBe(false);
    expect(galatKonfigKamera({ versi: 1 })).toContain('Konfigurasi kamera tidak sah');
  });
});
