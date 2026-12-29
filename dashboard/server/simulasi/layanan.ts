/**
 * Layanan simulasi lampu (bagian G): skenario (CRUD berkas), pratinjau Webster (`rencana`), dan satu tugas
 * `jalankan` pada satu waktu lewat `riset/sumo/simulasi_ui.py`. Tugas memegang gerbang `tugas-berat` jenis `simulasi`
 * (ditolak saat live/pra-label/latih/banding; live baru ditolak SERVER_SIBUK selama simulasi). Jalur berkas dan
 * keluaran mentah Python tidak pernah ke respons atau log.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  ambilGerbangBerat,
  gerbangBerat,
  lepasGerbangBerat,
  pesanGerbang,
} from '../deteksi/tugas-berat';
import { DIR_DASHBOARD } from '../latih/jalur';
import { bersihkanPesan, GalatSimulasi, statusKodeSimulasi } from './galat';
import { dirKerja, idHasilBaru, idHasilSah, idSkenarioBaru, idSkenarioSah } from './jalur';
import { type PemijahSimulasi, type ProsesSimulasi, pemijahBun } from './pemijah';
import {
  type BerkasHasil,
  bacaHasil,
  bacaSkenario,
  daftarHasil,
  daftarSkenario,
  dirKerjaHasil,
  hapusHasil,
  hapusSkenario,
  MAKS_HASIL,
  MAKS_SKENARIO,
  pangkasHasil,
  petakanHasilPython,
  type Skenario,
  simpanHasil,
  simpanSkenario,
} from './simpan';
import {
  type KakiSemua,
  kakiKePython,
  objekAman,
  PEMANASAN_S,
  type PermintaanJalan,
  validasiCatatan,
  validasiKaki,
  validasiNama,
  validasiParam,
} from './validasi';

export const SKRIP_SIMULASI = path.resolve(DIR_DASHBOARD, '..', 'riset', 'sumo', 'simulasi_ui.py');
export const DETIK_PER_RUN_MS = 300_000;

export type KeadaanTugasSimulasi = 'berjalan' | 'selesai' | 'gagal' | 'batal';
export interface StatusTugasSimulasi {
  keadaan: KeadaanTugasSimulasi;
  progres: number;
  run: number;
  totalRun: number;
  algoritma: string | null;
  seed: number | null;
  mulai: string;
  pesan?: string;
  kode?: string;
  /** Untuk LEWAT_JENUH: `{y, yTotal}`. */
  rincian?: RincianJenuh;
  hid?: string;
}

export interface StatusSimulasi {
  siap: boolean;
  masalah: string | null;
  versiSumo: string | null;
  tugas: StatusTugasSimulasi | null;
}

export interface DepSimulasi {
  dir: string;
  python(): string;
  /** Skrip Python (bawaan `riset/sumo/simulasi_ui.py`). */
  skrip?: string;
  /** Argumen sebelum skrip (bawaan `['-X','utf8']`; tes dengan bun memakai `[]`). */
  argsAwal?: string[];
  /** Env induk untuk proses anak (bawaan `process.env`). */
  env?: Record<string, string | undefined>;
  /** Nilai `SUMO_HOME` untuk proses anak (dari `SIMULASI_SUMO_HOME`). */
  sumoHome?: string;
  pemijah?: PemijahSimulasi;
  liveAktif(): boolean;
  pralabelSibuk(): boolean;
  latihSibuk(): boolean;
  /** Batas waktu tugas dalam ms (bawaan totalRun x 300 dtk + 60 dtk). */
  batasMs?(totalRun: number): number;
  /** Batas waktu `periksa`/`rencana` (bawaan 30 dtk). */
  batasSekaliMs?: number;
  cachePeriksaMs?: number;
  sekarang?(): number;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

interface TugasAktif {
  status: StatusTugasSimulasi;
  hid: string;
  total: number;
  proses: ProsesSimulasi | null;
  batal: boolean;
  waktuHabis: boolean;
  selesai: Promise<void>;
}

export interface KonteksSimulasi {
  oleh: string | null;
}

export interface HasilRencana {
  y: Record<string, number>;
  yTotal: number;
  siklusS: number;
  hijauS: Record<string, number>;
  dipotong: boolean;
}

export interface RincianJenuh {
  y: Record<string, number>;
  yTotal: number;
}

/** `{y, yTotal}` dari objek Python (y, y_total) bila ada; selain itu undefined. */
function rincianJenuh(o: Record<string, unknown>): RincianJenuh | undefined {
  if (!o.y || typeof o.y !== 'object' || Array.isArray(o.y)) return undefined;
  const y = angkaPeta(o.y);
  const jumlah = Object.values(y).reduce((a, b) => a + b, 0);
  return {
    y,
    yTotal: typeof o.y_total === 'number' && Number.isFinite(o.y_total) ? o.y_total : jumlah,
  };
}

const KODE_AMAN = /^[A-Z][A-Z0-9_]{2,40}$/;
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

export class LayananSimulasi {
  private tugas: TugasAktif | null = null;
  private terakhir: StatusTugasSimulasi | null = null;
  private cache: {
    t: number;
    masalah: string | null;
    kode: string | null;
    versi: string | null;
  } | null = null;

  constructor(private readonly dep: DepSimulasi) {}

  private sekarang(): number {
    return this.dep.sekarang ? this.dep.sekarang() : Date.now();
  }
  private get skrip(): string {
    return this.dep.skrip ?? SKRIP_SIMULASI;
  }

  // ------------------------------------------------------------------ python + periksa

  /** Masalah lokal (Python/skrip tidak ada), tanpa jalur. */
  private masalahPython(): string | null {
    if (!existsSync(this.dep.python()))
      return 'Python tidak ditemukan. Pasang .venv di root repo atau isi LATIH_PYTHON.';
    if (!existsSync(this.skrip)) return 'Skrip riset/sumo/simulasi_ui.py tidak ditemukan.';
    return null;
  }

  private envAnak(): Record<string, string | undefined> {
    const e: Record<string, string | undefined> = {
      ...(this.dep.env ?? process.env),
      PYTHONIOENCODING: 'utf-8',
    };
    if (this.dep.sumoHome) e.SUMO_HOME = this.dep.sumoHome;
    return e;
  }

  /** Jalankan subperintah singkat dan kembalikan objek JSON dari baris terakhir (null bila tidak terbaca). */
  private async sekali(sub: string, args: string[]): Promise<Record<string, unknown> | null> {
    const pemijah = this.dep.pemijah ?? pemijahBun;
    let terakhir: Record<string, unknown> | null = null;
    const p = pemijah(
      this.dep.python(),
      [...(this.dep.argsAwal ?? ['-X', 'utf8']), this.skrip, sub, ...args],
      this.envAnak(),
      (b) => {
        const o = parseBaris(b);
        if (o && typeof o.ok === 'boolean') terakhir = o;
      },
    );
    const timer = setTimeout(() => p.bunuh(), this.dep.batasSekaliMs ?? 30_000);
    try {
      await p.selesai;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
    return terakhir;
  }

  /** Hasil `periksa` (cache 60 dtk). */
  private async periksa(): Promise<{
    masalah: string | null;
    kode: string | null;
    versi: string | null;
  }> {
    const c = this.cache;
    if (c && this.sekarang() - c.t < (this.dep.cachePeriksaMs ?? 60_000)) return c;
    let masalah = this.masalahPython();
    let kode: string | null = masalah ? 'PYTHON_TIDAK_ADA' : null;
    let versi: string | null = null;
    if (!masalah) {
      const o = await this.sekali('periksa', []);
      if (o?.ok !== true) {
        masalah = 'Pemeriksaan simulasi gagal. Cek log server.';
        kode = 'PYTHON_GALAT';
      } else {
        versi = typeof o.versi_sumo === 'string' ? bersihkanPesan(o.versi_sumo, 40) : null;
        if (o.sumo !== true) {
          masalah = 'SUMO tidak terpasang atau SUMO_HOME salah.';
          kode = 'SUMO_TIDAK_ADA';
        } else if (o.traci !== true) {
          masalah = 'Modul traci tidak bisa diimpor dari Python.';
          kode = 'TRACI_TIDAK_ADA';
        }
      }
    }
    this.cache = { t: this.sekarang(), masalah, kode, versi };
    return this.cache;
  }

  async status(): Promise<StatusSimulasi> {
    const p = await this.periksa();
    return {
      siap: p.masalah === null,
      masalah: p.masalah,
      versiSumo: p.versi,
      tugas: this.statusTugas(),
    };
  }

  private async pastikanSiap(): Promise<void> {
    const p = await this.periksa();
    if (p.masalah) throw new GalatSimulasi(503, p.kode ?? 'PYTHON_GALAT', p.masalah);
  }

  // ------------------------------------------------------------------ skenario

  daftarSkenario(): Skenario[] {
    return daftarSkenario(this.dep.dir);
  }

  buatSkenario(body: unknown, ctx: KonteksSimulasi): Skenario {
    const o = objekAman(body);
    const s = this.parseSkenario(o);
    if (daftarSkenario(this.dep.dir).length >= MAKS_SKENARIO)
      throw new GalatSimulasi(
        409,
        'BATAS_SKENARIO',
        `Sudah ada ${MAKS_SKENARIO} skenario. Hapus yang lama dulu.`,
      );
    const t = new Date(this.sekarang()).toISOString();
    const baru: Skenario = { id: idSkenarioBaru(), ...s, dibuat: t, diubah: t, oleh: ctx.oleh };
    simpanSkenario(this.dep.dir, baru);
    return baru;
  }

  ubahSkenario(id: string, body: unknown, ctx: KonteksSimulasi): Skenario {
    const lama = this.ambilSkenario(id);
    const s = this.parseSkenario(objekAman(body));
    const baru: Skenario = {
      ...lama,
      ...s,
      diubah: new Date(this.sekarang()).toISOString(),
      oleh: ctx.oleh,
    };
    simpanSkenario(this.dep.dir, baru);
    return baru;
  }

  hapusSkenario(id: string): Skenario {
    const lama = this.ambilSkenario(id);
    hapusSkenario(this.dep.dir, id);
    return lama;
  }

  private ambilSkenario(id: string): Skenario {
    const s = idSkenarioSah(id) ? bacaSkenario(this.dep.dir, id) : null;
    if (!s) throw new GalatSimulasi(404, 'SKENARIO_TIDAK_ADA', 'Skenario tidak ditemukan.');
    return s;
  }

  private parseSkenario(o: Record<string, unknown>): Pick<Skenario, 'nama' | 'catatan' | 'kaki'> {
    return {
      nama: validasiNama(o.nama),
      catatan: validasiCatatan(o.catatan),
      kaki: validasiKaki(o.kaki),
    };
  }

  // ------------------------------------------------------------------ rencana (Webster)

  async rencana(body: unknown): Promise<HasilRencana> {
    const kaki = validasiKaki(rec(objekAman(body)).kaki);
    const m = this.masalahPython();
    if (m) throw new GalatSimulasi(503, 'PYTHON_TIDAK_ADA', m);
    const dirRencana = path.join(dirKerja(this.dep.dir), 'rencana');
    mkdirSync(dirRencana, { recursive: true });
    const berkas = path.join(dirRencana, `${crypto.randomUUID()}.json`);
    await Bun.write(berkas, JSON.stringify({ versi: 1, kaki: kakiKePython(kaki) }));
    let o: Record<string, unknown> | null;
    try {
      o = await this.sekali('rencana', ['--masukan', berkas]);
    } finally {
      rmSync(berkas, { force: true });
    }
    if (!o)
      throw new GalatSimulasi(500, 'PYTHON_GALAT', 'Perhitungan rencana gagal tanpa keterangan.');
    if (o.ok !== true) {
      const kode = typeof o.kode === 'string' && KODE_AMAN.test(o.kode) ? o.kode : 'PYTHON_GALAT';
      throw new GalatSimulasi(
        statusKodeSimulasi(kode),
        kode,
        bersihkanPesan(o.pesan) || 'Perhitungan rencana ditolak.',
        rincianJenuh(o),
      );
    }
    return {
      y: angkaPeta(o.y),
      yTotal: Number(o.y_total) || 0,
      siklusS: Number(o.siklus_s) || 0,
      hijauS: angkaPeta(o.hijau_s),
      dipotong: o.dipotong === true,
    };
  }

  // ------------------------------------------------------------------ jalankan

  /** Mulai simulasi (202). Gerbang diambil sinkron sebelum await apa pun. */
  async mulai(body: unknown, ctx: KonteksSimulasi): Promise<StatusTugasSimulasi> {
    const o = objekAman(body);
    const param = validasiParam(o);
    let skenario: { nama: string; catatan: string; kaki: KakiSemua; skenarioId: string | null };
    if (o.skenarioId !== undefined && o.skenarioId !== null) {
      const s = this.ambilSkenario(String(o.skenarioId));
      skenario = { nama: s.nama, catatan: s.catatan, kaki: s.kaki, skenarioId: s.id };
    } else {
      skenario = {
        nama: o.nama === undefined ? 'Tanpa nama' : validasiNama(o.nama),
        catatan: '',
        kaki: validasiKaki(o.kaki),
        skenarioId: null,
      };
    }
    if (o.skenarioId !== undefined && o.skenarioId !== null && o.nama !== undefined)
      skenario.nama = validasiNama(o.nama);

    this.ambilGerbang();
    try {
      await this.pastikanSiap();
    } catch (e) {
      lepasGerbangBerat();
      throw e;
    }
    try {
      return this.mulaiTugas(param, skenario, ctx);
    } catch (e) {
      lepasGerbangBerat();
      if (e instanceof GalatSimulasi) throw e;
      throw new GalatSimulasi(500, 'PYTHON_GALAT', 'Simulasi tidak bisa dimulai di server.');
    }
  }

  private ambilGerbang(): void {
    if (this.tugas || gerbangBerat()?.jenis === 'simulasi')
      throw new GalatSimulasi(
        409,
        'TUGAS_BERJALAN',
        'Simulasi lain sedang berjalan. Tunggu atau batalkan.',
      );
    if (!ambilGerbangBerat('simulasi'))
      throw new GalatSimulasi(409, 'SERVER_SIBUK', pesanGerbang());
    try {
      if (this.dep.liveAktif())
        throw new GalatSimulasi(
          409,
          'LIVE_AKTIF',
          'Sesi live sedang berjalan. Hentikan live dulu.',
        );
      if (this.dep.pralabelSibuk() || this.dep.latihSibuk())
        throw new GalatSimulasi(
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
    param: PermintaanJalan,
    skenario: BerkasHasil['skenario'],
    ctx: KonteksSimulasi,
  ): StatusTugasSimulasi {
    const dir = this.dep.dir;
    const hid = idHasilBaru();
    const total = param.algoritma.length * param.jumlahSeed;
    const kerja = dirKerjaHasil(dir, hid);
    mkdirSync(kerja, { recursive: true });
    const jalurMasukan = path.join(kerja, 'masukan.json');
    const jalurKeluar = path.join(kerja, 'hasil.json');
    const masukan = {
      versi: 1,
      kaki: kakiKePython(skenario.kaki),
      algoritma: param.algoritma,
      seed: Array.from({ length: param.jumlahSeed }, (_, i) => i),
      pemanasan_s: PEMANASAN_S,
      ukur_s: param.ukurS,
    };
    // Tulis sinkron: gerbang sudah dipegang dan tidak boleh ada celah.
    writeFileSync(jalurMasukan, JSON.stringify(masukan), 'utf8');
    pangkasHasil(dir, MAKS_HASIL - 1);
    const dibuat = new Date(this.sekarang()).toISOString();
    const berkas: BerkasHasil = {
      hid,
      nama: skenario.nama,
      dibuat,
      keadaan: 'berjalan',
      skenario,
      param: { ...param, pemanasanS: PEMANASAN_S },
      algoritma: null,
      oleh: ctx.oleh,
    };
    simpanHasil(dir, berkas);

    const t: TugasAktif = {
      hid,
      total,
      proses: null,
      batal: false,
      waktuHabis: false,
      selesai: Promise.resolve(),
      status: {
        keadaan: 'berjalan',
        progres: 0,
        run: 0,
        totalRun: total,
        algoritma: null,
        seed: null,
        mulai: dibuat,
        hid,
      },
    };
    this.tugas = t;
    this.terakhir = null;
    const batasMs = this.dep.batasMs ? this.dep.batasMs(total) : total * DETIK_PER_RUN_MS + 60_000;
    let akhir: Record<string, unknown> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    t.selesai = (async () => {
      let kode = -1;
      try {
        const pemijah = this.dep.pemijah ?? pemijahBun;
        t.proses = pemijah(
          this.dep.python(),
          [
            ...(this.dep.argsAwal ?? ['-X', 'utf8']),
            this.skrip,
            'jalankan',
            '--masukan',
            jalurMasukan,
            '--keluar',
            jalurKeluar,
            '--kerja',
            kerja,
          ],
          this.envAnak(),
          (b) => {
            const o = parseBaris(b);
            if (!o) return;
            if (o.jenis === 'progres') this.perbaruiProgres(t, o);
            else if (typeof o.ok === 'boolean') akhir = o;
          },
          hid,
        );
        timer = setTimeout(() => {
          t.waktuHabis = true;
          t.proses?.bunuh();
        }, batasMs);
        if (t.batal) t.proses.bunuh();
        const r = await t.proses.selesai;
        kode = r.kode;
      } catch {
        kode = -1;
      } finally {
        if (timer) clearTimeout(timer);
      }
      this.akhiri(t, berkas, akhir, kode, jalurKeluar);
    })();
    return { ...t.status };
  }

  private perbaruiProgres(t: TugasAktif, o: Record<string, unknown>): void {
    const run = Number(o.run);
    const tSim = Number(o.t_sim);
    const tAkhir = Number(o.t_akhir);
    if (!Number.isFinite(run) || run < 0) return;
    const pecahan =
      tAkhir > 0 && Number.isFinite(tSim) ? Math.min(1, Math.max(0, tSim / tAkhir)) : 0;
    // `run` dihitung mulai 1 (run ke-n sedang berjalan).
    const progres = Math.min(1, Math.max(0, (Math.max(0, run - 1) + pecahan) / t.total));
    t.status = {
      ...t.status,
      progres: Math.max(t.status.progres, progres),
      run,
      algoritma:
        typeof o.algoritma === 'string' ? bersihkanPesan(o.algoritma, 40) : t.status.algoritma,
      seed: Number.isFinite(Number(o.seed)) ? Number(o.seed) : t.status.seed,
    };
  }

  private akhiri(
    t: TugasAktif,
    berkas: BerkasHasil,
    akhir: Record<string, unknown> | null,
    kode: number,
    jalurKeluar: string,
  ): void {
    const dir = this.dep.dir;
    let hasil: BerkasHasil;
    try {
      if (t.batal) {
        hasil = { ...berkas, keadaan: 'batal', pesan: 'Simulasi dibatalkan.' };
      } else if (t.waktuHabis) {
        hasil = {
          ...berkas,
          keadaan: 'gagal',
          kode: 'BATAS_WAKTU',
          pesan: 'Simulasi melewati batas waktu dan dihentikan.',
        };
      } else if (akhir?.ok === true && kode === 0) {
        let peta: BerkasHasil['algoritma'] = null;
        try {
          peta = petakanHasilPython(JSON.parse(readFileSync(jalurKeluar, 'utf8')));
        } catch {
          peta = null;
        }
        hasil = peta
          ? { ...berkas, keadaan: 'selesai', algoritma: peta }
          : {
              ...berkas,
              keadaan: 'gagal',
              kode: 'PYTHON_GALAT',
              pesan: 'Hasil simulasi tidak terbaca.',
            };
      } else if (akhir?.ok === false) {
        const k =
          typeof akhir.kode === 'string' && KODE_AMAN.test(akhir.kode)
            ? akhir.kode
            : 'PYTHON_GALAT';
        hasil = {
          ...berkas,
          keadaan: 'gagal',
          kode: k,
          pesan: bersihkanPesan(akhir.pesan) || 'Simulasi gagal.',
          ...(rincianJenuh(akhir) ? { rincian: rincianJenuh(akhir) } : {}),
        };
      } else {
        this.dep.log?.('simulasi: proses berhenti tanpa keterangan', { kodeKeluar: kode });
        hasil = {
          ...berkas,
          keadaan: 'gagal',
          kode: 'PYTHON_GALAT',
          pesan: 'Simulasi berhenti tanpa keterangan. Cek log server.',
        };
      }
      try {
        simpanHasil(dir, hasil);
      } catch {
        simpanHasil(dir, hasil); // coba ulang sekali
      }
    } catch (e) {
      this.dep.log?.('simulasi: gagal menyimpan hasil', {
        galat: e instanceof Error ? e.name : 'galat',
      });
      hasil = {
        ...berkas,
        keadaan: 'gagal',
        kode: 'SIMPAN_GAGAL',
        pesan: 'Hasil simulasi tidak bisa disimpan di server.',
      };
      try {
        simpanHasil(dir, hasil);
      } catch {
        // tetap berstatus gagal di memori; berkas yatim dibaca sebagai gagal (lihat `efektif`) dan disapu saat start
      }
    }
    try {
      rmSync(dirKerjaHasil(dir, t.hid), { recursive: true, force: true });
    } catch {
      // abaikan
    }
    if (t.batal || t.waktuHabis) {
      // sumo.exe yatim bisa masih memegang berkas sampai disapu (pemijah): ulangi hapus sesudahnya.
      const ulang = setTimeout(() => {
        try {
          rmSync(dirKerjaHasil(dir, t.hid), { recursive: true, force: true });
        } catch {
          // disapu saat server mulai
        }
      }, 6000);
      ulang.unref?.();
    }
    this.terakhir = {
      ...t.status,
      keadaan: hasil.keadaan as KeadaanTugasSimulasi,
      progres: hasil.keadaan === 'selesai' ? 1 : t.status.progres,
      ...(hasil.pesan ? { pesan: hasil.pesan } : {}),
      ...(hasil.kode ? { kode: hasil.kode } : {}),
      ...(hasil.rincian ? { rincian: hasil.rincian } : {}),
    };
    this.tugas = null;
    lepasGerbangBerat();
  }

  statusTugas(): StatusTugasSimulasi | null {
    if (this.tugas) return { ...this.tugas.status };
    return this.terakhir ? { ...this.terakhir } : null;
  }

  /** Minta batal; false bila tidak ada tugas berjalan. Proses dibunuh bersama anaknya. */
  batal(): boolean {
    const t = this.tugas;
    if (!t) return false;
    t.batal = true;
    t.proses?.bunuh();
    return true;
  }

  /** Untuk tes dan penutupan: tunggu tugas berjalan selesai. */
  async tunggu(): Promise<void> {
    await this.tugas?.selesai;
  }

  /** Hentikan tugas (bila ada) dan tunggu; untuk penutupan server/tes. */
  async tutup(): Promise<void> {
    this.batal();
    await this.tunggu();
  }

  // ------------------------------------------------------------------ hasil

  /** Berkas `berjalan` tanpa tugas aktif yang cocok adalah yatim (penyimpanan akhir gagal): baca sebagai gagal. */
  private efektif(h: BerkasHasil): BerkasHasil {
    if (h.keadaan !== 'berjalan' || this.tugas?.hid === h.hid) return h;
    return {
      ...h,
      keadaan: 'gagal',
      kode: 'SERVER_BERHENTI',
      pesan: 'Simulasi tidak selesai dengan benar.',
    };
  }

  daftarHasil() {
    return daftarHasil(this.dep.dir)
      .map((x) => this.efektif(x))
      .map((h) => ({
        hid: h.hid,
        nama: h.nama,
        dibuat: h.dibuat,
        keadaan: h.keadaan,
        algoritma: h.param.algoritma,
        jumlahSeed: h.param.jumlahSeed,
        ukurS: h.param.ukurS,
      }));
  }

  bacaHasil(hid: string): BerkasHasil {
    const h = idHasilSah(hid) ? bacaHasil(this.dep.dir, hid) : null;
    if (!h) throw new GalatSimulasi(404, 'HASIL_TIDAK_ADA', 'Hasil tidak ditemukan.');
    return this.efektif(h);
  }

  hapusHasil(hid: string): BerkasHasil {
    const h = this.bacaHasil(hid);
    if (this.tugas?.hid === hid)
      throw new GalatSimulasi(
        409,
        'TUGAS_BERJALAN',
        'Simulasi ini sedang berjalan. Batalkan dulu.',
      );
    hapusHasil(this.dep.dir, hid);
    return h;
  }

  /** Untuk status gerbang pada pesan: true bila gerbang dipegang simulasi ini. */
  get berjalan(): boolean {
    return this.tugas !== null && gerbangBerat()?.jenis === 'simulasi';
  }
}

function parseBaris(b: string): Record<string, unknown> | null {
  try {
    const o = JSON.parse(b);
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function angkaPeta(v: unknown): Record<string, number> {
  const r: Record<string, number> = {};
  for (const [k, x] of Object.entries(rec(v)))
    r[k] = typeof x === 'number' && Number.isFinite(x) ? x : 0;
  return r;
}
