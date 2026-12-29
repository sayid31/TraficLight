/**
 * Mesin lalu lintas: port `TrafficCounter` dari `riset/asset/yolo_traffic.py` (garis, zona, kendaraan menunggu,
 * antrean piksel). Logika murni: menerima daftar kotak berpelacak per frame, tanpa YOLO, tanpa Node/Bun.
 *
 * Perilaku yang dipertahankan dari Python:
 *   - Titik acuan = tengah-bawah kotak (`bottom`) atau tengah (`center`).
 *   - Garis: tanda produk silang (`sisi`); titik tepat di garis (sisi 0) ditunda (tidak mengubah titik sebelumnya);
 *     titik potong diinterpolasi dan harus pada segmen (t di 0..1); tiap (garis, track) dihitung SEKALI; arah
 *     "masuk" bila titik asal ada di sisi `from` garis, selain itu "keluar" (label Python dipertahankan; pemetaan
 *     ke istilah dashboard ditentukan di luar modul ini).
 *   - Zona: titik acuan di dalam poligon, tepi termasuk. Okupansi = persen piksel zona yang tertutup gabungan kotak.
 *   - Menunggu: riwayat `max(2, round(fpsEfektif x stillSec))` titik (`round` setengah ke genap); menunggu bila
 *     jarak titik tertua-terbaru < `stillFrac x diagonal`. Belum cukup riwayat = tidak menunggu.
 *   - Pembersihan track lama tiap 300 frame: track tak terlihat > 150 frame dibuang dari riwayat/titik terakhir.
 *   - Kotak masukan dipotong ke ukuran frame (seperti keluaran pelacak Ultralytics sebelum sampai ke Python).
 *   - PCU dihitung seperti Python tetapi bobotnya PLACEHOLDER (bukan nilai resmi); jangan ditampilkan sebagai fakta.
 * Tambahan dashboard (26 Nov 2026, tidak mengubah keluaran setara Python): `ringkasanAntrean()` = masuk antrean (lintas
 * garis masuk ke arah zona, opsi `garisMasuk`) dan keluar antrean (lintas garis berhenti ke arah keluar), tiap
 * (garis, track) sekali, hanya track yang terlihat >= `umurMinimum` frame (bawaan 3).
 *
 * BATASAN: angka = jumlah kotak yang terdeteksi (YOLO hanya menangkap sebagian kendaraan di antrean padat),
 * BUKAN jumlah kendaraan sebenarnya dan bukan akurasi. Antrean % = persen pita, bukan meter, dan tidak
 * membedakan kendaraan diam dan bergerak. Statistik interval/CSV (`flush`) tidak diport (dikerjakan di perekat 3d).
 */

import { type HasilAntrean, type OpsiAntrean, PengukurAntrean } from './antrean';
import { type Citra, maskPoligon } from './citra';
import {
  bulatGenap,
  jarak,
  type Kotak,
  sisi,
  type Titik,
  tanda,
  titikAcuan,
  titikDalamPoligon,
  tSegmen,
} from './geometri';
import type { KonfigPython } from './konfig';

export const PCU_PLACEHOLDER: Readonly<Record<string, number>> = {
  mobil: 1,
  motor: 0.25,
  bus: 1.2,
  truk: 1.3,
  // Jenis baru model fine-tune (PLACEHOLDER, belum dikalibrasi; tanpa entri = 1).
  sepeda: 0.2,
  becak: 0.8,
  bentor: 0.8,
};

export type Arah = 'masuk' | 'keluar';

/** Satu deteksi berpelacak: id track, kotak piksel, nama kelas. */
export interface DeteksiLacak {
  id: number;
  kotak: Kotak;
  kelas: string;
}

export interface OpsiMesin {
  lebar: number;
  tinggi: number;
  /** FPS efektif = fps video / vid_stride (atau laju pengambilan frame di live). */
  fpsEfektif: number;
  anchor?: 'bottom' | 'center';
  stillSec?: number;
  stillFrac?: number;
  pcu?: Readonly<Record<string, number>>;
  /** Gambar latar (jalan kosong) ukuran frame; tanpa ini antrean piksel tidak diukur. */
  latar?: Citra;
  opsiAntrean?: Partial<OpsiAntrean>;
  /**
   * Garis masuk antrean per kaki (piksel; `from` = sisi LUAR zona). Hanya untuk hitungan antrean (`ringkasanAntrean`),
   * tidak mengubah hitungan garis setara Python (`ringkasan`).
   */
  garisMasuk?: readonly GarisMasukPiksel[];
  /** Hitungan antrean hanya untuk track yang sudah terlihat minimal sekian frame (bawaan 3). */
  umurMinimum?: number;
}

/** Garis masuk antrean dalam piksel, terikat pada zona antrean `zona`. */
export interface GarisMasukPiksel {
  name: string;
  zona: string;
  a: readonly [number, number];
  b: readonly [number, number];
  from: readonly [number, number];
}

export const UMUR_MINIMUM_BAWAAN = 3;

export interface RingkasanAntrean {
  /** Ada minimal satu garis masuk antrean (bila false, `masuk` selalu 0). */
  adaGarisMasuk: boolean;
  /** Melintasi garis masuk antrean dari sisi luar ke arah zona; tiap (garis, track) sekali. */
  masuk: { total: number; perKelas: Record<string, number> };
  /** Melintasi garis berhenti dari sisi antrean ke arah keluar; tiap (garis, track) sekali. */
  keluar: { total: number; perKelas: Record<string, number> };
}

export interface PeristiwaLintas {
  /** Nomor frame mesin, mulai 1 (sama dengan `frame_idx` Python). */
  bingkai: number;
  garis: string;
  arah: Arah;
  id: number;
  kelas: string;
}

export interface StatZona {
  /** Jumlah kotak dengan titik acuan di dalam zona. */
  n: number;
  /** Jumlah per kelas. */
  perKelas: Record<string, number>;
  /** PLACEHOLDER (bobot belum resmi). */
  pcu: number;
  /** Jumlah kotak di zona yang diam (menunggu). */
  menunggu: number;
  /** Persen piksel zona yang tertutup kotak (gabungan). */
  okupansi: number;
  /** Ada hanya untuk zona ber-garis_henti bila latar diberikan dan frame diberikan. */
  antrean?: HasilAntrean;
}

export interface HasilBingkai {
  deteksi: { id: number; kotak: Kotak; kelas: string; diam: boolean }[];
  zona: Record<string, StatZona>;
  /** Peristiwa lintas yang terjadi pada frame ini. */
  peristiwa: PeristiwaLintas[];
  /** Lintasan antrean yang DISAHKAN pada frame ini (garis masuk / garis berhenti, per zona antrean). */
  peristiwaAntrean: PeristiwaAntrean[];
}

/** Lintasan antrean yang disahkan (untuk penghitung input-output `antrean-io.ts`). */
export interface PeristiwaAntrean {
  zona: string;
  arah: Arah;
  id: number;
  kelas: string;
}

interface GarisInternal {
  nama: string;
  a: Titik;
  b: Titik;
  tandaDari: number;
}

interface ZonaInternal {
  nama: string;
  poligon: Titik[];
  mask: Uint8Array;
  luas: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  antrean: PengukurAntrean | null;
  /** Nama garis henti (zona antrean); undefined = zona lain (mis. "area lain"). */
  garisHenti?: string;
}

interface GarisAntrean {
  kunci: string;
  g: GarisInternal;
  /** `masuk` = garis masuk antrean, `keluar` = garis berhenti. Arah yang dihitung selalu dari sisi `from`. */
  jenis: Arah;
  /** Zona antrean (kaki) pemilik garis ini. */
  zona: string;
}

const BERSIH_SETIAP = 300;
const BERSIH_UMUR = 150;

export class MesinLalin {
  private readonly lebar: number;
  private readonly tinggi: number;
  private readonly anchor: 'bottom' | 'center';
  private readonly pcu: Readonly<Record<string, number>>;
  /** Jendela riwayat "menunggu" (frame); bisa berubah lewat `aturFpsEfektif` (fps terukur di live). */
  bingkaiRiwayat: number;
  readonly jarakDiamPx: number;
  private readonly stillSec: number;
  private readonly garis: GarisInternal[] = [];
  private readonly zona: ZonaInternal[] = [];
  private readonly riwayat = new Map<number, Titik[]>();
  /** Titik terakhir per track per garis yang tidak tepat di garis. */
  private readonly titikTerakhir = new Map<number, Map<string, Titik>>();
  private readonly terakhirTerlihat = new Map<number, number>();
  private readonly sudahDihitung = new Set<string>();
  private readonly total = new Map<
    string,
    { masuk: Map<string, number>; keluar: Map<string, number> }
  >();
  private readonly pcuTotal = new Map<string, { masuk: number; keluar: number }>();
  readonly peristiwa: PeristiwaLintas[] = [];
  private nomorBingkai = 0;
  private readonly maskKendaraan: Uint8Array;
  // Hitungan antrean (terpisah dari hitungan setara Python di atas)
  private readonly garisAntrean: GarisAntrean[] = [];
  private readonly umurMinimum: number;
  private readonly terlihat = new Map<number, number>();
  private readonly titikAntrean = new Map<number, Map<string, Titik>>();
  private readonly dihitungAntrean = new Set<string>();
  /** Lintasan oleh track yang belum cukup umur: disahkan saat umurnya tercapai. */
  private readonly tertunda = new Map<number, { arah: Arah; zona: string }[]>();
  private peristiwaAntreanIni: PeristiwaAntrean[] = [];
  private readonly totalAntrean: Record<Arah, Map<string, number>> = {
    masuk: new Map(),
    keluar: new Map(),
  };

  constructor(cfg: Pick<KonfigPython, 'lines' | 'zones'>, opsi: OpsiMesin) {
    this.lebar = opsi.lebar;
    this.tinggi = opsi.tinggi;
    this.anchor = opsi.anchor ?? 'bottom';
    this.pcu = opsi.pcu ?? PCU_PLACEHOLDER;
    this.stillSec = opsi.stillSec ?? 1.5;
    this.bingkaiRiwayat = Math.max(2, bulatGenap(opsi.fpsEfektif * this.stillSec));
    this.jarakDiamPx = (opsi.stillFrac ?? 0.004) * Math.hypot(opsi.lebar, opsi.tinggi);
    this.maskKendaraan = new Uint8Array(opsi.lebar * opsi.tinggi);
    if (opsi.latar && (opsi.latar.lebar !== opsi.lebar || opsi.latar.tinggi !== opsi.tinggi)) {
      throw new Error(
        `Ukuran gambar latar ${opsi.latar.lebar}x${opsi.latar.tinggi} tidak sama dengan video ${opsi.lebar}x${opsi.tinggi}`,
      );
    }
    for (const l of cfg.lines) {
      const a: Titik = [l.a[0], l.a[1]];
      const b: Titik = [l.b[0], l.b[1]];
      const dari: Titik = [l.from[0], l.from[1]];
      this.garis.push({ nama: l.name, a, b, tandaDari: tanda(sisi(a, b, dari)) });
      this.total.set(l.name, { masuk: new Map(), keluar: new Map() });
      this.pcuTotal.set(l.name, { masuk: 0, keluar: 0 });
    }
    const garisByNama = new Map(this.garis.map((g) => [g.nama, g] as const));
    for (const z of cfg.zones) {
      const poligon: Titik[] = z.points.map((p) => [Math.trunc(p[0]), Math.trunc(p[1])] as const);
      const mask = maskPoligon(opsi.lebar, opsi.tinggi, poligon);
      let luas = 0;
      let x0 = opsi.lebar;
      let y0 = opsi.tinggi;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < opsi.tinggi; y++) {
        for (let x = 0; x < opsi.lebar; x++) {
          if (mask[y * opsi.lebar + x]) {
            luas++;
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      let antrean: PengukurAntrean | null = null;
      if (z.garis_henti && opsi.latar) {
        const g = garisByNama.get(z.garis_henti);
        if (!g)
          throw new Error(
            `Zona '${z.name}': garis_henti '${z.garis_henti}' tidak ada di daftar garis`,
          );
        antrean = new PengukurAntrean(
          mask,
          opsi.lebar,
          opsi.tinggi,
          g.a,
          g.b,
          g.tandaDari,
          opsi.latar,
          opsi.opsiAntrean,
        );
      }
      this.zona.push({
        nama: z.name,
        poligon,
        mask,
        luas,
        x0,
        y0,
        x1: x1 + 1,
        y1: y1 + 1,
        antrean,
        ...(z.garis_henti !== undefined ? { garisHenti: z.garis_henti } : {}),
      });
      if (z.garis_henti !== undefined) {
        const g = garisByNama.get(z.garis_henti);
        if (g)
          this.garisAntrean.push({
            kunci: `keluar\u0000${g.nama}`,
            g,
            jenis: 'keluar',
            zona: z.name,
          });
      }
    }
    this.umurMinimum = Math.max(1, Math.trunc(opsi.umurMinimum ?? UMUR_MINIMUM_BAWAAN));
    const namaZona = new Set(this.zona.map((z) => z.nama));
    for (const l of opsi.garisMasuk ?? []) {
      if (!namaZona.has(l.zona))
        throw new Error(`Garis masuk '${l.name}': zona '${l.zona}' tidak ada di daftar zona`);
      const a: Titik = [l.a[0], l.a[1]];
      const b: Titik = [l.b[0], l.b[1]];
      const dari: Titik = [l.from[0], l.from[1]];
      this.garisAntrean.push({
        kunci: `masuk\u0000${l.zona}\u0000${l.name}`,
        g: { nama: l.name, a, b, tandaDari: tanda(sisi(a, b, dari)) },
        jenis: 'masuk',
        zona: l.zona,
      });
    }
  }

  /**
   * Ganti fps efektif (live: fps terukur sesi, bukan `fpsMaks`) supaya jendela "menunggu" tetap setara `stillSec`
   * detik. Riwayat yang kelebihan dipotong; tidak dipanggil di mode setara Python (kesetaraan 3e).
   */
  aturFpsEfektif(fps: number): void {
    if (!Number.isFinite(fps) || fps <= 0) return;
    this.bingkaiRiwayat = Math.max(2, bulatGenap(fps * this.stillSec));
    for (const r of this.riwayat.values()) while (r.length > this.bingkaiRiwayat) r.shift();
  }

  /** Nama zona antrean (zona yang punya garis henti), urut seperti konfigurasi. */
  get zonaAntrean(): string[] {
    return this.zona.filter((z) => z.garisHenti !== undefined).map((z) => z.nama);
  }

  /** Lintasan antrean: arah dari sisi `from` saja, tiap (garis, track) sekali, ditunda bila track masih muda. */
  private cekLintasAntrean(ga: GarisAntrean, id: number, p1: Titik): Arah | null {
    const { g } = ga;
    const s1 = sisi(g.a, g.b, p1);
    if (s1 === 0) return null;
    let off = this.titikAntrean.get(id);
    if (!off) {
      off = new Map();
      this.titikAntrean.set(id, off);
    }
    const p0 = off.get(ga.kunci);
    off.set(ga.kunci, p1);
    const kunci = `${ga.kunci}\u0000${id}`;
    if (p0 === undefined || this.dihitungAntrean.has(kunci)) return null;
    const s0 = sisi(g.a, g.b, p0);
    if (s0 * s1 > 0) return null;
    if (tanda(s0) !== g.tandaDari) return null; // arah berlawanan tidak dihitung dan tidak memakai jatah
    const k = s0 / (s0 - s1);
    const q: Titik = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k];
    const t = tSegmen(g.a, g.b, q);
    if (!(t >= 0 && t <= 1)) return null;
    this.dihitungAntrean.add(kunci);
    return ga.jenis;
  }

  private sahkanAntrean(arah: Arah, kelas: string, zona: string, id: number): void {
    this.peristiwaAntreanIni.push({ zona, arah, id, kelas });
    const m = this.totalAntrean[arah];
    m.set(kelas, (m.get(kelas) ?? 0) + 1);
  }

  get jumlahBingkai(): number {
    return this.nomorBingkai;
  }

  private cekLintas(
    g: GarisInternal,
    id: number,
    kelas: string,
    p1: Titik,
    keluar: PeristiwaLintas[],
  ) {
    const s1 = sisi(g.a, g.b, p1);
    if (s1 === 0) return; // tepat di garis: putuskan saat titik berikutnya keluar dari garis
    let off = this.titikTerakhir.get(id);
    if (!off) {
      off = new Map();
      this.titikTerakhir.set(id, off);
    }
    const p0 = off.get(g.nama);
    off.set(g.nama, p1);
    const kunci = `${g.nama}\u0000${id}`;
    if (p0 === undefined || this.sudahDihitung.has(kunci)) return;
    const s0 = sisi(g.a, g.b, p0);
    if (s0 * s1 > 0) return;
    const k = s0 / (s0 - s1);
    const q: Titik = [p0[0] + (p1[0] - p0[0]) * k, p0[1] + (p1[1] - p0[1]) * k];
    const t = tSegmen(g.a, g.b, q);
    if (!(t >= 0 && t <= 1)) return;
    const arah: Arah = tanda(s0) === g.tandaDari ? 'masuk' : 'keluar';
    this.sudahDihitung.add(kunci);
    const tot = this.total.get(g.nama) as {
      masuk: Map<string, number>;
      keluar: Map<string, number>;
    };
    tot[arah].set(kelas, (tot[arah].get(kelas) ?? 0) + 1);
    const pt = this.pcuTotal.get(g.nama) as { masuk: number; keluar: number };
    pt[arah] += this.pcu[kelas] ?? 1;
    const ev: PeristiwaLintas = { bingkai: this.nomorBingkai, garis: g.nama, arah, id, kelas };
    this.peristiwa.push(ev);
    keluar.push(ev);
  }

  private diam(r: readonly Titik[]): boolean {
    if (r.length < this.bingkaiRiwayat) return false;
    return jarak(r[0] as Titik, r[r.length - 1] as Titik) < this.jarakDiamPx;
  }

  /**
   * Proses satu frame. `frame` hanya dipakai untuk antrean piksel (boleh dihilangkan: antrean tidak diukur).
   */
  perbarui(deteksiMasuk: readonly DeteksiLacak[], frame?: Citra): HasilBingkai {
    this.nomorBingkai++;
    // Kotak pelacak dipotong ke [0, lebar] x [0, tinggi] seperti `Results.update` -> `clip_boxes` Ultralytics
    // sebelum TrafficCounter Python menerimanya (kotak Kalman bisa keluar frame). Kotak di dalam frame tidak berubah.
    const W = this.lebar;
    const H = this.tinggi;
    const kl = (v: number, mx: number) => (v < 0 ? 0 : v > mx ? mx : v);
    const deteksi = deteksiMasuk.map((d) =>
      d.kotak[0] >= 0 && d.kotak[1] >= 0 && d.kotak[2] <= W && d.kotak[3] <= H
        ? d
        : {
            ...d,
            kotak: [
              kl(d.kotak[0], W),
              kl(d.kotak[1], H),
              kl(d.kotak[2], W),
              kl(d.kotak[3], H),
            ] as const,
          },
    );
    const peristiwaIni: PeristiwaLintas[] = [];
    this.peristiwaAntreanIni = [];
    const keluarDet: HasilBingkai['deteksi'] = [];
    for (const d of deteksi) {
      const p = titikAcuan(d.kotak, this.anchor);
      let r = this.riwayat.get(d.id);
      if (!r) {
        r = [];
        this.riwayat.set(d.id, r);
      }
      r.push(p);
      while (r.length > this.bingkaiRiwayat) r.shift();
      this.terakhirTerlihat.set(d.id, this.nomorBingkai);
      for (const g of this.garis) this.cekLintas(g, d.id, d.kelas, p, peristiwaIni);
      if (this.garisAntrean.length) {
        const umur = (this.terlihat.get(d.id) ?? 0) + 1;
        this.terlihat.set(d.id, umur);
        let tunda = this.tertunda.get(d.id);
        for (const ga of this.garisAntrean) {
          const arah = this.cekLintasAntrean(ga, d.id, p);
          if (!arah) continue;
          if (umur >= this.umurMinimum) this.sahkanAntrean(arah, d.kelas, ga.zona, d.id);
          else {
            tunda ??= [];
            tunda.push({ arah, zona: ga.zona });
            this.tertunda.set(d.id, tunda);
          }
        }
        if (tunda && umur >= this.umurMinimum) {
          for (const t of tunda) this.sahkanAntrean(t.arah, d.kelas, t.zona, d.id);
          this.tertunda.delete(d.id);
        }
      }
      keluarDet.push({ id: d.id, kotak: d.kotak, kelas: d.kelas, diam: this.diam(r) });
    }
    // Gabungan kotak (okupansi): int() Python memotong ke nol; sudut kiri-atas/kanan-bawah termasuk
    const mk = this.maskKendaraan;
    mk.fill(0);
    for (const d of deteksi) {
      const xa = Math.max(0, Math.trunc(d.kotak[0]));
      const ya = Math.max(0, Math.trunc(d.kotak[1]));
      const xb = Math.min(this.lebar - 1, Math.trunc(d.kotak[2]));
      const yb = Math.min(this.tinggi - 1, Math.trunc(d.kotak[3]));
      if (xa > xb) continue;
      for (let y = ya; y <= yb; y++) mk.fill(255, y * this.lebar + xa, y * this.lebar + xb + 1);
    }
    const zona: Record<string, StatZona> = {};
    for (const z of this.zona) {
      let n = 0;
      let pcu = 0;
      let menunggu = 0;
      const perKelas: Record<string, number> = {};
      for (const d of keluarDet) {
        const p = titikAcuan(d.kotak, this.anchor);
        if (titikDalamPoligon(z.poligon, p)) {
          n++;
          pcu += this.pcu[d.kelas] ?? 1;
          if (d.diam) menunggu++;
          perKelas[d.kelas] = (perKelas[d.kelas] ?? 0) + 1;
        }
      }
      let tertutup = 0;
      for (let y = z.y0; y < z.y1; y++) {
        const b = y * this.lebar;
        for (let x = z.x0; x < z.x1; x++) if (z.mask[b + x] && mk[b + x]) tertutup++;
      }
      const stat: StatZona = {
        n,
        perKelas,
        pcu,
        menunggu,
        okupansi: z.luas ? (100 * tertutup) / z.luas : 0,
      };
      if (z.antrean && frame) stat.antrean = z.antrean.ukur(frame);
      zona[z.nama] = stat;
    }
    if (this.nomorBingkai % BERSIH_SETIAP === 0) {
      for (const [id, f] of this.terakhirTerlihat) {
        if (this.nomorBingkai - f > BERSIH_UMUR) {
          this.riwayat.delete(id);
          this.titikTerakhir.delete(id);
          this.terakhirTerlihat.delete(id);
          this.terlihat.delete(id);
          this.titikAntrean.delete(id);
          this.tertunda.delete(id);
        }
      }
    }
    return {
      deteksi: keluarDet,
      zona,
      peristiwa: peristiwaIni,
      peristiwaAntrean: this.peristiwaAntreanIni,
    };
  }

  /** Ringkasan kumulatif per garis (masuk/keluar: total, per kelas, pcu placeholder). */
  ringkasan(): Record<
    string,
    Record<Arah, { total: number; perKelas: Record<string, number>; pcu: number }>
  > {
    const hasil: Record<
      string,
      Record<Arah, { total: number; perKelas: Record<string, number>; pcu: number }>
    > = {};
    for (const g of this.garis) {
      const tot = this.total.get(g.nama) as {
        masuk: Map<string, number>;
        keluar: Map<string, number>;
      };
      const pt = this.pcuTotal.get(g.nama) as { masuk: number; keluar: number };
      const satu = (arah: Arah) => {
        const perKelas = Object.fromEntries(tot[arah]);
        return {
          total: [...tot[arah].values()].reduce((a, b) => a + b, 0),
          perKelas,
          pcu: pt[arah],
        };
      };
      hasil[g.nama] = { masuk: satu('masuk'), keluar: satu('keluar') };
    }
    return hasil;
  }

  /**
   * Hitungan antrean kumulatif: masuk = lintas garis masuk antrean ke arah zona, keluar = lintas garis berhenti ke
   * arah keluar. Tiap (garis, track) sekali; hanya track yang sudah terlihat >= `umurMinimum` frame (lintasan oleh
   * track yang lebih muda ditunda dan disahkan bila track bertahan cukup lama, selain itu dibuang).
   */
  ringkasanAntrean(): RingkasanAntrean {
    const satu = (arah: Arah) => {
      const perKelas = Object.fromEntries(this.totalAntrean[arah]);
      return { total: [...this.totalAntrean[arah].values()].reduce((a, b) => a + b, 0), perKelas };
    };
    return {
      adaGarisMasuk: this.garisAntrean.some((g) => g.jenis === 'masuk'),
      masuk: satu('masuk'),
      keluar: satu('keluar'),
    };
  }
}
