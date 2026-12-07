// Deklarasi minimal modul `ws` (paket `ws` tidak dipasang; Bun menyediakan implementasi bawaan, dipakai oleh
// adapter dev di `server/deteksi/gerbang-live-node.ts`). Hanya bagian yang dipakai.
declare module 'ws' {
  import type { IncomingMessage } from 'node:http';
  import type { Duplex } from 'node:stream';

  export class WebSocket {
    readonly OPEN: number;
    readonly readyState: number;
    readonly bufferedAmount: number;
    send(data: string | Uint8Array, opsi?: { binary?: boolean }): void;
    close(code?: number, reason?: string): void;
    on(event: 'message', cb: (data: unknown, isBinary: boolean) => void): this;
    on(event: 'close', cb: () => void): this;
    on(event: 'error', cb: (e: Error) => void): this;
  }

  export class WebSocketServer {
    constructor(opsi: { noServer: boolean; maxPayload?: number });
    handleUpgrade(
      req: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      cb: (ws: WebSocket, req: IncomingMessage) => void,
    ): void;
    close(): void;
  }
}
