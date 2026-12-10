/**
 * Layanan "Hitung manual" (plan 2026-12-01 bagian D): daftar klip GT, info/video, sesi (log JSON v1 + revisi
 * optimistis), CSV, dan tugas banding di latar (mesin yang sama dengan live dijalankan ulang pada klip, lalu
 * dibandingkan dengan log). Dependensi disuntik supaya bisa diuji tanpa ffmpeg/ONNX. Singleton di `globalThis`.
 *
 * - Log tersimpan walau video klip terhapus; CRUD sesi tidak butuh klip, tetapi membuat sesi dan banding butuh.
 * - Sewa kunci retensi 2 menit selama sesi dikerjakan (lihat `sewa.ts`).
 * - Banding memegang gerbang `tugas-berat` jenis `hitung` dan ditolak 409 SERVER_SIBUK bila live/pra-label/latih/
 *   banding model/simulasi berjalan. Satu tugas hitung sekaligus.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AUDIT_ACTIONS, audit } from '../audit';
import { muatLatarCctv } from '../cctv/latar';
import { BerkasVideo } from '../deteksi/berkas';
import { adaLiveAktif } from '../deteksi/live-aktif';
import { detektorUntuk, konfigDeteksi } from '../deteksi/pengelola-bawaan';
import type { FungsiDeteksi } from '../deteksi/putar-ulang';
import {
  ambilGerbangBerat,
  gerbangBerat,
  klipTerkunci,
  kunciKlip,
  lepasGerbangBerat,
  pesanGerbang,
} from '../deteksi/tugas-berat';
import type { OpsiAntreanIo, OpsiKunci } from '../lalin/antrean-io';
import type { Citra } from '../lalin/citra';
import type { KonfigKamera } from '../lalin/konfig';
import { dirLatih, jalurKlip, NamaTidakSah } from '../latih/jalur';
import type { InfoKlip } from '../latih/layanan';
import { layananLatih } from '../latih/layanan';
import { namaKlipSah } from '../latih/nama';
import { logger } from '../logger';
import { strideUntuk } from '../model/banding';
import { modelAktif } from '../model/simpan';
import { versiAktif } from '../penanda/layanan';
import { bersihkanPesan } from '../simulasi/galat';
import { cocokkanKejadian, TOLERANSI_DETIK } from './cocok';
import { gtKeCsv, jepitWaktu } from './csv';
import { GalatHitung } from './galat';
import {
  BATAS_SESI_PER_KLIP,
  bacaLog,
  buatSid,
  daftarRingkas,
  daftarSid,
  hapusLog,
  jalurBanding,
  jalurSesi,
  RE_SID,
  ringkasLog,
  tulisJsonAtomik,
  validasiLog,
} from './log';
import { type HasilProbe, probeKlip } from './probe';
import { PengelolaSewa } from './sewa';
import {
  type HasilBanding,
  type InfoKlipGt,
  JENIS,
  type Jenis,
  type JenisSesi,
  type KejadianBanding,
  type KlipGt,
  type LogGt,
  type RingkasSesi,
  type SelAntre,
  type SelBanding,
  type StatusTugasHitung,
  TIPE,
  type TipeKejadian,
} from './tipe';
import { type HasilUkurKlip, ukurKlip } from './ukur-klip';
import { CATATAN_PEMBANDING, jenisGt, type Kejadian as KejadianMesin } from './ukur-logika';

export interface KonteksHitung {
  actor?: { id: string; email?: string | null } | null;
  headers?: Headers | null;
}

/** Masukan satu putaran ukur yang disuntik (nyata: detektor worker + BerkasVideo; tes: palsu). */
export interface MasukanUkur {
  jalurMp4: string;
  info: HasilProbe;
  konfig: KonfigKamera;
  latar(lebar: number, tinggi: number): Promise<Citra | null>;
  batal(): boolean;
  progres(frame: number): void;
}

export interface DepHitung {
  dir: string;
  daftarKlip(): InfoKlip[];
  probe(jalurMp4: string): Promise<HasilProbe | null>;
  penanda(kameraId: string): { nomor: number; konfig: KonfigKamera } | null;
  /** Jalankan pengukuran klip; mengembalikan hasil `ukurKlip`. */
  ukur(m: MasukanUkur): Promise<HasilUkurKlip>;
  liveAktif(): boolean;
  pralabelSibuk(): boolean;
  latihSibuk(): boolean;
  tutupPralabel?(): Promise<void>;
  sekarang?(): number;
  umurSewaMs?: number;
  /** Batas waktu satu banding (ms); bawaan max(10 menit, 8 x durasi klip). */
  tenggatMs?: number;
  /** Tunggu setelah batal/tenggat sebelum gerbang dilepas paksa (ms); bawaan 15 dtk. */
  graceMs?: number;
  audit?(e: {
    aksi: 'banding';
    konteks: KonteksHitung;
    targetId: string;
    ringkas: string;
    meta: Record<string, unknown>;
  }): void;
  log?(pesan: string, meta?: Record<string, unknown>): void;
}

interface TugasAktif {
  status: StatusTugasHitung;
  batal: AbortController;
  selesai: Promise<void>;
}

/** Buang jalur literal (folder latih, jalur klip; varian slash) lalu regex umum, supaya jalur berspasi tidak bocor. */
export function pesanAman(teks: unknown, rahasia: readonly string[], maks = 200): string {
  let t = String(teks ?? '');
  const daftar = new Set<string>();
  for (const r of rahasia) {
    if (!r) continue;
    daftar.add(r);
    daftar.add(r.replace(/\\/g, '/'));
    daftar.add(r.replace(/\//g, '\\'));
  }
  for (const r of [...daftar].sort((a, b) => b.length - a.length)) t = t.split(r).join('<jalur>');
  // Jalur Windows berspasi yang tak dikenal: buang sampai akhir baris (lebih baik berlebihan daripada bocor).
  t = t.replace(/[A-Za-z]:[\\/][^\r\n"'<>|]*/g, '<jalur>');
  return bersihkanPesan(t, maks);
}

const galat = (s: number, c: string, m: string, t?: Record<string, unknown>) =>
  new GalatHitung(s, c, m, t);

export class LayananHitung {
  private readonly sewa: PengelolaSewa;
  private tugas: TugasAktif | null = null;
  /** Status akhir tugas per sid (di memori); hasil sukses ada di disk. */
  private readonly akhir = new Map<string, HasilBanding>();
  private statusAkhir: StatusTugasHitung | null = null;
  private readonly cacheCodec = new Map<string, HasilProbe | null>();

  constructor(private readonly dep: DepHitung) {
    this.sewa = new PengelolaSewa(dep.umurSewaMs);
  }

  get dir(): string {
    return this.dep.dir;
  }

  private sekarang(): number {
    return this.dep.sekarang ? this.dep.sekarang() : Date.now();
  }

  // ------------------------------------------------------------------ klip

  private klipGt(nama: string): InfoKlip {
    if (!namaKlipSah(nama)) throw new NamaTidakSah();
    const k = this.dep.daftarKlip().find((x) => x.nama === nama);
    if (!k) throw galat(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
    if (k.gt !== true) throw galat(404, 'BUKAN_KLIP_GT', 'Klip ini bukan klip hitungan manual.');
    return k;
  }

  private async probeCache(k: InfoKlip): Promise<HasilProbe | null> {
    const kunci = `${k.nama}|${k.ukuranByte}`;
    if (this.cacheCodec.has(kunci)) return this.cacheCodec.get(kunci) ?? null;
    const h = await this.dep.probe(jalurKlip(this.dep.dir, k.nama).mp4);
    this.cacheCodec.set(kunci, h);
    return h;
  }

  /** Klip `gt:true` + jumlah sesi + codec (ffprobe, di-cache per nama+ukuran). */
  async daftarKlipGt(): Promise<KlipGt[]> {
    const hasil: KlipGt[] = [];
    for (const k of this.dep.daftarKlip()) {
      if (k.gt !== true) continue;
      const p = await this.probeCache(k);
      hasil.push({
        nama: k.nama,
        durasiDetik: k.durasiDetik,
        kameraId: k.kameraId,
        sisaUmurJam: k.sisaUmurJam,
        jumlahSesi: daftarSid(this.dep.dir, k.nama).length,
        codec: p?.codec ?? null,
        terkunci: klipTerkunci(k.nama),
      });
    }
    return hasil;
  }

  private penandaAktif(kameraId: string | null): { kameraId: string; nomor: number } | null {
    if (!kameraId) return null;
    try {
      const v = this.dep.penanda(kameraId);
      return v ? { kameraId, nomor: v.nomor } : null;
    } catch {
      return null;
    }
  }

  async infoKlip(nama: string): Promise<InfoKlipGt> {
    const k = this.klipGt(nama);
    const p = await this.probeCache(k);
    if (!p) throw galat(422, 'KLIP_TIDAK_VALID', 'Klip tidak bisa dibaca.');
    return {
      fps: p.fps,
      lebar: p.lebar,
      tinggi: p.tinggi,
      durasi: p.durasi,
      penanda: this.penandaAktif(k.kameraId),
    };
  }

  /** Jalur mp4 klip GT untuk video (404 bila tak ada / bukan GT). */
  jalurVideo(nama: string): string {
    this.klipGt(nama);
    const j = jalurKlip(this.dep.dir, nama).mp4;
    if (!existsSync(j)) throw galat(404, 'KLIP_TIDAK_ADA', 'Klip tidak ditemukan.');
    this.sewa.perpanjangKlip(nama); // memutar video = sesi masih dikerjakan
    return j;
  }

  // ------------------------------------------------------------------ sesi

  private bacaAda(klip: string, sid: string): LogGt {
    const l = bacaLog(this.dep.dir, klip, sid);
    if (!l) throw galat(404, 'SESI_TIDAK_ADA', 'Sesi tidak ditemukan.');
    return l;
  }

  daftarSesi(klip: string): RingkasSesi[] {
    if (!namaKlipSah(klip)) throw new NamaTidakSah();
    return daftarRingkas(this.dep.dir, klip);
  }

  async buatSesi(klip: string, jenis: JenisSesi): Promise<LogGt> {
    const k = this.klipGt(klip);
    const p = await this.probeCache(k);
    if (!p) throw galat(422, 'KLIP_TIDAK_VALID', 'Klip tidak bisa dibaca.');
    // Cek batas dan tulis dalam satu blok sinkron (tanpa await) supaya dua POST paralel tidak melewati batas.
    if (daftarSid(this.dep.dir, klip).length >= BATAS_SESI_PER_KLIP)
      throw galat(
        409,
        'BATAS_SESI',
        `Satu klip maksimal ${BATAS_SESI_PER_KLIP} sesi. Hapus sesi lama dulu.`,
      );
    const iso = new Date(this.sekarang()).toISOString();
    let sid = buatSid(this.sekarang());
    while (existsSync(jalurSesi(this.dep.dir, klip, sid))) sid = buatSid(this.sekarang());
    const log: LogGt = {
      versi: 1,
      klip,
      sid,
      jenis,
      revisi: 0,
      dibuat: iso,
      diubah: iso,
      selesai: false,
      sumberWaktu: 'currentTime',
      klipInfo: { fps: p.fps, lebar: p.lebar, tinggi: p.tinggi, durasi: p.durasi },
      penanda: this.penandaAktif(k.kameraId),
      kejadian: [],
      sampelAntre: [],
      catatanKlip: '',
    };
    tulisJsonAtomik(jalurSesi(this.dep.dir, klip, sid), log);
    this.sewa.pasang(klip, sid);
    return log;
  }

  /** Pasang/perpanjang sewa hanya bila videonya masih ada (tak ada gunanya mengunci klip yang sudah terhapus). */
  private pasangSewa(klip: string, sid: string): void {
    if (existsSync(jalurKlip(this.dep.dir, klip).mp4)) this.sewa.pasang(klip, sid);
  }

  /** Baca sesi; sesi yang belum selesai memperpanjang sewa (lanjutkan sesi). */
  bacaSesi(klip: string, sid: string): LogGt {
    const l = this.bacaAda(klip, sid);
    if (!l.selesai) this.pasangSewa(klip, sid);
    return l;
  }

  /**
   * Simpan sesi (revisi optimistis). `log.revisi` harus sama dengan revisi di disk, bila tidak 409 REVISI_BASI.
   * Server menetapkan `jenis`, `klipInfo`, `penanda`, `dibuat`, `selesai`; klien menetapkan `sumberWaktu`,
   * `kejadian`, `sampelAntre`, `catatanKlip`. Mengembalikan revisi baru.
   */
  simpanSesi(klip: string, sid: string, mentah: unknown): { revisi: number; diubah: string } {
    const baru = validasiLog(mentah, klip, sid);
    const lama = this.bacaAda(klip, sid);
    if (baru.revisi !== lama.revisi)
      throw galat(409, 'REVISI_BASI', 'Sesi sudah diubah di tempat lain. Muat ulang sesi.', {
        revisiServer: lama.revisi,
      });
    const diubah = new Date(this.sekarang()).toISOString();
    // `awalZona`: tak dikirim = pertahankan yang lama; dikirim null = hapus (reset); objek = ganti.
    const kirimAwal =
      typeof mentah === 'object' && mentah !== null && Object.hasOwn(mentah, 'awalZona');
    const { awalZona: _lamaAwal, ...lamaTanpaAwal } = lama;
    const awalZona = kirimAwal ? baru.awalZona : lama.awalZona;
    const simpan: LogGt = {
      ...lamaTanpaAwal,
      sumberWaktu: baru.sumberWaktu,
      kejadian: baru.kejadian,
      sampelAntre: baru.sampelAntre,
      catatanKlip: baru.catatanKlip,
      ...(awalZona ? { awalZona } : {}),
      revisi: lama.revisi + 1,
      diubah,
    };
    tulisJsonAtomik(jalurSesi(this.dep.dir, klip, sid), simpan);
    if (!lama.selesai) this.pasangSewa(klip, sid);
    return { revisi: simpan.revisi, diubah };
  }

  selesaiSesi(klip: string, sid: string): RingkasSesi {
    const lama = this.bacaAda(klip, sid);
    this.sewa.lepas(sid);
    if (lama.selesai) return ringkasLog(lama);
    const simpan: LogGt = {
      ...lama,
      selesai: true,
      revisi: lama.revisi + 1,
      diubah: new Date(this.sekarang()).toISOString(),
    };
    tulisJsonAtomik(jalurSesi(this.dep.dir, klip, sid), simpan);
    return ringkasLog(simpan);
  }

  hapusSesi(klip: string, sid: string): void {
    this.bacaAda(klip, sid);
    if (this.tugas?.status.sid === sid)
      throw galat(409, 'TUGAS_BERJALAN', 'Sesi ini sedang dibandingkan. Batalkan tugas dulu.');
    this.sewa.lepas(sid);
    hapusLog(this.dep.dir, klip, sid);
    this.akhir.delete(sid);
  }

  csv(klip: string, sid: string): { nama: string; isi: string } {
    const l = this.bacaAda(klip, sid);
    return { nama: `ground_truth_${klip}_${sid}.csv`, isi: gtKeCsv(l) };
  }

  // ------------------------------------------------------------------ banding

  status(): StatusTugasHitung | null {
    return this.tugas
      ? { ...this.tugas.status }
      : this.statusAkhir
        ? { ...this.statusAkhir }
        : null;
  }

  batal(): boolean {
    if (!this.tugas) return false;
    this.tugas.batal.abort();
    return true;
  }

  /** Tunggu tugas selesai (untuk tes). */
  async tunggu(): Promise<void> {
    await this.tugas?.selesai;
  }

  /** Mulai banding sesi vs mesin. Gerbang diambil SINKRON sebelum await apa pun. */
  async mulaiBanding(
    klip: string,
    sid: string,
    konteks: KonteksHitung = {},
  ): Promise<StatusTugasHitung> {
    if (!namaKlipSah(klip)) throw new NamaTidakSah();
    if (!RE_SID.test(sid)) throw galat(400, 'SID_TIDAK_VALID', 'Id sesi tidak valid.');
    if (this.tugas)
      throw galat(409, 'TUGAS_BERJALAN', 'Tugas banding hitung manual lain sedang berjalan.');
    if (!ambilGerbangBerat('hitung')) throw galat(409, 'SERVER_SIBUK', pesanGerbang());
    let lepasKlip: (() => void) | null = null;
    let mulai = false;
    let t: TugasAktif | null = null;
    try {
      if (this.dep.liveAktif())
        throw galat(409, 'SERVER_SIBUK', 'Sesi live sedang berjalan. Hentikan live dulu.');
      if (this.dep.pralabelSibuk() || this.dep.latihSibuk())
        throw galat(
          409,
          'SERVER_SIBUK',
          'Pra-label atau alat latih sedang berjalan. Tunggu sampai selesai.',
        );
      const log = this.bacaAda(klip, sid);
      if (!log.kejadian.length && !log.sampelAntre.length)
        throw galat(422, 'SESI_KOSONG', 'Sesi belum berisi hitungan. Catat kejadian dulu.');
      const k = this.klipGt(klip);
      const jalur = this.jalurVideo(klip);
      lepasKlip = kunciKlip(klip);
      const status: StatusTugasHitung = {
        jenis: 'hitung',
        klip,
        sid,
        keadaan: 'berjalan',
        progres: 0,
      };
      // Tugas didaftarkan SEBELUM await pertama, jadi hapusSesi/banding lain tidak bisa menyela persiapan.
      t = { status, batal: new AbortController(), selesai: Promise.resolve() };
      this.tugas = t;
      const tugas = t;
      const info = await this.probeCache(k);
      if (!info) throw galat(422, 'KLIP_TIDAK_VALID', 'Klip tidak bisa dibaca.');
      const penanda = k.kameraId ? this.dep.penanda(k.kameraId) : null;
      if (!penanda)
        throw galat(
          422,
          'PENANDA_TIDAK_ADA',
          'Kamera klip ini belum punya penanda (garis/zona). Buat penanda dulu.',
        );
      // Semua yang bisa melempar dihitung sebelum tugas dijalankan.
      const perkiraan = Math.max(1, Math.ceil((info.durasi * info.fps) / strideUntuk(info.fps)));
      const tenggat = this.dep.tenggatMs ?? Math.max(600_000, info.durasi * 8000);
      const grace = this.dep.graceMs ?? 15_000;
      const lepas = lepasKlip;
      const rahasia = [this.dep.dir, path.resolve(this.dep.dir), jalur];
      mulai = true;
      tugas.selesai = (async () => {
        let habisWaktu = false;
        const timerTenggat = setTimeout(() => {
          habisWaktu = true;
          tugas.batal.abort();
        }, tenggat);
        let timerGrace: ReturnType<typeof setTimeout> | undefined;
        try {
          await this.dep.tutupPralabel?.().catch(() => {});
          const ukur = this.dep.ukur({
            jalurMp4: jalur,
            info,
            konfig: penanda.konfig,
            latar: async (l, tt) => {
              try {
                return k.kameraId ? muatLatarCctv(k.kameraId, l, tt).citra : null;
              } catch {
                return null;
              }
            },
            batal: () => tugas.batal.signal.aborted,
            progres: (n) => {
              tugas.status.progres = Math.min(0.99, Math.round((n / perkiraan) * 1000) / 1000);
            },
          });
          ukur.catch(() => {});
          // Bila ukur menggantung dan tidak menghormati batal, gerbang tetap dilepas setelah masa tenggang.
          const paksa = new Promise<'paksa'>((res) => {
            tugas.batal.signal.addEventListener('abort', () => {
              timerGrace = setTimeout(() => res('paksa'), grace);
            });
          });
          const hasilUkur = await Promise.race([ukur, paksa]);
          if (hasilUkur === 'paksa' || tugas.batal.signal.aborted || hasilUkur.dibatalkan) {
            if (habisWaktu)
              throw galat(504, 'TENGGAT', 'Banding melewati batas waktu dan dihentikan.');
            tugas.status = { ...tugas.status, keadaan: 'dibatalkan', pesan: 'Tugas dibatalkan.' };
            this.akhir.set(sid, {
              keadaan: 'dibatalkan',
              progres: tugas.status.progres,
              tabel: [],
              antre: [],
              kejadian: [],
            });
          } else if (!bacaLog(this.dep.dir, klip, sid)) {
            // Sesi dihapus selagi banding berjalan: jangan menulis berkas yatim.
            tugas.status = {
              ...tugas.status,
              keadaan: 'gagal',
              kode: 'SESI_TIDAK_ADA',
              pesan: 'Sesi dihapus saat banding berjalan.',
            };
          } else {
            const banding = susunBanding(log, hasilUkur, this.sekarang());
            if (!penanda.konfig.kaki?.some((kk) => kk.garisMasuk))
              banding.peringatan = [
                'Penanda kamera ini tidak punya garis masuk, jadi masuk, keluar, dan antrean mesin selalu 0. Tambahkan garis masuk di tab Penanda.',
              ];
            tulisJsonAtomik(jalurBanding(this.dep.dir, klip, sid), banding);
            this.akhir.delete(sid);
            tugas.status = {
              ...tugas.status,
              keadaan: 'selesai',
              progres: 1,
              pesan: 'Banding selesai.',
            };
            this.dep.audit?.({
              aksi: 'banding',
              konteks,
              targetId: klip,
              ringkas: `Banding hitung manual ${klip} ${sid}`,
              meta: { klip, sid, frame: hasilUkur.frame, stride: hasilUkur.stride },
            });
          }
        } catch (e) {
          if (tugas.batal.signal.aborted && !habisWaktu) {
            tugas.status = { ...tugas.status, keadaan: 'dibatalkan', pesan: 'Tugas dibatalkan.' };
            this.akhir.set(sid, {
              keadaan: 'dibatalkan',
              progres: tugas.status.progres,
              tabel: [],
              antre: [],
              kejadian: [],
            });
          } else {
            const g = e instanceof GalatHitung ? e : null;
            // Pesan ke klien generik (tanpa teks galat mentah); rinciannya hanya di log, jalur dibuang.
            const pesan = g ? g.message : 'Banding gagal. Lihat log server untuk rincian.';
            const kode = g?.code ?? 'GAGAL';
            tugas.status = { ...tugas.status, keadaan: 'gagal', kode, pesan };
            this.akhir.set(sid, {
              keadaan: 'gagal',
              kode,
              pesan,
              progres: tugas.status.progres,
              tabel: [],
              antre: [],
              kejadian: [],
            });
            this.dep.log?.('hitung: banding gagal', {
              kode,
              galat: pesanAman(e instanceof Error ? e.message : e, rahasia, 200),
            });
          }
        } finally {
          clearTimeout(timerTenggat);
          if (timerGrace) clearTimeout(timerGrace);
          lepas();
          lepasGerbangBerat();
          this.statusAkhir = { ...tugas.status };
          this.tugas = null;
        }
      })();
      return { ...status };
    } catch (e) {
      if (!mulai) {
        if (t && this.tugas === t) this.tugas = null;
        lepasKlip?.();
        if (gerbangBerat()?.jenis === 'hitung') lepasGerbangBerat();
      }
      throw e;
    }
  }

  /** Hasil banding sesi: berjalan/gagal/dibatalkan dari memori, selesai dari disk; 404 BANDING_TIDAK_ADA. */
  bacaBanding(klip: string, sid: string): HasilBanding {
    if (!namaKlipSah(klip)) throw new NamaTidakSah();
    if (!RE_SID.test(sid)) throw galat(400, 'SID_TIDAK_VALID', 'Id sesi tidak valid.');
    if (this.tugas?.status.sid === sid && this.tugas.status.klip === klip)
      return {
        keadaan: 'berjalan',
        progres: this.tugas.status.progres,
        tabel: [],
        antre: [],
        kejadian: [],
      };
    const m = this.akhir.get(sid);
    if (m) return m;
    try {
      const teks = readFileSync(jalurBanding(this.dep.dir, klip, sid), 'utf8');
      return JSON.parse(teks) as HasilBanding;
    } catch {
      throw galat(404, 'BANDING_TIDAK_ADA', 'Belum ada hasil banding untuk sesi ini.');
    }
  }

  lepasSemuaSewa(): void {
    this.sewa.lepasSemua();
  }
}

// ---------------------------------------------------------------------- susun hasil (murni, diuji)

const tipeMesin = (e: KejadianMesin): TipeKejadian =>
  e.arah === 'keluar' ? 'keluar' : e.via === 'garis' ? 'masuk' : 'masuk_sisi';

/** Log GT + hasil ukur mesin -> `HasilBanding` selesai. Murni. */
export function susunBanding(log: LogGt, hasil: HasilUkurKlip, nowMs: number): HasilBanding {
  const v = hasil.varian[0];
  const durasi = Math.max(log.klipInfo.durasi, hasil.durasiKlipDetik);
  const jumlahMenit = Math.max(1, Math.ceil(durasi / 60));
  const gtKej = log.kejadian.map((e) => ({
    t: jepitWaktu(e.t, log.klipInfo.durasi),
    jenis: e.jenis,
    tipe: e.tipe,
  }));
  let diluar = 0;
  const mesinKej: Array<{ t: number; jenis: Jenis; tipe: TipeKejadian }> = [];
  for (const e of v?.kejadian ?? []) {
    const j = jenisGt(e.jenis);
    if (!j) {
      diluar++;
      continue;
    }
    mesinKej.push({ t: e.detik, jenis: j, tipe: tipeMesin(e) });
  }
  const hit = (daftar: ReadonlyArray<{ t: number; jenis: Jenis; tipe: TipeKejadian }>) => {
    const p = new Map<string, number>();
    for (const e of daftar) {
      const k = `${Math.floor(e.t / 60)}|${e.jenis}|${e.tipe}`;
      p.set(k, (p.get(k) ?? 0) + 1);
    }
    return p;
  };
  const hg = hit(gtKej);
  const hm = hit(mesinKej);
  const tabel: SelBanding[] = [];
  for (let m = 0; m < jumlahMenit; m++)
    for (const jenis of JENIS)
      for (const tipe of TIPE)
        tabel.push({
          menit: m,
          jenis,
          tipe,
          gt: hg.get(`${m}|${jenis}|${tipe}`) ?? 0,
          mesin: hm.get(`${m}|${jenis}|${tipe}`) ?? 0,
        });
  const antre: SelAntre[] = [];
  const menitMesin = new Set(v?.tabel.menitAntre ?? []);
  const sampelPerMenit = new Map(log.sampelAntre.map((s) => [s.menit, s] as const));
  for (const [m, s] of [...sampelPerMenit].sort((a, b) => a[0] - b[0])) {
    if (!menitMesin.has(m)) continue;
    for (const jenis of JENIS) {
      const b = v?.tabel.baris.find((x) => x.menit === m && x.jenis === jenis);
      antre.push({ menit: m, jenis, gt: s.perJenis[jenis], mesin: b?.antre ?? 0 });
    }
  }
  const c = cocokkanKejadian(gtKej, mesinKej, TOLERANSI_DETIK);
  const kejadian: KejadianBanding[] = c.kejadian;
  return {
    keadaan: 'selesai',
    progres: 1,
    tabel,
    antre,
    kejadian,
    medianSelisih: c.medianSelisih,
    stride: hasil.stride,
    fpsEfektif: hasil.fpsEfektif,
    diluarJenis: diluar,
    menitParsial: v?.tabel.menitParsial ?? [],
    toleransiDetik: TOLERANSI_DETIK,
    dibuat: new Date(nowMs).toISOString(),
    revisiLog: log.revisi,
    catatan: `${CATATAN_PEMBANDING.replace('(tanpa hitungan manual)', '')}Indikatif: stride tetap (${hasil.fpsEfektif} fps), bukan live ±5 fps; jeda klik manual 0,3-1 dtk membuat selisih waktu bias.`,
  };
}

// ---------------------------------------------------------------------- rakitan nyata

type G = typeof globalThis & {
  __layananHitung?: LayananHitung | null;
  __pengelolaLive?: { aktif: unknown } | null;
  __pralabel?: { berjalan: boolean; tutup(): Promise<void> };
};
const g = globalThis as G;

async function ukurNyata(m: MasukanUkur): Promise<HasilUkurKlip> {
  const k = konfigDeteksi();
  const stride = strideUntuk(m.info.fps);
  const sumber = BerkasVideo({
    jalur: m.jalurMp4,
    stride,
    label: 'klip-gt',
    lebar: m.info.lebar,
    tinggi: m.info.tinggi,
    fps: m.info.fps,
  });
  const d = detektorUntuk(modelAktif(), k.thread, 0.1);
  try {
    await d.muat();
  } catch {
    void d.tutup().catch(() => {});
    throw galat(503, 'MODEL_GAGAL', 'Model deteksi tidak bisa dimuat.');
  }
  try {
    const deteksi: FungsiDeteksi = (rgb, w, h) => d.deteksi(rgb, w, h);
    return await ukurKlip({
      sumber,
      stride,
      fpsVideo: m.info.fps,
      deteksi,
      konfig: m.konfig,
      latar: m.latar,
      dedup: k.dedup,
      antreanIo: k.antreanIo as { io?: Partial<OpsiAntreanIo>; kunci?: Partial<OpsiKunci> },
      // Satu varian: konfigurasi live (ANTREAN_MASUK_SISI dari env, bawaan nyala).
      varian: [k.antreanIo.io.masukSisi],
      batal: m.batal,
      progres: m.progres,
    });
  } finally {
    void d.tutup().catch(() => {});
  }
}

export function buatLayananHitungNyata(): LayananHitung {
  return new LayananHitung({
    dir: dirLatih(),
    daftarKlip: () => layananLatih().daftarKlip(),
    probe: probeKlip,
    penanda: (id) => {
      const v = versiAktif(id);
      return v ? { nomor: v.nomor, konfig: v.konfig } : null;
    },
    ukur: ukurNyata,
    liveAktif: adaLiveAktif, // live satu kamera ATAU live simpang
    pralabelSibuk: () => Boolean(g.__pralabel?.berjalan),
    tutupPralabel: async () => {
      const p = g.__pralabel;
      if (p && !p.berjalan) await p.tutup();
    },
    latihSibuk: () => layananLatih().alatSibuk,
    audit(e) {
      void audit({
        actor: e.konteks.actor ?? null,
        headers: e.konteks.headers ?? null,
        action: AUDIT_ACTIONS.LATIH_HITUNG_BANDING,
        targetType: 'klip',
        targetId: e.targetId,
        summary: e.ringkas,
        meta: e.meta,
      });
    },
    log: (pesan, meta) => logger.info(meta ?? {}, pesan),
  });
}

export function layananHitung(): LayananHitung {
  g.__layananHitung ??= buatLayananHitungNyata();
  return g.__layananHitung;
}

/** Untuk tes: ganti (atau kosongkan dengan null) singleton. */
export function gantiLayananHitung(l: LayananHitung | null): void {
  g.__layananHitung?.lepasSemuaSewa();
  g.__layananHitung = l;
}
