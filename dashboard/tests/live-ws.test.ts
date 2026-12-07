/**
 * Gerbang WebSocket live: semua peran yang login (anonim ditolak), Origin harus sama dengan BETTER_AUTH_URL,
 * balapan mulai/henti (SESI_SIBUK) dijawab pesan jelas, kamera lain aktif meneruskan kameraAktif (tanpa alamat),
 * pesan klien divalidasi, dan sambungan diteruskan ke pengelola (di sini: pengelola palsu). Diuji pada adapter
 * produksi (Bun.serve) DAN adapter dev (node:http + ws). Hanya sedikit permintaan HTTP ke Elysia (pembatas laju).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { api } from '../server/api';
import {
  type DataWsLive,
  JALUR_WS_LIVE,
  PESAN_SIBUK,
  parsePesanKlien,
  upgradeBun,
  websocketBun,
} from '../server/deteksi/gerbang-live';
import { pasangUpgradeNode } from '../server/deteksi/gerbang-live-node';
import type { PesanServer } from '../server/deteksi/kontrak-live';
import {
  GalatLive,
  type KlienLive,
  type KonteksLive,
  type PengelolaLive,
} from '../server/deteksi/pengelola';
import * as rolesMod from '../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

const ASAL = 'http://localhost:3005'; // BETTER_AUTH_URL di tests/preload.ts

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

let superAdmin: PenggunaUji;
let admin: PenggunaUji;
let viewer: PenggunaUji;

class PengelolaPalsu {
  mulaiPanggil: Array<{
    kameraId: unknown;
    sumber: unknown;
    mse?: unknown;
    konteks: KonteksLive;
  }> = [];
  hentiPanggil = 0;
  lepasPanggil = 0;
  klien: KlienLive | null = null;
  async mulai(
    k: KlienLive,
    minta: { kameraId: unknown; sumber: unknown; mse?: unknown },
    konteks: KonteksLive,
  ) {
    if (minta.kameraId === 'sibuk') throw new GalatLive('SESI_SIBUK', 'pesan asli pengelola');
    if (minta.kameraId === 'lain')
      throw new GalatLive(
        'KAMERA_LAIN_AKTIF',
        'Kamera lain sedang ditayangkan: "Simpang A" (cam-a).',
        {
          id: 'cam-a',
          sumber: 'cctv',
          nama: 'Simpang A',
        },
      );
    this.klien = k;
    this.mulaiPanggil.push({ ...minta, konteks });
    if (minta.mse === true) {
      // mode video langsung: pesan `video` (JSON) lalu biner (init segment tiruan)
      k.kirim({
        t: 'video',
        mode: 'mse',
        mime: 'video/mp4; codecs="avc1.42c01f"',
        lebar: 64,
        tinggi: 48,
      });
      k.kirimBiner?.(new Uint8Array([0, 0, 0, 8, 102, 116, 121, 112]));
      return;
    }
    k.kirim({
      t: 'status',
      keadaan: 'menghubungkan',
      kameraId: String(minta.kameraId),
      sumber: 'rekaman',
      fps: 0,
      peringatanFps: false,
      percobaanSambung: 0,
    });
  }
  henti(k: KlienLive) {
    this.hentiPanggil++;
    k.kirim({
      t: 'status',
      keadaan: 'diam',
      kameraId: null,
      sumber: null,
      fps: 0,
      peringatanFps: false,
      percobaanSambung: 0,
    });
  }
  lepas() {
    this.lepasPanggil++;
  }
}

beforeAll(async () => {
  superAdmin = await buatPengguna({ peran: 'user' });
  superIds.add(superAdmin.id);
  admin = await buatPengguna({ peran: 'admin' });
  viewer = await buatPengguna({ peran: 'user' });
  dibuat.push(superAdmin, admin, viewer);
});
afterAll(async () => {
  for (const p of dibuat) await hapusPengguna(p);
});

/** Permintaan upgrade mentah lewat fetch: yang ditolak membalas status JSON, bukan 101. */
async function cobaUpgrade(base: string, o: { cookie?: string; origin?: string | null }) {
  const h: Record<string, string> = {
    Upgrade: 'websocket',
    Connection: 'Upgrade',
    'Sec-WebSocket-Version': '13',
    'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
  };
  if (o.cookie) h.Cookie = o.cookie;
  if (o.origin) h.Origin = o.origin;
  const r = await fetch(`${base}${JALUR_WS_LIVE}`, { headers: h });
  return { status: r.status, kode: ((await r.json().catch(() => ({}))) as { code?: string }).code };
}

function klienWs(
  url: string,
  cookie: string,
): Promise<{
  ws: WebSocket;
  pesan: PesanServer[];
  biner: Uint8Array[];
  tutup: Promise<number>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers: { Cookie: cookie, Origin: ASAL } } as never);
    ws.binaryType = 'arraybuffer';
    const pesan: PesanServer[] = [];
    const biner: Uint8Array[] = [];
    const tutup = new Promise<number>((r) => {
      ws.onclose = (e) => r(e.code);
    });
    ws.onmessage = (e) => {
      if (typeof e.data === 'string') pesan.push(JSON.parse(e.data) as PesanServer);
      else biner.push(new Uint8Array(e.data as ArrayBuffer));
    };
    ws.onopen = () => resolve({ ws, pesan, biner, tutup });
    ws.onerror = () => reject(new Error('koneksi ditolak'));
  });
}

async function tunggu(kondisi: () => boolean, ms = 3000) {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await new Promise((r) => setTimeout(r, 5));
  }
}

function jalankanSuite(
  nama: string,
  mulaiServer: (p: PengelolaPalsu) => Promise<{ base: string; henti: () => void }>,
) {
  describe(nama, () => {
    const palsu = new PengelolaPalsu();
    let base = '';
    let henti: () => void = () => {};
    beforeAll(async () => {
      const s = await mulaiServer(palsu);
      base = s.base;
      henti = s.henti;
    });
    afterAll(() => henti());

    test('anonim 401, Origin salah/tanpa Origin 403 (peran apa pun)', async () => {
      expect(await cobaUpgrade(base, { origin: ASAL })).toEqual({
        status: 401,
        kode: 'UNAUTHORIZED',
      });
      expect(
        await cobaUpgrade(base, { cookie: viewer.cookie, origin: 'http://jahat.example' }),
      ).toEqual({ status: 403, kode: 'ORIGIN_DITOLAK' });
      expect(await cobaUpgrade(base, { cookie: admin.cookie, origin: null })).toEqual({
        status: 403,
        kode: 'ORIGIN_DITOLAK',
      });
      expect(
        await cobaUpgrade(base, { cookie: superAdmin.cookie, origin: 'http://jahat.example' }),
      ).toEqual({ status: 403, kode: 'ORIGIN_DITOLAK' });
      expect(await cobaUpgrade(base, { cookie: superAdmin.cookie, origin: null })).toEqual({
        status: 403,
        kode: 'ORIGIN_DITOLAK',
      });
      expect(palsu.mulaiPanggil).toHaveLength(0);
    });

    test('super-admin dengan Origin sah: mulai/henti diteruskan, penutupan sambungan memanggil lepas', async () => {
      const wsUrl = `${base.replace('http', 'ws')}${JALUR_WS_LIVE}`;
      const k = await klienWs(wsUrl, superAdmin.cookie);
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman' }));
      await tunggu(() => k.pesan.length >= 1);
      expect(k.pesan[0]).toMatchObject({
        t: 'status',
        keadaan: 'menghubungkan',
        kameraId: 'klip-uji',
      });
      expect(palsu.mulaiPanggil[0]).toMatchObject({ kameraId: 'klip-uji', sumber: 'rekaman' });
      expect(palsu.mulaiPanggil[0]?.konteks.actor?.id).toBe(superAdmin.id);
      expect(palsu.mulaiPanggil[0]?.konteks.actor?.role).toBe('super-admin');
      k.ws.send(JSON.stringify({ t: 'henti' }));
      await tunggu(() => k.pesan.length >= 2);
      expect(k.pesan[1]).toMatchObject({ t: 'status', keadaan: 'diam' });
      expect(palsu.hentiPanggil).toBe(1);
      const lepasSebelum = palsu.lepasPanggil;
      k.ws.close();
      await k.tutup;
      await tunggu(() => palsu.lepasPanggil > lepasSebelum);
    });

    test('user dan admin dengan Origin sah diterima; mulai diteruskan dengan aktornya sendiri', async () => {
      const wsUrl = `${base.replace('http', 'ws')}${JALUR_WS_LIVE}`;
      for (const p of [viewer, admin]) {
        const k = await klienWs(wsUrl, p.cookie);
        k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman' }));
        await tunggu(() => k.pesan.length >= 1);
        expect(k.pesan[0]).toMatchObject({ t: 'status', keadaan: 'menghubungkan' });
        expect(palsu.mulaiPanggil.at(-1)?.konteks.actor?.id).toBe(p.id);
        k.ws.close();
        await k.tutup;
      }
    });

    test('sesi sibuk (balapan mulai/henti) dan kamera lain aktif: galat jelas dengan kameraAktif', async () => {
      const wsUrl = `${base.replace('http', 'ws')}${JALUR_WS_LIVE}`;
      const k = await klienWs(wsUrl, viewer.cookie);
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'sibuk', sumber: 'rekaman' }));
      await tunggu(() => k.pesan.length >= 1);
      expect(k.pesan[0]).toEqual({ t: 'galat', kode: 'SESI_SIBUK', pesan: PESAN_SIBUK });
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'lain', sumber: 'cctv' }));
      await tunggu(() => k.pesan.length >= 2);
      expect(k.pesan[1]).toMatchObject({
        t: 'galat',
        kode: 'KAMERA_LAIN_AKTIF',
        kameraAktif: { id: 'cam-a', sumber: 'cctv', nama: 'Simpang A' },
      });
      k.ws.close();
      await k.tutup;
    });

    test('mulai dengan mse:true diteruskan; pesan JSON `video` lalu pesan BINER sampai utuh ke klien', async () => {
      const wsUrl = `${base.replace('http', 'ws')}${JALUR_WS_LIVE}`;
      const k = await klienWs(wsUrl, superAdmin.cookie);
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman', mse: true }));
      await tunggu(() => k.pesan.length >= 1 && k.biner.length >= 1);
      expect(palsu.mulaiPanggil.at(-1)?.mse).toBe(true);
      expect(k.pesan[0]).toMatchObject({ t: 'video', mode: 'mse', lebar: 64, tinggi: 48 });
      expect(Array.from(k.biner[0] as Uint8Array)).toEqual([0, 0, 0, 8, 102, 116, 121, 112]);
      k.ws.close();
      await k.tutup;
    });

    test('pesan tidak valid dijawab galat PESAN_TIDAK_VALID tanpa menyentuh pengelola', async () => {
      const wsUrl = `${base.replace('http', 'ws')}${JALUR_WS_LIVE}`;
      const k = await klienWs(wsUrl, superAdmin.cookie);
      const sebelum = palsu.mulaiPanggil.length;
      k.ws.send('bukan json');
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 5, sumber: 'rekaman' }));
      k.ws.send(JSON.stringify({ t: 'mulai', kameraId: 'a', sumber: 'hls' }));
      k.ws.send(JSON.stringify({ t: 'lain' }));
      await tunggu(() => k.pesan.length >= 4);
      expect(k.pesan.every((p) => p.t === 'galat' && p.kode === 'PESAN_TIDAK_VALID')).toBe(true);
      expect(palsu.mulaiPanggil.length).toBe(sebelum);
      k.ws.close();
      await k.tutup;
    });
  });
}

jalankanSuite('adapter produksi (Bun.serve)', async (palsu) => {
  const server = Bun.serve<DataWsLive>({
    port: 0,
    hostname: '127.0.0.1',
    websocket: websocketBun(() => palsu as unknown as PengelolaLive),
    fetch(request, srv) {
      const url = new URL(request.url);
      if (url.pathname === JALUR_WS_LIVE)
        return upgradeBun(request, srv) as Promise<Response | undefined> as never;
      return new Response('tidak ada', { status: 404 });
    },
  });
  return { base: `http://127.0.0.1:${server.port}`, henti: () => void server.stop(true) };
});

jalankanSuite('adapter dev (node:http + ws)', async (palsu) => {
  const server: Server = createServer((_req, res) => {
    res.statusCode = 404;
    res.end('tidak ada');
  });
  const lepas = pasangUpgradeNode(server, () => palsu as unknown as PengelolaLive);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    henti: () => {
      lepas();
      server.close();
      server.closeAllConnections?.();
    },
  };
});

describe('rute Elysia /api/app/live/ws (permintaan non-upgrade)', () => {
  const minta = (cookie?: string) =>
    api.handle(
      new Request(`http://localhost${JALUR_WS_LIVE}`, { headers: cookie ? { cookie } : {} }),
    );

  test('anonim 401, user/admin/super-admin 426 UPGRADE_DIBUTUHKAN', async () => {
    expect((await minta()).status).toBe(401);
    expect((await minta(viewer.cookie)).status).toBe(426);
    expect((await minta(admin.cookie)).status).toBe(426);
    const r = await minta(superAdmin.cookie);
    expect(r.status).toBe(426);
    expect(((await r.json()) as { code: string }).code).toBe('UPGRADE_DIBUTUHKAN');
  });
});

describe('parsePesanKlien', () => {
  test('bentuk kontrak PesanKlien', () => {
    expect(parsePesanKlien('{"t":"henti"}')).toEqual({ t: 'henti' });
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x","sumber":"cctv"}')).toEqual({
      t: 'mulai',
      kameraId: 'x',
      sumber: 'cctv',
    });
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x","sumber":"cctv","mse":true}')).toEqual({
      t: 'mulai',
      kameraId: 'x',
      sumber: 'cctv',
      mse: true,
    });
    // mse hanya diterima bila persis true
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x","sumber":"cctv","mse":"ya"}')).toEqual({
      t: 'mulai',
      kameraId: 'x',
      sumber: 'cctv',
    });
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x","sumber":"cctv","ganti":true}')).toEqual({
      t: 'mulai',
      kameraId: 'x',
      sumber: 'cctv',
      ganti: true,
    });
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x","sumber":"cctv","ganti":1}')).toEqual({
      t: 'mulai',
      kameraId: 'x',
      sumber: 'cctv',
    });
    expect(parsePesanKlien('{"t":"mulai","kameraId":"x"}')).toBeNull();
    expect(parsePesanKlien('[]')).toBeNull();
    expect(parsePesanKlien('null')).toBeNull();
    expect(parsePesanKlien(`{"t":"henti","x":"${'a'.repeat(3000)}"}`)).toBeNull();
  });
});
