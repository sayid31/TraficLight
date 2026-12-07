/**
 * Regresi: halaman /app/penanda/:id harus bisa dirender di server (SSR) untuk kedua tab (Penanda dan Label),
 * dengan sesi super-admin palsu. Tes loader saja tidak menangkap galat saat render (hook, window, lazy, dll.).
 */
import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import { MantineProvider } from '@mantine/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
  useLoaderData,
} from 'react-router';
import HalamanEditorPenanda, { loader, shouldRevalidate } from '../app/routes/app/penanda';
import * as rolesMod from '../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './helpers/sesi';

let superAdmin: PenggunaUji | null = null;
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (u.id === superAdmin?.id ? 'super-admin' : (u.role ?? 'user'))) as never);

afterAll(async () => {
  roleSpy.mockRestore();
  if (superAdmin) await hapusPengguna(superAdmin);
});

async function renderRute(query: string) {
  superAdmin ??= await buatPengguna({});
  const rute = [
    {
      id: 'penanda',
      path: '/app/penanda/:id?',
      loader: ({ request, params }: { request: Request; params: Record<string, string> }) =>
        loader({ request, params } as never),
      Component: () =>
        createElement(HalamanEditorPenanda, {
          loaderData: useLoaderData() as never,
          params: {} as never,
          matches: [] as never,
        }),
      shouldRevalidate,
    },
  ];
  const handler = createStaticHandler(rute as never);
  const request = new Request(`http://localhost/app/penanda/kamera-ssr${query}`, {
    headers: { cookie: superAdmin.cookie },
  });
  const ctx = await handler.query(request);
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

describe('SSR /app/penanda/:id', () => {
  test.each([
    ['tab penanda (tanpa query)', ''],
    ['tab label tanpa klip (pemilih klip)', '?tab=label'],
    ['tab label klip tidak sah', '?tab=label&klip=../x'],
    ['tab label dengan klip', '?tab=label&klip=klip_20260101-0000&frame=f.jpg'],
  ])('%s -> 200 dan tidak ada halaman galat', async (_nama, query) => {
    const { status, html } = await renderRute(query);
    expect(status).toBe(200);
    expect(html).toContain('Label');
    expect(html).not.toContain('Terjadi kesalahan');
  });
});
