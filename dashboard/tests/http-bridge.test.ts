import { describe, expect, test } from 'bun:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { GalatBodyBesar, nodeToWebRequest, writeWebResponse } from '../server/http-bridge';

function mockServerResponse() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  const chunks: Buffer[] = [];
  const listeners: Record<string, () => void> = {};

  const res = {
    writableFinished: false,
    on(event: string, fn: () => void) {
      listeners[event] = fn;
    },
    emit(event: string) {
      listeners[event]?.();
    },
    get statusCode() {
      return statusCode;
    },
    set statusCode(v: number) {
      statusCode = v;
    },
    setHeader(key: string, value: string | string[]) {
      headers[key.toLowerCase()] = value;
    },
    write(chunk: Buffer) {
      chunks.push(chunk);
    },
    end() {},
    get headers() {
      return headers;
    },
    get body() {
      return Buffer.concat(chunks).toString();
    },
  };
  return res as unknown as ServerResponse & {
    headers: typeof headers;
    body: string;
    emit: (event: string) => void;
  };
}

// ─── writeWebResponse ─────────────────────────────────────────────────────────

describe('writeWebResponse — Set-Cookie handling', () => {
  test('single Set-Cookie header is forwarded', async () => {
    const webRes = new Response('ok', {
      status: 200,
      headers: [['set-cookie', 'token=abc; Path=/; HttpOnly']],
    });
    const res = mockServerResponse();
    await writeWebResponse(res, webRes);

    const cookies = res.headers['set-cookie'];
    expect(cookies).toBeDefined();
    const arr = Array.isArray(cookies) ? cookies : [cookies];
    expect(arr.some((c) => c.includes('token=abc'))).toBe(true);
  });

  test('multiple Set-Cookie headers are all preserved (not overwritten)', async () => {
    // This is the critical bug test: Node's setHeader overwrites on repeated calls,
    // so without special handling only the last cookie survives.
    const webRes = new Response('ok', {
      status: 200,
      headers: [
        ['set-cookie', 'session=sess123; Path=/; HttpOnly; SameSite=Lax'],
        ['set-cookie', 'csrf=csrf456; Path=/; SameSite=Strict'],
      ],
    });
    const res = mockServerResponse();
    await writeWebResponse(res, webRes);

    const cookies = res.headers['set-cookie'];
    expect(Array.isArray(cookies)).toBe(true);
    expect((cookies as string[]).length).toBe(2);
    expect((cookies as string[]).some((c) => c.includes('session=sess123'))).toBe(true);
    expect((cookies as string[]).some((c) => c.includes('csrf=csrf456'))).toBe(true);
  });

  test('status code is forwarded correctly', async () => {
    const webRes = new Response(null, { status: 302, headers: { Location: '/dev' } });
    const res = mockServerResponse();
    await writeWebResponse(res, webRes);
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('/dev');
  });

  test('response body is streamed', async () => {
    const webRes = new Response('hello world');
    const res = mockServerResponse();
    await writeWebResponse(res, webRes);
    expect(res.body).toBe('hello world');
  });
});

// ─── nodeToWebRequest ─────────────────────────────────────────────────────────

describe('nodeToWebRequest', () => {
  function makeIncomingMessage(opts: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    body?: string;
  }) {
    const { EventEmitter } = require('node:events') as typeof import('node:events');
    const em = new EventEmitter() as NodeJS.EventEmitter & {
      method: string;
      url: string;
      headers: Record<string, string>;
      socket: { encrypted?: boolean };
    };
    em.method = opts.method ?? 'GET';
    em.url = opts.url ?? '/';
    em.headers = opts.headers ?? {};
    em.socket = {};
    // Emit body asynchronously so callers can await
    const body = opts.body;
    if (body) {
      setTimeout(() => {
        em.emit('data', Buffer.from(body));
        em.emit('end');
      }, 0);
    } else {
      setTimeout(() => em.emit('end'), 0);
    }
    // Duck-typed: only the fields nodeToWebRequest reads are provided.
    return em as unknown as IncomingMessage;
  }

  test('copies URL and method', async () => {
    const msg = makeIncomingMessage({ method: 'POST', url: '/api/test?foo=bar' });
    const req = await nodeToWebRequest(msg);
    expect(req.method).toBe('POST');
    expect(new URL(req.url).pathname).toBe('/api/test');
    expect(new URL(req.url).searchParams.get('foo')).toBe('bar');
  });

  test('copies headers including Cookie', async () => {
    const msg = makeIncomingMessage({
      headers: {
        cookie: 'session=abc; csrf=def',
        'content-type': 'application/json',
      },
    });
    const req = await nodeToWebRequest(msg);
    expect(req.headers.get('cookie')).toBe('session=abc; csrf=def');
    expect(req.headers.get('content-type')).toBe('application/json');
  });

  test('GET request has no body', async () => {
    const msg = makeIncomingMessage({ method: 'GET' });
    const req = await nodeToWebRequest(msg);
    expect(req.body).toBeNull();
  });

  test('POST request body is readable', async () => {
    const msg = makeIncomingMessage({ method: 'POST', body: '{"x":1}' });
    const req = await nodeToWebRequest(msg);
    const text = await req.text();
    expect(text).toBe('{"x":1}');
  });
});

describe('writeWebResponse — client disconnect', () => {
  test('cancels the body stream when the client closes early', async () => {
    let cancelled = false;
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: 1\n\n'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const res = mockServerResponse();
    const done = writeWebResponse(res, new Response(body));
    await Bun.sleep(5);
    res.emit('close');
    await done;
    expect(cancelled).toBe(true);
    expect(res.body).toContain('data: 1');
  });
});

describe('nodeToWebRequest — batas body (unggah model, jalur dev)', () => {
  const pesan = (headers: Record<string, string>, potong: Buffer[]) => {
    const { EventEmitter } = require('node:events') as typeof import('node:events');
    const req = Object.assign(new EventEmitter(), {
      headers,
      method: 'POST',
      url: '/api/x',
      socket: {},
      pause() {},
    });
    queueMicrotask(() => {
      for (const p of potong) req.emit('data', p);
      req.emit('end');
    });
    return req as unknown as IncomingMessage;
  };

  test('content-length di atas batas ditolak sebelum dibaca', async () => {
    await expect(
      nodeToWebRequest(pesan({ host: 'x', 'content-length': '200' }, []), 100),
    ).rejects.toBeInstanceOf(GalatBodyBesar);
  });

  test('body mengalir melebihi batas tanpa content-length ditolak; di bawah batas lolos', async () => {
    await expect(
      nodeToWebRequest(pesan({ host: 'x' }, [Buffer.alloc(60), Buffer.alloc(60)]), 100),
    ).rejects.toBeInstanceOf(GalatBodyBesar);
    const r = await nodeToWebRequest(pesan({ host: 'x' }, [Buffer.alloc(60)]), 100);
    expect((await r.arrayBuffer()).byteLength).toBe(60);
  });
});
