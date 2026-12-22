import type { KotakLive, PenandaLive } from '@server/deteksi/kontrak-live';
import { arahGaris } from '@server/lalin/konfig';
import { panahArah, WARNA_TEPI_ZONA } from '~/lib/penanda/kanvas';

/**
 * Penanda dan warna kotak di video live (30 Nov 2026). Logika murni (diuji `bun test`) + satu fungsi gambar kanvas.
 * Gaya penanda sama dengan editor (`KanvasPenanda.tsx`). Koordinat penanda 0..1 diskalakan ke ukuran video.
 */

export const LAMA_KEDIP_MS = 500;
const FASE_KEDIP_MS = 125;
/** Alpha terendah kotak "keluar" saat memudar (sebelum kembali kuning). */
const ALPHA_MIN_KELUAR = 0.35;

export const WARNA_KOTAK = {
  luar: '#fab005',
  antrean: '#228be6',
  keluar: '#40c057',
  terkunci: '#adb5bd',
} as const;

export const CATATAN_WARNA =
  'Warna mengikuti ID pelacak: bila ID berganti, warna bisa kembali kuning (hitungan tidak berubah).';

export type Legenda = { warna: string; label: string };

/** Entri legenda; "di dalam antrean" hanya bila kamera punya garis masuk antrean. */
export function legendaWarna(adaGarisMasuk: boolean): Legenda[] {
  return [
    { warna: WARNA_KOTAK.luar, label: 'Belum masuk antrean' },
    ...(adaGarisMasuk ? [{ warna: WARNA_KOTAK.antrean, label: 'Di dalam antrean' }] : []),
    { warna: WARNA_KOTAK.keluar, label: 'Sudah keluar (memudar ±3 dtk)' },
  ];
}

/** Warna dan keburaman garis kotak menurut status server (tanpa status = kuning, seperti klien lama). */
export function warnaKotak(k: Pick<KotakLive, 'status' | 'pudar' | 'tersembunyi'>): {
  warna: string;
  alpha: number;
} {
  if (k.tersembunyi) return { warna: WARNA_KOTAK.terkunci, alpha: 1 };
  if (k.status === 'antrean') return { warna: WARNA_KOTAK.antrean, alpha: 1 };
  if (k.status === 'keluar') {
    const p = Number.isFinite(k.pudar) ? Math.max(0, Math.min(1, k.pudar as number)) : 1;
    return { warna: WARNA_KOTAK.keluar, alpha: ALPHA_MIN_KELUAR + (1 - ALPHA_MIN_KELUAR) * p };
  }
  return { warna: WARNA_KOTAK.luar, alpha: 1 };
}

/** Garis berhenti sedang "menyala" pada fase kedip? `mulaiMs` = waktu lintasan keluar terakhir (null = tidak). */
export function kedipAktif(sekarangMs: number, mulaiMs: number | null): boolean {
  if (mulaiMs === null) return false;
  const t = sekarangMs - mulaiMs;
  if (t < 0 || t >= LAMA_KEDIP_MS) return false;
  return Math.floor(t / FASE_KEDIP_MS) % 2 === 0;
}

/** Kedip masih dalam jendelanya (untuk memutuskan perlu menggambar ulang). */
export function dalamJendelaKedip(sekarangMs: number, mulaiMs: number | null): boolean {
  return mulaiMs !== null && sekarangMs - mulaiMs >= 0 && sekarangMs - mulaiMs < LAMA_KEDIP_MS;
}

/** Ada garis masuk antrean di penanda ini? */
export function adaGarisMasukPenanda(p: PenandaLive | null | undefined): boolean {
  return !!p?.kaki.some((k) => k.garisMasuk);
}

type Gaya = { warna: string; isi?: string; dash?: number[]; tebal: number };
const GAYA = {
  // T4: hanya garis tepi tipis (tanpa isian biru); pita jarak yang terisi antrean diwarnai terpisah (pita-live.ts).
  zonaAntrean: { warna: WARNA_TEPI_ZONA, tebal: 1.5 },
  garisBerhenti: { warna: '#e03131', tebal: 4 },
  garisMasuk: { warna: '#2f9e44', dash: [10, 6], tebal: 3 },
  areaLain: { warna: '#adb5bd', isi: 'rgba(173,181,189,0.15)', dash: [3, 5], tebal: 2 },
  zonaKeluar: { warna: '#f08c00', isi: 'rgba(240,140,0,0.15)', dash: [8, 4, 2, 4], tebal: 2 },
} satisfies Record<string, Gaya>;

type Titik = [number, number];
export type UkuranVideo = { lebar: number; tinggi: number };

/** Titik 0..1 -> piksel video. */
export function keVideo(p: readonly number[], u: UkuranVideo): Titik {
  return [(p[0] as number) * u.lebar, (p[1] as number) * u.tinggi];
}

/**
 * Gambar semua penanda di kanvas berukuran `ukuran` (piksel video). `skala` = pengali tebal garis (>= 1 bila kanvas
 * tampil lebih kecil dari video). `kedip` = garis berhenti sedang menyala (lintasan keluar baru). `tanpaMarka` = tepi
 * zona antrean dan garis berhenti/masuk TIDAK digambar (sudah jadi cat di `cat-jalan.ts`); panah arah, area lain, dan
 * zona keluar tetap.
 */
export function gambarPenanda(
  g: CanvasRenderingContext2D,
  p: PenandaLive,
  ukuran: UkuranVideo,
  skala = 1,
  kedip = false,
  tanpaMarka = false,
): void {
  const L = (t: readonly number[]) => keVideo(t, ukuran);
  const zona = (titik: readonly (readonly number[])[], gaya: Gaya) => {
    if (titik.length < 3) return;
    g.beginPath();
    titik.forEach((t, i) => {
      const [x, y] = L(t);
      if (i === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    });
    g.closePath();
    if (gaya.isi) {
      g.fillStyle = gaya.isi;
      g.fill();
    }
    g.strokeStyle = gaya.warna;
    g.lineWidth = gaya.tebal * skala;
    g.setLineDash((gaya.dash ?? []).map((d) => d * skala));
    g.stroke();
    g.setLineDash([]);
  };
  const garis = (
    s: { a: readonly number[]; b: readonly number[]; dari: readonly number[] },
    gaya: Gaya,
    sorot = false,
  ) => {
    const a = L(s.a);
    const b = L(s.b);
    if (!tanpaMarka) {
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      if (sorot) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = (gaya.tebal + 6) * skala;
        g.setLineDash([]);
        g.stroke();
      }
      g.strokeStyle = gaya.warna;
      g.lineWidth = gaya.tebal * skala;
      g.setLineDash((gaya.dash ?? []).map((d) => d * skala));
      g.stroke();
      g.setLineDash([]);
    }
    // panah arah lintasan (menjauhi sisi `dari`)
    const pa = panahArah(
      { a: s.a as Titik, b: s.b as Titik, dari: s.dari as Titik },
      ukuran,
      36 * skala,
    );
    const m = L(pa.mulai);
    const k = L(pa.ke);
    const sudut = Math.atan2(k[1] - m[1], k[0] - m[0]);
    const kepala = 9 * skala;
    g.beginPath();
    g.moveTo(m[0], m[1]);
    g.lineTo(k[0], k[1]);
    g.strokeStyle = gaya.warna;
    g.lineWidth = 3 * skala;
    g.stroke();
    g.beginPath();
    g.moveTo(k[0], k[1]);
    g.lineTo(k[0] - kepala * Math.cos(sudut - 0.45), k[1] - kepala * Math.sin(sudut - 0.45));
    g.lineTo(k[0] - kepala * Math.cos(sudut + 0.45), k[1] - kepala * Math.sin(sudut + 0.45));
    g.closePath();
    g.fillStyle = gaya.warna;
    g.fill();
  };
  g.save();
  g.lineJoin = 'round';
  for (const z of p.areaLain) zona(z, GAYA.areaLain);
  for (const k of p.kaki) if (k.zonaKeluar) zona(k.zonaKeluar, GAYA.zonaKeluar);
  if (!tanpaMarka) for (const k of p.kaki) zona(k.zonaAntrean, GAYA.zonaAntrean);
  for (const k of p.kaki) if (k.garisMasuk) garis(k.garisMasuk, GAYA.garisMasuk);
  for (const k of p.kaki) garis(k.garisBerhenti, GAYA.garisBerhenti, kedip);
  g.restore();
}

/** Garis penanda aktif yang arahnya terbalik (untuk peringatan di panel live). Tanpa ukuran video: hanya norm 0..1. */
export function pesanArahTerbalikLive(p: PenandaLive | null | undefined): string[] {
  if (!p) return [];
  const hasil: string[] = [];
  for (const k of p.kaki) {
    if (arahGaris(k.garisBerhenti, k.zonaAntrean, 'berhenti') === 'terbalik')
      hasil.push(
        `Arah garis berhenti kaki "${k.nama}" terbalik: kendaraan keluar tidak akan dihitung.`,
      );
    if (k.garisMasuk && arahGaris(k.garisMasuk, k.zonaAntrean, 'masuk') === 'terbalik')
      hasil.push(
        `Arah garis masuk kaki "${k.nama}" terbalik: kendaraan masuk antrean tidak akan dihitung.`,
      );
  }
  return hasil;
}
