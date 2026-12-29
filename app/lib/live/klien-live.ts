import type {
  KeadaanLive,
  PenandaLive,
  PesanKlien,
  PesanServer,
  SumberLive,
} from '@server/deteksi/kontrak-live';

type FrameLive = Extract<PesanServer, { t: 'frame' }>;
type VideoLive = Extract<PesanServer, { t: 'video' }>;
type DeteksiLive = Extract<PesanServer, { t: 'deteksi' }>;

export type StatusKlien = {
  keadaan: KeadaanLive;
  kameraId: string | null;
  sumber: SumberLive | null;
  fps: number;
  peringatanFps: boolean;
  percobaanSambung: number;
  pesan: string | null;
  galat: {
    kode: string;
    pesan: string;
    kameraAktif?: { id: string; sumber: SumberLive; nama: string | null };
  } | null;
  /** Jumlah penonton sesi (nonton bareng); 0 bila belum diketahui. */
  penonton: number;
  kameraNama: string | null;
  /** Sesi "video saja": tanpa kotak, hitungan, dan FPS deteksi. */
  tanpaDeteksi: boolean;
  /** Menonton lewat sesi live simpang (id + nama); null = sesi satu kamera. */
  simpang: { id: string; nama: string } | null;
  /** Simpang yang sedang ditonton berhenti; sesi ditutup, tanpa pindah otomatis. */
  simpangBerhenti: { nama: string } | null;
};

export const STATUS_AWAL: StatusKlien = {
  keadaan: 'diam',
  kameraId: null,
  sumber: null,
  fps: 0,
  peringatanFps: false,
  percobaanSambung: 0,
  pesan: null,
  galat: null,
  penonton: 0,
  kameraNama: null,
  tanpaDeteksi: false,
  simpang: null,
  simpangBerhenti: null,
};

type SoketMini = {
  binaryType?: string;
  readyState: number;
  onopen: ((e: unknown) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: unknown) => void) | null;
  onerror: ((e: unknown) => void) | null;
  send(data: string): void;
  close(): void;
};

export type OpsiKlien = {
  url: string;
  onStatus: (s: StatusKlien) => void;
  onFrame: (f: FrameLive) => void;
  /** Mode `mse`: aliran video (re)mulai; pesan biner berikutnya = init segment lalu fragmen fMP4. */
  onVideo?: (v: VideoLive) => void;
  onDeteksi?: (d: DeteksiLive) => void;
  /** Penanda versi aktif sesi (null = kamera tanpa penanda). Pesan lama tanpa ini diabaikan. */
  onPenanda?: (p: PenandaLive | null) => void;
  /** Pesan biner (potongan fMP4). */
  onBiner?: (data: Uint8Array) => void;
  /**
   * Halaman Kamera: bila simpang yang ditonton berhenti, tutup sesi dan isi `simpangBerhenti` (tanpa sambung ulang).
   * Tile Layar pantau tidak memakainya.
   */
  tutupBilaSimpangBerhenti?: boolean;
  buatSoket?: (url: string) => SoketMini;
  /** Jeda sambung ulang klien (ms) per percobaan; bawaan 1s, 2s, 4s, maks 8s. */
  jeda?: (percobaan: number) => number;
  maksPercobaan?: number;
};

const OPEN = 1;

/**
 * Klien WebSocket live tanpa React: satu sesi (kamera, sumber). Sambung ulang ringan bila soket putus
 * saat sesi masih diinginkan. Frame tidak disimpan di sini; langsung diteruskan ke `onFrame`.
 */
export class KlienLive {
  private soket: SoketMini | null = null;
  private status: StatusKlien = STATUS_AWAL;
  private ingin: {
    kameraId: string;
    sumber: SumberLive;
    mse: boolean;
    ganti: boolean;
    simpangId?: string;
  } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private percobaan = 0;
  private mati = false;

  constructor(private readonly o: OpsiKlien) {}

  get keadaan(): StatusKlien {
    return this.status;
  }

  private set(p: Partial<StatusKlien>) {
    this.status = { ...this.status, ...p };
    this.o.onStatus(this.status);
  }

  private kirim(p: PesanKlien) {
    if (this.soket && this.soket.readyState === OPEN) this.soket.send(JSON.stringify(p));
  }

  /**
   * `mse` = browser sanggup memutar fMP4 H.264 (MediaSource); server lalu boleh mengirim video langsung.
   * `ganti` = super-admin mengganti kamera yang sedang ditayangkan untuk SEMUA penonton (server menolak peran lain).
   * `simpangId` = penonton TILE kamera live simpang yang sedang berjalan (Layar pantau): JPEG kecil ±2 FPS, tidak
   * pernah memulai sesi; `ganti` diabaikan. `mse` pada tile = minta video langsung (server menjawab pesan `video`
   * mode `mse` atau `jpeg`; bila `jpeg`, tile menerima `frame` JPEG seperti biasa).
   */
  mulai(kameraId: string, sumber: SumberLive, mse = false, ganti = false, simpangId?: string) {
    if (this.mati) return;
    this.tutupSoket();
    this.ingin = simpangId
      ? { kameraId, sumber: 'cctv', mse, ganti: false, simpangId }
      : { kameraId, sumber, mse, ganti };
    this.percobaan = 0;
    this.set({
      ...STATUS_AWAL,
      keadaan: 'menghubungkan',
      kameraId,
      sumber,
    });
    this.sambung();
  }

  /** Hentikan sesi atas permintaan (kirim `henti`, tutup soket). */
  henti() {
    this.ingin = null;
    this.bersihTimer();
    this.kirim({ t: 'henti' });
    this.tutupSoket();
    if (!this.mati) this.set({ ...STATUS_AWAL, galat: this.status.galat });
  }

  /** Lepas total (komponen dilepas): tutup soket tanpa memberi tahu UI lagi. */
  putus() {
    this.mati = true;
    this.ingin = null;
    this.bersihTimer();
    this.kirim({ t: 'henti' });
    this.tutupSoket();
  }

  private bersihTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private tutupSoket() {
    const s = this.soket;
    this.soket = null;
    if (!s) return;
    s.onopen = s.onmessage = s.onclose = s.onerror = null;
    try {
      s.close();
    } catch {
      // sudah tertutup
    }
  }

  private sambung() {
    const ingin = this.ingin;
    if (!ingin || this.mati) return;
    let s: SoketMini;
    try {
      s = this.o.buatSoket
        ? this.o.buatSoket(this.o.url)
        : (new WebSocket(this.o.url) as unknown as SoketMini);
    } catch {
      this.putusTakTerduga();
      return;
    }
    this.soket = s;
    try {
      s.binaryType = 'arraybuffer';
    } catch {
      // soket tiruan tanpa binaryType
    }
    s.onopen = () => {
      this.kirim({
        t: 'mulai',
        kameraId: ingin.kameraId,
        sumber: ingin.sumber,
        ...(ingin.mse ? { mse: true } : {}),
        ...(ingin.ganti ? { ganti: true } : {}),
        ...(ingin.simpangId ? { simpangId: ingin.simpangId } : {}),
      });
      // `ganti` hanya untuk permintaan pertama; sambung ulang berikutnya cukup bergabung.
      ingin.ganti = false;
    };
    s.onmessage = (e) => {
      if (typeof e.data !== 'string') {
        if (e.data instanceof ArrayBuffer) this.o.onBiner?.(new Uint8Array(e.data));
        else if (ArrayBuffer.isView(e.data))
          this.o.onBiner?.(new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength));
        return;
      }
      let p: PesanServer;
      try {
        p = JSON.parse(e.data) as PesanServer;
      } catch {
        return;
      }
      this.terima(p);
    };
    s.onclose = () => {
      if (this.soket === s) this.soket = null;
      this.putusTakTerduga();
    };
    s.onerror = () => {};
  }

  private terima(p: PesanServer) {
    if (p.t === 'frame') {
      this.percobaan = 0;
      this.o.onFrame(p);
      return;
    }
    if (p.t === 'deteksi') {
      this.percobaan = 0;
      this.o.onDeteksi?.(p);
      return;
    }
    if (p.t === 'video') {
      this.o.onVideo?.(p);
      return;
    }
    if (p.t === 'penanda') {
      this.o.onPenanda?.(p.penanda ?? null);
      return;
    }
    if (p.t === 'status') {
      // Simpang yang ditonton berhenti: server mengirim status diam (masih bertanda simpang). Tutup sesi dan jangan
      // sambung ulang; pengguna memilih "Lanjut live satu kamera" sendiri.
      const simpangIni = p.simpang ?? this.status.simpang;
      if (this.o.tutupBilaSimpangBerhenti && p.keadaan === 'diam' && simpangIni && this.ingin) {
        this.ingin = null;
        this.bersihTimer();
        this.tutupSoket();
        this.set({
          ...STATUS_AWAL,
          simpangBerhenti: { nama: simpangIni.nama },
        });
        return;
      }
      if (p.keadaan === 'berjalan') this.percobaan = 0;
      this.set({
        tanpaDeteksi: p.tanpaDeteksi === true,
        simpang: p.simpang ?? null,
        simpangBerhenti: null,
        keadaan: p.keadaan,
        kameraId: p.kameraId,
        sumber: p.sumber,
        fps: p.fps,
        peringatanFps: p.peringatanFps,
        percobaanSambung: p.percobaanSambung,
        pesan: p.pesan ?? null,
        galat: p.keadaan === 'galat' ? this.status.galat : null,
        penonton: p.penonton ?? 0,
        kameraNama: p.kameraNama ?? null,
      });
      return;
    }
    if (p.t === 'galat') {
      // Galat dari server (mis. kamera lain aktif): sesi tidak dilanjutkan.
      this.ingin = null;
      this.bersihTimer();
      this.tutupSoket();
      this.set({
        keadaan: 'galat',
        galat: {
          kode: p.kode,
          pesan: p.pesan,
          ...(p.kameraAktif ? { kameraAktif: p.kameraAktif } : {}),
        },
        pesan: p.pesan,
      });
    }
  }

  private putusTakTerduga() {
    if (this.mati || !this.ingin) return;
    const maks = this.o.maksPercobaan ?? 5;
    this.percobaan += 1;
    if (this.percobaan > maks) {
      this.ingin = null;
      this.set({
        keadaan: 'galat',
        pesan: 'Koneksi ke server terputus dan tidak bisa disambung ulang.',
        galat: { kode: 'KLIEN_PUTUS', pesan: 'Koneksi ke server terputus.' },
      });
      return;
    }
    this.set({ keadaan: 'menyambung-ulang', percobaanSambung: this.percobaan, pesan: null });
    const jeda = this.o.jeda
      ? this.o.jeda(this.percobaan)
      : Math.min(8000, 1000 * 2 ** (this.percobaan - 1));
    this.bersihTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.sambung();
    }, jeda);
  }
}
