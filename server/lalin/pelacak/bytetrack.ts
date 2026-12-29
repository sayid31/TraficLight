/**
 * Pelacak ByteTrack (ditulis ulang dari algoritma di paper, bukan salinan kode Ultralytics).
 *
 * Ide: asosiasi dua tahap. Tahap 1 mencocokkan track dengan deteksi skor tinggi (IoU, penugasan optimal). Tahap 2
 * mencocokkan track yang belum cocok dengan deteksi skor rendah, supaya objek yang tertutup/buram tidak langsung
 * hilang. Track baru hanya lahir dari deteksi skor tinggi yang tak cocok. Murni TypeScript, deterministik.
 *
 * Keputusan: pelacakan TIDAK per kelas (kelas track = kelas deteksi terakhir yang cocok), mengikuti perilaku
 * umum ByteTrack. ID berurutan mulai 1 per instans.
 *
 * Disamakan dengan BYTETracker Ultralytics 8.4.210 (pembanding Python, diukur di uji kesetaraan 3e):
 *   - penugasan setara `lap.lapjv(cost_limit)` (lihat `cocokkan`);
 *   - hanya track terlacak/hilang yang diprediksi Kalman (track baru belum terkonfirmasi tidak);
 *   - deteksi berlebar/tinggi 0 diabaikan;
 *   - akhir frame: track terlacak vs hilang yang hampir sama (IoU > 0,85) = duplikat, yang lebih muda dibuang;
 *   - track hilang yang melewati buffer ditandai dihapus tetapi masih bisa dicocokkan pada SATU frame berikutnya
 *     (urutan pembukuan ByteTrack asli); track yang pernah ditandai dihapus langsung dibuang bila hilang lagi.
 */

import { cocokkan } from './hungarian';
import { type KeadaanKalman, type Kotak, keadaanKotak, koreksi, mulai, prediksi } from './kalman';

export type { Kotak } from './kalman';

export interface Deteksi {
  kotak: Kotak; // xyxy, piksel
  skor: number;
  kelas: string;
}

export interface TrackAktif {
  id: number;
  kotak: Kotak;
  skor: number;
  kelas: string;
  /** Jumlah frame sejak track dibuat (frame pembuatan = 1). */
  umur: number;
}

export type StatusTrack = 'baru' | 'terlacak' | 'hilang' | 'dihapus';

export interface KonfigByteTrack {
  /** Nama mengikuti riset/asset/bytetrack_padat.yaml. */
  trackHighThresh: number;
  trackLowThresh: number;
  newTrackThresh: number;
  trackBuffer: number;
  /** Batas biaya (1 - IoU) tahap 1. */
  matchThresh: number;
  /** Bila true, IoU dikali skor deteksi pada tahap 1 dan track belum terkonfirmasi. */
  fuseScore: boolean;
  /** Batas biaya tahap 2 (deteksi skor rendah). */
  matchThreshRendah: number;
  /** Batas biaya untuk track belum terkonfirmasi. */
  matchThreshBaru: number;
  /** Laju frame sumber; track_buffer diskalakan frameRate/30. */
  frameRate: number;
}

export const KONFIG_BYTETRACK_PADAT: Readonly<KonfigByteTrack> = {
  trackHighThresh: 0.1,
  trackLowThresh: 0.05,
  newTrackThresh: 0.1,
  trackBuffer: 30,
  matchThresh: 0.9,
  fuseScore: false,
  matchThreshRendah: 0.5,
  matchThreshBaru: 0.7,
  frameRate: 30,
};

interface Track {
  id: number;
  status: StatusTrack;
  kalman: KeadaanKalman;
  skor: number;
  kelas: string;
  frameMulai: number;
  frameTerakhir: number;
  /** Frame saat track hilang ditandai dihapus (melewati buffer); undefined = belum pernah. */
  dihapusPada?: number;
}

/** Batas jarak IoU (1 - IoU) untuk duplikat terlacak vs hilang, seperti `remove_duplicate_stracks`. */
const JARAK_DUPLIKAT = 0.15;

export function iou(a: Kotak, b: Kotak): number {
  const iw = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const ih = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (iw <= 0 || ih <= 0) return 0;
  const inter = iw * ih;
  const luasA = Math.max(0, a[2] - a[0]) * Math.max(0, a[3] - a[1]);
  const luasB = Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const uni = luasA + luasB - inter;
  return uni > 0 ? inter / uni : 0;
}

export class ByteTrack {
  readonly konfig: KonfigByteTrack;
  private tracks: Track[] = [];
  private idBerikut = 1;
  private frame = 0;
  private sudahMulai = false;

  constructor(konfig: Partial<KonfigByteTrack> = {}) {
    this.konfig = { ...KONFIG_BYTETRACK_PADAT, ...konfig };
  }

  /** Frame maksimum sebuah track boleh hilang sebelum dihapus. */
  get batasHilang(): number {
    return Math.max(1, Math.round((this.konfig.frameRate / 30) * this.konfig.trackBuffer));
  }

  /** Track yang masih disimpan (terlacak, hilang, baru), untuk diagnostik. */
  get jumlahTrackTersimpan(): number {
    return this.tracks.length;
  }

  reset(): void {
    this.tracks = [];
    this.idBerikut = 1;
    this.frame = 0;
    this.sudahMulai = false;
  }

  /**
   * `remove_duplicate_stracks`: pasangan (terlacak/baru, hilang) dengan jarak IoU < 0,15 dianggap objek sama;
   * yang umurnya (frame terakhir - frame mulai) lebih pendek dibuang (seri: yang terlacak dibuang).
   */
  private buangDuplikat(): void {
    const aktif = this.tracks.filter((t) => t.status === 'terlacak' || t.status === 'baru');
    const hilang = this.tracks.filter((t) => t.status === 'hilang');
    if (!aktif.length || !hilang.length) return;
    const buang = new Set<Track>();
    for (const p of aktif) {
      const kp = keadaanKotak(p.kalman);
      for (const q of hilang) {
        if (1 - iou(kp, keadaanKotak(q.kalman)) >= JARAK_DUPLIKAT) continue;
        const umurP = p.frameTerakhir - p.frameMulai;
        const umurQ = q.frameTerakhir - q.frameMulai;
        buang.add(umurP > umurQ ? q : p);
      }
    }
    if (buang.size) this.tracks = this.tracks.filter((t) => !buang.has(t));
  }

  /**
   * Proses satu frame. `seq` opsional: nomor frame sumber (naik; dipakai untuk menghitung lama hilang). Tanpa `seq`,
   * nomor bertambah satu per panggilan. Mengembalikan track aktif (terkonfirmasi dan cocok pada frame ini).
   */
  perbarui(deteksi: readonly Deteksi[], seq?: number): TrackAktif[] {
    const k = this.konfig;
    const pertama = !this.sudahMulai;
    this.sudahMulai = true;
    this.frame = seq ?? this.frame + 1;
    const frame = this.frame;

    const tinggi: Deteksi[] = [];
    const rendah: Deteksi[] = [];
    for (const d of deteksi) {
      if (!(d.kotak[2] - d.kotak[0] > 0 && d.kotak[3] - d.kotak[1] > 0)) continue;
      if (d.skor >= k.trackHighThresh) tinggi.push(d);
      else if (d.skor > k.trackLowThresh) rendah.push(d);
    }

    // Kolam = terlacak dulu lalu hilang (urutan joint_stracks); hanya kolam yang diprediksi.
    const kolam = [
      ...this.tracks.filter((t) => t.status === 'terlacak'),
      ...this.tracks.filter((t) => t.status === 'hilang'),
    ];
    const belumKonfirmasi = this.tracks.filter((t) => t.status === 'baru');
    for (const t of kolam) t.kalman = prediksi(t.kalman, t.status !== 'terlacak');

    const cocokkanDengan = (trs: Track[], dets: Deteksi[], ambang: number, fuse: boolean) => {
      const biaya = trs.map((t) => {
        const kt = keadaanKotak(t.kalman);
        return dets.map((d) => {
          const v = iou(kt, d.kotak);
          return 1 - (fuse ? v * d.skor : v);
        });
      });
      return cocokkan(biaya, ambang, trs.length, dets.length);
    };

    const perbaruiTrack = (t: Track, d: Deteksi) => {
      t.kalman = koreksi(t.kalman, d.kotak);
      t.skor = d.skor;
      t.kelas = d.kelas;
      t.frameTerakhir = frame;
      t.status = 'terlacak';
    };

    // Tahap 1.
    const a1 = cocokkanDengan(kolam, tinggi, k.matchThresh, k.fuseScore);
    for (const [i, j] of a1.pasangan) perbaruiTrack(kolam[i] as Track, tinggi[j] as Deteksi);
    const tinggiSisa = a1.kolomTakCocok.map((j) => tinggi[j] as Deteksi);

    // Tahap 2: track berstatus terlacak yang belum cocok vs deteksi skor rendah.
    const sisaTerlacak = a1.barisTakCocok
      .map((i) => kolam[i] as Track)
      .filter((t) => t.status === 'terlacak');
    const a2 = cocokkanDengan(sisaTerlacak, rendah, k.matchThreshRendah, false);
    for (const [i, j] of a2.pasangan) perbaruiTrack(sisaTerlacak[i] as Track, rendah[j] as Deteksi);
    for (const i of a2.barisTakCocok) (sisaTerlacak[i] as Track).status = 'hilang';

    // Track belum terkonfirmasi vs deteksi tinggi yang tersisa.
    const a3 = cocokkanDengan(belumKonfirmasi, tinggiSisa, k.matchThreshBaru, k.fuseScore);
    for (const [i, j] of a3.pasangan)
      perbaruiTrack(belumKonfirmasi[i] as Track, tinggiSisa[j] as Deteksi);
    for (const i of a3.barisTakCocok) (belumKonfirmasi[i] as Track).status = 'dihapus';

    // Track baru dari deteksi tinggi yang tetap tak cocok.
    for (const j of a3.kolomTakCocok) {
      const d = tinggiSisa[j] as Deteksi;
      if (d.skor < k.newTrackThresh) continue;
      this.tracks.push({
        id: this.idBerikut++,
        // Pada frame pertama track langsung terkonfirmasi (seperti ByteTrack asli).
        status: pertama ? 'terlacak' : 'baru',
        kalman: mulai(d.kotak),
        skor: d.skor,
        kelas: d.kelas,
        frameMulai: frame,
        frameTerakhir: frame,
      });
    }

    // Track hilang yang melewati buffer: tandai dihapus (masih ikut kolam satu frame lagi, seperti ByteTrack asli
    // yang membuangnya dari daftar hilang baru pada pembukuan frame berikutnya).
    const batas = this.batasHilang;
    for (const t of this.tracks) {
      if (t.status === 'hilang' && t.dihapusPada === undefined && frame - t.frameTerakhir > batas)
        t.dihapusPada = frame;
    }
    // Buang: dihapus; hilang yang sudah ditandai dihapus pada frame sebelumnya (termasuk yang pernah hidup lagi).
    this.tracks = this.tracks.filter(
      (t) =>
        t.status !== 'dihapus' &&
        !(t.status === 'hilang' && t.dihapusPada !== undefined && t.dihapusPada < frame),
    );
    this.buangDuplikat();

    return this.tracks
      .filter((t) => t.status === 'terlacak' && t.frameTerakhir === frame)
      .sort((a, b) => a.id - b.id)
      .map((t) => ({
        id: t.id,
        kotak: keadaanKotak(t.kalman),
        skor: t.skor,
        kelas: t.kelas,
        umur: frame - t.frameMulai + 1,
      }));
  }
}
