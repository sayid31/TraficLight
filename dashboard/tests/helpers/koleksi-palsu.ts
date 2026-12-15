/**
 * Rakitan palsu koleksi live simpang untuk tes (PengelolaLive ASLI, sumber/detektor/simpang PALSU; tanpa ffmpeg,
 * ONNX, GPU, CCTV). Dipakai `tests/deteksi/koleksi-live.test.ts` dan `tests/live-simpang-api.test.ts`.
 */
import type { PenerimaMse, SumberMse } from '../../server/deteksi/aliran-mse';
import type { Detektor } from '../../server/deteksi/detektor';
import { KolamDetektor } from '../../server/deteksi/detektor-bersama';
import {
  type DepKoleksi,
  KoleksiLive,
  type KonfigKoleksi,
  type SimpangKoleksi,
} from '../../server/deteksi/koleksi-live';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import { lepasKunciGrup } from '../../server/deteksi/kunci-kamera';
import type { ProviderOrt } from '../../server/deteksi/mesin-ort';
import {
  type DepPengelola,
  GalatLive,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
} from '../../server/deteksi/pengelola';
import { AntreanBingkai, type InfoSumber, type SumberVideo } from '../../server/deteksi/sumber';

export const W = 32;
export const H = 24;
export const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function tunggu(kondisi: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await tidur(5);
  }
}

export class SumberPalsu implements SumberVideo {
  readonly info: InfoSumber = {
    label: 'palsu',
    status: 'baru',
    lebar: W,
    tinggi: H,
    fps: 30,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  constructor(readonly fpsMaks: number) {}
  async buka() {
    this.info.status = 'berjalan';
    void (async () => {
      for (let i = 0; !this.ditutup; i++) {
        this.antrean.push({
          pts: i / 30,
          lebar: W,
          tinggi: H,
          data: new Uint8Array(W * H * 3),
          seq: i,
          diterimaMs: Date.now(),
        });
        await tidur(3);
      }
    })();
  }
  async *bingkai() {
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      yield f;
    }
  }
  async tutup() {
    this.ditutup = true;
    this.info.status = 'ditutup';
    this.antrean.tutup();
  }
}

/** Sumber mse palsu: pesan video + init, fragmen biner, frame rgb; mencatat panggilan `perluVideo` (encode malas). */
export class SumberMsePalsu extends SumberPalsu implements SumberMse {
  penerima: PenerimaMse | null = null;
  perlu: boolean[] = [];
  encodeUlang = false;
  pasangPenerima(p: PenerimaMse) {
    this.penerima = p;
  }
  perluVideo(b: boolean) {
    this.perlu.push(b);
  }
  statistik() {
    return {
      fpsSumber: 25,
      kbpsKlien: 900,
      kodek: 'h264' as const,
      encodeUlang: this.encodeUlang,
      encodeAktif: this.encodeUlang && this.perlu[this.perlu.length - 1] === true,
      fragmenKlien: 0,
    };
  }
  override async buka() {
    this.penerima?.video(
      {
        mime: 'video/mp4; codecs="avc1.42c01f"',
        lebar: W,
        tinggi: H,
        kodek: 'h264',
        encodeUlang: this.encodeUlang,
      },
      new Uint8Array([1, 2, 3]),
    );
    await super.buka();
  }
}

/** Sumber mse yang gagal dibuka (meniru ffmpeg/aliran yang galat). */
export class SumberMseGagal extends SumberMsePalsu {
  override async buka(): Promise<void> {
    throw new Error('sumber mse gagal');
  }
}

export class WorkerPalsu implements Detektor {
  provider: ProviderOrt | undefined;
  constructor(private readonly diminta: ProviderOrt) {}
  async muat() {
    this.provider = this.diminta;
  }
  async deteksi() {
    await tidur(1);
    return { dets: [], inferMs: 1 };
  }
  async tutup() {}
}

export class KlienPalsu implements KlienLive {
  pesan: PesanServer[] = [];
  kirim(p: PesanServer) {
    this.pesan.push(p);
  }
  tutup() {}
  tersambung() {
    return true;
  }
  status() {
    return this.pesan.filter((p) => p.t === 'status');
  }
}

export const KONTEKS_USER: KonteksLive = { actor: { id: 'u1', role: 'user' }, headers: null };
export const KONTEKS_SA: KonteksLive = { actor: { id: 'sa', role: 'super-admin' }, headers: null };

export const SIMPANG: Record<string, SimpangKoleksi> = {
  cacaban: {
    id: 'cacaban',
    nama: 'Simpang Cacaban',
    kaki: [
      { kameraId: 'cac-barat', arah: 'B', urutan: 2 },
      { kameraId: 'cac-timur', arah: 'T', urutan: 0 },
      { kameraId: 'cac-selatan', arah: 'S', urutan: 1 },
      { kameraId: 'cac-ptz', arah: null, urutan: 3 },
    ],
  },
  lain: {
    id: 'lain',
    nama: 'Simpang Lain',
    kaki: [
      { kameraId: 'lain-u', arah: 'U', urutan: 0 },
      { kameraId: 'lain-t', arah: 'T', urutan: 1 },
    ],
  },
  besar: {
    id: 'besar',
    nama: 'Simpang Besar',
    kaki: ['a', 'b', 'c', 'd', 'e'].map((x, i) => ({
      kameraId: `besar-${x}`,
      arah: 'U',
      urutan: i,
    })),
  },
  kosong: { id: 'kosong', nama: 'Kosong', kaki: [{ kameraId: 'ptz-saja', arah: null, urutan: 0 }] },
};

export interface Rakitan {
  koleksi: KoleksiLive;
  kolam: KolamDetektor;
  validasi: string[];
  paksa: string[];
  pengelola: Map<string, PengelolaLive>;
  sumber: Map<string, SumberPalsu[]>;
  sumberMse: Map<string, SumberMsePalsu[]>;
  konfig: KonfigKoleksi;
  jam: { t: number | null };
  satu: { aktif: { kameraId: string; nama: string | null } | null };
  depPengelola: (kameraId: string) => DepPengelola;
}

/** Pengelola yang `tutupSemua`-nya macet (meniru ffmpeg/Worker yang tidak mau berhenti). */
class PengelolaMacet extends PengelolaLive {
  override tutupSemua(alasan?: Parameters<PengelolaLive['tutupSemua']>[0]): Promise<void> {
    void super.tutupSemua(alasan); // sesi benar-benar berhenti, tetapi janji "selesai" tidak pernah datang
    return new Promise(() => {});
  }
}

/** Lepas semua kunci grup simpang uji (dipanggil afterEach; mencegah kunci bocor ke berkas tes lain). */
export function lepasSemuaKunciUji(): void {
  for (const id of Object.keys(SIMPANG)) lepasKunciGrup(`simpang:${id}`);
}

export const dibuat: KoleksiLive[] = [];
export type G = typeof globalThis & { __koleksiLive?: unknown };

export function rakit(
  o: {
    provider?: ProviderOrt;
    dilarang?: string[];
    konfig?: Partial<KonfigKoleksi>;
    sewaMs?: number;
    batasTanpaKlienMs?: number;
    /** Kamera yang berkas privasinya rusak: galat fatal SETELAH sesi mulai (kegagalan per kamera saat berjalan). */
    privasiRusak?: string[];
    /** Kamera yang `tutupSemua`-nya tidak pernah selesai (henti macet). */
    tutupMacet?: string[];
    /** Validasi alamat yang tidak pernah selesai (operasi macet). */
    validasiMacet?: boolean;
    /** Validasi kamera tertentu menunggu janji ini (macet lalu selesai belakangan). */
    tahanValidasi?: { kameraId: string; janji: Promise<void> };
    batasOperasiMs?: number;
    batasHentiMs?: number;
    /** Kamera bermode mse memakai sumber mse palsu (privasi/kodek memaksa encode ulang bila true). */
    encodeUlangMse?: boolean;
    batasPenontonMse?: number;
    /** Kamera mse yang sumber mse-nya gagal dibuka. */
    mseGagal?: string[];
  } = {},
): Rakitan {
  const provider = o.provider ?? 'dml';
  const kolam = new KolamDetektor({
    buatWorker: (p) => new WorkerPalsu(p),
    provider: () => provider,
  });
  const validasi: string[] = [];
  const paksa: string[] = [];
  const pengelola = new Map<string, PengelolaLive>();
  const sumber = new Map<string, SumberPalsu[]>();
  const sumberMse = new Map<string, SumberMsePalsu[]>();
  const konfig: KonfigKoleksi = { kameraMaks: null, fpsTotal: null, fpsMaks: 8, ...o.konfig };
  const jam = { t: null as number | null };
  const satu = { aktif: null as { kameraId: string; nama: string | null } | null };
  const depPengelola = (kameraId: string, mse = false): DepPengelola => ({
    ...(mse
      ? {
          buatSumberMse: () => {
            const s = o.mseGagal?.includes(kameraId)
              ? new SumberMseGagal(8)
              : new SumberMsePalsu(8);
            s.encodeUlang = o.encodeUlangMse === true;
            sumberMse.set(kameraId, [...(sumberMse.get(kameraId) ?? []), s]);
            return { sumber: s, fpsEfektif: () => 8, rahasia: [] };
          },
        }
      : {}),
    periksa() {},
    buatSumber: (_id, _s, fpsMaks) => {
      const s = new SumberPalsu(fpsMaks);
      sumber.set(kameraId, [...(sumber.get(kameraId) ?? []), s]);
      return { sumber: s, fpsEfektif: () => fpsMaks, rahasia: [] };
    },
    fabrikDetektor: () => kolam.pegang(kameraId),
    fabrikPengode: () => ({ kode: async () => new Uint8Array([1]), tutup() {} }),
    muatPenanda: () => null,
    muatPrivasi: () => {
      if (o.privasiRusak?.includes(kameraId)) throw new Error('privasi rusak');
      return null;
    },
    muatLatar: async () => null,
  });
  const dep: DepKoleksi = {
    ambilSimpang: (id) => SIMPANG[id] ?? null,
    buatPengelola(kameraId, simpangId, fpsMaksDinamis, opsi) {
      const P = o.tutupMacet?.includes(kameraId) ? PengelolaMacet : PengelolaLive;
      const mse = opsi?.mse === true;
      const p = new P(depPengelola(kameraId, mse), {
        ...(mse
          ? {
              sesiMse: true,
              enkodeMalas: true,
              batasPenontonMse: o.batasPenontonMse,
              tundaMatiVideoMs: 40,
            }
          : {}),
        fpsMaks: konfig.fpsMaks,
        jedaStatusMs: 10,
        batasTanpaKlienMs: o.batasTanpaKlienMs ?? 30_000,
        kunci: { pemilik: `simpang:${kameraId}`, grup: `simpang:${simpangId}` },
        fpsMaksDinamis,
      });
      pengelola.set(kameraId, p);
      return p;
    },
    async validasiAlamat(kameraId) {
      validasi.push(kameraId);
      if (o.validasiMacet) await new Promise(() => {});
      if (o.tahanValidasi?.kameraId === kameraId) await o.tahanValidasi.janji;
      if (o.dilarang?.includes(kameraId)) throw new Error('HOST_DILARANG http://rahasia.example/x');
    },
    provider: () => kolam.provider ?? provider,
    liveSatuAktif: () => satu.aktif,
    konfig: () => konfig,
    sekarang: () => jam.t ?? Date.now(),
    sewaMs: o.sewaMs,
    batasOperasiMs: o.batasOperasiMs,
    batasHentiMs: o.batasHentiMs,
    paksaBersihkan(simpangId) {
      paksa.push(simpangId);
      lepasKunciGrup(`simpang:${simpangId}`);
    },
  };
  const koleksi = new KoleksiLive(dep);
  dibuat.push(koleksi);
  return {
    koleksi,
    kolam,
    validasi,
    paksa,
    pengelola,
    sumber,
    sumberMse,
    konfig,
    jam,
    satu,
    depPengelola,
  };
}

export async function galat(p: Promise<unknown>): Promise<GalatLive> {
  try {
    await p;
  } catch (e) {
    if (e instanceof GalatLive) return e;
    throw e;
  }
  throw new Error('tidak melempar');
}
