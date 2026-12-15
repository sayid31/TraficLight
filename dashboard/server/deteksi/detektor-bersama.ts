/**
 * Detektor bersama (S4 plan simpang): kolam kecil Worker ORT (bawaan DML 2, CPU 1) yang dipakai BERGILIR oleh
 * beberapa kamera live simpang. Pelacak dan mesin lalin tetap per kamera (di `PengelolaLive` masing-masing); yang
 * dibagi hanya `session.run`.
 *
 * Aturan antrean:
 *  - Per kamera paling banyak SATU frame menunggu. Frame baru dari kamera yang sama MENGGANTI frame lama yang belum
 *    dikerjakan (frame lama ditolak `GalatFrameDibuang`, `dibuang: true`; pengelola melewati frame itu saja).
 *  - Adil: kamera dilayani menurut urutan datang (FIFO antarkamera). Karena tiap kamera hanya punya satu slot,
 *    tidak ada kamera yang bisa menyalip dua kali sebelum kamera lain mendapat giliran (setara round-robin).
 *  - Worker mati / habis waktu: bila kolam memakai DML, SELURUH kolam dibuat ulang di CPU (log aman tanpa alamat),
 *    lalu frame itu dicoba sekali lagi. Worker CPU yang mati dibuat ulang (CPU tetap).
 *  - Kolam dimuat saat pegangan pertama `muat()` dan ditutup saat pegangan terakhir `tutup()` (model aktif dibaca
 *    ulang di generasi kolam berikutnya oleh `buatWorker`).
 * Modul ini tidak mengimpor ONNX/Worker langsung: worker dibuat lewat `buatWorker` (palsu di tes).
 */
import type { Detektor, HasilDetektor } from './detektor';
import type { ProviderOrt } from './mesin-ort';
import { ukurKamera } from './ukur';

/** Frame lama yang tergantikan frame lebih baru dari kamera yang sama (bukan galat detektor). */
export class GalatFrameDibuang extends Error {
  readonly dibuang = true;
  constructor() {
    super('frame lama dibuang (diganti frame terbaru)');
  }
}

export interface OpsiKolam {
  /** Membuat satu worker untuk penyedia yang diminta (bawaan: `DetektorWorker` dengan `provider`). */
  buatWorker(provider: ProviderOrt): Detektor;
  /** Penyedia yang diminta (env DETEKSI_PROVIDER). */
  provider(): ProviderOrt;
  /** Ukuran kolam per penyedia AKTUAL (bawaan dml 2, cpu 1). */
  ukuran?: (p: ProviderOrt) => number;
  /**
   * Batas tunggu satu frame (antre + kerja), ms. Lewat = ditolak "deteksi bersama melewati batas waktu" supaya
   * pengelola tidak menunggu selamanya (bawaan 10 000; env DETEKSI_BATAS_FRAME_MS di perakitan bawaan).
   */
  batasFrameMs?: number;
  /** Berapa kali kolam kosong boleh dicoba dimuat ulang beruntun dari `kirim` sebelum frame ditolak (bawaan 2). */
  maksCobaMuat?: number;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

export const BATAS_FRAME_BERSAMA_MS = 10_000;

interface Tugas {
  kameraId: string;
  rgb: Uint8Array;
  lebar: number;
  tinggi: number;
  resolve: (h: HasilDetektor) => void;
  reject: (e: Error) => void;
  dicobaUlang: boolean;
  /** Saat masuk antrean (ms, performance.now); hanya diisi bila DETEKSI_UKUR menyala. */
  masukMs?: number;
}

interface Pekerja {
  d: Detektor;
  sibuk: boolean;
}

/** Pesan galat yang menandakan worker mati/macet (bukan galat model biasa). */
const WORKER_MATI = /worker deteksi mati|melewati batas waktu|detektor belum dimuat/i;

export const UKURAN_KOLAM_BAWAAN = (p: ProviderOrt): number => (p === 'dml' ? 2 : 1);

export class KolamDetektor {
  private pekerja: Pekerja[] = [];
  private memuat: Promise<void> | null = null;
  private pegangan = 0;
  /** Satu tugas menunggu per kamera; urutan sisip Map = urutan giliran. */
  private readonly antre = new Map<string, Tugas>();
  private paksaCpu = false;
  private _provider: ProviderOrt | undefined;
  /** Pemuatan kolam gagal beruntun (direset saat berhasil atau kolam ditutup). */
  private gagalMuat = 0;
  /** Naik setiap `tutupPaksa`: pegangan dari generasi lama tidak lagi mengurangi hitungan pegangan. */
  generasi = 0;
  /** Statistik (tes dan status): frame dibuang per kamera, frame dilayani per kamera, pemulihan kolam. */
  readonly dibuang = new Map<string, number>();
  readonly dilayani = new Map<string, number>();
  pemulihan = 0;

  constructor(private readonly o: OpsiKolam) {}

  /** Penyedia AKTUAL kolam (setelah dimuat), atau undefined. */
  get provider(): ProviderOrt | undefined {
    return this._provider;
  }

  get jumlahPekerja(): number {
    return this.pekerja.length;
  }

  get jumlahPegangan(): number {
    return this.pegangan;
  }

  get jumlahAntre(): number {
    return this.antre.size;
  }

  /** Pegangan `Detektor` untuk satu kamera (dipakai `PengelolaLive` lewat `fabrikDetektor`). */
  pegang(kameraId: string): Detektor {
    return new PeganganDetektor(this, kameraId);
  }

  /** @internal dipanggil pegangan */
  async tambahPegangan(generasi = this.generasi): Promise<void> {
    // Pegangan dari generasi lama (dimulai sebelum `tutupPaksa`): tidak menyentuh kolam sama sekali.
    if (generasi !== this.generasi) return;
    this.pegangan++;
    try {
      await this.siapkan();
    } catch (e) {
      if (generasi === this.generasi) {
        this.pegangan--;
        if (this.pegangan === 0) await this.tutupSemua();
      }
      throw e;
    }
  }

  /** @internal dipanggil pegangan */
  async kurangiPegangan(kameraId: string, generasi = this.generasi): Promise<void> {
    if (generasi !== this.generasi) return;
    const t = this.antre.get(kameraId);
    if (t) {
      this.antre.delete(kameraId);
      t.reject(new Error('detektor ditutup'));
    }
    this.pegangan = Math.max(0, this.pegangan - 1);
    if (this.pegangan === 0) await this.tutupSemua();
  }

  /** @internal dipanggil pegangan */
  kirim(kameraId: string, rgb: Uint8Array, lebar: number, tinggi: number): Promise<HasilDetektor> {
    return new Promise<HasilDetektor>((resolveAsli, rejectAsli) => {
      const lama = this.antre.get(kameraId);
      const batas = this.o.batasFrameMs ?? BATAS_FRAME_BERSAMA_MS;
      const timer = setTimeout(() => {
        if (this.antre.get(kameraId) === tugas) this.antre.delete(kameraId);
        rejectAsli(new Error('deteksi bersama melewati batas waktu'));
      }, batas);
      (timer as { unref?: () => void }).unref?.();
      const tugas: Tugas = {
        kameraId,
        rgb,
        lebar,
        tinggi,
        resolve: (h) => {
          clearTimeout(timer);
          resolveAsli(h);
        },
        reject: (e) => {
          clearTimeout(timer);
          rejectAsli(e);
        },
        dicobaUlang: false,
      };
      const u = ukurKamera(kameraId);
      if (u) {
        tugas.masukMs = performance.now();
        u.catatDurasi('panjang', this.antre.size + (lama ? 0 : 1));
        if (lama) u.tambah('dibuangKolam');
      }
      if (lama) {
        // Ganti di tempat: posisi giliran kamera tetap (adil), frame lama dibuang.
        this.antre.set(kameraId, tugas);
        this.dibuang.set(kameraId, (this.dibuang.get(kameraId) ?? 0) + 1);
        lama.reject(new GalatFrameDibuang());
      } else this.antre.set(kameraId, tugas);
      this.pompa();
    });
  }

  private providerDiminta(): ProviderOrt {
    return this.paksaCpu ? 'cpu' : this.o.provider();
  }

  private siapkan(): Promise<void> {
    if (this.pekerja.length > 0 && !this.memuat) return Promise.resolve();
    if (this.memuat) return this.memuat;
    const generasi = this.generasi;
    const p: Promise<void> = this.muatKolam(generasi)
      .then(
        () => {
          if (generasi === this.generasi) this.gagalMuat = 0;
        },
        (e) => {
          if (generasi === this.generasi) this.gagalMuat++;
          throw e;
        },
      )
      .finally(() => {
        // Pemuatan generasi lama (sudah dibuang `tutupPaksa`) tidak boleh menghapus pemuatan generasi baru.
        if (this.memuat === p) this.memuat = null;
        if (generasi === this.generasi) this.pompa();
      });
    this.memuat = p;
    return p;
  }

  /** Tolak semua frame yang menunggu dengan galat yang jelas. */
  private tolakSemua(pesan: string): void {
    for (const [k, t] of this.antre) {
      this.antre.delete(k);
      t.reject(new Error(pesan));
    }
  }

  /**
   * Kolam kosong tetapi ada frame menunggu (mis. pembuatan ulang gagal): coba muat lagi paling banyak `maksCobaMuat`
   * kali beruntun, lalu tolak frame dengan galat jelas. Tidak pernah menggantung dan tidak berulang tanpa batas.
   */
  private kolamKosong(): void {
    if (this.antre.size === 0) return;
    if (this.pegangan > 0 && this.gagalMuat < (this.o.maksCobaMuat ?? 2)) {
      this.siapkan().catch(() => {
        /* `finally` siapkan memanggil pompa lagi: coba berikutnya atau tolak */
      });
      return;
    }
    this.o.log?.('deteksi: kolam detektor tidak tersedia, frame ditolak', {
      gagalMuat: this.gagalMuat,
    });
    this.tolakSemua('detektor tidak tersedia: kolam gagal dimuat');
  }

  /**
   * Penutupan paksa (henti simpang macet): semua frame ditolak, semua worker ditutup, pegangan direset. Pegangan
   * yang masih ada menjadi tidak berlaku (deteksi berikutnya ditolak lalu pengelola membuat pegangan baru).
   */
  async tutupPaksa(): Promise<void> {
    this.pegangan = 0;
    this.generasi++;
    // Pemuatan yang macet dibuang: generasi baru memuat kolam sendiri; worker hasil pemuatan lama ditutup saat jadi.
    this.memuat = null;
    await this.tutupSemua();
  }

  private async muatKolam(generasi: number): Promise<void> {
    const ukuran = this.o.ukuran ?? UKURAN_KOLAM_BAWAAN;
    let diminta = this.providerDiminta();
    let pertama: Detektor;
    try {
      pertama = await this.muatSatu(diminta);
    } catch (e) {
      if (diminta !== 'dml') throw e;
      this.o.log?.('deteksi: worker dml gagal dimuat, kolam memakai cpu', {});
      if (generasi === this.generasi) this.paksaCpu = true;
      diminta = 'cpu';
      pertama = await this.muatSatu('cpu');
    }
    // Penyedia aktual dari worker pertama (dml bisa jatuh ke cpu di dalam MesinOrt).
    const aktual: ProviderOrt = pertama.provider ?? diminta;
    if (aktual === 'cpu' && diminta === 'dml' && generasi === this.generasi) this.paksaCpu = true;
    const baru: Pekerja[] = [{ d: pertama, sibuk: false }];
    try {
      for (let i = 1; i < Math.max(1, ukuran(aktual)); i++)
        baru.push({ d: await this.muatSatu(aktual), sibuk: false });
    } catch (e) {
      for (const p of baru) await p.d.tutup().catch(() => {});
      throw e;
    }
    if (this.pegangan === 0 || generasi !== this.generasi) {
      // Semua pegangan sudah dilepas, atau kolam ditutup paksa, selama memuat: jangan tinggalkan worker hidup.
      for (const p of baru) await p.d.tutup().catch(() => {});
      return;
    }
    this.pekerja = baru;
    this._provider = aktual;
    this.o.log?.('deteksi: kolam detektor siap', { provider: aktual, pekerja: baru.length });
  }

  private async muatSatu(p: ProviderOrt): Promise<Detektor> {
    const d = this.o.buatWorker(p);
    try {
      await d.muat();
    } catch (e) {
      await d.tutup().catch(() => {});
      throw e;
    }
    return d;
  }

  private ambilBerikut(): Tugas | null {
    for (const [k, t] of this.antre) {
      this.antre.delete(k);
      return t;
    }
    return null;
  }

  private pompa(): void {
    if (this.memuat) return;
    if (this.pekerja.length === 0) {
      this.kolamKosong();
      return;
    }
    for (const p of this.pekerja) {
      if (p.sibuk) continue;
      const t = this.ambilBerikut();
      if (!t) return;
      p.sibuk = true;
      void this.jalankan(p, t);
    }
  }

  private async jalankan(p: Pekerja, t: Tugas): Promise<void> {
    try {
      const u = t.masukMs === undefined ? null : ukurKamera(t.kameraId);
      let antreMs: number | undefined;
      if (u && t.masukMs !== undefined) {
        antreMs = performance.now() - t.masukMs;
        u.catatDurasi('antre', antreMs);
        u.setel('provider', this._provider ?? '-');
      }
      const h = await p.d.deteksi(t.rgb, t.lebar, t.tinggi);
      if (antreMs !== undefined) h.antreMs = antreMs;
      u?.tambah('dilayani');
      this.dilayani.set(t.kameraId, (this.dilayani.get(t.kameraId) ?? 0) + 1);
      t.resolve(h);
    } catch (e) {
      const pesan = e instanceof Error ? e.message : String(e);
      if (WORKER_MATI.test(pesan) && !t.dicobaUlang && this.pegangan > 0) {
        t.dicobaUlang = true;
        // Coba ulang di kolam baru; frame lebih baru dari kamera yang sama tetap menang.
        if (!this.antre.has(t.kameraId)) this.antre.set(t.kameraId, t);
        else t.reject(new GalatFrameDibuang());
        // Worker lain yang mati bersamaan tidak memicu pemulihan kedua (kolam sudah dibuat ulang).
        if (this.pekerja.includes(p)) await this.pulihkan();
        return;
      }
      t.reject(e instanceof Error ? e : new Error(pesan));
    } finally {
      p.sibuk = false;
      this.pompa();
    }
  }

  /** Worker mati: DML -> seluruh kolam dibuat ulang di CPU; CPU -> dibuat ulang di CPU. */
  private async pulihkan(): Promise<void> {
    if (this.memuat) return this.memuat;
    this.pemulihan++;
    const dari = this._provider;
    if (dari === 'dml') {
      this.paksaCpu = true;
      this.o.log?.('deteksi: worker dml mati, kolam dibuat ulang di cpu', {});
    } else this.o.log?.('deteksi: worker deteksi mati, dibuat ulang', { provider: dari ?? 'cpu' });
    const lama = this.pekerja;
    this.pekerja = [];
    this._provider = undefined;
    // `siapkan` dipanggil SINKRON (sebelum menutup worker lama) supaya pompa menunggu kolam baru, bukan memakai
    // daftar kosong, dan kegagalan kedua tidak memicu pemulihan ganda.
    const siap = this.pegangan > 0 ? this.siapkan() : Promise.resolve();
    for (const p of lama) void p.d.tutup().catch(() => {});
    try {
      await siap;
    } catch (e) {
      const galat = e instanceof Error ? e : new Error(String(e));
      this.o.log?.('deteksi: kolam detektor gagal dibuat ulang', {});
      for (const [k, t] of this.antre) {
        this.antre.delete(k);
        t.reject(new Error(`detektor gagal dibuat ulang: ${galat.message.slice(0, 120)}`));
      }
    }
  }

  private async tutupSemua(): Promise<void> {
    const lama = this.pekerja;
    this.pekerja = [];
    this._provider = undefined;
    this.paksaCpu = false;
    this.gagalMuat = 0;
    for (const [k, t] of this.antre) {
      this.antre.delete(k);
      t.reject(new Error('detektor ditutup'));
    }
    for (const p of lama) await p.d.tutup().catch(() => {});
  }
}

/** Pegangan satu kamera ke kolam bersama; memenuhi `Detektor` sehingga `PengelolaLive` tidak berubah. */
export class PeganganDetektor implements Detektor {
  private dimuat = false;
  private generasi = 0;
  constructor(
    private readonly kolam: KolamDetektor,
    readonly kameraId: string,
  ) {}

  get provider(): ProviderOrt | undefined {
    return this.kolam.provider;
  }

  async muat(): Promise<void> {
    if (this.dimuat) return;
    // Generasi dicatat SEBELUM menunggu: muat yang selesai setelah `tutupPaksa` tetap generasi lama, sehingga
    // deteksi ditolak dan `tutup` tidak mengurangi pegangan generasi baru (no-op terhadap kolam).
    const generasi = this.kolam.generasi;
    await this.kolam.tambahPegangan(generasi);
    this.generasi = generasi;
    this.dimuat = true;
  }

  deteksi(rgb: Uint8Array, lebar: number, tinggi: number): Promise<HasilDetektor> {
    if (!this.dimuat) return Promise.reject(new Error('detektor belum dimuat'));
    if (this.generasi !== this.kolam.generasi)
      return Promise.reject(new Error('detektor ditutup paksa'));
    return this.kolam.kirim(this.kameraId, rgb, lebar, tinggi);
  }

  async tutup(): Promise<void> {
    if (!this.dimuat) return;
    this.dimuat = false;
    await this.kolam.kurangiPegangan(this.kameraId, this.generasi);
  }
}
