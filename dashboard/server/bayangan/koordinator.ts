/**
 * Koordinator lampu bayangan (S7 plan simpang): SATU instans `MesinBayangan` untuk simpang yang sedang live, di proses
 * server. Menyala otomatis bersama live simpang dan mati bersamanya (dicek tiap tick). Tidak memakai gerbang tugas
 * berat, tidak mengendalikan lampu nyata, tidak membuka frame. Tanpa alamat CCTV.
 *
 * Masukan: kait sampel per frame dari sesi kamera live simpang (`teeSampel` di perakitan koleksi): `hitungan.masuk`
 * kumulatif -> selisih (turun = sesi baru, selisih = nilai baru; sama seperti `PenulisSampel`), hanya bila kamera punya
 * penanda. Kesehatan kamera = umur frame terakhir (jam dinding). Tick simulasi 1 Hz bilangan bulat (`setInterval`);
 * tick yang terlewat (loop sibuk) tidak dikejar, kedatangan tetap terkumpul.
 */
import type { HitunganLive } from '../deteksi/kontrak-live';
import type { KaitSampel, MasukanSampel } from '../sampel/penulis';
import {
  type BayanganPantau,
  bayanganMati,
  type KakiMasukan,
  susunBayangan,
  teksSpanduk,
} from './kontrak';
import { type BarisKeputusan, barisDariMesin } from './log-keputusan';
import { MesinBayangan, type ParamBayangan, statusKamera } from './mesin';

/** Baris log keputusan ditulis per batch tiap sekian detik (pindah fase jarang: ~3/menit; sisa ditulis saat berhenti). */
export const JEDA_TULIS_KEPUTUSAN_S = 30;

const URUT_ARAH = ['U', 'T', 'S', 'B'];

export interface KakiSimpangBayangan {
  arah: string | null;
  kameraId: string;
}

/** Status live simpang yang dibutuhkan bayangan (tanpa alamat kamera). */
export interface AktifBayangan {
  simpangId: string;
  /** Cap mulai live (beda = sesi live baru = instans baru). */
  mulai?: string | null;
  /** Batas kamera server (untuk teks alasan). */
  kameraMaks?: number | null;
  /** Kaki yang tidak dijalankan koleksi live (mis. `BATAS_KAMERA`). */
  dilewati?: Array<{ kameraId: string; alasan: string }>;
}

export interface DepKoordinator {
  /** Simpang yang sedang live (atau null). */
  aktif(): AktifBayangan | null;
  /** Kaki simpang (arah + kamera) atau null bila simpang tidak ada. */
  ambilKaki(simpangId: string): KakiSimpangBayangan[] | null;
  namaKamera?(kameraId: string): string | null;
  param(): ParamBayangan;
  sekarang(): number;
  /** Jadwalkan fn tiap ms; kembalikan penghenti. */
  jadwal(fn: () => void, ms: number): () => void;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  /** Tulis batch log keputusan (L2). Galat ditelan koordinator (dicatat lewat `log`, tanpa isi baris). */
  simpanKeputusan?(baris: BarisKeputusan[]): void;
}

interface KeadaanKamera {
  masukTerakhir: number | null;
  tertunda: number;
  frameMs: number | null;
  adaPenanda: boolean | null;
}

interface Instans {
  simpangId: string;
  tanda: string;
  kaki: Array<{ arah: string; kameraId: string }>;
  kameraIds: Set<string>;
  mesin: MesinBayangan;
  param: ParamBayangan;
  mulaiMs: number;
  /** kameraId -> teks alasan tidak dijalankan (diperbarui tiap sinkron). */
  dilewati: Map<string, string>;
}

const kunciAktif = (a: AktifBayangan) => `${a.simpangId}|${a.mulai ?? ''}`;

/** Teks alasan kaki yang tidak dijalankan koleksi live. */
export function teksDilewati(alasan: string, kameraMaks: number | null | undefined): string {
  if (alasan === 'BATAS_KAMERA')
    return kameraMaks ? `batas kamera server ${kameraMaks}` : 'batas kamera server';
  return `tidak ikut live simpang (${alasan})`;
}

/** Kaki berarah U/T/S/B (arah ganda: urutan pertama), diurutkan U, T, S, B = urutan fase. */
export function kakiFase(kaki: KakiSimpangBayangan[]): Array<{ arah: string; kameraId: string }> {
  const per = new Map<string, string>();
  for (const k of kaki)
    if (k.arah && URUT_ARAH.includes(k.arah) && !per.has(k.arah)) per.set(k.arah, k.kameraId);
  return URUT_ARAH.flatMap((a) =>
    per.has(a) ? [{ arah: a, kameraId: per.get(a) as string }] : [],
  );
}

export class KoordinatorBayangan {
  private inst: Instans | null = null;
  private readonly kamera = new Map<string, KeadaanKamera>();
  private henti: (() => void) | null = null;
  /** Kunci live (simpang|mulai) yang diketahui tanpa kaki berarah: tick tidak dijadwalkan ulang terus-menerus. */
  private tanpaKaki: string | null = null;
  /** Baris log keputusan yang belum ditulis dan detik simulasi penulisan terakhir. */
  private penyanggaKeputusan: BarisKeputusan[] = [];
  private tulisTerakhirS = 0;

  constructor(private readonly dep: DepKoordinator) {}

  /** Untuk tes/diagnosis. */
  get instans(): Readonly<Instans> | null {
    return this.inst;
  }

  get berjalan(): boolean {
    return this.henti !== null;
  }

  /** Jumlah kamera yang diingat (untuk tes: map dipangkas). */
  get jumlahKamera(): number {
    return this.kamera.size;
  }

  /** Dari kait sampel tiap frame sesi kamera live simpang. */
  catat(
    kameraId: string,
    waktuMs: number,
    hitungan: Pick<HitunganLive, 'masuk' | 'adaPenanda'>,
  ): void {
    this.pastikanJalan();
    // Kamera di luar instans berjalan diabaikan (map tetap kecil).
    if (this.inst && !this.inst.kameraIds.has(kameraId)) return;
    let st = this.kamera.get(kameraId);
    if (!st) {
      st = { masukTerakhir: null, tertunda: 0, frameMs: null, adaPenanda: null };
      this.kamera.set(kameraId, st);
    }
    const kini = Number.isFinite(hitungan.masuk) ? Math.max(0, hitungan.masuk) : 0;
    const lalu = st.masukTerakhir ?? 0;
    const d = kini >= lalu ? kini - lalu : kini;
    st.masukTerakhir = kini;
    st.frameMs = waktuMs;
    st.adaPenanda = Boolean(hitungan.adaPenanda);
    if (st.adaPenanda) st.tertunda += d;
  }

  /** Sesi kamera berhenti: hitungan kumulatif sesi berikutnya mulai dari 0. Umur frame tetap (jadi "putus"). */
  selesai(kameraId: string): void {
    const st = this.kamera.get(kameraId);
    if (st) st.masukTerakhir = null;
  }

  /** Mulai tick 1 Hz bila belum (dipanggil dari kait sampel dan dari endpoint pantau). */
  pastikanJalan(): void {
    if (this.henti) return;
    const a = this.dep.aktif();
    if (!a || this.tanpaKaki === kunciAktif(a)) return;
    this.henti = this.dep.jadwal(() => this.tick(), 1000);
  }

  private hentiTick(): void {
    this.henti?.();
    this.henti = null;
  }

  /** Buang instans dan semua keadaan kamera (live berikutnya mulai dari "belum", bukan sisa "sehat"). */
  private akhiri(): void {
    this.tulisKeputusan();
    this.tulisTerakhirS = 0;
    if (this.inst) this.dep.log?.('bayangan: selesai', { simpangId: this.inst.simpangId });
    this.inst = null;
    this.kamera.clear();
  }

  /** Hentikan tick dan buang instans. */
  hentikan(): void {
    this.hentiTick();
    this.akhiri();
    this.tanpaKaki = null;
  }

  /** Samakan instans dengan live simpang: buat, ganti (simpang/kaki/sesi berubah), atau buang. */
  sinkron(): Instans | null {
    const a = this.dep.aktif();
    if (!a) {
      this.akhiri();
      this.tanpaKaki = null;
      return null;
    }
    const kunci = kunciAktif(a);
    const kaki = kakiFase(this.dep.ambilKaki(a.simpangId) ?? []);
    if (kaki.length === 0) {
      this.akhiri();
      this.tanpaKaki = kunci;
      return null;
    }
    this.tanpaKaki = null;
    const dilewati = new Map(
      (a.dilewati ?? []).map((d) => [d.kameraId, teksDilewati(d.alasan, a.kameraMaks)] as const),
    );
    const tanda = `${kunci}|${kaki.map((k) => `${k.arah}:${k.kameraId}`).join(',')}`;
    if (this.inst?.tanda === tanda) {
      this.inst.dilewati = dilewati;
      return this.inst;
    }
    this.akhiri();
    const param = this.dep.param();
    this.inst = {
      simpangId: a.simpangId,
      tanda,
      kaki,
      kameraIds: new Set(kaki.map((k) => k.kameraId)),
      mesin: new MesinBayangan(kaki.length, param),
      param,
      mulaiMs: this.dep.sekarang(),
      dilewati,
    };
    this.dep.log?.('bayangan: mulai', { simpangId: a.simpangId, kaki: kaki.length });
    return this.inst;
  }

  private masukanKaki(inst: Instans, sekarang: number): KakiMasukan[] {
    return inst.kaki.map((k) => {
      const st = this.kamera.get(k.kameraId);
      const dilewati = inst.dilewati.get(k.kameraId) ?? null;
      const umur = st?.frameMs != null ? Math.max(0, sekarang - st.frameMs) : null;
      return {
        arah: k.arah,
        kameraId: k.kameraId,
        nama: this.dep.namaKamera?.(k.kameraId) ?? null,
        kamera: dilewati ? 'dilewati' : statusKamera(umur, inst.param.putusS),
        adaPenanda: st?.adaPenanda ?? null,
        alasanDilewati: dilewati,
      };
    });
  }

  /** Satu tick 1 detik. */
  tick(): void {
    try {
      const inst = this.sinkron();
      if (!inst) {
        this.hentiTick();
        return;
      }
      const kaki = this.masukanKaki(inst, this.dep.sekarang());
      const datang = inst.kaki.map((k) => {
        const st = this.kamera.get(k.kameraId);
        if (!st) return 0;
        const d = st.tertunda;
        st.tertunda = 0;
        return d;
      });
      const h = inst.mesin.langkah({ datang, status: kaki.map((k) => k.kamera) });
      if (h.pindah && this.dep.simpanKeputusan) {
        const baris = barisDariMesin(
          inst.simpangId,
          this.dep.sekarang(),
          inst.mesin,
          kaki,
          teksSpanduk(inst.mesin, kaki),
        );
        if (baris) this.penyanggaKeputusan.push(baris);
      }
      if (inst.mesin.detik - this.tulisTerakhirS >= JEDA_TULIS_KEPUTUSAN_S) {
        this.tulisTerakhirS = inst.mesin.detik;
        this.tulisKeputusan();
      }
    } catch (e) {
      this.dep.log?.('bayangan: galat tick', {
        galat: (e instanceof Error ? e.message : String(e)).slice(0, 200),
      });
    }
  }

  /** Tulis penyangga log keputusan. Kegagalan tulis tidak boleh mengganggu live: dicatat tanpa isi/URL, baris dibuang. */
  private tulisKeputusan(): void {
    if (!this.penyanggaKeputusan.length) return;
    const batch = this.penyanggaKeputusan;
    this.penyanggaKeputusan = [];
    try {
      this.dep.simpanKeputusan?.(batch);
    } catch (e) {
      this.dep.log?.('bayangan: gagal menulis log keputusan', {
        baris: batch.length,
        galat: (e instanceof Error ? e.message : String(e)).slice(0, 200),
      });
    }
  }

  /** Potret untuk endpoint pantau simpang `simpangId`. */
  potret(simpangId: string): BayanganPantau {
    const a = this.dep.aktif();
    if (!a)
      return bayanganMati(
        'Live simpang tidak berjalan. Lampu simulasi menyala otomatis bersama live simpang.',
      );
    if (a.simpangId !== simpangId)
      return bayanganMati(
        'Simpang lain sedang dipantau. Lampu simulasi hanya untuk simpang yang live.',
      );
    // Periksa ulang kaki (mis. baru diatur di Kelola simpang) lalu pastikan tick berjalan.
    const inst = this.sinkron();
    if (!inst)
      return bayanganMati('Simpang ini belum punya kaki berarah (Utara/Timur/Selatan/Barat).');
    this.pastikanJalan();
    return susunBayangan(inst.mesin, this.masukanKaki(inst, this.dep.sekarang()), inst.param);
  }
}

/** Kait sampel yang meneruskan ke penulis sampel DAN koordinator bayangan. Galat bayangan ditelan. */
export function teeSampel(
  asli: KaitSampel | undefined,
  bayangan: () => Pick<KoordinatorBayangan, 'catat' | 'selesai'>,
): KaitSampel {
  return {
    catat(m: MasukanSampel) {
      try {
        asli?.catat(m);
      } finally {
        try {
          bayangan().catat(m.kameraId, m.waktuMs, m.hitungan);
        } catch {
          /* bayangan tidak boleh mengganggu sesi live */
        }
      }
    },
    selesai(kameraId: string) {
      try {
        asli?.selesai(kameraId);
      } finally {
        try {
          bayangan().selesai(kameraId);
        } catch {
          /* abaikan */
        }
      }
    },
  };
}
