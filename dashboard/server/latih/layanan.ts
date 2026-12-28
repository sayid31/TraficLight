/**
 * Perakitan alat latih (singleton proses): perekam klip, daftar klip + kuota, hapus klip, dan pembersih retensi
 * (saat mulai dan tiap jam). Dependensi (daftar CCTV, jam, folder, ffmpeg) bisa disuntik di tes lewat
 * `buatLayananLatih`. Alamat CCTV hanya lewat `urlUntuk` dan tidak pernah keluar dari modul ini.
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { AUDIT_ACTIONS, type AuditAction, type AuditInput, audit } from '../audit';
import { simpanAcuan, statusAcuan } from '../cctv/acuan';
import { GalatCctv } from '../cctv/galat';
import { layananCctv } from '../cctv/layanan';
import { pesanGalatAman } from '../cctv/penyamaran';
import { bacaPrivasi, dimensiJpeg } from '../cctv/snapshot';
import { jalurFfmpeg } from '../deteksi/ffmpeg';
import { pasangTapHuluLive } from '../deteksi/live-aktif';
import { gerbangBerat, klipTerkunci, pesanGerbang } from '../deteksi/tugas-berat';
import { logger } from '../logger';
import { versiAktif } from '../penanda/layanan';
import {
  bacaMetaFrame,
  intervalSah,
  PengambilFrame,
  RE_BERKAS_FRAME,
  type StatusFrame,
} from './frame';
import {
  bacaKotakLabel,
  daftarFrameKlip,
  hapusMiniKlip,
  hapusSatuFrame,
  type ItemFrame,
  jalurFrameAda,
  jalurGambarBerlabel,
  jalurLabelBerlabel,
  type KotakLabel,
  pastikanMini,
  pastikanNamaFrame,
  type StatusLabel,
  statusLabelFrame,
} from './galeri';
import {
  DIR_DASHBOARD,
  dirBerlabel,
  dirFrame,
  dirFrameMeta,
  dirFrameSementara,
  dirLatih,
  dirRekaman,
  dirSementara,
  jalurDatasetZip,
  jalurKlip,
  jalurRingkasanDataset,
  NamaTidakSah,
  siapkanFolder,
} from './jalur';
import { namaKlipSah, slugLokasi } from './nama';
import { CONF_BAWAAN, confSah, type KotakUsulan, type Pralabel, pralabelBawaan } from './pralabel';
import { AlatPython, foldersIndonesia, GalatAlat, jalurPython } from './python';
import {
  bacaMeta,
  type DepRekam,
  type KonteksRekam,
  PerekamKlip,
  pemijahRekamBun,
  type StatusTugas,
} from './rekam';
import { mulaiRelayHls } from './relay-hls';
import {
  type AlasanHapus,
  alasanHapus,
  hitungKuota,
  type KonfigLatih,
  type Kuota,
  konfigLatihDariEnv,
  type MetaKlip,
  sisaUmurJam,
} from './retensi';

const JAM_MS = 3_600_000;
/** Berkas sementara (`.sementara/`) yatim lebih tua dari ini dihapus saat tidak ada tugas. */
const UMUR_SEMENTARA_MS = 6 * JAM_MS;

export interface InfoKlip {
  nama: string;
  ukuranByte: number;
  /** ISO waktu mulai (dari metadata; klip manual: waktu ubah berkas). */
  mulai: string;
  durasiDetik: number | null;
  kameraId: string | null;
  gt: boolean | null;
  privasi: boolean | null;
  frameDiambil: boolean | null;
  /** Perekaman terputus tetapi bagian yang ada cukup panjang. */
  terpotong: boolean | null;
  /** Sisa umur sebelum dihapus otomatis (jam); null = tidak dihapus otomatis (klip manual). */
  sisaUmurJam: number | null;
  /** true bila dibuat server (punya metadata) dan karena itu ikut retensi otomatis. */
  dikelola: boolean;
}

export type AksiAuditAlat =
  | 'frame'
  | 'frame_batal'
  | 'hapus_frame'
  | 'hapus_frame_pilih'
  | 'frame_acuan'
  | 'hapus_label'
  | 'dataset'
  | 'unduh_dataset';

export interface InfoFrameKlip {
  nama: string;
  grup: string;
  jumlah: number;
  berlabel: number;
  /** Dari `berlabel`: jumlah frame yang ditandai kosong (tanpa kendaraan). */
  kosong: number;
  gt: boolean;
  intervalDetik: number | null;
  diambil: string | null;
}

export interface InfoGrup {
  grup: string;
  frame: number;
  kotak: number;
  klip: string[];
  gt: boolean;
  peranUsulan: 'otomatis' | 'test';
}

export interface PembandingAcuan {
  sumber: 'penanda' | 'acuan';
  lebar: number;
  tinggi: number;
}

/** 409: rasio aspek frame beda dengan penanda/acuan lama; simpan hanya dengan `paksa`. */
export class GalatRasioAcuan extends GalatCctv {
  constructor(
    readonly frame: { lebar: number; tinggi: number },
    readonly pembanding: PembandingAcuan,
  ) {
    super(
      409,
      'ACUAN_RASIO_BEDA',
      'Rasio aspek frame berbeda dengan penanda/acuan yang sudah ada; penanda bisa bergeser. Konfirmasi untuk tetap menyimpan.',
    );
  }
}

const rasioBeda = (a: { lebar: number; tinggi: number }, b: { lebar: number; tinggi: number }) =>
  Math.abs(a.lebar / a.tinggi / (b.lebar / b.tinggi) - 1) > 0.01;

export interface InfoGaleriKlip {
  klip: string;
  kameraId: string | null;
  gt: boolean;
  intervalDetik: number | null;
  diambil: string | null;
  frame: ItemFrame[];
}

export const PERAN_GRUP = ['latih', 'val', 'test', 'tidak', 'otomatis'] as const;
export type PeranGrup = (typeof PERAN_GRUP)[number];

/** Grup = tanggal + jam (YYYYMMDD-HH) dari nama klip; sama dengan `grup_dari_klip` di siapkan_dataset.py. */
export function grupDariKlip(klip: string): string {
  const m = /(\d{8})-(\d{2})\d{2}/.exec(klip);
  return m ? `${m[1]}-${m[2]}` : klip;
}

const MAKS_KOTAK_LABEL = 500;

export interface DepLayananLatih extends Omit<DepRekam, 'terpakaiByte' | 'tugasLainAktif'> {
  /** Pemanggil `latih/alat_ui.py`; tanpa ini fitur paket/label/dataset mati (503). */
  python?: AlatPython;
  /** Pra-label (usulan kotak); bawaan: singleton proses dengan model ONNX live. */
  pralabel?: Pralabel;
  /** Folder Indonesia Vehicle v1 (env LATIH_INDONESIA). */
  indonesia?(): string[];
  /** Audit aksi frame/label/dataset (konteks null tidak dipakai). */
  auditAlat?(e: {
    aksi: AksiAuditAlat;
    konteks: KonteksRekam;
    targetId: string;
    /** Bawaan 'klip'. */
    targetType?: AuditInput['targetType'];
    ringkas: string;
    meta: Record<string, unknown>;
  }): void;
  /** Ukuran acuan penanda aktif satu kamera (bawaan: dari tabel penanda_versi); null bila belum ada. */
  ukuranPenanda?(kameraId: string): { lebar: number; tinggi: number } | null;
  /** Audit aksi hapus (manual oleh pengguna, atau otomatis dengan konteks null). */
  auditHapus?(e: {
    nama: string;
    konteks: KonteksRekam | null;
    alasan: AlasanHapus | 'manual';
    meta: Record<string, unknown>;
  }): void;
}

export class LayananLatih {
  readonly perekam: PerekamKlip;
  readonly frame: PengambilFrame;
  private pythonSibuk = false;
  /** Simpan label sedang jalan (>0): menolak dataset/impor/ambil frame/hapus frame. Rekam tidak terpengaruh. */
  private labelJalan = 0;
  private rantaiLabel: Promise<unknown> = Promise.resolve();

  constructor(private readonly dep: DepLayananLatih) {
    this.perekam = new PerekamKlip({
      ...dep,
      terpakaiByte: () => this.terpakaiByte(),
      tugasLainAktif: () => this.frame.berjalan,
    });
    this.frame = new PengambilFrame({
      dir: dep.dir,
      ffmpeg: dep.ffmpeg,
      pemijah: dep.pemijah,
      lainAktif: () =>
        this.perekam.berjalan || this.pythonSibuk || this.labelJalan > 0 || gerbangBerat() !== null,
      setelahSukses: (e) => this.setelahFrame(e),
      log: dep.log,
      sekarang: dep.sekarang,
      audit: (e) =>
        dep.auditAlat?.({
          aksi: e.aksi === 'frame' ? 'frame' : 'frame_batal',
          konteks: e.konteks,
          targetId: String(e.meta.klip ?? ''),
          ringkas:
            e.aksi === 'frame'
              ? `Ambil frame klip ${String(e.meta.klip)}`
              : `Ambil frame klip ${String(e.meta.klip)} dibatalkan`,
          meta: e.meta,
        }),
    });
  }

  private sekarang(): number {
    return (this.dep.sekarang ?? Date.now)();
  }

  get dir(): string {
    return this.dep.dir;
  }

  /** Total ukuran semua berkas di `rekaman/` (termasuk `.sementara/` dan klip manual). */
  terpakaiByte(): number {
    const jumlah = (d: string): number => {
      let total = 0;
      let isi: import('node:fs').Dirent[];
      try {
        isi = readdirSync(d, { withFileTypes: true });
      } catch {
        return 0;
      }
      for (const e of isi) {
        const p = path.join(d, e.name);
        try {
          total += e.isDirectory() ? jumlah(p) : statSync(p).size;
        } catch {
          // berkas hilang di tengah jalan
        }
      }
      return total;
    };
    return jumlah(dirRekaman(this.dep.dir));
  }

  kuota(): Kuota {
    return hitungKuota(this.terpakaiByte(), this.dep.konfig());
  }

  konfig(): KonfigLatih {
    return this.dep.konfig();
  }

  daftarKlip(): InfoKlip[] {
    const d = dirRekaman(this.dep.dir);
    let nama: string[];
    try {
      nama = readdirSync(d)
        .filter((f) => f.endsWith('.mp4'))
        .map((f) => f.slice(0, -4))
        .filter(namaKlipSah);
    } catch {
      return [];
    }
    const k = this.dep.konfig();
    const now = this.sekarang();
    const hasil: InfoKlip[] = [];
    for (const n of nama) {
      const j = jalurKlip(this.dep.dir, n);
      let st: ReturnType<typeof statSync>;
      try {
        st = statSync(j.mp4);
      } catch {
        continue;
      }
      const meta = bacaMeta(j.json);
      const mulaiMs = meta ? Date.parse(meta.mulai) : st.mtimeMs;
      hasil.push({
        nama: n,
        ukuranByte: st.size,
        mulai: new Date(mulaiMs).toISOString(),
        durasiDetik: meta?.durasiDetik ?? null,
        kameraId: meta?.kameraId ?? null,
        gt: meta?.gt ?? null,
        privasi: meta?.privasi ?? null,
        frameDiambil: meta ? meta.frameDiambil !== null : null,
        terpotong: meta ? meta.status === 'terpotong' : null,
        sisaUmurJam: meta ? sisaUmurJam(meta, mulaiMs, now, k) : null,
        dikelola: meta !== null,
      });
    }
    return hasil.sort((a, b) => (a.mulai < b.mulai ? 1 : a.mulai > b.mulai ? -1 : 0));
  }

  /** Tugas aktif (rekam atau frame), atau yang terakhir selesai. */
  status(): StatusTugas | StatusFrame | null {
    const f = this.frame.status();
    const r = this.perekam.status();
    if (this.frame.berjalan) return f;
    if (this.perekam.berjalan) return r;
    if (f && r) return f.mulai > r.mulai ? f : r;
    return f ?? r;
  }

  /** Batalkan tugas yang berjalan (frame atau rekam). */
  batal(konteks: KonteksRekam): boolean {
    return this.frame.berjalan ? this.frame.batal(konteks) : this.perekam.batal(konteks);
  }

  /** Tugas alat latih yang memakai CPU (Python dataset/label, ambil frame) sedang berjalan. Dipakai gerbang model. */
  get alatSibuk(): boolean {
    return this.pythonSibuk || this.labelJalan > 0 || this.frame.berjalan;
  }

  private setelahFrame(e: {
    nama: string;
    gt: boolean;
    jumlah: number;
    meta: MetaKlip | null;
  }): boolean {
    if (!e.meta) return false;
    const j = jalurKlip(this.dep.dir, e.nama);
    try {
      const mentah = JSON.parse(readFileSync(j.json, 'utf8')) as Record<string, unknown>;
      mentah.frameDiambil = new Date(this.sekarang()).toISOString();
      writeFileSync(`${j.json}.tmp`, `${JSON.stringify(mentah, null, 2)}\n`);
      renameSync(`${j.json}.tmp`, j.json);
    } catch {
      // metadata hilang: tetap lanjut
    }
    if (e.gt || !this.dep.konfig().hapusSetelahFrame) return false;
    this.hapusBerkas(e.nama);
    this.dep.log?.('latih: klip dihapus otomatis', { nama: e.nama, alasan: 'setelah_frame' });
    this.dep.auditHapus?.({
      nama: e.nama,
      konteks: null,
      alasan: 'setelah_frame',
      meta: {
        nama: e.nama,
        kameraId: e.meta.kameraId,
        ukuranByte: e.meta.ukuranByte,
        alasan: 'setelah_frame',
      },
    });
    return true;
  }

  // ---- frame ----

  private berkasFrameKlip(klip: string): string[] {
    try {
      return readdirSync(dirFrame(this.dep.dir)).filter(
        (f) => RE_BERKAS_FRAME.exec(f)?.[1] === klip,
      );
    } catch {
      return [];
    }
  }

  private stemBerlabel(): string[] {
    try {
      return readdirSync(path.join(dirBerlabel(this.dep.dir), 'images'))
        .filter((f) => f.endsWith('.jpg'))
        .map((f) => f.slice(0, -4));
    } catch {
      return [];
    }
  }

  private klipGtBerlabel(): Set<string> {
    try {
      const v = JSON.parse(
        readFileSync(path.join(dirBerlabel(this.dep.dir), 'klip_gt.json'), 'utf8'),
      );
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  }

  /** Mulai ambil frame dari klip lokal. GT ditolak 422 kecuali `paksa`. */
  mulaiFrame(
    nama: string,
    o: { intervalDetik: number; buangMirip: boolean; paksa?: boolean },
    konteks: KonteksRekam,
  ): StatusFrame {
    if (!namaKlipSah(nama)) throw new NamaTidakSah();
    const info = this.daftarKlip().find((k) => k.nama === nama);
    if (!info) throw new GalatCctv(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
    if (this.perekam.namaAktif === nama)
      throw new GalatCctv(409, 'KLIP_SEDANG_DIREKAM', 'Klip ini sedang direkam.');
    if (!intervalSah(o.intervalDetik))
      throw new GalatCctv(422, 'INTERVAL_TIDAK_VALID', 'Interval harus 0,5 sampai 30 detik.');
    const gt = info.gt === true;
    if (gt && o.paksa !== true)
      throw new GalatCctv(
        422,
        'KLIP_GT_DITOLAK',
        'Klip hitungan manual tidak diambil frame-nya kecuali dipaksa (frame hanya untuk grup test).',
      );
    const berlabel = this.stemBerlabel().some(
      (s) => RE_BERKAS_FRAME.exec(`${s}.jpg`)?.[1] === nama,
    );
    if (this.berkasFrameKlip(nama).length > 0 || berlabel)
      throw new GalatCctv(
        409,
        'FRAME_SUDAH_ADA',
        'Frame klip ini sudah ada. Hapus frame klip ini lebih dulu (frame berlabel tidak bisa diganti).',
      );
    const meta = bacaMeta(jalurKlip(this.dep.dir, nama).json);
    return this.frame.mulai(
      nama,
      { intervalDetik: o.intervalDetik, buangMirip: o.buangMirip === true, gt },
      meta,
      konteks,
    );
  }

  /** Jumlah frame per klip (tanpa gambar) + status alat Python. */
  infoFrame(): {
    klip: InfoFrameKlip[];
    totalFrame: number;
    totalBerlabel: number;
    pythonSiap: boolean;
    pythonMasalah: string | null;
    indonesia: { diatur: number; ada: number };
  } {
    const jumlah = new Map<string, number>();
    try {
      for (const f of readdirSync(dirFrame(this.dep.dir))) {
        const k = RE_BERKAS_FRAME.exec(f)?.[1];
        if (k) jumlah.set(k, (jumlah.get(k) ?? 0) + 1);
      }
    } catch {
      // belum ada folder frame
    }
    const berlabel = new Map<string, number>();
    for (const s of this.stemBerlabel()) {
      const k = RE_BERKAS_FRAME.exec(`${s}.jpg`)?.[1];
      if (k) berlabel.set(k, (berlabel.get(k) ?? 0) + 1);
    }
    const kosongPerKlip = new Map<string, number>();
    for (const s of this.stemBerlabel()) {
      const k = RE_BERKAS_FRAME.exec(`${s}.jpg`)?.[1];
      if (k && statusLabelFrame(this.dep.dir, s).status === 'kosong')
        kosongPerKlip.set(k, (kosongPerKlip.get(k) ?? 0) + 1);
    }
    const gtBl = this.klipGtBerlabel();
    const klip: InfoFrameKlip[] = [...new Set([...jumlah.keys(), ...berlabel.keys()])]
      .sort()
      .map((nama) => {
        const m = bacaMetaFrame(this.dep.dir, nama);
        return {
          nama,
          grup: grupDariKlip(nama),
          jumlah: jumlah.get(nama) ?? 0,
          berlabel: berlabel.get(nama) ?? 0,
          kosong: kosongPerKlip.get(nama) ?? 0,
          gt: Boolean(m?.gt) || gtBl.has(nama),
          intervalDetik: m?.intervalDetik || null,
          diambil: m?.diambil || null,
        };
      });
    const folder = this.dep.indonesia?.() ?? [];
    return {
      klip,
      totalFrame: klip.reduce((a, k) => a + k.jumlah, 0),
      totalBerlabel: klip.reduce((a, k) => a + k.berlabel, 0),
      pythonSiap: this.dep.python?.siap() ?? false,
      pythonMasalah: this.dep.python
        ? this.dep.python.masalah()
        : 'Alat dataset tidak dikonfigurasi.',
      indonesia: {
        diatur: folder.length,
        ada: folder.filter((f) => existsSync(path.join(f, 'data.yaml'))).length,
      },
    };
  }

  hapusFrame(klip: string, konteks: KonteksRekam): { dihapus: number } {
    if (!namaKlipSah(klip)) throw new NamaTidakSah();
    if (this.frame.namaAktif === klip)
      throw new GalatCctv(409, 'TUGAS_BERJALAN', 'Frame klip ini sedang diambil.');
    if (this.pythonSibuk || this.labelJalan > 0)
      throw new GalatCctv(409, 'TUGAS_BERJALAN', 'Alat dataset sedang berjalan. Tunggu sebentar.');
    const berkas = this.berkasFrameKlip(klip);
    if (berkas.length === 0) {
      hapusMiniKlip(this.dep.dir, klip); // sapu thumbnail yatim
      throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Tidak ada frame untuk klip ini.');
    }
    for (const f of berkas) rmSync(path.join(dirFrame(this.dep.dir), f), { force: true });
    hapusMiniKlip(this.dep.dir, klip);
    rmSync(path.join(dirFrameMeta(this.dep.dir), `${klip}.json`), { force: true });
    this.dep.log?.('latih: frame dihapus', { klip, jumlah: berkas.length });
    this.dep.auditAlat?.({
      aksi: 'hapus_frame',
      konteks,
      targetId: klip,
      ringkas: `Hapus ${berkas.length} frame klip ${klip}`,
      meta: { klip, jumlah: berkas.length },
    });
    return { dihapus: berkas.length };
  }

  // ---- galeri frame ----

  private pastikanBebasLatih(): void {
    if (this.frame.berjalan || this.perekam.berjalan || this.pythonSibuk || this.labelJalan > 0)
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
  }

  /** Daftar frame satu klip untuk galeri (tanpa gambar). */
  galeriKlip(klip: string): InfoGaleriKlip {
    const frame = daftarFrameKlip(this.dep.dir, klip);
    const m = bacaMetaFrame(this.dep.dir, klip);
    return {
      klip,
      kameraId: m?.kameraId ?? null,
      gt: Boolean(m?.gt) || this.klipGtBerlabel().has(klip),
      intervalDetik: m?.intervalDetik || null,
      diambil: m?.diambil || null,
      frame,
    };
  }

  /** Jalur gambar penuh (divalidasi); 404 bila tidak ada. */
  jalurGambarFrame(klip: string, nama: string): string {
    const j = jalurFrameAda(this.dep.dir, klip, nama);
    if (!j) throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    return j;
  }

  // ---- label per frame (UI) ----

  /** Label satu frame (hanya baca). 400 nama tidak sah, 404 frame tidak ada. */
  bacaLabel(
    klip: string,
    nama: string,
  ): { status: StatusLabel; kotak: KotakLabel[]; gt: boolean; kameraId: string | null } {
    this.jalurGambarFrame(klip, nama);
    const m = bacaMetaFrame(this.dep.dir, klip);
    return {
      status: statusLabelFrame(this.dep.dir, nama).status,
      kotak: bacaKotakLabel(this.dep.dir, nama),
      gt: Boolean(m?.gt) || this.klipGtBerlabel().has(klip),
      kameraId: m?.kameraId ?? null,
    };
  }

  /**
   * Kunci simpan label. Menolak 409 bila dataset/impor berjalan atau ambil frame sedang berjalan untuk klip yang
   * sama; tidak menunggu/menghalangi rekam. Simpan label bersamaan diantrekan (satu per satu) supaya
   * `klip_gt.json` tidak bentrok.
   */
  private async denganPythonLabel<T>(klip: string, fn: (py: AlatPython) => Promise<T>): Promise<T> {
    const py = this.dep.python;
    const m = py ? py.masalah() : 'Alat dataset tidak dikonfigurasi.';
    if (!py || m) throw new GalatAlat(503, 'PYTHON_TIDAK_ADA', m ?? 'Alat dataset mati.');
    if (this.pythonSibuk || this.frame.namaAktif === klip)
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
    this.labelJalan++;
    const giliran = this.rantaiLabel;
    let lepas: () => void = () => {};
    this.rantaiLabel = new Promise<void>((ok) => {
      lepas = ok;
    });
    try {
      await giliran;
      return await fn(py);
    } finally {
      lepas();
      this.labelJalan--;
    }
  }

  /** Simpan label satu frame lewat `alat_ui.py simpan-label` (validasi di Python). Tidak diaudit, hanya log. */
  async simpanLabel(
    klip: string,
    nama: string,
    o: { kotak?: KotakLabel[]; kosong?: boolean },
  ): Promise<{ status: StatusLabel; kotak: number; gt: boolean }> {
    pastikanNamaFrame(klip, nama);
    const kotak = o.kotak ?? [];
    const kosong = o.kosong === true;
    if (kotak.length > MAKS_KOTAK_LABEL)
      throw new GalatAlat(
        422,
        'TERLALU_BANYAK_KOTAK',
        'Alat dataset menolak permintaan.',
        `Maksimal ${MAKS_KOTAK_LABEL} kotak per frame.`,
      );
    if (!kosong && kotak.length === 0)
      throw new GalatAlat(
        422,
        'LABEL_KOSONG_TANPA_TANDA',
        'Alat dataset menolak permintaan.',
        'Frame tanpa kotak harus ditandai kosong.',
      );
    if (kosong && kotak.length > 0)
      throw new GalatAlat(
        422,
        'LABEL_KOSONG_TANPA_TANDA',
        'Alat dataset menolak permintaan.',
        'Frame yang ditandai kosong tidak boleh berisi kotak.',
      );
    if (!this.dep.python?.siap()) {
      const m = this.dep.python?.masalah() ?? 'Alat dataset tidak dikonfigurasi.';
      throw new GalatAlat(503, 'PYTHON_TIDAK_ADA', m);
    }
    if (!jalurFrameAda(this.dep.dir, klip, nama))
      throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    const stem = nama.slice(0, -4);
    const gt = Boolean(bacaMetaFrame(this.dep.dir, klip)?.gt) || this.klipGtBerlabel().has(klip);
    return this.denganPythonLabel(klip, async (py) => {
      siapkanFolder(this.dep.dir);
      mkdirSync(dirFrameSementara(this.dep.dir), { recursive: true });
      const jalur = path.join(
        dirFrameSementara(this.dep.dir),
        `label-${Math.random().toString(36).slice(2, 12)}.json`,
      );
      try {
        writeFileSync(
          jalur,
          JSON.stringify({
            ...(kosong
              ? { kosong: true }
              : { kotak: kotak.map((k) => [k.kelas, k.cx, k.cy, k.w, k.h]) }),
            gt,
            klip,
          }),
        );
        const r = await py.jalankan('simpan-label', [
          '--dir',
          this.dep.dir,
          '--frame',
          stem,
          '--masukan',
          jalur,
        ]);
        const n = Number(r.kotak) || 0;
        this.dep.log?.('latih: label disimpan', { klip, frame: stem, kotak: n });
        return {
          status: (r.status === 'kosong' ? 'kosong' : 'sudah') as StatusLabel,
          kotak: n,
          gt: r.klipGt === true,
        };
      } catch (e) {
        if (e instanceof GalatAlat && e.code === 'FRAME_TIDAK_ADA')
          throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
        throw e;
      } finally {
        rmSync(jalur, { force: true });
      }
    });
  }

  /**
   * Hapus label satu frame: gambar berlabel dulu, baru label (tidak pernah ada gambar tanpa label). Bila gambar di
   * `frame/` sudah tidak ada, gambar berlabel dipindah balik ke `frame/` (bukan dihapus). Frame tetap ada tapi
   * "belum" dilabel. Diaudit `hapus_label`.
   */
  hapusLabel(klip: string, nama: string, konteks: KonteksRekam): { status: 'belum' } {
    pastikanNamaFrame(klip, nama);
    if (this.pythonSibuk || this.labelJalan > 0 || this.frame.namaAktif === klip)
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
    const dir = this.dep.dir;
    const diFrame = path.join(dirFrame(dir), nama);
    const gambar = jalurGambarBerlabel(dir, nama);
    const label = jalurLabelBerlabel(dir, nama);
    if (!existsSync(diFrame) && !existsSync(gambar))
      throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    let dipindah = false;
    if (existsSync(gambar)) {
      if (existsSync(diFrame)) rmSync(gambar, { force: true });
      else {
        mkdirSync(dirFrame(dir), { recursive: true });
        renameSync(gambar, diFrame);
        dipindah = true;
      }
    }
    const adaLabel = existsSync(label);
    rmSync(label, { force: true });
    this.dep.log?.('latih: label dihapus', { klip, frame: nama, dipindah });
    this.dep.auditAlat?.({
      aksi: 'hapus_label',
      konteks,
      targetId: nama,
      ringkas: `Hapus label frame ${nama}`,
      meta: { klip, nama, adaLabel, dipindahKeFrame: dipindah },
    });
    return { status: 'belum' };
  }

  /** Usulan kotak untuk satu frame (tidak menulis berkas). 400 nama, 422 conf, 404 frame, 409/503 dari Pralabel. */
  async pralabel(
    klip: string,
    nama: string,
    conf?: number,
  ): Promise<{ kotak: KotakUsulan[]; inferMs: number }> {
    pastikanNamaFrame(klip, nama);
    if (conf !== undefined && !confSah(conf))
      throw new GalatCctv(422, 'CONF_SALAH', 'conf harus angka 0,05 sampai 0,9.');
    const jalur = this.jalurGambarFrame(klip, nama);
    const r = await (this.dep.pralabel ?? pralabelBawaan()).usulkan(jalur, conf ?? CONF_BAWAAN);
    this.dep.log?.('latih: pra-label', {
      klip,
      nama,
      jumlah: r.kotak.length,
      inferMs: r.inferMs,
    });
    return r;
  }

  /** Jalur thumbnail (dibuat bila perlu). */
  miniFrame(klip: string, nama: string): Promise<string> {
    return pastikanMini(this.dep.dir, klip, nama, {
      ffmpeg: this.dep.ffmpeg(),
      pemijah: this.dep.pemijah,
    });
  }

  /** Hapus frame terpilih beserta pasangan berlabel (gambar + label). 409 bila tugas latih lain berjalan. */
  hapusFramePilih(
    klip: string,
    daftar: string[],
    konteks: KonteksRekam,
  ): { dihapus: number; berlabel: number } {
    const nama = [...new Set(daftar)];
    if (nama.length === 0)
      throw new GalatCctv(422, 'FRAME_KOSONG', 'Pilih minimal satu frame untuk dihapus.');
    for (const n of nama) pastikanNamaFrame(klip, n);
    this.pastikanBebasLatih();
    const bl = new Set(
      daftarFrameKlip(this.dep.dir, klip)
        .filter((f) => f.berlabel)
        .map((f) => f.nama),
    );
    let dihapus = 0;
    let berlabel = 0;
    for (const n of nama)
      if (hapusSatuFrame(this.dep.dir, klip, n)) {
        dihapus++;
        if (bl.has(n)) berlabel++;
      }
    if (dihapus === 0) throw new GalatCctv(404, 'FRAME_TIDAK_ADA', 'Frame tidak ditemukan.');
    if (daftarFrameKlip(this.dep.dir, klip).length === 0) {
      rmSync(path.join(dirFrameMeta(this.dep.dir), `${klip}.json`), { force: true });
      hapusMiniKlip(this.dep.dir, klip);
    }
    this.dep.log?.('latih: frame terpilih dihapus', { klip, dihapus, berlabel });
    this.dep.auditAlat?.({
      aksi: 'hapus_frame_pilih',
      konteks,
      targetId: klip,
      ringkas: `Hapus ${dihapus} frame terpilih klip ${klip}`,
      meta: { klip, dihapus, berlabel, nama: nama.slice(0, 20) },
    });
    return { dihapus, berlabel };
  }

  /**
   * Jadikan satu frame gambar acuan penanda satu kamera (`simpanAcuan`: atomik, acuan lama utuh bila gagal).
   * Rasio aspek dibandingkan dengan ukuran acuan penanda aktif lalu acuan lama; beda = 409 kecuali `paksa`.
   */
  jadikanAcuan(
    klip: string,
    nama: string,
    o: { kameraId?: string | null; paksa?: boolean },
    konteks: KonteksRekam,
    penulis: { id: string; nama: string },
  ): { kameraId: string; lebar: number; tinggi: number; sha256: string; rasioBeda: boolean } {
    const jalur = this.jalurGambarFrame(klip, nama);
    const kameraId = (o.kameraId ?? bacaMetaFrame(this.dep.dir, klip)?.kameraId ?? '').trim();
    if (!kameraId)
      throw new GalatCctv(
        422,
        'KAMERA_TIDAK_DIKETAHUI',
        'Kamera klip ini tidak diketahui. Pilih kamera tujuan.',
      );
    if (this.dep.lokasi(kameraId) === null)
      throw new GalatCctv(404, 'KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');
    const jpeg = new Uint8Array(readFileSync(jalur));
    const dim = dimensiJpeg(jpeg);
    if (!dim) throw new GalatCctv(422, 'ACUAN_TIDAK_VALID', 'Gambar bukan JPEG yang valid.');
    const penanda = (this.dep.ukuranPenanda ?? ukuranPenandaAktif)(kameraId);
    const lama = statusAcuan(kameraId);
    const banding: PembandingAcuan[] = [];
    if (penanda) banding.push({ sumber: 'penanda', ...penanda });
    if (lama.ada && lama.lebar && lama.tinggi)
      banding.push({ sumber: 'acuan', lebar: lama.lebar, tinggi: lama.tinggi });
    const beda = banding.find((b) => rasioBeda(dim, b));
    if (beda && o.paksa !== true) throw new GalatRasioAcuan(dim, beda);
    const m = simpanAcuan({
      kameraId,
      jpeg,
      diambilMs: this.sekarang(),
      penulis,
      sekarang: this.dep.sekarang,
    });
    this.dep.log?.('latih: frame jadi gambar acuan', { klip, kameraId, paksa: o.paksa === true });
    this.dep.auditAlat?.({
      aksi: 'frame_acuan',
      konteks,
      targetType: 'kamera',
      targetId: kameraId,
      ringkas: `Gambar acuan kamera ${kameraId} diganti dari frame ${nama}`,
      meta: {
        klip,
        frame: nama,
        kameraId,
        lebar: m.lebar,
        tinggi: m.tinggi,
        sha256: m.sha256,
        rasioBeda: beda !== undefined,
        paksa: o.paksa === true,
      },
    });
    return {
      kameraId,
      lebar: m.lebar,
      tinggi: m.tinggi,
      sha256: m.sha256,
      rasioBeda: beda !== undefined,
    };
  }

  // ---- label dan dataset (lewat Python) ----

  /** Grup (tanggal-jam) dari frame berlabel, untuk memilih peran split. */
  daftarGrup(): {
    grup: InfoGrup[];
    pythonSiap: boolean;
    pythonMasalah: string | null;
    indonesia: { diatur: number; ada: number };
  } {
    const dasar = this.infoFrame();
    const gtKlip = new Set<string>([
      ...this.klipGtBerlabel(),
      ...dasar.klip.filter((k) => k.gt).map((k) => k.nama),
      ...this.daftarKlip()
        .filter((k) => k.gt === true)
        .map((k) => k.nama),
    ]);
    const hasil = new Map<string, InfoGrup>();
    const labelDir = path.join(dirBerlabel(this.dep.dir), 'labels');
    for (const stem of this.stemBerlabel()) {
      const klip = RE_BERKAS_FRAME.exec(`${stem}.jpg`)?.[1];
      if (!klip) continue;
      const g = grupDariKlip(klip);
      const e = hasil.get(g) ?? {
        grup: g,
        frame: 0,
        kotak: 0,
        klip: [],
        gt: false,
        peranUsulan: 'otomatis' as const,
      };
      e.frame++;
      if (!e.klip.includes(klip)) e.klip.push(klip);
      if (gtKlip.has(klip)) {
        e.gt = true;
        e.peranUsulan = 'test';
      }
      try {
        e.kotak += readFileSync(path.join(labelDir, `${stem}.txt`), 'utf8')
          .split('\n')
          .filter((b) => b.trim() !== '').length;
      } catch {
        // label hilang
      }
      hasil.set(g, e);
    }
    return {
      grup: [...hasil.values()].sort((a, b) => (a.grup < b.grup ? -1 : 1)),
      pythonSiap: dasar.pythonSiap,
      pythonMasalah: dasar.pythonMasalah,
      indonesia: dasar.indonesia,
    };
  }

  private async denganPython<T>(fn: (py: AlatPython) => Promise<T>): Promise<T> {
    const py = this.dep.python;
    const m = py ? py.masalah() : 'Alat dataset tidak dikonfigurasi.';
    if (!py || m) throw new GalatAlat(503, 'PYTHON_TIDAK_ADA', m ?? 'Alat dataset mati.');
    if (this.frame.berjalan || this.pythonSibuk || this.labelJalan > 0)
      throw new GalatCctv(
        409,
        'TUGAS_BERJALAN',
        'Masih ada tugas alat latih yang berjalan. Tunggu atau batalkan.',
      );
    if (gerbangBerat()) throw new GalatCctv(409, 'TUGAS_BERJALAN', pesanGerbang());
    this.pythonSibuk = true;
    try {
      return await fn(py);
    } finally {
      this.pythonSibuk = false;
    }
  }

  /** Bangun dataset.zip. Grup GT hanya boleh test/tidak (dicek di sini dan di Python). */
  async buatDataset(
    o: { peranGrup: Record<string, string>; maksRasio: number; pakaiIndonesia: boolean },
    konteks: KonteksRekam,
  ): Promise<Record<string, unknown>> {
    if (!(o.maksRasio >= 0 && o.maksRasio <= 0.9))
      throw new GalatAlat(
        422,
        'RASIO_TIDAK_VALID',
        'Alat dataset menolak permintaan.',
        'maks-rasio harus 0 sampai 0,9.',
      );
    const info = this.daftarGrup();
    for (const [g, p] of Object.entries(o.peranGrup)) {
      if (!(PERAN_GRUP as readonly string[]).includes(p))
        throw new GalatAlat(
          422,
          'PERAN_TIDAK_VALID',
          'Alat dataset menolak permintaan.',
          `Peran '${p.slice(0, 20)}' tidak dikenal.`,
        );
      if (!/^[A-Za-z0-9_-]{1,60}$/.test(g) || !info.grup.some((x) => x.grup === g))
        throw new GalatAlat(
          422,
          'GRUP_TIDAK_ADA',
          'Alat dataset menolak permintaan.',
          'Ada grup yang tidak ada di data berlabel.',
        );
      const gt = info.grup.find((x) => x.grup === g)?.gt;
      if (gt && (p === 'latih' || p === 'val'))
        throw new GalatAlat(
          422,
          'GRUP_GT_BUKAN_TEST',
          'Alat dataset menolak permintaan.',
          `Grup ${g} berisi klip hitungan manual; hanya boleh test atau tidak dipakai.`,
        );
    }
    const folder = this.dep.indonesia?.() ?? [];
    if (o.pakaiIndonesia && folder.length === 0)
      throw new GalatAlat(
        422,
        'INDONESIA_TIDAK_ADA',
        'Alat dataset menolak permintaan.',
        'LATIH_INDONESIA belum diisi di server.',
      );
    return this.denganPython(async (py) => {
      const gtKlip = [
        ...new Set([
          ...this.klipGtBerlabel(),
          ...this.daftarKlip()
            .filter((k) => k.gt === true)
            .map((k) => k.nama),
        ]),
      ];
      const args = ['--dir', this.dep.dir];
      for (const [g, p] of Object.entries(o.peranGrup)) args.push('--peran', `${g}=${p}`);
      args.push('--maks-rasio', String(o.maksRasio));
      if (o.pakaiIndonesia) args.push('--indonesia', ...folder);
      if (gtKlip.length > 0) args.push('--klip-gt', ...gtKlip);
      const r = await py.jalankan('dataset', args);
      const ring = (r.ringkasan ?? {}) as {
        split?: Record<string, { gambar: number; kotak: number }>;
      };
      this.dep.auditAlat?.({
        aksi: 'dataset',
        konteks,
        targetId: 'dataset',
        ringkas: 'Buat dataset latih',
        meta: {
          peranGrup: o.peranGrup,
          maksRasio: o.maksRasio,
          pakaiIndonesia: o.pakaiIndonesia,
          split: ring.split ?? null,
          zipByte: r.zipByte,
        },
      });
      return r;
    });
  }

  /** Angka ringkasan dataset terakhir (tanpa gambar). */
  infoDataset(): {
    ada: boolean;
    ringkasan: unknown;
    zip: { ukuranByte: number; dibuat: string } | null;
  } {
    let ringkasan: unknown = null;
    try {
      ringkasan = JSON.parse(readFileSync(jalurRingkasanDataset(this.dep.dir), 'utf8'));
    } catch {
      ringkasan = null;
    }
    let zip: { ukuranByte: number; dibuat: string } | null = null;
    try {
      const st = statSync(jalurDatasetZip(this.dep.dir));
      zip = { ukuranByte: st.size, dibuat: new Date(st.mtimeMs).toISOString() };
    } catch {
      zip = null;
    }
    return { ada: zip !== null, ringkasan, zip };
  }

  /** Jalur dataset.zip untuk diunduh; 404 bila belum dibuat. Mencatat audit unduh. */
  jalurUnduhDataset(konteks: KonteksRekam): { jalur: string; ukuranByte: number } {
    const j = jalurDatasetZip(this.dep.dir);
    let ukuran = 0;
    try {
      ukuran = statSync(j).size;
    } catch {
      throw new GalatCctv(404, 'DATASET_TIDAK_ADA', 'Dataset belum dibuat.');
    }
    this.dep.auditAlat?.({
      aksi: 'unduh_dataset',
      konteks,
      targetId: 'dataset.zip',
      ringkas: 'Unduh dataset.zip',
      meta: { ukuranByte: ukuran },
    });
    return { jalur: j, ukuranByte: ukuran };
  }

  /** Hapus satu klip (mp4 + json). 404 bila tak ada; 409 bila sedang direkam. */
  hapusKlip(nama: string, konteks: KonteksRekam): InfoKlip {
    if (!namaKlipSah(nama)) throw new NamaTidakSah();
    if (this.perekam.namaAktif === nama)
      throw new GalatCctv(409, 'KLIP_SEDANG_DIREKAM', 'Klip ini sedang direkam.');
    const info = this.daftarKlip().find((k) => k.nama === nama);
    if (!info) throw new GalatCctv(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
    if (klipTerkunci(nama))
      throw new GalatCctv(
        409,
        'KLIP_DIPAKAI',
        'Klip ini sedang dipakai banding model. Tunggu selesai.',
      );
    this.hapusBerkas(nama);
    this.dep.log?.('latih: klip dihapus', { nama });
    this.dep.auditHapus?.({
      nama,
      konteks,
      alasan: 'manual',
      meta: { nama, kameraId: info.kameraId, ukuranByte: info.ukuranByte, gt: info.gt },
    });
    return info;
  }

  private hapusBerkas(nama: string): void {
    const j = jalurKlip(this.dep.dir, nama);
    rmSync(j.mp4, { force: true });
    rmSync(j.json, { force: true });
  }

  /**
   * Pembersih retensi: hapus klip buatan server menurut umur/frame, dan sisa `.sementara/` yang yatim.
   * Klip tanpa metadata (manual) tidak disentuh. Mengembalikan nama yang dihapus.
   */
  bersihkan(): { dihapus: Array<{ nama: string; alasan: AlasanHapus }>; sementara: number } {
    const k = this.dep.konfig();
    const now = this.sekarang();
    const dihapus: Array<{ nama: string; alasan: AlasanHapus }> = [];
    for (const info of this.daftarKlip()) {
      if (!info.dikelola || this.perekam.namaAktif === info.nama || klipTerkunci(info.nama))
        continue;
      const meta = bacaMeta(jalurKlip(this.dep.dir, info.nama).json) as MetaKlip;
      const alasan = alasanHapus(meta, Date.parse(meta.mulai), now, k);
      if (!alasan) continue;
      this.hapusBerkas(info.nama);
      dihapus.push({ nama: info.nama, alasan });
      this.dep.log?.('latih: klip dihapus otomatis', { nama: info.nama, alasan });
      this.dep.auditHapus?.({
        nama: info.nama,
        konteks: null,
        alasan,
        meta: { nama: info.nama, kameraId: info.kameraId, ukuranByte: info.ukuranByte, alasan },
      });
    }
    let sementara = 0;
    if (this.perekam.namaAktif === null) {
      const d = dirSementara(this.dep.dir);
      let isi: string[] = [];
      try {
        isi = readdirSync(d);
      } catch {
        isi = [];
      }
      for (const f of isi) {
        const p = path.join(d, f);
        try {
          if (now - statSync(p).mtimeMs > UMUR_SEMENTARA_MS) {
            rmSync(p, { force: true });
            sementara++;
          }
        } catch {
          // diabaikan
        }
      }
    }
    if (!this.frame.berjalan && !this.pythonSibuk) {
      try {
        for (const f of readdirSync(dirFrameSementara(this.dep.dir))) {
          const p = path.join(dirFrameSementara(this.dep.dir), f);
          if (now - statSync(p).mtimeMs > UMUR_SEMENTARA_MS) {
            rmSync(p, { force: true });
            sementara++;
          }
        }
      } catch {
        // folder belum ada
      }
    }
    return { dihapus, sementara };
  }
}

function ukuranPenandaAktif(kameraId: string): { lebar: number; tinggi: number } | null {
  try {
    return versiAktif(kameraId)?.konfig.ukuranAcuan ?? null;
  } catch {
    return null;
  }
}

export function jalurFfprobe(env: Record<string, string | undefined> = process.env): string {
  const eksplisit = env.FFPROBE_PATH?.trim();
  if (eksplisit) return eksplisit;
  const ff = env.FFMPEG_PATH?.trim();
  if (ff && /ffmpeg(\.exe)?$/i.test(ff))
    return ff.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace(/ffmpeg/i, 'ffprobe'));
  return 'ffprobe';
}

const catat = (pesan: string, meta?: Record<string, unknown>) => {
  const aman: Record<string, unknown> = { ...meta };
  logger.info(aman, pesan);
};

/** `LATIH_REKAM_MENUMPANG` bernilai 0/false/off/no (tanpa peka huruf besar-kecil) = fitur rekam menumpang mati. */
export function menumpangMati(nilai: string | undefined): boolean {
  return ['0', 'false', 'off', 'no'].includes((nilai ?? '').trim().toLowerCase());
}

/** Rakitan nyata: daftar CCTV, privasi, audit, ffmpeg dari env. */
export function buatLayananLatihNyata(): LayananLatih {
  const dir = dirLatih();
  const jalurPrivasi = () =>
    process.env.CCTV_PRIVASI?.trim() || path.resolve(DIR_DASHBOARD, 'storage/privasi-cctv.json');
  return new LayananLatih({
    dir,
    urlUntuk: (id) => layananCctv().daftar.urlUntuk(id),
    // SSRF: alamat kamera asal UI divalidasi ulang sebelum ffmpeg (sisa temuan review S2).
    validasiAlamat: (id) => layananCctv().pastikanAlamatAman(id),
    lokasi: (id) => {
      const k = layananCctv().daftar.cari(id);
      return k ? slugLokasi(k.lokasi) : null;
    },
    privasi: (id) => bacaPrivasi(jalurPrivasi(), id),
    ffmpeg: jalurFfmpeg,
    ffprobe: () => jalurFfprobe(),
    pemijah: pemijahRekamBun,
    relay: mulaiRelayHls,
    konfig: () => konfigLatihDariEnv(),
    snapshotAktif: () => layananCctv().snapshot.kameraAktif,
    // Rekam menumpang aliran live simpang; LATIH_REKAM_MENUMPANG = 0/false/off/no (tanpa peka huruf besar-kecil)
    // = selalu sambungan sendiri (perilaku lama).
    ...(menumpangMati(process.env.LATIH_REKAM_MENUMPANG) ? {} : { pasangTap: pasangTapHuluLive }),
    log: catat,
    python: new AlatPython({ python: () => jalurPython(), log: catat }),
    indonesia: () => foldersIndonesia(),
    auditAlat(e) {
      const peta: Record<AksiAuditAlat, AuditAction> = {
        frame: AUDIT_ACTIONS.LATIH_FRAME,
        frame_batal: AUDIT_ACTIONS.LATIH_REKAM_BATAL,
        hapus_frame: AUDIT_ACTIONS.LATIH_HAPUS_FRAME,
        hapus_frame_pilih: AUDIT_ACTIONS.LATIH_HAPUS_FRAME_PILIH,
        frame_acuan: AUDIT_ACTIONS.LATIH_FRAME_ACUAN,
        hapus_label: AUDIT_ACTIONS.LATIH_HAPUS_LABEL,
        dataset: AUDIT_ACTIONS.LATIH_DATASET,
        unduh_dataset: AUDIT_ACTIONS.LATIH_UNDUH_DATASET,
      };
      void audit({
        actor: e.konteks.actor,
        headers: e.konteks.headers,
        action: peta[e.aksi],
        targetType: e.targetType ?? 'klip',
        targetId: e.targetId,
        summary: e.ringkas,
        meta: e.meta,
      });
    },
    audit(e) {
      void audit({
        actor: e.konteks.actor,
        headers: e.konteks.headers,
        action: e.aksi === 'rekam' ? AUDIT_ACTIONS.LATIH_REKAM : AUDIT_ACTIONS.LATIH_REKAM_BATAL,
        targetType: 'klip',
        targetId: String(e.meta.nama ?? ''),
        summary:
          e.aksi === 'rekam'
            ? `Rekam klip latih ${String(e.meta.nama)} (${String(e.meta.durasiDetik)} dtk)`
            : `Rekam klip latih ${String(e.meta.nama)} dibatalkan`,
        meta: e.meta,
      });
    },
    auditHapus(e) {
      void audit({
        actor: e.konteks?.actor ?? null,
        headers: e.konteks?.headers ?? null,
        action: e.konteks ? AUDIT_ACTIONS.LATIH_HAPUS_KLIP : AUDIT_ACTIONS.LATIH_HAPUS_OTOMATIS,
        targetType: 'klip',
        targetId: e.nama,
        summary: e.konteks
          ? `Klip latih ${e.nama} dihapus`
          : `Klip latih ${e.nama} dihapus otomatis (${e.alasan})`,
        meta: e.meta,
      });
    },
  });
}

type G = typeof globalThis & {
  __layananLatih?: LayananLatih | null;
  __pembersihLatih?: ReturnType<typeof setInterval>;
};
const g = globalThis as G;

export function layananLatih(): LayananLatih {
  g.__layananLatih ??= buatLayananLatihNyata();
  return g.__layananLatih;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiLayananLatih(l: LayananLatih | null): void {
  g.__layananLatih = l;
}

/**
 * Jalankan pembersih sekali sekarang (saat server mulai), lalu tiap jam. Idempoten per proses; timer di-unref.
 * Dipanggil dari `prod.ts` dan `dev.ts`, bukan saat modul dimuat (supaya tes tidak menyentuh folder nyata).
 */
export function mulaiPembersihLatih(): void {
  if (g.__pembersihLatih) return;
  const jalan = () => {
    try {
      const l = layananLatih();
      if (!existsSync(dirRekaman(l.dir))) return;
      const r = l.bersihkan();
      if (r.dihapus.length || r.sementara)
        logger.info(
          { dihapus: r.dihapus.length, sementara: r.sementara },
          'latih: pembersih retensi',
        );
    } catch (e) {
      logger.warn({ galat: pesanGalatAman(e, [], 200) }, 'latih: pembersih retensi gagal');
    }
  };
  jalan();
  g.__pembersihLatih = setInterval(jalan, JAM_MS);
  (g.__pembersihLatih as { unref?: () => void }).unref?.();
}
