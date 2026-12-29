/**
 * Gerbang WebSocket tampilan live: pemeriksaan akses (semua peran yang login, sesi Better Auth, Origin sama
 * dengan `BETTER_AUTH_URL`; frame bisa memuat wajah/plat, area privasi ditutup di pengelola), pengurai pesan klien, dan adapter Bun (produksi,
 * `Bun.serve`). Adapter Node (dev, `node:http` + `ws`) ada di `gerbang-live-node.ts`. Satu sambungan = satu penonton;
 * banyak penonton menonton sesi yang sama (nonton bareng, lihat `pengelola.ts`).
 *
 * Elysia `.ws()` tidak dipakai: aplikasi dilayani lewat `api.handle(request)` (dev: jembatan node:http, prod:
 * `Bun.serve`), sehingga `.ws()` tidak bisa meng-upgrade. Upgrade dicegat di `prod.ts`/`dev.ts` SEBELUM
 * `api.handle`; rute Elysia `GET /api/app/live/ws` (di `api/live.ts`) hanya menjawab permintaan non-upgrade.
 */
import type { ServerWebSocket, WebSocketHandler } from 'bun';
import { env } from '../env';
import { type Actor, resolveActor } from '../guard';
import type { TontonSimpang } from './koleksi-live';
import type { PesanKlien, PesanServer } from './kontrak-live';
import { liveSatuBersamaAktif } from './kunci-kamera';
import { GalatLive, type KlienLive, type KonteksLive, type PengelolaLive } from './pengelola';

export const JALUR_WS_LIVE = '/api/app/live/ws';
export const BATAS_PESAN_BYTE = 2048;
const BATAS_ANTREAN_KIRIM_BYTE = 1_000_000;
export const PESAN_SIBUK =
  'Sesi live sedang dimulai atau dihentikan oleh penonton lain. Coba lagi beberapa detik lagi.';

export type HasilAkses =
  | { ok: true; actor: Actor }
  | { ok: false; status: 401 | 403; kode: string; pesan: string };

/** Origin yang sah = origin `BETTER_AUTH_URL`. */
export function originSah(): string {
  try {
    return new URL(env.BETTER_AUTH_URL).origin;
  } catch {
    return env.BETTER_AUTH_URL;
  }
}

/** Origin dicek lebih dulu (murah), lalu sesi + peran. Permintaan tanpa Origin ditolak (browser selalu mengirim). */
export async function periksaAkses(
  request: Request,
  asal: string = originSah(),
): Promise<HasilAkses> {
  if (request.headers.get('origin') !== asal)
    return {
      ok: false,
      status: 403,
      kode: 'ORIGIN_DITOLAK',
      pesan: 'Asal permintaan tidak diizinkan.',
    };
  const actor = await resolveActor(request);
  if (!actor)
    return {
      ok: false,
      status: 401,
      kode: 'UNAUTHORIZED',
      pesan: 'Silakan masuk terlebih dahulu.',
    };
  // Semua peran yang login (user, admin, super-admin) boleh menonton live (keputusan pengguna, Pertanyaan 3
  // plan 2026-11-25). Snapshot, gambar acuan, dan penanda tetap super-admin di endpoint masing-masing.
  return { ok: true, actor };
}

export function tolakAkses(h: Extract<HasilAkses, { ok: false }>): Response {
  return new Response(JSON.stringify({ error: h.pesan, code: h.kode }), {
    status: h.status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

export function konteksDari(actor: Actor, headers: Headers): KonteksLive {
  return { actor: { id: actor.user.id, email: actor.user.email, role: actor.role }, headers };
}

/** Pesan klien -> tipe, atau null bila bukan JSON/bentuknya salah/terlalu besar. */
export function parsePesanKlien(teks: string): PesanKlien | null {
  if (teks.length > BATAS_PESAN_BYTE) return null;
  let m: unknown;
  try {
    m = JSON.parse(teks);
  } catch {
    return null;
  }
  if (typeof m !== 'object' || m === null) return null;
  const o = m as Record<string, unknown>;
  if (o.t === 'henti') return { t: 'henti' };
  if (
    o.t === 'mulai' &&
    typeof o.kameraId === 'string' &&
    (o.sumber === 'cctv' || o.sumber === 'rekaman')
  ) {
    if (o.simpangId !== undefined) {
      // Penonton tile simpang: hanya CCTV, id simpang pendek (divalidasi lagi di koleksi).
      if (typeof o.simpangId !== 'string' || !o.simpangId || o.simpangId.length > 64) return null;
      if (o.sumber !== 'cctv') return null;
      // `mse: true` = tile ini ingin video langsung; server menjawab mode (mse atau jpeg) lewat pesan `video`.
      return {
        t: 'mulai',
        kameraId: o.kameraId,
        sumber: 'cctv',
        simpangId: o.simpangId,
        ...(o.mse === true ? { mse: true } : {}),
      };
    }
    return {
      t: 'mulai',
      kameraId: o.kameraId,
      sumber: o.sumber,
      ...(o.mse === true ? { mse: true } : {}),
      ...(o.ganti === true ? { ganti: true } : {}),
    };
  }
  return null;
}

/** Koleksi live simpang yang bisa menerima penonton tile (lihat `KoleksiLive.tonton`). */
export interface PenontonSimpang {
  tonton(
    simpangId: string,
    kameraId: string,
    klien: KlienLive,
    konteks: KonteksLive,
    opsi?: { mse?: boolean },
  ): TontonSimpang;
  /** Simpang live yang memantau kamera ini (baca-saja), atau null. Tidak ada = tanpa jalur "kamera simpang". */
  simpangDenganKamera?(kameraId: string): { id: string; nama: string } | null;
}

/** Satu sambungan WebSocket (netral runtime): meneruskan pesan klien ke pengelola. */
export class SambunganLive {
  /** Penonton tile simpang yang sedang dipasang sambungan ini (null = mode satu kamera / belum ada). */
  private tile: TontonSimpang | null = null;
  /**
   * Nomor urut permintaan + niat terakhir. `mulai` satu kamera bersifat async: bila sesudahnya datang pesan lain
   * (tile, henti, tutup), hasilnya basi dan dibuang, supaya satu soket tidak berakhir di dua sesi.
   */
  private urutan = 0;
  private niat: 'satu' | 'tile' | 'henti' | 'tutup' | null = null;

  constructor(
    private readonly klien: KlienLive,
    private readonly konteks: KonteksLive,
    private readonly pengelola: PengelolaLive,
    private readonly koleksi: (() => PenontonSimpang) | null = null,
  ) {
    // Server memindahkan sesi video-saja ke sesi simpang: catat tile-nya supaya `henti`/tutup melepasnya.
    this.klien.saatDialihkan = (t) => {
      // Klien sudah `henti`/tutup selagi sesinya dicabut: pengalihan kalah, lepas tile yang baru terpasang.
      if (this.niat === 'henti' || this.niat === 'tutup') {
        t.pengelola.lepas(t.klien);
        return;
      }
      this.tile = t;
      this.niat = 'tile';
    };
  }

  private lepasTile(): void {
    const t = this.tile;
    this.tile = null;
    // `lepas` (bukan `henti`): penonton tile tidak pernah menghentikan sesi kamera simpang.
    t?.pengelola.lepas(t.klien);
  }

  private galat(kode: string, pesan: string, kameraAktif?: GalatLive['kameraAktif']): void {
    try {
      this.klien.kirim({
        t: 'galat',
        kode,
        pesan,
        ...(kameraAktif ? { kameraAktif } : {}),
      } satisfies PesanServer);
    } catch {
      /* klien sudah putus */
    }
  }

  async pesan(teks: string): Promise<void> {
    const p = parsePesanKlien(teks);
    if (!p) return this.galat('PESAN_TIDAK_VALID', 'Pesan tidak dikenali.');
    const no = ++this.urutan;
    // Kamera bagian simpang live yang berjalan: ditonton lewat sesi simpang (tile), bukan sesi satu kamera baru.
    let simpangId = p.t === 'mulai' ? p.simpangId : undefined;
    if (
      p.t === 'mulai' &&
      simpangId === undefined &&
      p.sumber === 'cctv' &&
      liveSatuBersamaAktif()
    ) {
      try {
        simpangId = this.koleksi?.().simpangDenganKamera?.(p.kameraId)?.id;
      } catch {
        simpangId = undefined; // pemeriksaan gagal: jatuh ke jalur sesi satu kamera (ditolak SIMPANG_AKTIF bila perlu)
      }
    }
    this.niat = p.t === 'henti' ? 'henti' : simpangId !== undefined ? 'tile' : 'satu';
    if (p.t === 'henti') {
      if (this.tile) return this.lepasTile();
      return this.pengelola.henti(this.klien);
    }
    if (simpangId !== undefined) {
      this.lepasTile();
      this.pengelola.lepas(this.klien);
      if (!this.koleksi) return this.galat('SIMPANG_TIDAK_AKTIF', 'Live simpang tidak tersedia.');
      try {
        this.tile = this.koleksi().tonton(simpangId, p.kameraId, this.klien, this.konteks, {
          mse: p.mse === true,
        });
      } catch (e) {
        if (e instanceof GalatLive) return this.galat(e.kode, e.message);
        this.galat('LIVE_GALAT', 'Tampilan kamera simpang tidak bisa dimulai. Coba lagi.');
      }
      return;
    }
    this.lepasTile();
    try {
      await this.pengelola.mulai(this.klien, p, this.konteks);
      // Basi: sudah ada pesan lebih baru. Bila niat terakhir bukan satu kamera (tile/henti/tutup), lepas lagi dari
      // sesi ini. Bila niat terakhir juga satu kamera, `mulai` terbaru yang menentukan (satu entri per klien).
      if (no !== this.urutan && this.niat !== 'satu') this.pengelola.lepas(this.klien);
    } catch (e) {
      if (no !== this.urutan) return; // galat permintaan lama tidak dilaporkan
      // Nonton bareng: penonton kamera yang sama bergabung di pengelola; kamera lain ditolak KAMERA_LAIN_AKTIF
      // (pesan menyebut nama/id kamera aktif). SESI_SIBUK hanya untuk balapan mulai/henti.
      if (e instanceof GalatLive && e.kode === 'SESI_SIBUK') return this.galat(e.kode, PESAN_SIBUK);
      if (e instanceof GalatLive) return this.galat(e.kode, e.message, e.kameraAktif);
      this.galat('LIVE_GALAT', 'Sesi live tidak bisa dimulai. Coba lagi.');
    }
  }

  tutup(): void {
    this.urutan++;
    this.niat = 'tutup';
    this.lepasTile();
    this.pengelola.lepas(this.klien);
  }
}

// ------------------------------------------------------------------------------------------------- Bun (prod)

export interface DataWsLive {
  konteks: KonteksLive;
  sambungan?: SambunganLive;
}

/** Dipanggil di `fetch` Bun.serve untuk JALUR_WS_LIVE: tolak (Response) atau upgrade (undefined). */
export async function upgradeBun(
  request: Request,
  server: { upgrade(r: Request, o: { data: DataWsLive }): boolean },
): Promise<Response | undefined> {
  const akses = await periksaAkses(request);
  if (!akses.ok) return tolakAkses(akses);
  const data: DataWsLive = { konteks: konteksDari(akses.actor, request.headers) };
  if (server.upgrade(request, { data })) return undefined;
  return new Response(
    JSON.stringify({ error: 'Butuh koneksi WebSocket.', code: 'UPGRADE_DIBUTUHKAN' }),
    {
      status: 426,
      headers: { 'content-type': 'application/json' },
    },
  );
}

function klienBun(ws: ServerWebSocket<DataWsLive>): KlienLive {
  return {
    kirim: (p) => {
      ws.send(JSON.stringify(p));
    },
    kirimTeks: (t) => {
      ws.send(t);
    },
    tutup: () => ws.close(1000, 'selesai'),
    tersambung: () => ws.readyState === 1,
    sibuk: () => ws.getBufferedAmount() > BATAS_ANTREAN_KIRIM_BYTE,
    kirimBiner: (d) => {
      ws.sendBinary(d);
    },
  };
}

/** Handler `websocket` untuk `Bun.serve`. `ambilPengelola` ditunda supaya tes bisa menyuntik pengelola palsu. */
export function websocketBun(
  ambilPengelola: () => PengelolaLive,
  ambilKoleksi: (() => PenontonSimpang) | null = null,
): WebSocketHandler<DataWsLive> {
  return {
    maxPayloadLength: BATAS_PESAN_BYTE * 2,
    idleTimeout: 60,
    open(ws) {
      ws.data.sambungan = new SambunganLive(
        klienBun(ws),
        ws.data.konteks,
        ambilPengelola(),
        ambilKoleksi,
      );
    },
    async message(ws, pesan) {
      await ws.data.sambungan?.pesan(typeof pesan === 'string' ? pesan : pesan.toString('utf8'));
    },
    close(ws) {
      ws.data.sambungan?.tutup();
    },
  };
}
