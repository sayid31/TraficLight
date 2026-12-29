/**
 * SSR Layar pantau (S6): `/app/pantau` (daftar simpang saja) dan `/app/pantau/:simpangId` bisa dirender di
 * server untuk peran `user` (semua peran login boleh melihat). Data diambil di klien, jadi SSR = keadaan memuat.
 * Tanpa CCTV dan tanpa WebSocket.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement, type FunctionComponent } from 'react';
import { renderToString } from 'react-dom/server';
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
  useLoaderData,
} from 'react-router';
import HalamanPantau, { loader as loaderPantau } from '../app/routes/app/pantau';
import HalamanSimpang, { loader as loaderSimpang } from '../app/routes/app/pantau-simpang';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

let pengguna: PenggunaUji | null = null;
afterAll(async () => {
  if (pengguna) await hapusPengguna(pengguna);
});

async function render(
  path: string,
  url: string,
  loader: (a: never) => unknown,
  Halaman: FunctionComponent<never>,
  cookie: boolean,
) {
  pengguna ??= await buatPengguna({});
  const rute = [
    {
      id: 'r',
      path,
      loader: ({ request, params }: { request: Request; params: Record<string, string> }) =>
        loader({ request, params } as never),
      Component: () =>
        createElement(Halaman, {
          loaderData: useLoaderData(),
          params: {},
          matches: [],
        } as never),
    },
  ];
  const handler = createStaticHandler(rute as never);
  const ctx = await handler.query(
    new Request(`http://localhost${url}`, {
      headers: cookie ? { cookie: pengguna.cookie } : {},
    }),
  );
  if (ctx instanceof Response) return { status: ctx.status, html: '' };
  const router = createStaticRouter(handler.dataRoutes, ctx);
  const html = renderToString(
    createElement(
      MantineProvider,
      null,
      createElement(StaticRouterProvider, { router, context: ctx }),
    ),
  );
  return { status: ctx.statusCode, html };
}

describe('SSR Layar pantau', () => {
  test('/app/pantau: hanya daftar simpang (tanpa tab Per kamera), peran user', async () => {
    const r = await render(
      '/app/pantau',
      '/app/pantau',
      loaderPantau as never,
      HalamanPantau as never,
      true,
    );
    expect(r.status).toBe(200);
    expect(r.html).toContain('Layar pantau');
    expect(r.html).not.toContain('Per kamera');
    expect(r.html).not.toContain('role="tablist"');
  });

  test('/app/pantau/:simpangId: keadaan memuat, peran user; tanpa sesi dialihkan', async () => {
    const r = await render(
      '/app/pantau/:simpangId',
      '/app/pantau/cacaban',
      loaderSimpang as never,
      HalamanSimpang as never,
      true,
    );
    expect(r.status).toBe(200);
    expect(r.html).toContain('Semua simpang');
    expect(r.html).toContain('Memuat simpang');
    expect(r.html.replaceAll('http://www.w3.org/2000/svg', '')).not.toMatch(
      /https?:\/\/(?!localhost)/,
    );
    const tanpa = await render(
      '/app/pantau/:simpangId',
      '/app/pantau/cacaban',
      loaderSimpang as never,
      HalamanSimpang as never,
      false,
    );
    expect([301, 302, 303, 307]).toContain(tanpa.status);
  });
});
