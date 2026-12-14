/**
 * Penulis sampel angka per detik (logika murni, tanpa basis data). Pengelola sesi live memanggil `catat` tiap
 * frame; frame dalam satu detik digabung menjadi SATU baris, lalu baris dikirim ke `simpan` per batch.
 *
 * Keputusan (25 Nov 2026):
 *  - `masuk`/`keluar` disimpan sebagai SELISIH per detik, bukan kumulatif. Hitungan kumulatif dari `MesinLalin`
 *    kembali ke 0 tiap mesin dibuat ulang (sambung ulang, klip uji diulang), jadi selisih negatif dianggap reset
 *    (selisih = nilai baru). Dengan selisih, agregat per menit/jam cukup dijumlah.
 *  - Nilai lain (antrean, total di zona, menunggu, per kelas) = rata-rata frame dalam detik itu; fps = nilai terakhir.
 *  - Sampel mode rekaman (`klip-uji`) ikut disimpan dengan sumber 'rekaman'; bisa dimatikan (`rekaman: false`,
 *    env SAMPEL_REKAMAN=0 di perakitan bawaan).
 *  - Antrean input-output (27 Nov 2026, `hitungan.antreanIo`): rata-rata frame yang memilikinya; null bila tidak ada.
 *  - Per jenis (A1, 14 Des 2026, `jenis.ts`): `masukJenis`/`keluarJenis` = selisih per jenis dari `masukPerKelas`/
 *    `keluarPerKelas` kumulatif (reset mengikuti total). `masukSisi` = selisih jumlah `masukSisi` semua kaki
 *    bergaris masuk (terpisah dari `masuk`). null bila hitungan tidak memuatnya (tanpa penanda / tanpa garis masuk).
 *    Cara menghitung `masuk`/`keluar` TIDAK berubah.
 * Galat `simpan` ditelan (dicatat lewat `log`) supaya sesi live tidak pernah berhenti karena basis data.
 */
import type { HitunganLive, SumberLive } from '../deteksi/kontrak-live';
import { petaKeJenis, selisihPerJenis, tambahJenis } from './jenis';

export interface MasukanSampel {
  kameraId: string;
  sumber: SumberLive;
  waktuMs: number;
  hitungan: HitunganLive;
  fps: number;
}

/** Kait yang dipanggil pengelola sesi live. */
export interface KaitSampel {
  catat(m: MasukanSampel): void;
  /** Sesi berhenti: tutup detik terakhir dan tulis sisa batch. */
  selesai(kameraId: string): void;
}

export interface BarisSampel {
  kameraId: string;
  waktu: number;
  sumber: SumberLive;
  antreanPersen: number | null;
  totalDiZona: number;
  perKelas: Record<string, number>;
  masuk: number;
  keluar: number;
  menunggu: number;
  fps: number;
  adaPenanda: boolean;
  /** Antrean input-output (opsional; baris lama/tanpa garis masuk = null). */
  antreanIo?: number | null;
  antreanIoPerKelas?: Record<string, number> | null;
  /** Antrean % dari kotak (utama sejak 1 Des 2026); `antreanPersen` = dari latar (pembanding). */
  antreanKotak?: number | null;
  /** Masuk/keluar per jenis (selisih dalam detik itu) dan masuk lewat sisi zona; null/tidak ada = tidak direkam. */
  masukJenis?: Record<string, number> | null;
  keluarJenis?: Record<string, number> | null;
  masukSisi?: number | null;
}

interface Ember {
  detik: number;
  sumber: SumberLive;
  n: number;
  antrean: number;
  nAntrean: number;
  total: number;
  menunggu: number;
  perKelas: Record<string, number>;
  masuk: number;
  keluar: number;
  fps: number;
  adaPenanda: boolean;
  kotak: number;
  nKotak: number;
  io: number;
  nIo: number;
  ioPerKelas: Record<string, number>;
  masukJenis: Record<string, number>;
  keluarJenis: Record<string, number>;
  adaJenis: boolean;
  sisi: number;
  adaSisi: boolean;
}

interface Keadaan {
  ember: Ember | null;
  masukTerakhir: number;
  keluarTerakhir: number;
  masukJenisTerakhir: Record<string, number>;
  keluarJenisTerakhir: Record<string, number>;
  sisiTerakhir: number;
}

/**
 * Jumlah `masukSisi` semua kaki bergaris masuk; undefined bila tidak ada kaki seperti itu (kolom null).
 * Catatan: bila jumlah kaki bergaris masuk berubah (kaki hilang/muncul) atau lapis dibuat ulang, jumlah bisa turun:
 * selisih memakai aturan reset yang sama (turun = nilai baru, tidak pernah negatif). Saat kaki hilang lalu muncul
 * lagi, selisih dihitung terhadap nilai terakhir yang terlihat. Angka sisi hanya indikatif.
 */
function masukSisiKumulatif(h: HitunganLive): number | undefined {
  let ada = false;
  let n = 0;
  for (const k of h.kaki ?? []) {
    if (!k.antreanIo) continue;
    ada = true;
    n += k.antreanIo.masukSisi ?? 0;
  }
  return ada ? n : undefined;
}

export interface OpsiPenulis {
  simpan: (baris: BarisSampel[]) => void;
  ukuranBatch?: number;
  rekaman?: boolean;
  log?: (pesan: string, meta?: Record<string, unknown>) => void;
}

const bulat = (v: number, d: number) => {
  const f = 10 ** d;
  return Math.round(v * f) / f;
};

const selisih = (kini: number, lalu: number) => (kini >= lalu ? kini - lalu : Math.max(0, kini));

export class PenulisSampel implements KaitSampel {
  private readonly keadaan = new Map<string, Keadaan>();
  private penyangga: BarisSampel[] = [];
  private readonly ukuranBatch: number;
  private readonly rekaman: boolean;

  constructor(private readonly o: OpsiPenulis) {
    this.ukuranBatch = Math.max(1, o.ukuranBatch ?? 10);
    this.rekaman = o.rekaman ?? true;
  }

  catat(m: MasukanSampel): void {
    if (m.sumber === 'rekaman' && !this.rekaman) return;
    const h = m.hitungan;
    let st = this.keadaan.get(m.kameraId);
    if (!st) {
      st = {
        ember: null,
        masukTerakhir: 0,
        keluarTerakhir: 0,
        masukJenisTerakhir: {},
        keluarJenisTerakhir: {},
        sisiTerakhir: 0,
      };
      this.keadaan.set(m.kameraId, st);
    }
    let dMasuk = selisih(h.masuk, st.masukTerakhir);
    let dKeluar = selisih(h.keluar, st.keluarTerakhir);
    // Per jenis: dihitung sebelum `masukTerakhir` diperbarui. Reset = total ATAU salah satu jenis turun (mesin
    // dibuat ulang bisa menurunkan satu jenis tanpa menurunkan total). Bila hitungan per jenis ada, `masuk`/`keluar`
    // diturunkan dari jumlah per jenis supaya invarian jumlah-per-jenis = total selalu benar; pada keadaan normal
    // (kumulatif naik) hasilnya identik dengan rumus selisih total.
    let dMasukJenis: Record<string, number> | null = null;
    let dKeluarJenis: Record<string, number> | null = null;
    if (h.masukPerKelas || h.keluarPerKelas) {
      const masukJ = petaKeJenis(h.masukPerKelas);
      const keluarJ = petaKeJenis(h.keluarPerKelas);
      const turun = (kini: Record<string, number>, lalu: Record<string, number>) =>
        Object.entries(lalu).some(([j, v]) => (kini[j] ?? 0) < v);
      const resetMasuk = h.masuk < st.masukTerakhir || turun(masukJ, st.masukJenisTerakhir);
      const resetKeluar = h.keluar < st.keluarTerakhir || turun(keluarJ, st.keluarJenisTerakhir);
      dMasukJenis = selisihPerJenis(masukJ, st.masukJenisTerakhir, resetMasuk);
      dKeluarJenis = selisihPerJenis(keluarJ, st.keluarJenisTerakhir, resetKeluar);
      dMasuk = Object.values(dMasukJenis).reduce((a, b) => a + b, 0);
      dKeluar = Object.values(dKeluarJenis).reduce((a, b) => a + b, 0);
      st.masukJenisTerakhir = masukJ;
      st.keluarJenisTerakhir = keluarJ;
    }
    const sisiKini = masukSisiKumulatif(h);
    let dSisi: number | null = null;
    if (sisiKini !== undefined) {
      dSisi = selisih(sisiKini, st.sisiTerakhir);
      st.sisiTerakhir = sisiKini;
    }
    st.masukTerakhir = h.masuk;
    st.keluarTerakhir = h.keluar;
    const detik = Math.floor(m.waktuMs / 1000) * 1000;
    if (st.ember && st.ember.detik !== detik) this.tutupEmber(m.kameraId, st);
    st.ember ??= {
      detik,
      sumber: m.sumber,
      n: 0,
      antrean: 0,
      nAntrean: 0,
      total: 0,
      menunggu: 0,
      perKelas: {},
      masuk: 0,
      keluar: 0,
      fps: 0,
      adaPenanda: false,
      kotak: 0,
      nKotak: 0,
      io: 0,
      nIo: 0,
      ioPerKelas: {},
      masukJenis: {},
      keluarJenis: {},
      adaJenis: false,
      sisi: 0,
      adaSisi: false,
    };
    const e = st.ember;
    e.n++;
    if (h.antreanPersen !== null && Number.isFinite(h.antreanPersen)) {
      e.antrean += h.antreanPersen;
      e.nAntrean++;
    }
    if (
      h.antreanKotakPersen !== null &&
      h.antreanKotakPersen !== undefined &&
      Number.isFinite(h.antreanKotakPersen)
    ) {
      e.kotak += h.antreanKotakPersen;
      e.nKotak++;
    }
    e.total += h.totalDiZona;
    e.menunggu += h.menunggu;
    for (const [k, v] of Object.entries(h.perKelasDiZona)) e.perKelas[k] = (e.perKelas[k] ?? 0) + v;
    e.masuk += dMasuk;
    e.keluar += dKeluar;
    if (dMasukJenis && dKeluarJenis) {
      e.adaJenis = true;
      tambahJenis(e.masukJenis, dMasukJenis);
      tambahJenis(e.keluarJenis, dKeluarJenis);
    }
    if (dSisi !== null) {
      e.adaSisi = true;
      e.sisi += dSisi;
    }
    e.fps = m.fps;
    e.adaPenanda = h.adaPenanda;
    if (h.antreanIo && Number.isFinite(h.antreanIo.total)) {
      e.io += h.antreanIo.total;
      e.nIo++;
      for (const [k, v] of Object.entries(h.antreanIo.perKelas))
        e.ioPerKelas[k] = (e.ioPerKelas[k] ?? 0) + v;
    }
  }

  selesai(kameraId: string): void {
    const st = this.keadaan.get(kameraId);
    if (st) this.tutupEmber(kameraId, st);
    this.keadaan.delete(kameraId);
    this.tulis();
  }

  /** Tulis sisa penyangga (mis. saat server ditutup). */
  tulis(): void {
    if (!this.penyangga.length) return;
    const batch = this.penyangga;
    this.penyangga = [];
    try {
      this.o.simpan(batch);
    } catch (e) {
      this.o.log?.('sampel: gagal menulis batch', {
        baris: batch.length,
        galat: (e instanceof Error ? e.message : String(e)).slice(0, 200),
      });
    }
  }

  private tutupEmber(kameraId: string, st: Keadaan): void {
    const e = st.ember;
    st.ember = null;
    if (!e || e.n === 0) return;
    const perKelas: Record<string, number> = {};
    for (const [k, v] of Object.entries(e.perKelas)) perKelas[k] = bulat(v / e.n, 2);
    this.penyangga.push({
      kameraId,
      waktu: e.detik,
      sumber: e.sumber,
      antreanPersen: e.nAntrean ? bulat(e.antrean / e.nAntrean, 1) : null,
      totalDiZona: bulat(e.total / e.n, 2),
      perKelas,
      masuk: e.masuk,
      keluar: e.keluar,
      menunggu: bulat(e.menunggu / e.n, 2),
      fps: bulat(e.fps, 1),
      adaPenanda: e.adaPenanda,
      antreanKotak: e.nKotak ? bulat(e.kotak / e.nKotak, 1) : null,
      masukJenis: e.adaJenis ? e.masukJenis : null,
      keluarJenis: e.adaJenis ? e.keluarJenis : null,
      masukSisi: e.adaSisi ? e.sisi : null,
      antreanIo: e.nIo ? bulat(e.io / e.nIo, 2) : null,
      antreanIoPerKelas: e.nIo
        ? Object.fromEntries(
            Object.entries(e.ioPerKelas).map(([k, v]) => [k, bulat(v / e.nIo, 2)] as const),
          )
        : null,
    });
    if (this.penyangga.length >= this.ukuranBatch) this.tulis();
  }
}
