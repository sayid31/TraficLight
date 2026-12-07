// Pembuat HLS uji dari berkas video lokal + server statis kecil (hanya localhost, port bebas).
//   bun tools/hls-uji.ts <video> [--live] [--port 0]
// Tanpa --live: VOD berhingga (cepat, untuk tes). Dengan --live: -re + loop tak hingga + jendela 6 segmen (mirip kamera).
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface OpsiHlsUji {
  ffmpeg: string;
  masukan: string;
  keluarDir: string;
  live?: boolean;
  detikSegmen?: number;
}

export function argsHlsUji(o: OpsiHlsUji): string[] {
  const seg = o.detikSegmen ?? 2;
  const a = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  if (o.live) a.push('-re', '-stream_loop', '-1');
  a.push(
    '-i',
    o.masukan,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-g',
    '60',
    '-an',
    '-f',
    'hls',
    '-hls_time',
    String(seg),
  );
  if (o.live) a.push('-hls_list_size', '6', '-hls_flags', 'delete_segments+program_date_time');
  else a.push('-hls_list_size', '0', '-hls_playlist_type', 'vod');
  a.push(join(o.keluarDir, 'index.m3u8'));
  return a;
}

/** Jalankan ffmpeg; untuk VOD menunggu selesai. Mengembalikan proses (live: panggil kill()). */
export async function buatHlsUji(o: OpsiHlsUji) {
  mkdirSync(o.keluarDir, { recursive: true });
  const p = Bun.spawn([o.ffmpeg, ...argsHlsUji(o)], {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });
  if (!o.live) {
    const kode = await p.exited;
    if (kode !== 0)
      throw new Error(
        `ffmpeg gagal (${kode}): ${(await new Response(p.stderr).text()).slice(-300)}`,
      );
  }
  return p;
}

export function sajikanStatis(dir: string, port = 0) {
  const akar = resolve(dir);
  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    async fetch(req) {
      const nama = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '');
      const jalur = resolve(akar, nama);
      if (!jalur.startsWith(akar)) return new Response('dilarang', { status: 403 });
      const f = Bun.file(jalur);
      if (!(await f.exists())) return new Response('tidak ada', { status: 404 });
      const tipe = jalur.endsWith('.m3u8')
        ? 'application/vnd.apple.mpegurl'
        : jalur.endsWith('.ts')
          ? 'video/mp2t'
          : 'application/octet-stream';
      return new Response(f, { headers: { 'content-type': tipe, 'cache-control': 'no-store' } });
    },
  });
}

if (import.meta.main) {
  const [video, ...sisa] = process.argv.slice(2);
  if (!video) {
    console.error('pakai: bun tools/hls-uji.ts <video> [--live] [--port N]');
    process.exit(2);
  }
  const dir = resolve(import.meta.dir, '../storage/hls-uji');
  const live = sisa.includes('--live');
  const idx = sisa.indexOf('--port');
  const port = idx >= 0 ? Number(sisa[idx + 1]) : 0;
  const ffmpeg = process.env.FFMPEG_PATH?.trim() || 'ffmpeg';
  const proses = await buatHlsUji({ ffmpeg, masukan: resolve(video), keluarDir: dir, live });
  const srv = sajikanStatis(dir, port);
  console.log(
    `HLS uji siap: http://127.0.0.1:${srv.port}/index.m3u8 (${live ? 'live' : 'vod'}). Ctrl+C untuk berhenti.`,
  );
  process.on('SIGINT', () => {
    proses.kill();
    srv.stop();
    process.exit(0);
  });
}
