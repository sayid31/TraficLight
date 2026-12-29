/**
 * Koleksi live simpang (S4 plan `plan/2026-12-09-simpang-layar-pantau.md`): satu `PengelolaLive` per kamera, dimulai
 * dan dihentikan per SIMPANG (semua kaki berarah sekaligus). Live satu kamera (halaman kamera, `pengelolaLive()`)
 * tetap terpisah dan tidak berubah.
 *
 * Aturan:
 *  - Hanya SATU simpang aktif. Simpang yang sama = bergabung. Simpang lain ditolak `SIMPANG_LAIN_AKTIF`, kecuali
 *    super-admin dengan `ganti: true`: kamera dan alamat simpang BARU diperiksa dulu; bila ditolak, simpang lama
 *    tetap berjalan; bila lolos, grup lama dihentikan lalu grup baru dimulai.
 *  - Live satu kamera BIASA yang berjalan menolak simpang (`LIVE_KAMERA_AKTIF`). Sesi satu kamera "video saja"
 *    (`tanpaDeteksi`, kamera di luar simpang; keputusan pemilik 29 Des 2026) TIDAK menunda simpang; bila kameranya
 *    sama dengan kamera simpang, sesi itu dicabut dan penontonnya dialihkan menjadi penonton tile simpang. Sebaliknya
 *    pengelola satu kamera menolak kamera bagian simpang / sumber rekaman selagi simpang aktif (`SIMPANG_AKTIF`, lewat
 *    `periksaAwal` di perakitan bawaan; kamera simpang ditonton lewat sesi simpang) dan kunci kamera bergrup.
 *  - Hanya kaki BERARAH (U/T/S/B) yang dipantau (PTZ tanpa arah tidak masuk anggaran). Maks `kameraMaks` kamera
 *    (env DETEKSI_KAMERA_MAKS; bawaan DML 4, CPU 1 menurut penyedia AKTUAL kolam). Tanpa daftar pilihan: kaki
 *    pertama menurut `urutan` dipakai, sisanya dilaporkan `dilewati` (alasan `BATAS_KAMERA`; bergilir belum dibuat).
 *    Dengan `kameraIds`: semua harus kaki berarah simpang itu (`KAMERA_BUKAN_SIMPANG`) dan tidak melebihi batas.
 *  - Alamat tiap kamera divalidasi ulang (`validasiAlamat`, SSRF) SEBELUM sesi apa pun dimulai; satu gagal = semua
 *    ditolak `HOST_DILARANG` (pesan hanya id kamera, tanpa alamat). Tiap sesi juga memvalidasi ulang saat
 *    menyambung (dep `validasiAlamat` pengelola).
 *  - Penolakan SAAT MULAI (kunci kamera, gerbang tugas berat, kamera tidak ada) bersifat semua-atau-tidak: kamera
 *    yang sudah dimulai dihentikan lagi. Kegagalan per kamera SETELAH berjalan (sumber, privasi, model) TIDAK
 *    menghentikan kamera lain; kamera itu tampil `gagal`/`berhenti` di status.
 *  - Anggaran FPS: `fpsTotal` (env DETEKSI_FPS_TOTAL; bawaan DML 20, CPU 4) dibagi rata ke kamera yang sedang
 *    berjalan, dibatasi `fpsMaks` (DETEKSI_FPS_MAKS); dibaca ulang tiap frame oleh pengelola. Di bawah 3 FPS per
 *    kamera = `peringatanAnggaran`.
 *  - Penonton jangkar: tiap sesi kamera dipegang satu klien internal (tanpa gambar) selama SEWA (bawaan 2 menit,
 *    diperpanjang HANYA oleh `perpanjang` = `GET /live-simpang`). Sewa habis = jangkar dilepas; tanpa penonton lain
 *    sesi kamera berhenti sendiri setelah `batasTanpaKlienMs` pengelola (bawaan 30 detik). `perpanjang` memasang
 *    lagi jangkar pada sesi yang masih berjalan. Ini mencegah live simpang lupa dimatikan berjalan selamanya.
 *  - Mulai/henti berurutan dengan batas waktu (`batasOperasiMs`, bawaan 120 detik; operasi macet ditolak
 *    `LIVE_SIBUK` dan tidak menahan rantai). Henti yang macet melewati `batasHentiMs` (bawaan 75 detik) memicu
 *    `paksaBersihkan` (kolam Worker ditutup paksa, kunci grup dilepas).
 * Modul ini tidak mengimpor basis data/ONNX/ffmpeg: semuanya lewat `DepKoleksi` (palsu di tes).
 */
import type { PesanServer } from './kontrak-live';
import type { ProviderOrt } from './mesin-ort';
import {
  GalatLive,
  type KlienLive,
  type KonteksLive,
  type PengelolaLive,
  type PenontonDicabut,
} from './pengelola';
import { ukurAktif, ukurGlobal } from './ukur';

const PERAN_SUPER_ADMIN = 'super-admin';
export const SEWA_SIMPANG_MS = 120_000;
export const LANTAI_FPS_KAMERA = 3;
/** Batas satu operasi mulai/henti (validasi alamat + henti grup lama + mulai). */
export const BATAS_OPERASI_MS = 120_000;
/**
 * Batas henti grup sebelum pembersihan paksa. Di atas batas muat Worker (60 detik, `detektor.ts`) supaya muat DML
 * pertama (kompilasi shader) yang sedang ditunggu sesi tidak memicu pembersihan paksa palsu.
 */
export const BATAS_HENTI_MS = 75_000;

/** Token batal per operasi: diset saat operasi melewati batas waktu `serial`. */
interface TokenOperasi {
  batal: boolean;
}

export interface KakiKoleksi {
  kameraId: string;
  arah: string | null;
  urutan: number;
}

export interface SimpangKoleksi {
  id: string;
  nama: string;
  kaki: KakiKoleksi[];
}

export interface KonfigKoleksi {
  /** null = bawaan menurut penyedia (dml 4, cpu 1). */
  kameraMaks: number | null;
  /** null = bawaan menurut penyedia (dml 20, cpu 4). */
  fpsTotal: number | null;
  /** DETEKSI_FPS_MAKS (batas per kamera). */
  fpsMaks: number;
  /** DETEKSI_SIMPANG_VIDEO: `mse` (bawaan) = kamera simpang memakai video langsung; `rgb` = hanya JPEG (perilaku lama). */
  videoSimpang?: 'rgb' | 'mse';
  /** DETEKSI_SIMPANG_MSE_MAKS dibaca apa adanya; angka <1 atau tak valid = `MSE_MAKS_BAWAAN` (`mseMaksEfektif`). */
  mseMaks?: number;
}

/** Bawaan jumlah kamera MSE per sesi simpang (maks kamera simpang). Jumlah kamera sesi sudah dibatasi `kameraMaks`. */
export const MSE_MAKS_BAWAAN = 4;

/** Jumlah kamera MSE yang diizinkan: 0 bila mode rgb; selain itu `mseMaks` (bilangan bulat >= 1) atau bawaan. */
export function mseMaksEfektif(k: Pick<KonfigKoleksi, 'videoSimpang' | 'mseMaks'>): number {
  if (k.videoSimpang !== 'mse') return 0;
  const n = Math.floor(k.mseMaks as number);
  return Number.isFinite(n) && n >= 1 ? n : MSE_MAKS_BAWAAN;
}

export interface DepKoleksi {
  ambilSimpang(id: string): SimpangKoleksi | null;
  /** Pengelola baru untuk satu kamera simpang (kunci bergrup, detektor bersama, `fpsMaksDinamis`). */
  buatPengelola(
    kameraId: string,
    simpangId: string,
    fpsMaksDinamis: () => number,
    /** `mse` = kamera ini memakai video langsung (sesi bermode mse; penonton tile boleh meminta mse). */
    opsi?: { mse?: boolean },
  ): PengelolaLive;
  /** Validasi ulang alamat kamera (SSRF). Melempar bila tidak diizinkan. */
  validasiAlamat(kameraId: string): Promise<void>;
  /** Penyedia aktual kolam bila sudah dimuat; selain itu penyedia yang diminta (env). */
  provider(): ProviderOrt;
  /** Sesi live satu kamera yang berjalan (nama aman, tanpa alamat), atau null. */
  liveSatuAktif(): { kameraId: string; nama: string | null; tanpaDeteksi?: boolean } | null;
  /** Pengelola live satu kamera (untuk mengalihkan sesi video-saja menjadi penonton simpang), atau null. */
  pengelolaSatu?(): PengelolaLive | null;
  konfig(): KonfigKoleksi;
  sekarang?(): number;
  sewaMs?: number;
  batasOperasiMs?: number;
  batasHentiMs?: number;
  /** Pembersihan paksa bila henti macet: tutup paksa kolam Worker, lepas kunci grup simpang. */
  paksaBersihkan?(simpangId: string): void | Promise<void>;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

export interface OpsiMulaiSimpang {
  ganti?: unknown;
  kameraIds?: unknown;
}

/** Klien internal yang menjaga sesi kamera hidup selama sewa. Tanpa gambar (selalu "sibuk"), simpan status terakhir. */
class KlienJangkar implements KlienLive {
  status: Extract<PesanServer, { t: 'status' }> | null = null;
  galat: { kode: string; pesan: string } | null = null;
  constructor(private readonly hidup: () => boolean) {}
  kirim(p: PesanServer): void {
    if (p.t === 'status') this.status = p;
    else if (p.t === 'galat') this.galat = { kode: p.kode, pesan: p.pesan };
  }
  tutup(): void {}
  tersambung(): boolean {
    return this.hidup();
  }
  sibuk(): boolean {
    return true; // tidak pernah menerima frame/JPEG: penonton jangkar hanya butuh status
  }
}

/**
 * Pembungkus penonton tile (Layar pantau, S6): meneruskan pesan ke sambungan WebSocket asli, tetapi dianggap
 * putus begitu sewa simpang habis atau simpang berganti. Jadi penonton tile TIDAK memperpanjang hidup live simpang:
 * sewa tetap hanya diperpanjang `GET /live-simpang`. `kirimBiner` hanya ada bila sambungan asli punya (mode mse).
 */
class KlienTile implements KlienLive {
  readonly kirimTeks?: (teks: string) => void;
  readonly kirimBiner?: (data: Uint8Array) => void;
  constructor(
    private readonly asli: KlienLive,
    private readonly hidup: () => boolean,
    private readonly simpang: { id: string; nama: string },
  ) {
    if (asli.kirimBiner) this.kirimBiner = (d) => asli.kirimBiner?.(d);
    // Siaran teks mentah (JSON sudah jadi) tidak membawa `simpang`: sisipkan untuk pesan status.
    if (asli.kirimTeks)
      this.kirimTeks = (t) =>
        asli.kirimTeks?.(t.startsWith('{"t":"status"') ? this.sisipTeks(t) : t);
  }
  private sisipTeks(t: string): string {
    try {
      return JSON.stringify({ ...JSON.parse(t), simpang: this.simpang });
    } catch {
      return t;
    }
  }
  kirim(p: PesanServer): void {
    this.asli.kirim(p.t === 'status' ? { ...p, simpang: this.simpang } : p);
  }
  tutup(): void {
    this.asli.tutup();
  }
  tersambung(): boolean {
    return this.hidup() && this.asli.tersambung();
  }
  sibuk(): boolean {
    return this.asli.sibuk?.() ?? false;
  }
}

/** Hasil `tonton`: pengelola kamera + klien pembungkus (dipakai sambungan untuk melepas). */
export interface TontonSimpang {
  pengelola: PengelolaLive;
  klien: KlienLive;
}

interface KameraKoleksi {
  kameraId: string;
  arah: string | null;
  pengelola: PengelolaLive;
  jangkar: KlienJangkar;
  /** Kamera ini ditetapkan memakai video langsung (mse); selain itu tile JPEG. */
  mse: boolean;
}

interface Aktif {
  simpangId: string;
  nama: string;
  mulaiMs: number;
  konteks: KonteksLive;
  kamera: Map<string, KameraKoleksi>;
  dilewati: Array<{ kameraId: string; arah: string | null; alasan: string }>;
  sewaSampai: number;
}

export interface StatusKameraKoleksi {
  kameraId: string;
  arah: string | null;
  keadaan: string;
  /** Sesi kamera ini sudah berhenti (kamera lain bisa tetap berjalan). */
  berhenti: boolean;
  /** Sesi kamera ini berhenti karena galat (detail di `galat`). */
  gagal: boolean;
  fps: number;
  peringatanFps: boolean;
  percobaanSambung: number;
  /** Mode video kamera ini: `mse` (video langsung; tile boleh meminta) atau `jpeg` (tile JPEG kecil; tidak ada = jpeg). */
  video?: 'mse' | 'jpeg';
  /** HANYA super-admin: statistik aliran video (kamera bermode mse). */
  statistikVideo?: {
    penontonMse: number;
    fpsSumber: number | null;
    kbpsKlien: number | null;
    encodeUlang: boolean | null;
    encodeAktif: boolean | null;
  };
  /** Penonton nyata (tanpa jangkar internal). */
  penonton: number;
  pesan?: string;
  galat?: { kode: string; pesan: string };
}

export interface StatusKoleksi {
  aktif: boolean;
  simpangId: string | null;
  nama: string | null;
  mulai: string | null;
  sewaSampai: string | null;
  kameraMaks: number;
  fpsTotal: number;
  fpsPerKamera: number;
  peringatanAnggaran: boolean;
  kamera: StatusKameraKoleksi[];
  dilewati: Array<{ kameraId: string; arah: string | null; alasan: string }>;
  /** HANYA untuk super-admin. */
  provider?: ProviderOrt;
  /** HANYA super-admin: total kbps video ke klien dari semua kamera MSE (tidak ada = belum ada data). */
  kbpsKlienTotal?: number;
}

function statistikVideoDari(
  v: NonNullable<PengelolaLive['infoVideo']>,
): NonNullable<StatusKameraKoleksi['statistikVideo']> {
  return {
    penontonMse: v.penontonMse,
    fpsSumber: v.fpsSumber,
    kbpsKlien: v.kbpsKlien,
    encodeUlang: v.encodeUlang,
    encodeAktif: v.encodeAktif,
  };
}

const angkaSah = (v: number | null, min: number, maks: number): v is number =>
  v !== null && Number.isFinite(v) && v >= min && v <= maks;

/** Tolak dengan `galat()` bila `p` tidak selesai dalam `ms` (p tetap berjalan; hasilnya diabaikan). */
function denganBatas<T>(p: Promise<T>, ms: number, galat: () => Error): Promise<T> {
  let t: ReturnType<typeof setTimeout> | null = null;
  const batas = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(galat()), ms);
    (t as { unref?: () => void }).unref?.();
  });
  return Promise.race([p, batas]).finally(() => {
    if (t) clearTimeout(t);
  });
}

export class KoleksiLive {
  private _aktif: Aktif | null = null;
  /** Simpang yang sedang dinyalakan (awal `mulaiSerial` sampai selesai/gagal); lihat `aktif`. */
  private menyalakan: { simpangId: string; nama: string; kameraIds: string[] } | null = null;
  /** Mulai/henti diserialkan supaya dua permintaan bersamaan tidak membuat dua grup. */
  private rantai: Promise<unknown> = Promise.resolve();
  private readonly sekarang: () => number;
  private readonly sewaMs: number;
  private readonly batasOperasiMs: number;
  private readonly batasHentiMs: number;

  constructor(private readonly dep: DepKoleksi) {
    this.sekarang = dep.sekarang ?? Date.now;
    this.sewaMs = dep.sewaMs ?? SEWA_SIMPANG_MS;
    this.batasOperasiMs = dep.batasOperasiMs ?? BATAS_OPERASI_MS;
    this.batasHentiMs = dep.batasHentiMs ?? BATAS_HENTI_MS;
  }

  /** Simpang aktif (dibaca juga lewat `globalThis.__koleksiLive.aktif` oleh `live-aktif.ts`), atau null. */
  get aktif(): { simpangId: string; nama: string; kameraIds: string[] } | null {
    const a = this.rapikan();
    const m = this.menyalakan;
    if (m) {
      // Simpang sedang dinyalakan (sebelum sesi kamera berjalan): sudah dianggap aktif untuk `periksaAwal`.
      const ids = new Set([...(a ? a.kamera.keys() : []), ...m.kameraIds]);
      return { simpangId: m.simpangId, nama: m.nama, kameraIds: [...ids] };
    }
    return a ? { simpangId: a.simpangId, nama: a.nama, kameraIds: [...a.kamera.keys()] } : null;
  }

  /** Pengelola sesi kamera `kameraId` pada simpang aktif, atau null (tanpa memulai apa pun). */
  pengelolaKamera(kameraId: string): PengelolaLive | null {
    return this.rapikan()?.kamera.get(kameraId)?.pengelola ?? null;
  }

  /** id pengguna yang memulai simpang aktif (izin henti), atau null. */
  get pemulai(): string | null {
    return this.rapikan()?.konteks.actor?.id ?? null;
  }

  /** Batas kamera saat ini (env, atau bawaan menurut penyedia aktual). */
  kameraMaks(): number {
    const k = this.dep.konfig().kameraMaks;
    if (angkaSah(k, 1, 16)) return Math.floor(k);
    return this.dep.provider() === 'dml' ? 4 : 1;
  }

  /** Anggaran FPS total saat ini (env, atau bawaan menurut penyedia aktual). */
  fpsTotal(): number {
    const t = this.dep.konfig().fpsTotal;
    if (angkaSah(t, 0.5, 240)) return t;
    return this.dep.provider() === 'dml' ? 20 : 4;
  }

  /** FPS maksimum per kamera = min(fpsMaks, total / n); n = kamera yang sedang bersesi (minimal 1). */
  fpsPerKamera(n?: number): number {
    const a = this._aktif;
    let jumlah = n ?? 0;
    if (n === undefined && a) {
      for (const k of a.kamera.values()) if (k.pengelola.aktif) jumlah++;
      if (jumlah === 0) jumlah = a.kamera.size;
    }
    const per = this.fpsTotal() / Math.max(1, jumlah);
    return Math.round(Math.min(this.dep.konfig().fpsMaks, per) * 100) / 100;
  }

  /**
   * Perpanjang sewa simpang aktif (dipanggil `GET /live-simpang` oleh peran yang boleh melihat). Penonton jangkar
   * yang sudah dilepas karena sewa sempat habis dipasang lagi pada sesi kamera yang MASIH berjalan (sesi yang sudah
   * berhenti tidak dihidupkan; status kamera itu `berhenti`). false bila tidak ada/beda simpang.
   */
  perpanjang(simpangId?: string): boolean {
    const a = this.rapikan();
    if (!a || (simpangId !== undefined && a.simpangId !== simpangId)) return false;
    a.sewaSampai = this.sekarang() + this.sewaMs;
    for (const k of a.kamera.values())
      if (!k.pengelola.punyaPenonton(k.jangkar)) k.pengelola.tambahPenonton(k.jangkar, a.konteks);
    return true;
  }

  /**
   * Penonton tile (Layar pantau, S6) bergabung ke sesi SATU kamera simpang yang SEDANG berjalan. Tidak pernah
   * memulai sesi atau simpang (itu `POST /live-simpang`), tidak memperpanjang sewa. Melempar GalatLive:
   * `SIMPANG_TIDAK_AKTIF` (simpang ini tidak sedang dipantau), `KAMERA_BUKAN_SIMPANG` (kamera tidak dipantau di
   * simpang ini), `KAMERA_BERHENTI` (sesi kamera sudah berhenti).
   */
  tonton(
    simpangId: string,
    kameraId: string,
    klien: KlienLive,
    konteks: KonteksLive,
    opsi: { mse?: boolean } = {},
  ): TontonSimpang {
    const a = this.rapikan();
    // Sewa sudah habis (ekor sebelum sesi berhenti sendiri): jangan terima penonton tile baru.
    if (!a || a.simpangId !== simpangId || this.sekarang() >= a.sewaSampai)
      throw new GalatLive(
        'SIMPANG_TIDAK_AKTIF',
        'Live simpang ini belum dimulai. Tekan "Mulai live simpang" dulu.',
      );
    const k = a.kamera.get(kameraId);
    if (!k)
      throw new GalatLive(
        'KAMERA_BUKAN_SIMPANG',
        'Kamera ini tidak sedang dipantau di simpang ini.',
      );
    const tile = new KlienTile(klien, () => this._aktif === a && this.sekarang() < a.sewaSampai, {
      id: a.simpangId,
      nama: a.nama,
    });
    // Tahap 2: permintaan mse hanya dikabulkan pengelola bila sesi kamera bermode mse dan slot penonton ada;
    // selain itu klien dijawab `video` mode jpeg dan memakai tile JPEG.
    if (!k.pengelola.tambahPenonton(tile, konteks, { tile: true, mse: opsi.mse === true }))
      throw new GalatLive('KAMERA_BERHENTI', 'Sesi kamera ini sudah berhenti.');
    return { pengelola: k.pengelola, klien: tile };
  }

  /**
   * Simpang live yang sedang memantau kamera ini dengan sesi kamera yang berjalan, atau null. Baca-saja: tidak
   * memperpanjang sewa dan tidak memulai apa pun. Dipakai gerbang: kamera bagian simpang ditonton lewat sesi simpang.
   */
  simpangDenganKamera(kameraId: string): { id: string; nama: string } | null {
    const a = this.rapikan();
    if (!a || this.sekarang() >= a.sewaSampai) return null;
    const k = a.kamera.get(kameraId);
    if (!k?.pengelola.aktif) return null;
    return { id: a.simpangId, nama: a.nama };
  }

  /** Mulai (atau bergabung ke) live simpang. Melempar GalatLive (pesan aman, tanpa alamat). */
  mulai(
    simpangId: unknown,
    konteks: KonteksLive,
    opsi: OpsiMulaiSimpang = {},
  ): Promise<StatusKoleksi> {
    return this.serial((token) => this.mulaiSerial(simpangId, konteks, opsi, token));
  }

  /**
   * Hentikan live simpang (semua kamera, termasuk penonton lain). `simpangId` diisi = hanya bila simpang itu yang
   * aktif. true bila ada yang dihentikan.
   */
  henti(
    simpangId?: string,
    alasan: 'henti-simpang' | 'ganti-simpang' | 'tutup-server' = 'henti-simpang',
  ): Promise<boolean> {
    return this.serial(() => this.hentiSerial(simpangId, alasan));
  }

  /**
   * Mulai ulang simpang aktif (mis. model deteksi diganti): semua kamera dihentikan dan DITUNGGU, `antara` dijalankan,
   * lalu kamera yang sama dimulai lagi dengan konteks pemulai. Galat `antara` dilempar SETELAH dipulihkan.
   */
  async mulaiUlang(antara?: () => void | Promise<void>): Promise<boolean> {
    const a = this.rapikan();
    if (!a) {
      await antara?.();
      return false;
    }
    const { simpangId, konteks } = a;
    const kameraIds = [...a.kamera.keys()];
    await this.henti(simpangId, 'tutup-server');
    let galat: unknown = null;
    try {
      await antara?.();
    } catch (e) {
      galat = e;
    }
    let dimulai = false;
    try {
      await this.mulai(simpangId, konteks, { kameraIds });
      dimulai = true;
    } catch (e) {
      this.dep.log?.('live simpang: gagal dimulai ulang', {
        simpangId,
        kode: e instanceof GalatLive ? e.kode : 'galat',
      });
    }
    if (galat) throw galat;
    return dimulai;
  }

  /**
   * Kamera `kameraId` diubah/dihapus: bila bagian simpang yang live, `ulang` memulai ulang simpang itu (alamat/header
   * baru terpakai); tanpa `ulang` hanya sesi kamera itu yang dihentikan. true bila kamera ada di simpang aktif.
   */
  async hentikanKamera(kameraId: string, ulang: boolean): Promise<boolean> {
    const k = this.rapikan()?.kamera.get(kameraId);
    if (!k) return false;
    if (ulang) {
      await this.mulaiUlang();
      return true;
    }
    return k.pengelola.hentikanKamera(kameraId, false);
  }

  /** Status ringkas. `provider` hanya bila `superAdmin`. */
  status(superAdmin = false): StatusKoleksi {
    const a = this.rapikan();
    const dasar = {
      kameraMaks: this.kameraMaks(),
      fpsTotal: this.fpsTotal(),
      fpsPerKamera: this.fpsPerKamera(a ? undefined : 1),
      ...(superAdmin ? { provider: this.dep.provider() } : {}),
    };
    const peringatanAnggaran = dasar.fpsPerKamera < LANTAI_FPS_KAMERA;
    if (!a)
      return {
        aktif: false,
        simpangId: null,
        nama: null,
        mulai: null,
        sewaSampai: null,
        ...dasar,
        peringatanAnggaran,
        kamera: [],
        dilewati: [],
      };
    const kamera: StatusKameraKoleksi[] = [...a.kamera.values()].map((k) => {
      const st = k.jangkar.status;
      const jalan = k.pengelola.aktif !== null;
      const galat = k.jangkar.galat;
      const keadaan = jalan ? k.pengelola.keadaan : galat ? 'galat' : 'diam';
      return {
        kameraId: k.kameraId,
        arah: k.arah,
        keadaan,
        berhenti: !jalan,
        gagal: keadaan === 'galat',
        fps: jalan ? (st?.fps ?? 0) : 0,
        peringatanFps: jalan ? (st?.peringatanFps ?? false) : false,
        percobaanSambung: jalan ? (st?.percobaanSambung ?? 0) : 0,
        video: k.mse && (!jalan || k.pengelola.infoVideo?.mode !== 'jpeg') ? 'mse' : 'jpeg',
        ...(superAdmin && k.mse && jalan && k.pengelola.infoVideo
          ? { statistikVideo: statistikVideoDari(k.pengelola.infoVideo) }
          : {}),
        penonton: Math.max(
          0,
          k.pengelola.jumlahPenonton - (k.pengelola.punyaPenonton(k.jangkar) ? 1 : 0),
        ),
        ...(jalan && st?.pesan ? { pesan: st.pesan } : {}),
        ...(galat ? { galat } : {}),
      };
    });
    let kbpsTotal: number | null = null;
    for (const k of kamera) {
      const kb = k.statistikVideo?.kbpsKlien;
      if (typeof kb === 'number' && Number.isFinite(kb)) kbpsTotal = (kbpsTotal ?? 0) + kb;
    }
    return {
      aktif: true,
      simpangId: a.simpangId,
      nama: a.nama,
      mulai: new Date(a.mulaiMs).toISOString(),
      sewaSampai: new Date(a.sewaSampai).toISOString(),
      ...dasar,
      peringatanAnggaran,
      kamera,
      dilewati: a.dilewati,
      ...(superAdmin && kbpsTotal !== null ? { kbpsKlienTotal: kbpsTotal } : {}),
    };
  }

  // ---------------------------------------------------------------- internal

  /**
   * Jalankan berurutan dengan batas waktu: operasi yang macet ditolak `LIVE_SIBUK` dan TIDAK menahan rantai
   * (operasi berikutnya tetap jalan), jadi mulai/henti tidak pernah tersangkut selamanya.
   */
  private serial<T>(f: (token: TokenOperasi) => Promise<T>): Promise<T> {
    const token: TokenOperasi = { batal: false };
    const jalan = this.rantai.then(() => f(token));
    const dibatasi = denganBatas(jalan, this.batasOperasiMs, () => {
      // Operasi tetap berjalan di latar: token batal membuatnya berhenti di titik periksa berikutnya dan
      // menghentikan apa pun yang sudah ia buat (tidak ada grup ganda / ffmpeg yatim).
      token.batal = true;
      this.dep.log?.('live simpang: operasi melewati batas waktu', {});
      return new GalatLive('LIVE_SIBUK', 'Live simpang sedang sibuk. Coba lagi sebentar lagi.');
    });
    this.rantai = dibatasi.catch(() => {});
    return dibatasi;
  }

  /** Grup yang semua sesinya sudah berhenti sendiri (sewa habis, galat fatal) dianggap selesai. */
  private rapikan(): Aktif | null {
    const a = this._aktif;
    if (!a) return null;
    for (const k of a.kamera.values()) if (k.pengelola.aktif) return a;
    this._aktif = null;
    this.dep.log?.('live simpang: semua kamera berhenti', { simpangId: a.simpangId });
    return null;
  }

  /** Hentikan semua sesi grup; macet melewati `batasHentiMs` = pembersihan paksa (kolam, kunci grup). */
  private async hentiGrup(
    a: Aktif,
    alasan: 'henti-simpang' | 'ganti-simpang' | 'tutup-server' | 'galat',
  ): Promise<void> {
    const semua = Promise.all(
      [...a.kamera.values()].map((k) => k.pengelola.tutupSemua(alasan).catch(() => {})),
    );
    try {
      await denganBatas(semua, this.batasHentiMs, () => new Error('henti macet'));
    } catch {
      this.dep.log?.('live simpang: henti melewati batas waktu, dibersihkan paksa', {
        simpangId: a.simpangId,
      });
      try {
        await this.dep.paksaBersihkan?.(a.simpangId);
      } catch {
        /* abaikan */
      }
    }
  }

  private async hentiSerial(
    simpangId: string | undefined,
    alasan: 'henti-simpang' | 'ganti-simpang' | 'tutup-server',
  ): Promise<boolean> {
    const a = this._aktif;
    if (!a || (simpangId !== undefined && a.simpangId !== simpangId)) return false;
    this._aktif = null;
    await this.hentiGrup(a, alasan);
    this.dep.log?.('live simpang: dihentikan', { simpangId: a.simpangId, alasan });
    return true;
  }

  private galatLiveSatu(
    satu: { kameraId: string; nama: string | null },
    superAdmin: boolean,
  ): GalatLive {
    // Nama/id kamera live satu kamera hanya untuk super-admin.
    const siapa = superAdmin
      ? ` (${satu.nama ? `"${satu.nama}" (${satu.kameraId})` : `"${satu.kameraId}"`})`
      : '';
    return new GalatLive(
      'LIVE_KAMERA_AKTIF',
      `Live satu kamera sedang berjalan${siapa}. Hentikan sesi itu dulu sebelum memantau simpang.`,
    );
  }

  private async mulaiSerial(
    simpangIdMentah: unknown,
    konteks: KonteksLive,
    opsi: OpsiMulaiSimpang,
    token: TokenOperasi = { batal: false },
  ): Promise<StatusKoleksi> {
    const dibatalkan = () =>
      new GalatLive('LIVE_SIBUK', 'Live simpang sedang sibuk. Coba lagi sebentar lagi.');
    if (typeof simpangIdMentah !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(simpangIdMentah))
      throw new GalatLive('SIMPANG_TIDAK_VALID', 'ID simpang tidak valid.');
    const simpangId = simpangIdMentah;
    const superAdmin = konteks.actor?.role === PERAN_SUPER_ADMIN;
    if (opsi.ganti !== undefined && typeof opsi.ganti !== 'boolean')
      throw new GalatLive('DATA_TIDAK_VALID', 'Isian "ganti" harus true atau false.');
    // Sesi satu kamera "video saja" tidak menunda simpang (kunci ringan); sesi satu kamera biasa tetap menolak.
    const satu = this.dep.liveSatuAktif();
    if (satu && !satu.tanpaDeteksi) throw this.galatLiveSatu(satu, superAdmin);
    const simpang = this.dep.ambilSimpang(simpangId);
    if (!simpang) throw new GalatLive('SIMPANG_TIDAK_ADA', 'Simpang tidak ditemukan.');
    const lama = this.rapikan();
    // Simpang yang sama: bergabung (sewa hanya diperpanjang lewat GET status).
    if (lama && lama.simpangId === simpangId) return this.status(superAdmin);
    if (lama && !(superAdmin && opsi.ganti === true))
      throw new GalatLive(
        'SIMPANG_LAIN_AKTIF',
        `Simpang lain sedang dipantau: "${lama.nama}" (${lama.simpangId}). ` +
          (superAdmin
            ? 'Sebagai super-admin Anda bisa menggantinya untuk semua penonton.'
            : 'Hanya satu simpang yang bisa dipantau pada satu waktu; tunggu sampai selesai.'),
      );

    // Pilih kamera dan validasi alamat simpang BARU dulu; bila ditolak, simpang lama tetap berjalan.
    const berarah = simpang.kaki.filter((k) => k.arah !== null).sort((x, y) => x.urutan - y.urutan);
    if (berarah.length === 0)
      throw new GalatLive(
        'SIMPANG_TANPA_KAMERA',
        'Simpang ini belum punya kamera berarah (U/T/S/B).',
      );
    const maks = this.kameraMaks();
    let dipilih: KakiKoleksi[];
    let dilewati: Aktif['dilewati'] = [];
    if (opsi.kameraIds !== undefined) {
      if (
        !Array.isArray(opsi.kameraIds) ||
        opsi.kameraIds.length === 0 ||
        opsi.kameraIds.some((x) => typeof x !== 'string')
      )
        throw new GalatLive('DATA_TIDAK_VALID', 'Isian "kameraIds" harus daftar id kamera.');
      const ids = [...new Set(opsi.kameraIds as string[])];
      dipilih = [];
      for (const id of ids) {
        const k = berarah.find((x) => x.kameraId === id);
        if (!k)
          throw new GalatLive(
            'KAMERA_BUKAN_SIMPANG',
            'Ada kamera yang bukan kaki berarah simpang ini.',
          );
        dipilih.push(k);
      }
      if (dipilih.length > maks)
        throw new GalatLive(
          'BATAS_KAMERA',
          `Paling banyak ${maks} kamera bisa dipantau sekaligus di server ini.`,
        );
    } else {
      dipilih = berarah.slice(0, maks);
      dilewati = berarah
        .slice(maks)
        .map((k) => ({ kameraId: k.kameraId, arah: k.arah, alasan: 'BATAS_KAMERA' }));
    }

    // SSRF: validasi ulang SEMUA alamat (paralel), sebelum satu ffmpeg pun dibuka.
    const hasil = await Promise.allSettled(dipilih.map((k) => this.dep.validasiAlamat(k.kameraId)));
    const ditolak = dipilih.find((_, i) => hasil[i]?.status === 'rejected');
    if (ditolak)
      throw new GalatLive('HOST_DILARANG', `Alamat kamera "${ditolak.kameraId}" tidak diizinkan.`);
    // Operasi ini sudah melewati batas waktu (operasi lain mungkin sudah berjalan): jangan ubah apa pun.
    if (token.batal) throw dibatalkan();
    // Pemeriksaan ulang setelah await (live satu kamera bisa dimulai di sela validasi).
    const satu2 = this.dep.liveSatuAktif();
    if (satu2 && !satu2.tanpaDeteksi) throw this.galatLiveSatu(satu2, superAdmin);
    // Tandai "sedang menyalakan" SEBELUM await berikutnya (cabut/henti grup lama): `aktif` memberi tahu
    // `periksaAwal`, sehingga sesi satu kamera penuh baru di jendela ini ditolak `SIMPANG_AKTIF` (bukan SESI_SIBUK).
    const sedang = {
      simpangId,
      nama: simpang.nama.slice(0, 200),
      kameraIds: dipilih.map((k) => k.kameraId),
    };
    this.menyalakan = sedang;
    // Sesi video-saja pada kamera yang sama dengan kamera simpang: dicabut dulu (kunci kamera dilepas); penontonnya
    // dipasang sebagai penonton tile simpang setelah sesi kamera itu berjalan.
    let dialihkan: PenontonDicabut[] = [];
    let pengelolaAsal: PengelolaLive | null = null;
    try {
      return await this.nyalakan({
        simpangId,
        simpang,
        konteks,
        superAdmin,
        token,
        dipilih,
        dilewati,
        lama,
        satu2,
        dibatalkan,
        dicabut: (p, d) => {
          pengelolaAsal = p;
          dialihkan = d;
        },
      });
    } catch (e) {
      // Penonton video-saja yang sudah dicabut tidak boleh dibiarkan tampil "berjalan" tanpa aliran.
      for (const d of dialihkan) {
        try {
          d.klien.kirim({
            t: 'galat',
            kode: 'LIVE_DIALIHKAN_GAGAL',
            pesan:
              'Live simpang gagal dimulai, jadi video kamera ini berhenti. Mulai lagi video kamera ini.',
          });
        } catch {
          /* klien sudah putus */
        }
        (pengelolaAsal as PengelolaLive | null)?.kirimDiam(d.klien);
      }
      throw e;
    } finally {
      if (this.menyalakan === sedang) this.menyalakan = null;
    }
  }

  private async nyalakan(a: {
    simpangId: string;
    simpang: SimpangKoleksi;
    konteks: KonteksLive;
    superAdmin: boolean;
    token: TokenOperasi;
    dipilih: KakiKoleksi[];
    dilewati: Aktif['dilewati'];
    lama: Aktif | null;
    satu2: ReturnType<DepKoleksi['liveSatuAktif']>;
    dibatalkan: () => GalatLive;
    dicabut: (p: PengelolaLive | null, d: PenontonDicabut[]) => void;
  }): Promise<StatusKoleksi> {
    const { simpangId, simpang, konteks, superAdmin, token, dipilih, dilewati, lama, satu2 } = a;
    const dibatalkan = a.dibatalkan;
    let dialihkan: PenontonDicabut[] = [];
    let pengelolaAsal: PengelolaLive | null = null;
    if (satu2?.tanpaDeteksi && dipilih.some((k) => k.kameraId === satu2.kameraId)) {
      pengelolaAsal = this.dep.pengelolaSatu?.() ?? null;
      dialihkan = (await pengelolaAsal?.cabutPenonton()) ?? [];
      a.dicabut(pengelolaAsal, dialihkan);
      if (token.batal) throw dibatalkan();
    }

    if (lama) {
      this.dep.log?.('live simpang: diganti super-admin', { dari: lama.simpangId, ke: simpangId });
      if (this._aktif === lama) this._aktif = null;
      await this.hentiGrup(lama, 'ganti-simpang');
      if (token.batal) throw dibatalkan();
    }

    const baru: Aktif = {
      simpangId,
      nama: simpang.nama.slice(0, 200),
      mulaiMs: this.sekarang(),
      konteks,
      kamera: new Map(),
      dilewati,
      sewaSampai: this.sekarang() + this.sewaMs,
    };
    this._aktif = baru;
    const nRencana = dipilih.length;
    // Semua kamera sesi bermode MSE sampai batas `mseMaksEfektif`; sisanya JPEG.
    let sisaMse = mseMaksEfektif(this.dep.konfig());
    const fpsFn = () => {
      const v = this._aktif === baru ? this.fpsPerKamera() : this.fpsPerKamera(nRencana);
      // Pengukuran (DETEKSI_UKUR=1): jumlah kamera bersesi; tidak berbiaya bila mati.
      ukurGlobal('kameraBersesi', baru.kamera.size);
      if (ukurAktif()) {
        let total = 0;
        let ada = false;
        for (const c of baru.kamera.values()) {
          const kb = c.mse ? c.pengelola.infoVideo?.kbpsKlien : null;
          if (typeof kb === 'number' && Number.isFinite(kb)) {
            total += kb;
            ada = true;
          }
        }
        if (ada) ukurGlobal('mseKbpsTotal', total);
      }
      return v;
    };
    try {
      for (const k of dipilih) {
        if (token.batal || this._aktif !== baru) throw dibatalkan();
        const mse = sisaMse > 0;
        if (mse) sisaMse--;
        const pengelola = this.dep.buatPengelola(k.kameraId, simpangId, fpsFn, { mse });
        const jangkar = new KlienJangkar(() => this.sekarang() < baru.sewaSampai);
        baru.kamera.set(k.kameraId, {
          kameraId: k.kameraId,
          arah: k.arah,
          pengelola,
          jangkar,
          mse,
        });
        await pengelola.mulai(jangkar, { kameraId: k.kameraId, sumber: 'cctv' }, konteks);
      }
      if (token.batal || this._aktif !== baru) throw dibatalkan();
    } catch (e) {
      // Penolakan SAAT MULAI (kunci, gerbang tugas berat, kamera tidak ada): semua kamera simpang ini dihentikan.
      // Kegagalan per kamera SETELAH berjalan (sumber/privasi/model) tidak menghentikan kamera lain.
      if (this._aktif === baru) this._aktif = null;
      await this.hentiGrup(baru, 'galat'); // penonton yang dicabut dipulihkan oleh `mulaiSerial`
      if (e instanceof GalatLive) throw e;
      throw new GalatLive('LIVE_GALAT', 'Live simpang tidak bisa dimulai. Coba lagi.');
    }
    // Penonton sesi video-saja yang dicabut menjadi penonton tile simpang (status berisi `simpang`, video lanjut
    // lewat pesan `video` baru). Yang gagal dipasang menerima status diam (klien bisa memulai ulang).
    for (const d of dialihkan) {
      try {
        const t = this.tonton(simpangId, satu2?.kameraId ?? '', d.klien, d.konteks, {
          mse: d.mintaMse,
        });
        d.klien.saatDialihkan?.(t);
      } catch {
        pengelolaAsal?.kirimDiam(d.klien);
      }
    }
    this.dep.log?.('live simpang: dimulai', {
      simpangId,
      kamera: nRencana,
      dilewati: dilewati.length,
      fpsPerKamera: this.fpsPerKamera(),
    });
    return this.status(superAdmin);
  }
}
