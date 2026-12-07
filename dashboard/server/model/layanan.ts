/**
 * Layanan model hasil latih (bagian H; keputusan pengguna 3 Des 2026): unggah ONNX (<= 120 MB, maks 10 versi),
 * validasi sebagai tugas latar, aktifkan/kembalikan (atomik lewat `aktif.json`), hapus, catatan, banding.
 *
 * Aturan:
 *  - Satu tugas model sekaligus (validasi atau banding), memegang gerbang tugas berat (`server/deteksi/tugas-berat.ts`):
 *    ditolak bila live, pra-label, atau alat latih sedang berjalan; selama dipegang live baru ditolak SERVER_SIBUK.
 *  - Aktifkan saat live berjalan: 409 LIVE_AKTIF kecuali `mulaiUlangLive` (keputusan 13 pilihan c): sesi live
 *    dihentikan (sesi lama selesai dengan model lama), model aktif ditulis, lalu sesi dimulai lagi untuk kamera dan
 *    penonton yang sama (`PengelolaLive.mulaiUlang`).
 *  - Env DETEKSI_MODEL diisi = model dikunci env: aktifkan/kembalikan 409 MODEL_DIKUNCI_ENV.
 *  - Versi aktif, versi sebelumnya, dan bawaan tidak bisa dihapus (409 MODEL_AKTIF).
 * Dependensi (pemeriksa ONNX, detektor, klip, live, pra-label) disuntik supaya bisa dites tanpa model nyata.
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Detektor } from '../deteksi/detektor';
import type { SumberVideo } from '../deteksi/sumber';
import {
  ambilGerbangBerat,
  type JenisTugasBerat,
  kunciKlip,
  lepasGerbangBerat,
} from '../deteksi/tugas-berat';
import type { OpsiAntreanIo, OpsiKunci } from '../lalin/antrean-io';
import type { Citra } from '../lalin/citra';
import type { KonfigKamera } from '../lalin/konfig';
import { CATATAN_BANDING, type HasilModelBanding, jalankanBanding } from './banding';
import {
  BATAS_BYTE,
  BATAS_VERSI,
  bacaAktif,
  bacaMetaModel,
  daftarMetaModel,
  dirBanding,
  dirSementaraModel,
  folderVersi,
  ID_BAWAAN,
  idSah,
  infoBawaan,
  jalurBawaanNyata,
  MAKS_CATATAN,
  type MetaModel,
  type ModelTerpilih,
  modelAktif,
  modelBawaan,
  modelDenganId,
  tulisAktif,
  tulisJsonAtomik,
} from './simpan';
import { GalatModel, type InfoOnnx, nilaiModel } from './validasi';

export interface KonteksModel {
  actor: { id: string; email?: string | null; name?: string | null } | null;
  headers: Headers | null;
}

export type KeadaanTugasModel = 'berjalan' | 'selesai' | 'gagal' | 'batal';
export interface StatusTugasModel {
  jenis: JenisTugasBerat;
  keadaan: KeadaanTugasModel;
  progres: number;
  pesan?: string;
  kode?: string;
  modelId?: string;
  bid?: string;
}

export interface RingkasBanding {
  bid: string;
  klip: string;
  pembanding: string | null;
  dibuat: string;
  selesai: boolean;
}

export interface VersiModel {
  id: string;
  namaAsli: string;
  kelas: string[];
  nc: number;
  tinggi: number;
  lebar: number;
  kepala: string;
  ukuranByte: number;
  sha256: string;
  dibuat: string | null;
  oleh: string | null;
  catatan: string;
  bawaan: boolean;
  validasi: { ok: boolean; inferMs: number | null };
  banding: RingkasBanding[];
}

export interface HasilBanding {
  bid: string;
  klip: string;
  dibuat: string;
  stride: number;
  fps: number;
  versiPenanda: number | null;
  catatan: string;
  model: HasilModelBanding[];
}

/** Klip siap diputar ulang (sumber belum dibuka). */
export interface KlipBanding {
  sumber: SumberVideo;
  fpsVideo: number;
  stride: number;
  /** Perkiraan jumlah frame setelah stride (null = tidak diketahui). */
  perkiraanFrame: number | null;
  penanda: KonfigKamera | null;
  versiPenanda: number | null;
  latar(lebar: number, tinggi: number): Promise<Citra | null>;
}

export type AksiAuditModel = 'unggah' | 'aktifkan' | 'kembalikan' | 'hapus' | 'banding';

export interface DepModel {
  dir: string;
  env?: Readonly<Record<string, string | undefined>>;
  pemeriksa(jalur: string, sinyal: AbortSignal): Promise<InfoOnnx>;
  fabrikDetektor(m: ModelTerpilih): Detektor;
  /** Melempar GalatModel 404/400 bila klip tidak ada/tidak sah. */
  bukaKlip(klip: string): Promise<KlipBanding>;
  liveAktif(): boolean;
  /** Hentikan live, jalankan `antara`, mulai lagi; true bila sesi baru berjalan. */
  mulaiUlangLive(antara: () => void): Promise<boolean>;
  pralabelSibuk(): boolean;
  /** Tutup detektor pra-label (model berganti / sebelum banding). */
  tutupPralabel(): Promise<void>;
  latihSibuk(): boolean;
  /** Gambar latar sedang dibuat dengan menumpang sesi live (terputus bila live dimulai ulang). */
  latarBerjalan?(): boolean;
  dedup?: boolean;
  antreanIo?: { io?: Partial<OpsiAntreanIo>; kunci?: Partial<OpsiKunci> };
  audit?(e: {
    aksi: AksiAuditModel;
    konteks: KonteksModel;
    targetId: string;
    ringkas: string;
    meta: Record<string, unknown>;
  }): void;
  log?(pesan: string, meta?: Record<string, unknown>): void;
  sekarang?(): number;
}

export const RE_BID = /^b\d{8}-\d{6}-[0-9a-f]{6}$/;
const KELAS_BAWAAN = ['mobil', 'motor', 'bus', 'truk'];

/** sha256 berkas dibaca per potongan (tanpa memuat seluruh isi sekaligus). */
async function shaBerkas(jalur: string): Promise<string> {
  const h = createHash('sha256');
  for await (const potong of Bun.file(jalur).stream()) h.update(potong);
  return h.digest('hex');
}

const galat = (status: number, code: string, pesan: string) => new GalatModel(status, code, pesan);
const galatTidakAda = () => galat(404, 'MODEL_TIDAK_ADA', 'Versi model tidak ditemukan.');

function cap(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

interface TugasAktif {
  status: StatusTugasModel;
  batal: AbortController;
  selesai: Promise<void>;
}

export class LayananModel {
  private tugas: TugasAktif | null = null;
  private terakhir: StatusTugasModel | null = null;

  constructor(private readonly dep: DepModel) {}

  private sekarang(): number {
    return (this.dep.sekarang ?? Date.now)();
  }

  get dir(): string {
    return this.dep.dir;
  }

  statusTugas(): StatusTugasModel | null {
    return this.tugas ? { ...this.tugas.status } : this.terakhir ? { ...this.terakhir } : null;
  }

  /** Untuk tes: tunggu tugas berjalan selesai. */
  async tungguTugas(): Promise<void> {
    await this.tugas?.selesai;
  }

  private dikunciEnv(): boolean {
    return Boolean((this.dep.env ?? process.env).DETEKSI_MODEL?.trim());
  }

  // ------------------------------------------------------------------ daftar

  private ringkasBanding(id: string): RingkasBanding[] {
    let isi: string[] = [];
    try {
      isi = readdirSync(dirBanding(this.dep.dir, id));
    } catch {
      return [];
    }
    const hasil: RingkasBanding[] = [];
    for (const f of isi) {
      const bid = f.replace(/\.json$/, '');
      if (!f.endsWith('.json') || !RE_BID.test(bid)) continue;
      try {
        const h = JSON.parse(
          readFileSync(path.join(dirBanding(this.dep.dir, id), f), 'utf8'),
        ) as Partial<HasilBanding> & { pembanding?: string | null; selesai?: boolean };
        hasil.push({
          bid,
          klip: String(h.klip ?? ''),
          pembanding: h.pembanding ?? null,
          dibuat: String(h.dibuat ?? ''),
          selesai: h.selesai === true,
        });
      } catch {
        // berkas rusak dilewati
      }
    }
    return hasil.sort((a, b) => (a.dibuat < b.dibuat ? 1 : -1));
  }

  private versiBawaan(): VersiModel {
    const env = this.dep.env ?? process.env;
    const m = modelBawaan(env);
    const info = infoBawaan(env);
    return {
      id: ID_BAWAAN,
      namaAsli: path.basename(jalurBawaanNyata(env)),
      kelas: KELAS_BAWAAN,
      nc: 80,
      tinggi: m.tinggi,
      lebar: m.lebar,
      kepala: 'nms',
      ukuranByte: info.ukuranByte,
      sha256: '',
      dibuat: info.dibuat,
      oleh: null,
      catatan: 'Model bawaan YOLO26s COCO (4 kelas kendaraan).',
      bawaan: true,
      validasi: { ok: info.ada, inferMs: null },
      banding: this.ringkasBanding(ID_BAWAAN),
    };
  }

  private keVersi(m: MetaModel): VersiModel {
    return { ...m, bawaan: false, banding: this.ringkasBanding(m.id) };
  }

  daftar(): {
    aktif: string;
    sebelumnya: string | null;
    dikunciEnv: boolean;
    liveAktif: boolean;
    versi: VersiModel[];
    tugas: StatusTugasModel | null;
  } {
    const a = bacaAktif(this.dep.dir);
    const versi = daftarMetaModel(this.dep.dir).map((m) => this.keVersi(m));
    const aktif = a.id === ID_BAWAAN || versi.some((v) => v.id === a.id) ? a.id : ID_BAWAAN;
    return {
      aktif,
      sebelumnya: a.sebelumnya,
      dikunciEnv: this.dikunciEnv(),
      liveAktif: this.dep.liveAktif(),
      versi: [this.versiBawaan(), ...versi],
      tugas: this.statusTugas(),
    };
  }

  // ------------------------------------------------------------------ prasyarat tugas

  /**
   * Ambil gerbang tugas berat LEBIH DULU (sinkron, sebelum await apa pun), baru periksa live/pra-label/latih;
   * gerbang dilepas bila pemeriksaan gagal. Selama gerbang dipegang, live baru ditolak SERVER_SIBUK, jadi tidak
   * ada celah live mulai di sela persiapan unggah/banding.
   */
  private ambilGerbang(jenis: JenisTugasBerat): void {
    if (this.tugas || !ambilGerbangBerat(jenis))
      throw galat(409, 'TUGAS_BERJALAN', 'Tugas model lain sedang berjalan. Tunggu atau batalkan.');
    try {
      if (this.dep.liveAktif())
        throw galat(409, 'LIVE_AKTIF', 'Sesi live sedang berjalan. Hentikan live dulu.');
      if (this.dep.pralabelSibuk() || this.dep.latihSibuk())
        throw galat(
          409,
          'TUGAS_BERJALAN',
          'Pra-label atau alat latih sedang berjalan. Tunggu sampai selesai.',
        );
    } catch (e) {
      lepasGerbangBerat();
      throw e;
    }
  }

  private mulaiTugas(
    jenis: JenisTugasBerat,
    awal: Partial<StatusTugasModel>,
    kerja: (t: TugasAktif) => Promise<Partial<StatusTugasModel>>,
    akhir: () => void,
  ): StatusTugasModel {
    // Gerbang sudah dipegang pemanggil (`ambilGerbang`); dilepas di akhir tugas.
    const t: TugasAktif = {
      status: { jenis, keadaan: 'berjalan', progres: 0, ...awal },
      batal: new AbortController(),
      selesai: Promise.resolve(),
    };
    this.tugas = t;
    t.selesai = (async () => {
      try {
        const r = await kerja(t);
        t.status = t.batal.signal.aborted
          ? { ...t.status, keadaan: 'batal', pesan: 'Tugas dibatalkan.' }
          : { ...t.status, ...r, keadaan: 'selesai', progres: 1 };
      } catch (e) {
        if (t.batal.signal.aborted)
          t.status = { ...t.status, keadaan: 'batal', pesan: 'Tugas dibatalkan.' };
        else {
          const g = e instanceof GalatModel ? e : null;
          t.status = {
            ...t.status,
            keadaan: 'gagal',
            kode: g ? (g.rincian ?? g.code) : 'GAGAL',
            pesan: g
              ? g.message
              : `Tugas gagal (${e instanceof Error ? e.message.slice(0, 120) : 'galat'}).`,
          };
          this.dep.log?.('model: tugas gagal', {
            jenis,
            galat: e instanceof Error ? e.message.slice(0, 200) : String(e),
          });
        }
      } finally {
        try {
          akhir();
        } catch {
          /* abaikan */
        }
        lepasGerbangBerat();
        this.terakhir = { ...t.status };
        this.tugas = null;
      }
    })();
    return { ...t.status };
  }

  batalTugas(): boolean {
    if (!this.tugas) return false;
    this.tugas.batal.abort();
    return true;
  }

  // ------------------------------------------------------------------ unggah + validasi

  /**
   * Terima berkas unggahan (Blob/File), simpan ke `.sementara/`, lalu validasi sebagai tugas latar.
   * 415 JENIS_BERKAS (bukan .onnx / bukan protobuf), 413 BERKAS_TERLALU_BESAR, 409 (tugas/live/batas/sha sama).
   */
  async unggah(
    berkas: Blob & { name?: string },
    catatan: string | undefined,
    konteks: KonteksModel,
  ): Promise<StatusTugasModel> {
    const nama = String(berkas.name ?? '').slice(0, 200);
    if (!/\.onnx$/i.test(nama))
      throw galat(
        415,
        'JENIS_BERKAS',
        'Hanya berkas .onnx yang bisa diunggah (konversi .pt di Colab).',
      );
    if (berkas.size > BATAS_BYTE)
      throw galat(413, 'BERKAS_TERLALU_BESAR', 'Berkas model melebihi 120 MB.');
    if (berkas.size < 16) throw galat(415, 'JENIS_BERKAS', 'Berkas ONNX kosong atau rusak.');
    if ((catatan ?? '').length > MAKS_CATATAN)
      throw galat(400, 'CATATAN_TERLALU_PANJANG', `Catatan maksimal ${MAKS_CATATAN} karakter.`);
    this.ambilGerbang('validasi');
    const dirTmp = dirSementaraModel(this.dep.dir);
    const tmp = path.join(dirTmp, `${randomUUID()}.onnx`);
    let sha256: string;
    try {
      if (daftarMetaModel(this.dep.dir).length >= BATAS_VERSI)
        throw galat(
          409,
          'BATAS_VERSI',
          `Sudah ada ${BATAS_VERSI} versi model. Hapus versi lama dulu.`,
        );
      // ModelProto ONNX diawali field 1 (ir_version, varint) = byte 0x08.
      const kepala = new Uint8Array(await berkas.slice(0, 1).arrayBuffer());
      if (kepala[0] !== 0x08) throw galat(415, 'JENIS_BERKAS', 'Isi berkas bukan model ONNX.');
      mkdirSync(dirTmp, { recursive: true });
      // Blob ditulis langsung ke disk lalu sha256 dihitung per potongan (tanpa salinan ArrayBuffer utuh).
      await Bun.write(tmp, berkas);
      sha256 = await shaBerkas(tmp);
      if (daftarMetaModel(this.dep.dir).some((m) => m.sha256 === sha256))
        throw galat(409, 'MODEL_SUDAH_ADA', 'Model yang sama persis sudah pernah diunggah.');
    } catch (e) {
      rmSync(tmp, { force: true });
      lepasGerbangBerat();
      throw e;
    }
    const ukuranByte = berkas.size;
    const oleh = konteks.actor?.email ?? null;
    const catatanBersih = (catatan ?? '').trim();
    let dipindah = false;
    return this.mulaiTugas(
      'validasi',
      {},
      async (t) => {
        t.status.progres = 0.1;
        const info = await this.dep.pemeriksa(tmp, t.batal.signal);
        if (t.batal.signal.aborted) return {};
        const v = nilaiModel(info, {
          izinkanCoco: (this.dep.env ?? process.env).MODEL_IZINKAN_COCO?.trim() === '1',
        });
        t.status.progres = 0.9;
        if (daftarMetaModel(this.dep.dir).length >= BATAS_VERSI)
          throw galat(409, 'BATAS_VERSI', `Sudah ada ${BATAS_VERSI} versi model.`);
        const id = `m${cap(this.sekarang())}-${sha256.slice(0, 8)}`;
        const dirV = folderVersi(this.dep.dir, id);
        if (existsSync(dirV))
          throw galat(409, 'MODEL_SUDAH_ADA', 'Versi dengan id yang sama sudah ada.');
        mkdirSync(dirV, { recursive: true });
        renameSync(tmp, path.join(dirV, 'model.onnx'));
        dipindah = true;
        const meta: MetaModel = {
          id,
          namaAsli: nama,
          kelas: v.kelas,
          nc: v.nc,
          tinggi: v.tinggi,
          lebar: v.lebar,
          kepala: v.kepala,
          ukuranByte,
          sha256,
          dibuat: new Date(this.sekarang()).toISOString(),
          oleh,
          catatan: catatanBersih,
          validasi: { ok: true, inferMs: Math.round(v.inferMs * 10) / 10 },
        };
        try {
          tulisJsonAtomik(path.join(dirV, 'meta.json'), meta);
        } catch (e) {
          // tidak boleh ada versi tanpa meta: folder versi dibuang seluruhnya
          rmSync(dirV, { recursive: true, force: true });
          throw e;
        }
        this.dep.log?.('model: versi baru', { id, nc: v.nc, ukuranByte });
        this.dep.audit?.({
          aksi: 'unggah',
          konteks,
          targetId: id,
          ringkas: `Unggah model ${id} (${v.nc} kelas, ${v.tinggi}x${v.lebar})`,
          meta: { id, namaAsli: nama, sha256, nc: v.nc, kelas: v.kelas, ukuranByte },
        });
        return { modelId: id, pesan: 'Model valid dan tersimpan.' };
      },
      () => {
        if (!dipindah) rmSync(tmp, { force: true });
      },
    );
  }

  // ------------------------------------------------------------------ aktif

  private pastikanAda(id: string): void {
    if (!idSah(id)) throw galat(400, 'NAMA_TIDAK_VALID', 'Id model tidak valid.');
    if (id !== ID_BAWAAN && !bacaMetaModel(this.dep.dir, id)) throw galatTidakAda();
  }

  /** Penggantian model aktif sedang berjalan (aktifkan/kembalikan diserialkan: yang kedua 409). */
  private mengganti = false;

  private async gantiAktif(
    target: string | (() => string),
    mulaiUlangLive: boolean,
    konteks: KonteksModel,
    aksi: 'aktifkan' | 'kembalikan',
  ): Promise<{ aktif: string; sebelumnya: string | null; liveDimulaiUlang: boolean }> {
    if (this.mengganti)
      throw galat(409, 'TUGAS_BERJALAN', 'Model aktif sedang diganti. Tunggu sebentar.');
    this.mengganti = true;
    try {
      return await this.gantiAktifTunggal(
        typeof target === 'function' ? target() : target,
        mulaiUlangLive,
        konteks,
        aksi,
      );
    } finally {
      this.mengganti = false;
    }
  }

  private async gantiAktifTunggal(
    target: string,
    mulaiUlangLive: boolean,
    konteks: KonteksModel,
    aksi: 'aktifkan' | 'kembalikan',
  ): Promise<{ aktif: string; sebelumnya: string | null; liveDimulaiUlang: boolean }> {
    if (this.dikunciEnv())
      throw galat(
        409,
        'MODEL_DIKUNCI_ENV',
        'Model dikunci lewat env DETEKSI_MODEL. Kosongkan env itu lalu restart server untuk memilih model dari UI.',
      );
    const lama = bacaAktif(this.dep.dir);
    if (lama.id === target)
      return { aktif: lama.id, sebelumnya: lama.sebelumnya, liveDimulaiUlang: false };
    const baru = {
      id: target,
      sebelumnya: lama.id,
      waktu: new Date(this.sekarang()).toISOString(),
      oleh: konteks.actor?.email ?? null,
    };
    const tulis = () => tulisAktif(this.dep.dir, baru);
    let liveDimulaiUlang = false;
    if (this.dep.liveAktif()) {
      if (!mulaiUlangLive)
        throw galat(
          409,
          'LIVE_AKTIF',
          'Sesi live sedang berjalan. Konfirmasi untuk memulai ulang live dengan model ini.',
        );
      // Gambar latar yang menumpang live akan terputus bila sesi dimulai ulang: tolak sampai selesai.
      if (this.dep.latarBerjalan?.())
        throw galat(
          409,
          'LATAR_BERJALAN',
          'Gambar latar sedang dibuat dari sesi live. Tunggu sampai selesai, lalu coba lagi.',
        );
      liveDimulaiUlang = await this.dep.mulaiUlangLive(tulis);
    } else tulis();
    await this.dep.tutupPralabel().catch(() => {});
    this.dep.log?.('model: aktif diganti', { dari: lama.id, ke: target, liveDimulaiUlang });
    this.dep.audit?.({
      aksi,
      konteks,
      targetId: target,
      ringkas:
        aksi === 'aktifkan'
          ? `Model aktif diganti ke ${target} (sebelumnya ${lama.id})`
          : `Model dikembalikan ke ${target} (dari ${lama.id})`,
      meta: { aktif: target, sebelumnya: lama.id, liveDimulaiUlang },
    });
    return { aktif: target, sebelumnya: lama.id, liveDimulaiUlang };
  }

  async aktifkan(
    id: string,
    konfirmasi: string,
    mulaiUlangLive: boolean,
    konteks: KonteksModel,
  ): Promise<{ aktif: string; sebelumnya: string | null; liveDimulaiUlang: boolean }> {
    this.pastikanAda(id);
    if (konfirmasi !== id)
      throw galat(400, 'KONFIRMASI_SALAH', 'Konfirmasi harus sama dengan id model yang dipilih.');
    return this.gantiAktif(id, mulaiUlangLive, konteks, 'aktifkan');
  }

  async kembalikan(
    mulaiUlangLive: boolean,
    konteks: KonteksModel,
  ): Promise<{ aktif: string; sebelumnya: string | null; liveDimulaiUlang: boolean }> {
    // Sasaran dibaca di dalam kunci penggantian (rantai `sebelumnya` tidak boleh basi).
    return this.gantiAktif(
      () => {
        const a = bacaAktif(this.dep.dir);
        if (
          !a.sebelumnya ||
          (a.sebelumnya !== ID_BAWAAN && !bacaMetaModel(this.dep.dir, a.sebelumnya))
        )
          throw galat(404, 'MODEL_TIDAK_ADA', 'Tidak ada model sebelumnya untuk dikembalikan.');
        return a.sebelumnya;
      },
      mulaiUlangLive,
      konteks,
      'kembalikan',
    );
  }

  ubahCatatan(id: string, catatan: string): VersiModel {
    if (!idSah(id) || id === ID_BAWAAN)
      throw galat(400, 'NAMA_TIDAK_VALID', 'Id model tidak valid.');
    const m = bacaMetaModel(this.dep.dir, id);
    if (!m) throw galatTidakAda();
    if (catatan.length > MAKS_CATATAN)
      throw galat(400, 'CATATAN_TERLALU_PANJANG', `Catatan maksimal ${MAKS_CATATAN} karakter.`);
    const baru = { ...m, catatan: catatan.trim() };
    tulisJsonAtomik(path.join(folderVersi(this.dep.dir, id), 'meta.json'), baru);
    return this.keVersi(baru);
  }

  hapus(id: string, konteks: KonteksModel): { dihapus: string } {
    if (!idSah(id)) throw galat(400, 'NAMA_TIDAK_VALID', 'Id model tidak valid.');
    if (id === ID_BAWAAN) throw galat(409, 'MODEL_AKTIF', 'Model bawaan tidak bisa dihapus.');
    const m = bacaMetaModel(this.dep.dir, id);
    if (!m) throw galatTidakAda();
    const a = bacaAktif(this.dep.dir);
    if (a.id === id || a.sebelumnya === id)
      throw galat(409, 'MODEL_AKTIF', 'Model aktif dan model sebelumnya tidak bisa dihapus.');
    if (this.tugas && (this.tugas.status.modelId === id || this.tugas.status.jenis === 'banding'))
      throw galat(409, 'TUGAS_BERJALAN', 'Tugas model sedang berjalan. Tunggu atau batalkan.');
    rmSync(folderVersi(this.dep.dir, id), { recursive: true, force: true });
    this.dep.audit?.({
      aksi: 'hapus',
      konteks,
      targetId: id,
      ringkas: `Hapus versi model ${id}`,
      meta: { id, sha256: m.sha256, namaAsli: m.namaAsli },
    });
    return { dihapus: id };
  }

  // ------------------------------------------------------------------ banding

  private kelasModel(id: string): string[] {
    if (id === ID_BAWAAN) return KELAS_BAWAAN;
    return bacaMetaModel(this.dep.dir, id)?.kelas ?? KELAS_BAWAAN;
  }

  async banding(
    id: string,
    klip: string,
    pembanding: string | undefined,
    konteks: KonteksModel,
  ): Promise<StatusTugasModel> {
    this.pastikanAda(id);
    const env = this.dep.env ?? process.env;
    let idPembanding: string | null;
    if (pembanding === undefined || pembanding === 'aktif') {
      const a = modelAktif(this.dep.dir, env);
      idPembanding = a.id;
    } else {
      this.pastikanAda(pembanding);
      idPembanding = pembanding;
    }
    if (idPembanding === id) idPembanding = null;
    const daftar: ModelTerpilih[] = [];
    for (const x of [id, idPembanding]) {
      if (x === null) continue;
      const m = x === 'env' ? modelAktif(this.dep.dir, env) : modelDenganId(this.dep.dir, x, env);
      if (!m) throw galatTidakAda();
      daftar.push(m);
    }
    this.ambilGerbang('banding');
    // Klip dikunci SEBELUM dibuka/diprobe, supaya tidak terhapus (manual/retensi) di sela persiapan.
    const lepasKlip = kunciKlip(klip);
    let sumber: KlipBanding;
    try {
      sumber = await this.dep.bukaKlip(klip);
    } catch (e) {
      lepasKlip();
      lepasGerbangBerat();
      throw e;
    }
    const bid = `b${cap(this.sekarang())}-${randomUUID().replace(/-/g, '').slice(0, 6)}`;
    const dibuat = new Date(this.sekarang()).toISOString();
    const jalurHasil = path.join(dirBanding(this.dep.dir, id), `${bid}.json`);
    let berhasil = false;
    const detektor: Detektor[] = [];
    return this.mulaiTugas(
      'banding',
      { modelId: id, bid },
      async (t) => {
        await this.dep.tutupPralabel().catch(() => {});
        tulisJsonAtomik(jalurHasil, {
          bid,
          klip,
          pembanding: idPembanding,
          dibuat,
          selesai: false,
        });
        for (const m of daftar) {
          const d = this.dep.fabrikDetektor(m);
          detektor.push(d);
          try {
            await d.muat();
          } catch (e) {
            throw galat(
              503,
              'MODEL_GAGAL',
              `Model ${m.id} tidak bisa dimuat (${e instanceof Error ? e.message.slice(0, 80) : 'galat'}).`,
            );
          }
        }
        const hasil = await jalankanBanding({
          model: daftar.map((m, i) => ({
            id: m.id,
            kelas: m.id === 'env' ? KELAS_BAWAAN : this.kelasModel(m.id),
            deteksi: (rgb, w, h) => (detektor[i] as Detektor).deteksi(rgb, w, h),
          })),
          sumber: sumber.sumber,
          stride: sumber.stride,
          fpsVideo: sumber.fpsVideo,
          penanda: sumber.penanda,
          latar: sumber.latar,
          dedup: this.dep.dedup ?? true,
          antreanIo: this.dep.antreanIo,
          batal: () => t.batal.signal.aborted,
          progres: (n) => {
            t.status.progres = sumber.perkiraanFrame
              ? Math.min(0.99, Math.round((n / sumber.perkiraanFrame) * 1000) / 1000)
              : 0.5;
          },
        });
        if (t.batal.signal.aborted) return {};
        const isi: HasilBanding & { pembanding: string | null; selesai: true } = {
          bid,
          klip,
          dibuat,
          stride: sumber.stride,
          fps: Math.round((sumber.fpsVideo / sumber.stride) * 100) / 100,
          versiPenanda: sumber.versiPenanda,
          catatan: CATATAN_BANDING,
          model: hasil,
          pembanding: idPembanding,
          selesai: true,
        };
        tulisJsonAtomik(jalurHasil, isi);
        berhasil = true;
        this.dep.audit?.({
          aksi: 'banding',
          konteks,
          targetId: id,
          ringkas: `Banding model ${id} vs ${idPembanding ?? '-'} pada ${klip}`,
          meta: { id, pembanding: idPembanding, klip, bid, frame: hasil[0]?.frame ?? 0 },
        });
        return { pesan: 'Banding selesai.' };
      },
      () => {
        lepasKlip();
        for (const d of detektor) void d.tutup().catch(() => {});
        if (!berhasil) rmSync(jalurHasil, { force: true });
      },
    );
  }

  bacaBanding(id: string, bid: string): HasilBanding {
    if (!idSah(id) || !RE_BID.test(bid))
      throw galat(400, 'NAMA_TIDAK_VALID', 'Id model atau banding tidak valid.');
    try {
      const h = JSON.parse(
        readFileSync(path.join(dirBanding(this.dep.dir, id), `${bid}.json`), 'utf8'),
      ) as HasilBanding & { selesai?: boolean };
      if (h.selesai !== true) throw galat(409, 'TUGAS_BERJALAN', 'Banding ini belum selesai.');
      const { selesai: _s, ...isi } = h as HasilBanding & {
        selesai?: boolean;
        pembanding?: unknown;
      };
      return isi as HasilBanding;
    } catch (e) {
      if (e instanceof GalatModel) throw e;
      throw galat(404, 'BANDING_TIDAK_ADA', 'Hasil banding tidak ditemukan.');
    }
  }
}
