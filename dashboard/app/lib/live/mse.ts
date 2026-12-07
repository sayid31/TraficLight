import type { KotakLive } from '@server/deteksi/kontrak-live';

/**
 * Pemutar video langsung (MediaSource) dan sinkronisasi kotak deteksi. Bagian murni (tanpa DOM) diuji di
 * tests/live-mse.test.ts; kelas `PemutarMse` memakai DOM dan hanya dijalankan di browser (efek React).
 */

/** MIME uji dukungan umum (H.264 baseline). MIME sebenarnya dikirim server pada pesan `video`. */
export const MIME_UJI = 'video/mp4; codecs="avc1.42E01E"';
/** Penundaan pemutaran terhadap tepi live (detik): memberi waktu hasil deteksi tiba sebelum frame ditayangkan. */
export const TUNDA_DETIK = 0.7;
/** Bila video tertinggal dari tepi live melebihi ini, loncat ke tepi live. */
export const BATAS_TERTINGGAL_DETIK = 2;
/** Buffer yang dipertahankan (detik) sebelum bagian lama dihapus, dan jarak aman di belakang `currentTime`. */
export const SIMPAN_DETIK = 6;
export const MUNDUR_DETIK = 1.5;
/** Deteksi lebih tua dari ini (detik video) tidak digambar lagi. */
export const MAKS_USIA_DETEKSI_DETIK = 1.5;
/** Antrean append dibatasi (byte); melebihi ini antrean dibuang dan pemutar loncat ke tepi live. */
export const BATAS_ANTREAN_BYTE = 16_000_000;

/** Browser sanggup memutar fMP4 H.264 lewat MediaSource? */
export function bisaMse(): boolean {
  try {
    return typeof MediaSource !== 'undefined' && MediaSource.isTypeSupported(MIME_UJI);
  } catch {
    return false;
  }
}

export type Rentang = { mulai: number; akhir: number };

export function rentangDari(t: {
  length: number;
  start(i: number): number;
  end(i: number): number;
}): Rentang[] {
  const r: Rentang[] = [];
  for (let i = 0; i < t.length; i++) r.push({ mulai: t.start(i), akhir: t.end(i) });
  return r;
}

/** Bagian buffer lama yang boleh dihapus (null = tidak ada). Hanya bila buffer melebihi `SIMPAN_DETIK`. */
export function hitungHapus(rentang: Rentang[], waktu: number): Rentang | null {
  const awal = rentang[0];
  const akhir = rentang[rentang.length - 1];
  if (!awal || !akhir) return null;
  if (akhir.akhir - awal.mulai <= SIMPAN_DETIK) return null;
  const sampai = waktu - MUNDUR_DETIK;
  if (sampai - awal.mulai < 0.5) return null;
  return { mulai: awal.mulai, akhir: sampai };
}

export type AksiPemutar =
  | { aksi: 'tunggu' }
  | { aksi: 'mulai'; ke: number }
  | { aksi: 'loncat'; ke: number }
  | { aksi: 'tahan' }
  | { aksi: 'lanjut' }
  | { aksi: 'tidak' };

/**
 * Keputusan pemutar tiap ~200 ms (murni). Mulai memutar setelah buffer >= `TUNDA_DETIK`; loncat ke tepi live bila
 * tertinggal > `BATAS_TERTINGGAL_DETIK`; tahan sebentar bila buffer habis (agar tidak tersendat di tepi), lanjut
 * saat buffer pulih ke `TUNDA_DETIK`.
 */
export function putuskanPemutar(o: {
  mulaiMain: boolean;
  paused: boolean;
  menahan: boolean;
  awal: number;
  akhir: number;
  waktu: number;
}): AksiPemutar {
  if (!o.mulaiMain) {
    return o.akhir - o.awal >= TUNDA_DETIK ? { aksi: 'mulai', ke: o.awal } : { aksi: 'tunggu' };
  }
  const depan = o.akhir - o.waktu;
  if (depan > BATAS_TERTINGGAL_DETIK)
    return { aksi: 'loncat', ke: Math.max(o.awal, o.akhir - TUNDA_DETIK) };
  if (!o.menahan && !o.paused && depan < 0.1) return { aksi: 'tahan' };
  if (o.menahan && depan >= TUNDA_DETIK) return { aksi: 'lanjut' };
  return { aksi: 'tidak' };
}

/** Laju kejar (sedikit lebih cepat dari 1x) bila video tertinggal dari tepi live di bawah batas loncat. */
export const LAJU_KEJAR = 1.1;

/**
 * Laju pemutaran: kejar pelan (tanpa loncatan) saat penundaan melebihi `TUNDA_DETIK` + 0,5 dtk, kembali 1x saat
 * dekat target (histeresis: di antaranya laju tidak berubah). Kotak mengikuti `currentTime`, jadi tetap sinkron.
 */
export function lajuPemutaran(depan: number, lajuSekarang: number): number {
  if (depan > TUNDA_DETIK + 0.5) return LAJU_KEJAR;
  if (depan < TUNDA_DETIK + 0.15) return 1;
  return lajuSekarang;
}

export type CatatanDeteksi = {
  seq: number;
  /** Detik pada garis waktu video. */
  pts: number;
  kotak: KotakLive[];
};

/**
 * Panjang riwayat deteksi. 240 entri = ~30 dtk pada 8 FPS: cukup bila video tertinggal beberapa detik dari kepala
 * deteksi (mis. sumber yang datang bergelombang), supaya deteksi untuk frame yang sedang tampil tidak terbuang.
 */
export const RIWAYAT_MAKS = 240;

/** Tambah deteksi ke riwayat (pts < 0 / tak valid = pakai waktu video saat diterima). Mengembalikan catatan. */
export function catatDeteksi(
  riwayat: CatatanDeteksi[],
  d: { seq: number; pts: number; kotak: KotakLive[] },
  waktuVideo: number,
  maks = RIWAYAT_MAKS,
): CatatanDeteksi {
  const pts = Number.isFinite(d.pts) && d.pts >= 0 ? d.pts : waktuVideo;
  const c: CatatanDeteksi = { seq: d.seq, pts, kotak: d.kotak };
  riwayat.push(c);
  while (riwayat.length > maks) riwayat.shift();
  return c;
}

/** Deteksi yang ditampilkan pada `waktu` (detik video): yang terakhir dengan pts <= waktu, selama belum basi. */
export function pilihDeteksi(
  riwayat: readonly CatatanDeteksi[],
  waktu: number,
  maksUsia = MAKS_USIA_DETEKSI_DETIK,
): CatatanDeteksi | null {
  let terbaik: CatatanDeteksi | null = null;
  for (const c of riwayat) {
    if (c.pts <= waktu + 0.02 && (!terbaik || c.pts >= terbaik.pts)) terbaik = c;
  }
  if (!terbaik || waktu - terbaik.pts > maksUsia) return null;
  return terbaik;
}

/** Batas ekstrapolasi ke depan dari deteksi terakhir (detik); lebih dari ini kotak diam di posisi terakhir. */
export const MAKS_EKSTRAPOLASI_DETIK = 0.3;
/** Jarak dua deteksi (detik) yang masih dianggap berurutan untuk interpolasi/kecepatan. */
export const MAKS_JARAK_DETEKSI_DETIK = 0.6;
const MIN_JARAK_DETEKSI_DETIK = 0.02;

export type DeteksiTampil = {
  seq: number;
  pts: number;
  kotak: KotakLive[];
  /** Jumlah kotak yang digeser (interpolasi atau ekstrapolasi) dari posisi aslinya. */
  digeser: number;
};

export interface OpsiHalus {
  /** false = pakai deteksi apa adanya (tanpa interpolasi/ekstrapolasi). */
  halus?: boolean;
  maksEkstrapolasi?: number;
  /** Ukuran frame (piksel) supaya kotak yang digeser tidak keluar frame. */
  lebar?: number;
  tinggi?: number;
}

function geserKotak(
  k: KotakLive,
  dx: number,
  dy: number,
  lebar: number | undefined,
  tinggi: number | undefined,
): KotakLive {
  const w = Math.abs(k.x2 - k.x1);
  const h = Math.abs(k.y2 - k.y1);
  let lx = Math.max(-w, Math.min(w, dx));
  let ly = Math.max(-h, Math.min(h, dy));
  if (lebar && lebar > 0) {
    const lo = Math.min(0, -Math.min(k.x1, k.x2));
    const hi = Math.max(0, lebar - Math.max(k.x1, k.x2));
    lx = Math.max(lo, Math.min(hi, lx));
  }
  if (tinggi && tinggi > 0) {
    const lo = Math.min(0, -Math.min(k.y1, k.y2));
    const hi = Math.max(0, tinggi - Math.max(k.y1, k.y2));
    ly = Math.max(lo, Math.min(hi, ly));
  }
  return { ...k, x1: k.x1 + lx, x2: k.x2 + lx, y1: k.y1 + ly, y2: k.y2 + ly };
}

/**
 * Kotak yang digambar pada `waktu` (detik video). Dasarnya deteksi terakhir dengan pts <= waktu (`pilihDeteksi`).
 * Karena deteksi hanya ~5-8/dtk sedangkan video 25-30 frame/dtk, posisi kotak diperhalus per id track:
 *  - bila deteksi berikutnya (pts > waktu) sudah tiba dan memuat id yang sama: interpolasi linear (kotak tepat
 *    di antara dua posisi nyata; video sengaja diputar tertunda sehingga deteksi berikutnya biasanya sudah ada);
 *  - bila belum: ekstrapolasi pusat kotak dengan kecepatan dari dua deteksi terakhir id itu, paling jauh
 *    `maksEkstrapolasi` detik ke depan (ukuran kotak tetap, tidak keluar frame);
 *  - id baru (tanpa pasangan) digambar apa adanya. Hanya untuk tampilan, tidak dipakai untuk hitungan.
 */
export function deteksiUntukTampil(
  riwayat: readonly CatatanDeteksi[],
  waktu: number,
  o: OpsiHalus = {},
): DeteksiTampil | null {
  const d0 = pilihDeteksi(riwayat, waktu);
  if (!d0) return null;
  if (o.halus === false) return { seq: d0.seq, pts: d0.pts, kotak: d0.kotak, digeser: 0 };
  let cDepan: CatatanDeteksi | null = null;
  let cBelakang: CatatanDeteksi | null = null;
  for (const c of riwayat) {
    if (c.pts > d0.pts && (!cDepan || c.pts < cDepan.pts)) cDepan = c;
    if (c.pts < d0.pts && (!cBelakang || c.pts > cBelakang.pts)) cBelakang = c;
  }
  const depan = cDepan && cDepan.pts - d0.pts <= MAKS_JARAK_DETEKSI_DETIK ? cDepan : null;
  const belakang =
    cBelakang && d0.pts - cBelakang.pts <= MAKS_JARAK_DETEKSI_DETIK ? cBelakang : null;
  const petaId = (c: CatatanDeteksi | null) =>
    new Map<number, KotakLive>((c?.kotak ?? []).map((k): [number, KotakLive] => [k.id, k]));
  const idDepan = petaId(depan);
  const idBelakang = petaId(belakang);
  const maks = o.maksEkstrapolasi ?? MAKS_EKSTRAPOLASI_DETIK;
  let digeser = 0;
  const kotak = d0.kotak.map((k) => {
    const dp = idDepan.get(k.id);
    if (depan && dp && depan.pts - d0.pts >= MIN_JARAK_DETEKSI_DETIK) {
      const a = Math.max(0, Math.min(1, (waktu - d0.pts) / (depan.pts - d0.pts)));
      digeser++;
      return {
        ...k,
        x1: k.x1 + (dp.x1 - k.x1) * a,
        y1: k.y1 + (dp.y1 - k.y1) * a,
        x2: k.x2 + (dp.x2 - k.x2) * a,
        y2: k.y2 + (dp.y2 - k.y2) * a,
      };
    }
    const kb = idBelakang.get(k.id);
    if (belakang && kb && d0.pts - belakang.pts >= MIN_JARAK_DETEKSI_DETIK) {
      const dt = d0.pts - belakang.pts;
      const vx = (k.x1 + k.x2 - kb.x1 - kb.x2) / 2 / dt;
      const vy = (k.y1 + k.y2 - kb.y1 - kb.y2) / 2 / dt;
      const maju = Math.max(0, Math.min(maks, waktu - d0.pts));
      digeser++;
      return geserKotak(k, vx * maju, vy * maju, o.lebar, o.tinggi);
    }
    return k;
  });
  return { seq: d0.seq, pts: d0.pts, kotak, digeser };
}

/** Selisih kotak terhadap video (ms): positif = video sudah melewati waktu deteksi (kotak terlambat). */
export function selisihMs(waktuVideo: number, pts: number): number {
  return Math.round((waktuVideo - pts) * 1000);
}

// ------------------------------------------------------------------------------------------------ DOM (browser)

export interface OpsiPemutar {
  /** Galat yang tidak bisa dipulihkan (MIME tak didukung, dekode gagal). */
  onGalat: (pesan: string) => void;
}

export interface StatistikPemutar {
  /** Detik buffer di depan `currentTime`. */
  depan: number;
  loncat: number;
  antrean: number;
}

/** Pemutar MediaSource untuk satu aliran fMP4 (satu `video` -> satu pemutar; bangun ulang saat aliran dimulai ulang). */
export class PemutarMse {
  private readonly ms: MediaSource;
  private sb: SourceBuffer | null = null;
  private readonly url: string;
  private antre: Uint8Array[] = [];
  private byteAntre = 0;
  private readonly timer: ReturnType<typeof setInterval>;
  private mulaiMain = false;
  private menahan = false;
  private tutupnya = false;
  loncat = 0;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly mime: string,
    private readonly o: OpsiPemutar,
  ) {
    this.ms = new MediaSource();
    this.url = URL.createObjectURL(this.ms);
    this.ms.addEventListener('sourceopen', () => this.saatBuka(), { once: true });
    video.addEventListener('error', this.saatGalatVideo);
    video.src = this.url;
    this.timer = setInterval(() => this.tik(), 200);
  }

  private readonly saatGalatVideo = () => {
    if (!this.tutupnya) this.o.onGalat('Video tidak bisa diputar di browser ini.');
  };

  private saatBuka(): void {
    if (this.tutupnya) return;
    try {
      const sb = this.ms.addSourceBuffer(this.mime);
      sb.mode = 'segments';
      sb.addEventListener('updateend', () => this.pompa());
      sb.addEventListener('error', () => {
        if (!this.tutupnya) this.o.onGalat('Video tidak bisa diputar di browser ini.');
      });
      this.sb = sb;
      this.pompa();
    } catch {
      this.o.onGalat('Format video tidak didukung browser ini.');
    }
  }

  /** Tambah potongan fMP4 (pertama = init segment). */
  tambah(data: Uint8Array): void {
    if (this.tutupnya) return;
    this.antre.push(data);
    this.byteAntre += data.length;
    if (this.byteAntre > BATAS_ANTREAN_BYTE) {
      // pemutar tak mengejar: buang antrean lama (video akan loncat ke tepi live)
      const init = this.antre[0];
      this.antre = [];
      this.byteAntre = 0;
      if (init && !this.sb) this.antre.push(init);
      this.loncat++;
    }
    this.pompa();
  }

  private pompa(): void {
    const sb = this.sb;
    if (!sb || this.tutupnya || sb.updating || this.ms.readyState !== 'open') return;
    const hapus = hitungHapus(rentangDari(sb.buffered), this.video.currentTime);
    if (hapus) {
      try {
        sb.remove(hapus.mulai, hapus.akhir);
        return;
      } catch {
        // abaikan; lanjut menambah
      }
    }
    const d = this.antre.shift();
    if (!d) return;
    this.byteAntre -= d.length;
    try {
      sb.appendBuffer(d as BufferSource);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') {
        this.antre.unshift(d);
        this.byteAntre += d.length;
        const r = rentangDari(sb.buffered);
        const awal = r[0];
        const sampai = this.video.currentTime - 0.1;
        try {
          if (awal && sampai - awal.mulai > 0.2) sb.remove(awal.mulai, sampai);
          else {
            // tidak ada yang bisa dihapus: buang antrean dan loncat ke tepi live
            this.antre = [];
            this.byteAntre = 0;
            this.loncat++;
          }
        } catch {
          this.o.onGalat('Buffer video penuh.');
        }
      } else {
        this.o.onGalat('Video tidak bisa diputar di browser ini.');
      }
    }
  }

  private tik(): void {
    if (this.tutupnya) return;
    const v = this.video;
    const r = rentangDari(v.buffered);
    const akhir = r[r.length - 1];
    if (!akhir) return;
    const a = putuskanPemutar({
      mulaiMain: this.mulaiMain,
      paused: v.paused,
      menahan: this.menahan,
      awal: akhir.mulai,
      akhir: akhir.akhir,
      waktu: v.currentTime,
    });
    if (a.aksi === 'mulai') {
      v.currentTime = a.ke;
      this.mulaiMain = true;
      this.putar();
    } else if (a.aksi === 'loncat') {
      v.currentTime = a.ke;
      this.loncat++;
    } else if (a.aksi === 'tahan') {
      v.pause();
      this.menahan = true;
    } else if (a.aksi === 'lanjut') {
      this.menahan = false;
      this.putar();
    }
    if (this.mulaiMain && !this.menahan) {
      const laju = lajuPemutaran(akhir.akhir - v.currentTime, v.playbackRate);
      if (v.playbackRate !== laju) v.playbackRate = laju;
    }
  }

  private putar(): void {
    void this.video.play().catch(() => {});
  }

  statistik(): StatistikPemutar {
    const r = rentangDari(this.video.buffered);
    const akhir = r[r.length - 1];
    return {
      depan: akhir ? Math.max(0, akhir.akhir - this.video.currentTime) : 0,
      loncat: this.loncat,
      antrean: this.antre.length,
    };
  }

  tutup(): void {
    if (this.tutupnya) return;
    this.tutupnya = true;
    clearInterval(this.timer);
    this.video.removeEventListener('error', this.saatGalatVideo);
    this.antre = [];
    try {
      this.video.pause();
      this.video.removeAttribute('src');
      this.video.load();
    } catch {
      // elemen sudah dilepas
    }
    URL.revokeObjectURL(this.url);
  }
}
