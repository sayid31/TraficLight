/**
 * Konfigurasi kamera untuk logika lalu lintas: model ternormalisasi 0..1 (`KonfigKamera`) dan konversi dari/ke
 * format Python `riset/asset/config.json` (`KonfigPython`, koordinat piksel).
 *
 * Aturan:
 *   - Normalisasi: x / lebarAcuan, y / tinggiAcuan (jari-jari lingkaran privasi / lebarAcuan).
 *   - Piksel: `bulatGenap(nilai x ukuran)` (setengah ke genap seperti `round` Python). Pada ukuran acuan, piksel
 *     asal kembali SAMA PERSIS (diuji pada `riset/asset/config.json`).
 *   - Pemetaan: tiap zona ber-`garis_henti` menjadi satu `Kaki` (zona antrean + garis berhenti). Zona tanpa
 *     `garis_henti` (mis. "area lain") masuk `zonaLain`; garis yang tidak menjadi garis henti masuk `garisLain`.
 *     Urutan ekspor: garis = [garis berhenti tiap kaki..., garisLain...], zona = [zona antrean tiap kaki...,
 *     zonaLain...]; urutan asli hanya dijamin sama bila konfigurasi asal sudah berurutan begitu (config.json: ya).
 *   - Kolom `catatan` (teks bebas) dibawa apa adanya.
 * Modul murni (tanpa API Node/Bun); hanya bergantung pada TypeBox untuk skema/validasi.
 */
import { type Static, Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { bulatGenap, sisi, type Titik, tanda, titikDalamPoligon } from './geometri';

// --------------------------------------------------------------------------------------------------------
// Model ternormalisasi
// ---------------------------------------------------------------------------------------------------------

const TitikNorm = Type.Tuple([
  Type.Number({ minimum: 0, maximum: 1 }),
  Type.Number({ minimum: 0, maximum: 1 }),
]);

export const GarisSkema = Type.Object({
  id: Type.String({ minLength: 1 }),
  nama: Type.String({ minLength: 1 }),
  a: TitikNorm,
  b: TitikNorm,
  /** Titik di sisi tempat kendaraan datang (sisi antrean) = sisi `from` Python. */
  dari: TitikNorm,
  catatan: Type.Optional(Type.String()),
});

export const ZonaSkema = Type.Object({
  id: Type.String({ minLength: 1 }),
  nama: Type.String({ minLength: 1 }),
  titik: Type.Array(TitikNorm, { minItems: 3 }),
  catatan: Type.Optional(Type.String()),
});

export const KakiSkema = Type.Object({
  id: Type.String({ minLength: 1 }),
  nama: Type.String({ minLength: 1 }),
  zonaAntrean: ZonaSkema,
  /** Garis henti: melintasnya dari sisi `dari` = keluar dari antrean. */
  garisBerhenti: GarisSkema,
  /** Opsional: garis masuk antrean (`dari` = sisi luar zona). Belum diekspor ke config.json Python. */
  garisMasuk: Type.Optional(GarisSkema),
  /** Opsional: zona jalan keluar; hanya digambar, tidak diekspor ke config.json Python. */
  zonaKeluar: Type.Optional(ZonaSkema),
  /**
   * Opsional: tangga jarak pita -> meter untuk panjang antrean (`server/lalin/skala.ts`, T2). Aturan ketat
   * (awal (0,0), akhir pita 1, naik tegas, panjang wajar) dicek `validasiKonfig`. Tidak diekspor ke Python.
   */
  skalaMeter: Type.Optional(
    // Jumlah titik dan rentang sengaja TIDAK dibatasi di sini: `galatSkala` menolaknya dengan pesan Indonesia.
    Type.Array(Type.Object({ pita: Type.Number(), meter: Type.Number() })),
  ),
  /** Tanda tangan geometri (zona antrean + garis berhenti) saat skala dipasang; beda = skala mungkin basi. */
  geometriSkala: Type.Optional(Type.String({ maxLength: 600 })),
  /**
   * Opsional: tiga ambang tingkat macet (m) [lancar/padat, padat/macet, macet/macet-parah], bawaan [50, 150, 200]
   * (`server/lalin/tingkat-meter.ts`, T2b). Aturan (tiga angka, naik tegas, wajar) dicek `validasiKonfig`. Tidak
   * diekspor ke Python dan tidak ikut `salinPenanda`.
   */
  ambangTingkatMeter: Type.Optional(Type.Array(Type.Number())),
});

export const ParameterSkema = Type.Object({
  antrean: Type.Object({
    diffThresh: Type.Number({ minimum: 0 }),
    stripThresh: Type.Number({ minimum: 0, maximum: 1 }),
    nStrips: Type.Integer({ minimum: 1, maximum: 255 }),
    gapStrips: Type.Integer({ minimum: 0 }),
  }),
  menunggu: Type.Object({
    stillSec: Type.Number({ exclusiveMinimum: 0 }),
    stillFrac: Type.Number({ exclusiveMinimum: 0 }),
  }),
  anchor: Type.Union([Type.Literal('bottom'), Type.Literal('center')]),
  marginAbuPx: Type.Number({ minimum: 0 }),
});

/**
 * Kalibrasi kamera (T2c, `server/lalin/kalibrasi.ts`): satu homografi bidang jalan PER KAMERA yang dipakai semua zona.
 * `titik` = 4 sudut persegi panjang di jalan (norm, urut: 1 kiri-dekat, 2 kanan-dekat, 3 kanan-jauh, 4 kiri-jauh),
 * sisi 1-2 = `lebarM`, sisi 2-3 = `panjangM`. Jumlah titik dan rentang sengaja TIDAK dibatasi di sini:
 * `galatKalibrasi` menolaknya dengan pesan Indonesia.
 */
export const KalibrasiSkema = Type.Object({
  titik: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
  lebarM: Type.Number(),
  panjangM: Type.Number(),
  /** Ukuran frame acuan saat dikalibrasi (basi bila beda dengan `ukuranAcuan` konfigurasi). */
  ukuranAcuan: Type.Optional(
    Type.Object({ lebar: Type.Integer({ minimum: 1 }), tinggi: Type.Integer({ minimum: 1 }) }),
  ),
});

export const KonfigKameraSkema = Type.Object({
  versi: Type.Integer({ minimum: 1 }),
  kameraId: Type.String({ minLength: 1 }),
  ukuranAcuan: Type.Object({
    lebar: Type.Integer({ minimum: 1 }),
    tinggi: Type.Integer({ minimum: 1 }),
  }),
  kaki: Type.Array(KakiSkema),
  /**
   * Opsional: kalibrasi kamera (homografi 4 titik). Bila sah, `antreanMeter` semua kaki memakainya dan `skalaMeter`
   * kaki diabaikan. Tidak diekspor ke Python dan tidak ikut `salinPenanda`.
   */
  kalibrasi: Type.Optional(KalibrasiSkema),
  garisLain: Type.Array(GarisSkema),
  zonaLain: Type.Array(ZonaSkema),
  privasi: Type.Object({
    catatan: Type.Optional(Type.String()),
    /** `jari2` relatif terhadap lebar acuan. */
    lingkaranWajah: Type.Array(
      Type.Object({ pusat: TitikNorm, jari2: Type.Number({ minimum: 0 }) }),
    ),
  }),
  parameter: ParameterSkema,
});

export type KonfigKamera = Static<typeof KonfigKameraSkema>;
export type GarisNorm = Static<typeof GarisSkema>;
export type ZonaNorm = Static<typeof ZonaSkema>;
export type Kaki = Static<typeof KakiSkema>;

/** Parameter bawaan = nilai yang dipakai `riset/asset/yolo_traffic.py` pada uji acuan. */
export const PARAMETER_BAWAAN: KonfigKamera['parameter'] = {
  antrean: { diffThresh: 30, stripThresh: 0.3, nStrips: 20, gapStrips: 2 },
  menunggu: { stillSec: 1.5, stillFrac: 0.004 },
  anchor: 'bottom',
  marginAbuPx: 40,
};

export function validKonfigKamera(x: unknown): x is KonfigKamera {
  return Value.Check(KonfigKameraSkema, x);
}

/** Pesan galat pertama (Indonesia) untuk konfigurasi tidak sah, atau null bila sah. */
export function galatKonfigKamera(x: unknown): string | null {
  const g = Value.Errors(KonfigKameraSkema, x).First();
  return g ? `Konfigurasi kamera tidak sah di '${g.path}': ${g.message}` : null;
}

// --------------------------------------------------------------------------------------------------------
// Format Python (riset/asset/config.json), piksel
// ---------------------------------------------------------------------------------------------------------

const TitikPiksel = Type.Tuple([Type.Number(), Type.Number()]);

export const KonfigPythonSkema = Type.Object({
  lines: Type.Array(
    Type.Object({
      name: Type.String(),
      catatan: Type.Optional(Type.String()),
      a: TitikPiksel,
      b: TitikPiksel,
      from: TitikPiksel,
    }),
  ),
  zones: Type.Array(
    Type.Object({
      name: Type.String(),
      catatan: Type.Optional(Type.String()),
      garis_henti: Type.Optional(Type.String()),
      points: Type.Array(TitikPiksel),
    }),
  ),
  privasi: Type.Optional(
    Type.Object({
      catatan: Type.Optional(Type.String()),
      lingkaran_wajah: Type.Array(Type.Object({ pusat: TitikPiksel, jari2: Type.Number() })),
    }),
  ),
  margin_abu_px: Type.Optional(Type.Number()),
});

export type KonfigPython = Static<typeof KonfigPythonSkema>;

/** Periksa JSON `riset/asset/config.json`; melempar Error berbahasa Indonesia bila bentuknya salah. */
export function periksaKonfigPython(x: unknown): KonfigPython {
  const g = Value.Errors(KonfigPythonSkema, x).First();
  if (g) throw new Error(`config.json tidak sah di '${g.path}': ${g.message}`);
  return x as KonfigPython;
}

export interface UkuranCitra {
  lebar: number;
  tinggi: number;
}

function norm(p: readonly [number, number], u: UkuranCitra): [number, number] {
  return [p[0] / u.lebar, p[1] / u.tinggi];
}

function piksel(p: readonly [number, number], u: UkuranCitra): [number, number] {
  return [bulatGenap(p[0] * u.lebar), bulatGenap(p[1] * u.tinggi)];
}

/**
 * `riset/asset/config.json` (piksel) -> `KonfigKamera` ternormalisasi terhadap `ukuran`.
 * Melempar Error bila garis henti sebuah zona tidak ada, atau nama ganda.
 */
export function dariKonfigPython(
  cfg: KonfigPython,
  opsi: {
    kameraId: string;
    ukuran: UkuranCitra;
    versi?: number;
    parameter?: KonfigKamera['parameter'];
  },
): KonfigKamera {
  const { ukuran } = opsi;
  const garisNorm = (l: KonfigPython['lines'][number]): GarisNorm => ({
    id: l.name,
    nama: l.name,
    a: norm(l.a, ukuran),
    b: norm(l.b, ukuran),
    dari: norm(l.from, ukuran),
    ...(l.catatan !== undefined ? { catatan: l.catatan } : {}),
  });
  const zonaNorm = (z: KonfigPython['zones'][number]): ZonaNorm => ({
    id: z.name,
    nama: z.name,
    titik: z.points.map((p) => norm(p, ukuran)),
    ...(z.catatan !== undefined ? { catatan: z.catatan } : {}),
  });
  const namaGaris = new Set<string>();
  for (const l of cfg.lines) {
    if (namaGaris.has(l.name)) throw new Error(`Nama garis ganda: '${l.name}'`);
    namaGaris.add(l.name);
  }
  const namaZona = new Set<string>();
  for (const z of cfg.zones) {
    if (namaZona.has(z.name)) throw new Error(`Nama zona ganda: '${z.name}'`);
    namaZona.add(z.name);
  }
  const garisByNama = new Map(cfg.lines.map((l) => [l.name, l] as const));
  const dipakai = new Set<string>();
  const kaki: Kaki[] = [];
  const zonaLain: ZonaNorm[] = [];
  for (const z of cfg.zones) {
    if (z.garis_henti === undefined) {
      zonaLain.push(zonaNorm(z));
      continue;
    }
    const l = garisByNama.get(z.garis_henti);
    if (!l)
      throw new Error(`Zona '${z.name}': garis_henti '${z.garis_henti}' tidak ada di daftar garis`);
    if (dipakai.has(l.name))
      throw new Error(`Garis henti '${l.name}' dipakai lebih dari satu zona`);
    dipakai.add(l.name);
    kaki.push({ id: l.name, nama: l.name, zonaAntrean: zonaNorm(z), garisBerhenti: garisNorm(l) });
  }
  const garisLain = cfg.lines.filter((l) => !dipakai.has(l.name)).map(garisNorm);
  const lebarAcuan = ukuran.lebar;
  return {
    versi: opsi.versi ?? 1,
    kameraId: opsi.kameraId,
    ukuranAcuan: { lebar: ukuran.lebar, tinggi: ukuran.tinggi },
    kaki,
    garisLain,
    zonaLain,
    privasi: {
      ...(cfg.privasi?.catatan !== undefined ? { catatan: cfg.privasi.catatan } : {}),
      lingkaranWajah: (cfg.privasi?.lingkaran_wajah ?? []).map((c) => ({
        pusat: norm(c.pusat, ukuran),
        jari2: c.jari2 / lebarAcuan,
      })),
    },
    parameter: {
      ...(opsi.parameter ?? PARAMETER_BAWAAN),
      marginAbuPx: cfg.margin_abu_px ?? (opsi.parameter ?? PARAMETER_BAWAAN).marginAbuPx,
    },
  };
}

/**
 * `KonfigKamera` -> format Python dalam piksel pada `ukuran` (bawaan = ukuran acuan). `margin_abu_px` dan
 * `privasi` ikut diekspor. Kunci opsional hanya ditulis bila ada.
 */
export function keKonfigPython(
  konfig: KonfigKamera,
  ukuran: UkuranCitra = konfig.ukuranAcuan,
): KonfigPython {
  const garisPx = (g: GarisNorm): KonfigPython['lines'][number] => ({
    name: g.nama,
    ...(g.catatan !== undefined ? { catatan: g.catatan } : {}),
    a: piksel(g.a, ukuran),
    b: piksel(g.b, ukuran),
    from: piksel(g.dari, ukuran),
  });
  const zonaPx = (z: ZonaNorm, garisHenti?: string): KonfigPython['zones'][number] => ({
    name: z.nama,
    ...(z.catatan !== undefined ? { catatan: z.catatan } : {}),
    ...(garisHenti !== undefined ? { garis_henti: garisHenti } : {}),
    points: z.titik.map((p) => piksel(p, ukuran)),
  });
  return {
    lines: [...konfig.kaki.map((k) => garisPx(k.garisBerhenti)), ...konfig.garisLain.map(garisPx)],
    zones: [
      ...konfig.kaki.map((k) => zonaPx(k.zonaAntrean, k.garisBerhenti.nama)),
      ...konfig.zonaLain.map((z) => zonaPx(z)),
    ],
    privasi: {
      ...(konfig.privasi.catatan !== undefined ? { catatan: konfig.privasi.catatan } : {}),
      lingkaran_wajah: konfig.privasi.lingkaranWajah.map((c) => ({
        pusat: piksel(c.pusat, ukuran),
        jari2: bulatGenap(c.jari2 * ukuran.lebar),
      })),
    },
    margin_abu_px: konfig.parameter.marginAbuPx,
  };
}

/**
 * Garis masuk antrean tiap kaki dalam piksel pada `ukuran`, terikat ke nama zona antrean kakinya (untuk opsi
 * `garisMasuk` `MesinLalin`). Kaki tanpa garis masuk dilewati. Tidak diekspor ke config.json Python.
 */
export function garisMasukPiksel(
  konfig: KonfigKamera,
  ukuran: UkuranCitra = konfig.ukuranAcuan,
): { name: string; zona: string; a: Titik; b: Titik; from: Titik }[] {
  return konfig.kaki.flatMap((k) =>
    k.garisMasuk
      ? [
          {
            name: k.garisMasuk.nama,
            zona: k.zonaAntrean.nama,
            a: piksel(k.garisMasuk.a, ukuran),
            b: piksel(k.garisMasuk.b, ukuran),
            from: piksel(k.garisMasuk.dari, ukuran),
          },
        ]
      : [],
  );
}

/** Titik normalisasi -> piksel pada `ukuran` (pembulatan setengah ke genap). */
export function titikKePiksel(p: readonly [number, number], ukuran: UkuranCitra): Titik {
  return piksel(p, ukuran);
}

// --------------------------------------------------------------------------------------------------------
// Pemeriksa arah garis (30 Nov 2026)
// ---------------------------------------------------------------------------------------------------------

/**
 * Mesin hanya menghitung lintasan antrean dari sisi `dari`. Maka garis berhenti harus punya `dari` di sisi zona
 * antrean (kendaraan keluar dari zona), dan garis masuk harus punya `dari` di sisi luar zona (kendaraan masuk ke zona).
 * 'tidak-pasti' = zona tidak bisa dibedakan letaknya terhadap garis (tidak ada peringatan).
 */
export type ArahGaris = 'benar' | 'terbalik' | 'tidak-pasti';
export type JenisGarisArah = 'berhenti' | 'masuk';

type P2 = readonly [number, number];

/**
 * Menilai arah satu garis terhadap zona antrean pasangannya (fungsi murni, koordinat norm 0..1).
 * Cara: (1) titik uji kecil (±0,6% lebar) di kedua sisi titik tengah garis; bila tepat satu yang berada di dalam
 * poligon, sisi itu = sisi zona (tahan untuk zona cekung). (2) Bila ambigu (titik tengah jauh dari tepi zona),
 * pakai rata-rata jarak bertanda titik sudut zona terhadap garis tak hingga. Sisi zona dibandingkan dengan sisi
 * `dari`: garis berhenti harus sama sisi, garis masuk harus berlawanan.
 */
export function arahGaris(
  garis: Pick<GarisNorm, 'a' | 'b' | 'dari'>,
  zona: readonly P2[],
  jenis: JenisGarisArah,
  ukuran: UkuranCitra = { lebar: 1, tinggi: 1 },
): ArahGaris {
  if (zona.length < 3) return 'tidak-pasti';
  const px = (p: P2): Titik => [p[0] * ukuran.lebar, p[1] * ukuran.tinggi];
  const a = px(garis.a);
  const b = px(garis.b);
  const dari = px(garis.dari);
  const poli = zona.map(px);
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const panjang = Math.hypot(vx, vy);
  if (panjang === 0) return 'tidak-pasti';
  const sisiDari = tanda(sisi(a, b, dari));
  if (sisiDari === 0) return 'tidak-pasti';
  // Normal satuan yang menunjuk ke sisi `dari`.
  let nx = -vy / panjang;
  let ny = vx / panjang;
  if (tanda(sisi(a, b, [a[0] + nx, a[1] + ny])) !== sisiDari) {
    nx = -nx;
    ny = -ny;
  }
  const m: Titik = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const eps = 0.006 * ukuran.lebar;
  const diDari = titikDalamPoligon(poli, [m[0] + nx * eps, m[1] + ny * eps]);
  const diLawan = titikDalamPoligon(poli, [m[0] - nx * eps, m[1] - ny * eps]);
  let zonaDiSisiDari: boolean;
  if (diDari !== diLawan) {
    zonaDiSisiDari = diDari;
  } else {
    const rata =
      poli.reduce((s, q) => s + ((q[0] - m[0]) * nx + (q[1] - m[1]) * ny), 0) / poli.length;
    if (rata === 0) return 'tidak-pasti';
    zonaDiSisiDari = rata > 0;
  }
  const benar = jenis === 'berhenti' ? zonaDiSisiDari : !zonaDiSisiDari;
  return benar ? 'benar' : 'terbalik';
}

export interface GarisTerbalik {
  kakiId: string;
  kakiNama: string;
  jenis: JenisGarisArah;
  garisId: string;
  garisNama: string;
}

/** Semua garis (berhenti/masuk) pada konfigurasi yang arahnya terbalik. Garis 'tidak-pasti' tidak dilaporkan. */
export function garisTerbalik(konfig: KonfigKamera): GarisTerbalik[] {
  const hasil: GarisTerbalik[] = [];
  for (const k of konfig.kaki) {
    const cek = (g: GarisNorm | undefined, jenis: JenisGarisArah) => {
      if (g && arahGaris(g, k.zonaAntrean.titik, jenis, konfig.ukuranAcuan) === 'terbalik')
        hasil.push({
          kakiId: k.id,
          kakiNama: k.nama,
          jenis,
          garisId: g.id,
          garisNama: g.nama,
        });
    };
    cek(k.garisBerhenti, 'berhenti');
    cek(k.garisMasuk, 'masuk');
  }
  return hasil;
}

/** Pesan peringatan (Indonesia) untuk satu garis terbalik. */
export function pesanArahTerbalik(g: Pick<GarisTerbalik, 'jenis' | 'garisNama'>): string {
  return g.jenis === 'berhenti'
    ? `Arah garis berhenti "${g.garisNama}" terbalik: kendaraan keluar tidak akan dihitung.`
    : `Arah garis masuk "${g.garisNama}" terbalik: kendaraan masuk antrean tidak akan dihitung.`;
}

/**
 * Cerminkan titik `dari` terhadap garis (a-b) sehingga arah hitung berbalik. Bila hasil cermin keluar dari 0..1,
 * jaraknya diperpendek (sisi tetap sama). Fungsi murni; titik a, b, dan lainnya tidak berubah.
 */
export function balikArahGaris(g: GarisNorm): GarisNorm {
  const [ax, ay] = g.a;
  const vx = g.b[0] - ax;
  const vy = g.b[1] - ay;
  const kuadrat = vx * vx + vy * vy;
  if (kuadrat === 0) return g;
  const t = ((g.dari[0] - ax) * vx + (g.dari[1] - ay) * vy) / kuadrat;
  const kaki: [number, number] = [ax + t * vx, ay + t * vy];
  const ux = g.dari[0] - kaki[0];
  const uy = g.dari[1] - kaki[1];
  let k = 1;
  for (let i = 0; i < 12; i++) {
    const x = kaki[0] - ux * k;
    const y = kaki[1] - uy * k;
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) return { ...g, dari: [x, y] };
    k /= 2;
  }
  return g;
}

/** Balikkan arah garis berhenti/masuk satu kaki; konfigurasi lain tidak berubah. Kaki/garis tak ada: tak berubah. */
export function balikArahKaki(
  konfig: KonfigKamera,
  kakiId: string,
  jenis: JenisGarisArah,
): KonfigKamera {
  return {
    ...konfig,
    kaki: konfig.kaki.map((k) => {
      if (k.id !== kakiId) return k;
      if (jenis === 'berhenti') return { ...k, garisBerhenti: balikArahGaris(k.garisBerhenti) };
      return k.garisMasuk ? { ...k, garisMasuk: balikArahGaris(k.garisMasuk) } : k;
    }),
  };
}
