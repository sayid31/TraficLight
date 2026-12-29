/**
 * Development server: a single port serving BOTH the Elysia API and the
 * React Router SSR app with Vite HMR.
 *
 * We use a real Node http server (Bun implements node:http) so Vite's
 * connect-style middleware gets genuine req/res objects:
 *  - `/api/*`  -> Elysia (via web Request/Response bridge)
 *  - assets/HMR -> Vite middleware
 *  - everything else -> React Router SSR handler (loaded via Vite, HMR-aware)
 */
import { createServer } from 'node:http';
import { createRequestHandler } from 'react-router';
import { createServer as createViteServer } from 'vite';
import { api } from './api';
import { newRequestId } from './api-error';
import { pasangUpgradeNode } from './deteksi/gerbang-live-node';
import { koleksiLive, mulaiPantauOtomatis } from './deteksi/koleksi-bawaan';
import { pengelolaLive } from './deteksi/pengelola-bawaan';
import { env, listenUrl } from './env';
import { errorResponse } from './error-page';
import { sapuSisaGt } from './hitung/log';
import { GalatBodyBesar, nodeToWebRequest, writeWebResponse } from './http-bridge';
import { isHttpProbe, probeResponse } from './http-probes';
import { dirLatih } from './latih/jalur';
import { mulaiPembersihLatih } from './latih/layanan';
import { logger } from './logger';
import { stampClientIp } from './middleware/client-ip';
import { recordVisit } from './middleware/visitor';
import { sapuSisaModel } from './model/simpan';
import { agentDocResponse, isAgentDoc } from './readme';
import { isSeoFile, seoResponse } from './seo';
import { getBranding } from './settings-branding';
import { maintenanceGate } from './settings-maintenance';
import { dirSimulasi } from './simulasi/jalur';
import { sapuSisaSimulasi } from './simulasi/simpan';

const server = createServer((req, res) => {
  const pathname = (req.url ?? '/').split('?')[0];

  // API + auth -> Elysia.
  if (pathname.startsWith('/api')) {
    (async () => {
      try {
        const request = await nodeToWebRequest(req);
        stampClientIp(request, req.socket.remoteAddress);
        const response = await api.handle(request);
        await writeWebResponse(res, response);
      } catch (err) {
        if (err instanceof GalatBodyBesar) {
          res.statusCode = 413;
          res.setHeader('content-type', 'application/json');
          res.setHeader('connection', 'close');
          res.end(
            JSON.stringify({
              error: 'Permintaan terlalu besar (maksimal 130 MB).',
              code: 'BERKAS_TERLALU_BESAR',
              status: 413,
            }),
          );
          return;
        }
        // Bridge-level failure (before Elysia's own error handler could run).
        const requestId = newRequestId();
        logger.error({ err, requestId, path: pathname }, 'API bridge error');
        res.statusCode = 500;
        res.setHeader('content-type', 'application/json');
        res.setHeader('x-request-id', requestId);
        res.end(
          JSON.stringify({
            error: 'Terjadi kesalahan di server',
            code: 'INTERNAL',
            status: 500,
            requestId,
          }),
        );
      }
    })();
    return;
  }

  // Browser/devtools probes (e.g. Chrome's com.chrome.devtools.json): plain 404,
  // never SSR, never counted as a visit.
  if (isHttpProbe(pathname)) {
    void writeWebResponse(res, probeResponse(pathname));
    return;
  }

  // Plain-text docs for agents (/README.md, /llms.txt): no SSR, no visit log.
  if (isAgentDoc(pathname)) {
    void nodeToWebRequest(req)
      .then((request) => agentDocResponse(request, pathname))
      .then((response) => writeWebResponse(res, response));
    return;
  }

  // Crawler files (/robots.txt, /sitemap.xml): no SSR, no visit log.
  if (isSeoFile(pathname)) {
    void nodeToWebRequest(req).then((request) =>
      writeWebResponse(res, seoResponse(request, pathname)),
    );
    return;
  }

  // Assets + HMR via Vite, then fall through to React Router SSR.
  vite.middlewares(req, res, async () => {
    try {
      const build = await vite.ssrLoadModule('virtual:react-router/server-build');
      const handler = createRequestHandler(build as never, 'development');
      const request = await nodeToWebRequest(req);
      stampClientIp(request, req.socket.remoteAddress);
      // Maintenance mode answers before SSR (and is not counted as a visit).
      const blocked = await maintenanceGate(request, (await getBranding()).appName);
      if (blocked) {
        await writeWebResponse(res, blocked);
        return;
      }
      void recordVisit(request);
      const response = await handler(request);
      await writeWebResponse(res, response);
    } catch (err) {
      vite.ssrFixStacktrace(err as Error);
      const requestId = newRequestId();
      logger.error({ err, requestId, path: pathname }, 'SSR error');
      await writeWebResponse(res, errorResponse({ status: 500, requestId }));
    }
  });
});

// HMR rides the app's own port. Without `ws.server`, middleware mode opens a
// second WebSocket port (24678) that collides when two projects run at once.
// `port` keeps the client's direct-connect fallback off Vite's default 5173.
const vite = await createViteServer({
  server: { middlewareMode: true, port: env.PORT, ws: { server } },
  appType: 'custom',
});

// Tampilan live (WebSocket): dicegat di sini karena api.handle tidak bisa meng-upgrade. Hanya super-admin.
pasangUpgradeNode(server, pengelolaLive, koleksiLive);
mulaiPembersihLatih();
// Pemantauan otomatis adaptif (DETEKSI_PANTAU_OTOMATIS=0 mematikan).
mulaiPantauOtomatis();
// Sisa tulis atomik log hitung manual (`latih/gt/**/*.tmp`) dari proses sebelumnya.
try {
  const n = sapuSisaGt(dirLatih());
  if (n) logger.info({ jumlah: n }, 'hitung: sisa tulis log disapu');
} catch {
  /* abaikan */
}
// Sisa unggahan model (.sementara/) dan versi tanpa meta dari proses sebelumnya.
try {
  const n = sapuSisaModel();
  if (n) logger.info({ jumlah: n }, 'model: sisa unggahan disapu');
} catch {
  /* folder model tidak terbaca: abaikan */
}
// Sisa kerja simulasi lampu (kerja/) dan hasil "berjalan" yatim dari proses sebelumnya.
try {
  const n = sapuSisaSimulasi(dirSimulasi());
  if (n) logger.info({ jumlah: n }, 'simulasi: sisa kerja disapu');
} catch {
  /* folder simulasi tidak terbaca: abaikan */
}

server.listen(env.PORT, env.HOST, () => {
  logger.info(`\u{1F680} Makuro dev server on ${listenUrl} (bind ${env.HOST}:${env.PORT})`);
});
