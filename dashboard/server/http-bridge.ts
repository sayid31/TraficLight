/**
 * Bridge helpers between Node's http req/res and the web Fetch API
 * (Request/Response) used by both Elysia and React Router.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

/** Batas body permintaan (sama dengan `maxRequestBodySize` di `prod.ts`: unggah model 120 MB + overhead). */
export const BATAS_BODY_BYTE = 130 * 1024 * 1024;

/** Body melebihi batas: jawab 413 (jalur dev; prod ditolak oleh Bun.serve). */
export class GalatBodyBesar extends Error {
  constructor() {
    super('body terlalu besar');
    this.name = 'GalatBodyBesar';
  }
}

export async function nodeToWebRequest(
  req: IncomingMessage,
  maksByte: number = BATAS_BODY_BYTE,
): Promise<Request> {
  const host = req.headers.host ?? 'localhost';
  const protocol = (req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http';
  const url = `${protocol}://${host}${req.url ?? '/'}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(key, v);
    else if (value) headers.set(key, value);
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  if (Number(req.headers['content-length'] ?? 0) > maksByte) throw new GalatBodyBesar();
  const body = hasBody ? await readBody(req, maksByte) : undefined;

  return new Request(url, {
    method: req.method,
    headers,
    body: body?.length ? new Uint8Array(body) : undefined,
  });
}

function readBody(req: IncomingMessage, maksByte: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > maksByte) {
        chunks.length = 0;
        req.pause();
        reject(new GalatBodyBesar());
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export async function writeWebResponse(res: ServerResponse, webRes: Response): Promise<void> {
  res.statusCode = webRes.status;

  // Set-Cookie must stay as separate entries — Node's setHeader overwrites on
  // repeated calls, so collect all cookies then set them at once as an array.
  const _getSetCookie = (webRes.headers as { getSetCookie?: () => string[] }).getSetCookie;
  const hasNative = typeof _getSetCookie === 'function';
  const cookies: string[] = hasNative ? _getSetCookie.call(webRes.headers) : [];

  webRes.headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') {
      // Fallback when getSetCookie() is unavailable (non-Bun/undici runtimes).
      if (!hasNative) cookies.push(value);
      return;
    }
    res.setHeader(key, value);
  });

  if (cookies.length > 0) res.setHeader('set-cookie', cookies);

  if (!webRes.body) {
    res.end();
    return;
  }

  const reader = webRes.body.getReader();
  // Client gone (e.g. closed SSE tab): cancel the body so the stream's cancel() cleans up.
  res.on('close', () => {
    if (!res.writableFinished) void reader.cancel();
  });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(Buffer.from(value));
    }
  } finally {
    res.end();
  }
}
