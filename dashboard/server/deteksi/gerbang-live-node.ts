/**
 * Adapter WebSocket untuk server dev (`node:http` di bawah Bun): mencegat event `upgrade` untuk JALUR_WS_LIVE,
 * memeriksa akses yang SAMA dengan produksi (`periksaAkses`), lalu menyerahkan ke `SambunganLive`. `ws` = modul
 * bawaan Bun. Upgrade lain (mis. HMR Vite) dibiarkan ke pendengar lain.
 */
import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { type WebSocket, WebSocketServer } from 'ws';
import { stampClientIp } from '../middleware/client-ip';
import {
  BATAS_PESAN_BYTE,
  JALUR_WS_LIVE,
  konteksDari,
  type PenontonSimpang,
  periksaAkses,
  SambunganLive,
  tolakAkses,
} from './gerbang-live';
import type { KlienLive, PengelolaLive } from './pengelola';

const BATAS_ANTREAN_KIRIM_BYTE = 1_000_000;

function permintaanDari(req: IncomingMessage): Request {
  const h = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    h.set(k, Array.isArray(v) ? v.join(', ') : v);
  }
  const r = new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, {
    headers: h,
  });
  stampClientIp(r, req.socket.remoteAddress);
  return r;
}

async function tolakDiSoket(socket: Duplex, res: Response): Promise<void> {
  const body = await res.text();
  const baris = [
    `HTTP/1.1 ${res.status} ${res.status === 401 ? 'Unauthorized' : 'Forbidden'}`,
    'Content-Type: application/json',
    `Content-Length: ${Buffer.byteLength(body)}`,
    'Connection: close',
    '',
    body,
  ];
  socket.write(baris.join('\r\n'));
  socket.destroy();
}

function klienNode(ws: WebSocket): KlienLive {
  return {
    kirim: (p) => ws.send(JSON.stringify(p)),
    kirimTeks: (t) => ws.send(t),
    tutup: () => ws.close(1000, 'selesai'),
    tersambung: () => ws.readyState === ws.OPEN,
    sibuk: () => ws.bufferedAmount > BATAS_ANTREAN_KIRIM_BYTE,
    kirimBiner: (d) => ws.send(d, { binary: true }),
  };
}

/** Pasang pencegat upgrade pada server HTTP. Mengembalikan fungsi pelepas. */
export function pasangUpgradeNode(
  server: Server,
  ambilPengelola: () => PengelolaLive,
  ambilKoleksi: (() => PenontonSimpang) | null = null,
): () => void {
  const wss = new WebSocketServer({ noServer: true, maxPayload: BATAS_PESAN_BYTE * 2 });
  const saatUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if ((req.url ?? '').split('?')[0] !== JALUR_WS_LIVE) return;
    socket.on('error', () => {});
    void (async () => {
      try {
        const request = permintaanDari(req);
        const akses = await periksaAkses(request);
        if (!akses.ok) return await tolakDiSoket(socket, tolakAkses(akses));
        wss.handleUpgrade(req, socket, head, (ws) => {
          const sambungan = new SambunganLive(
            klienNode(ws),
            konteksDari(akses.actor, request.headers),
            ambilPengelola(),
            ambilKoleksi,
          );
          ws.on('message', (d) => {
            void sambungan.pesan(typeof d === 'string' ? d : String(d));
          });
          ws.on('close', () => sambungan.tutup());
          ws.on('error', () => sambungan.tutup());
        });
      } catch {
        socket.destroy();
      }
    })();
  };
  server.on('upgrade', saatUpgrade);
  return () => {
    server.off('upgrade', saatUpgrade);
    wss.close();
  };
}
