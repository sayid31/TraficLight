/**
 * ffprobe satu klip: codec video, ukuran, fps, durasi. Bila ffprobe tidak ada, jatuh ke `ffmpeg -i` (tanpa codec
 * yang pasti kecuali terbaca dari stderr). Mengembalikan null bila video tak terbaca. Jalur berkas tidak pernah
 * masuk pesan galat.
 */
import { probeStderr } from '../deteksi/ffmpeg';
import { parseUkuranStderr } from '../deteksi/sumber';
import { jalurFfprobe } from '../latih/layanan';

export interface HasilProbe {
  codec: string | null;
  fps: number;
  lebar: number;
  tinggi: number;
  durasi: number;
}

function fpsDariPecahan(p: unknown): number | null {
  if (typeof p !== 'string') return null;
  const [a, b] = p.split('/').map(Number);
  if (!Number.isFinite(a) || !a) return null;
  const v = b ? (a as number) / b : (a as number);
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function uraiProbeJson(teks: string): HasilProbe | null {
  try {
    const j = JSON.parse(teks) as {
      streams?: Array<{
        codec_name?: string;
        width?: number;
        height?: number;
        avg_frame_rate?: string;
        r_frame_rate?: string;
        duration?: string;
      }>;
      format?: { duration?: string };
    };
    const s = j.streams?.[0];
    if (!s?.width || !s.height) return null;
    const durasi = Number(s.duration ?? j.format?.duration);
    const fps = fpsDariPecahan(s.avg_frame_rate) ?? fpsDariPecahan(s.r_frame_rate) ?? 30;
    if (!Number.isFinite(durasi) || durasi <= 0) return null;
    return { codec: s.codec_name ?? null, fps, lebar: s.width, tinggi: s.height, durasi };
  } catch {
    return null;
  }
}

export async function probeKlip(jalur: string): Promise<HasilProbe | null> {
  try {
    const p = Bun.spawn(
      [
        jalurFfprobe(),
        '-v',
        'error',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=codec_name,width,height,avg_frame_rate,r_frame_rate,duration:format=duration',
        '-of',
        'json',
        jalur,
      ],
      { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' },
    );
    const [kode, keluar] = await Promise.all([
      p.exited,
      new Response(p.stdout as ReadableStream).text(),
    ]);
    if (kode === 0) {
      const h = uraiProbeJson(keluar);
      if (h) return h;
    }
  } catch {
    /* ffprobe tidak ada: coba ffmpeg */
  }
  try {
    const err = await probeStderr(jalur, {});
    const u = parseUkuranStderr(err);
    const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(err);
    if (!u || !m) return null;
    const c = /Video:\s*([a-z0-9_]+)/i.exec(err);
    return {
      codec: c?.[1]?.toLowerCase() ?? null,
      fps: u.fps ?? 30,
      lebar: u.lebar,
      tinggi: u.tinggi,
      durasi: Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]),
    };
  } catch {
    return null;
  }
}
