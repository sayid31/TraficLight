/**
 * Relay HLS lokal untuk perekam. Sebagian server CCTV mengirim rantai sertifikat TLS tidak lengkap (hanya sertifikat
 * daun, tanpa perantara). Peramban dan Bun menutup celah itu lewat AIA, tetapi ffmpeg (GnuTLS) tidak, dan opsi
 * `-tls_verify`/`-ca_file` tidak diteruskan demuxer HLS ke segmen. Relay ini mengambil daftar putar + segmen
 * lewat `fetch` dengan sertifikat perantara dari AIA (verifikasi TETAP berjalan, tidak dimatikan), lalu
 * menyajikannya ke ffmpeg lewat HTTP polos di 127.0.0.1 (port acak, hanya selama satu rekaman).
 *
 * Alamat sumber hanya di memori. Segmen hanya diteruskan bila satu asal (skema+host+port) dengan daftar putar.
 */
import tls from 'node:tls';

export interface RelayHls {
  /** Alamat lokal untuk ffmpeg (`http://127.0.0.1:<port>/m.m3u8`). */
  url: string;
  tutup(): void;
}

const BATAS_AIA_BYTE = 20_000;
const WAKTU_AIA_MS = 8000;
const WAKTU_HULU_MS = 20_000;

function dariDer(der: Uint8Array): string {
  const b64 = Buffer.from(der)
    .toString('base64')
    .replace(/(.{64})/g, '$1\n');
  return `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`;
}

/** Sertifikat perantara (PEM) dari AIA "CA Issuers" milik sertifikat server; [] bila tidak ada/gagal. */
export async function ambilPerantara(url: URL): Promise<string[]> {
  if (url.protocol !== 'https:') return [];
  const info = await new Promise<Record<string, string[]> | null>((selesai) => {
    const t = setTimeout(() => {
      s.destroy();
      selesai(null);
    }, WAKTU_AIA_MS);
    const s = tls.connect(
      {
        host: url.hostname,
        port: Number(url.port || 443),
        servername: url.hostname,
        rejectUnauthorized: false, // hanya membaca AIA; isi sertifikat diverifikasi lagi lewat `fetch`
      },
      () => {
        const c = s.getPeerCertificate() as unknown as { infoAccess?: Record<string, string[]> };
        clearTimeout(t);
        s.end();
        selesai(c.infoAccess ?? null);
      },
    );
    s.on('error', () => {
      clearTimeout(t);
      selesai(null);
    });
  });
  const hasil: string[] = [];
  for (const u of info?.['CA Issuers - URI'] ?? []) {
    if (!/^https?:\/\//i.test(u)) continue;
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(WAKTU_AIA_MS) });
      if (!r.ok) continue;
      const b = new Uint8Array(await r.arrayBuffer());
      if (b.length > 0 && b.length <= BATAS_AIA_BYTE)
        hasil.push(b[0] === 0x30 ? dariDer(b) : Buffer.from(b).toString('utf8'));
    } catch {
      // coba URI berikutnya
    }
  }
  return hasil;
}

/** Tulis ulang baris daftar putar: URL absolut satu asal -> jalur relatif relay. */
export function tulisUlangDaftarPutar(teks: string, dasar: URL): string {
  const ubah = (ref: string): string => {
    try {
      const u = new URL(ref, dasar);
      return u.origin === dasar.origin ? `/r${u.pathname}${u.search}` : ref;
    } catch {
      return ref;
    }
  };
  return teks
    .split('\n')
    .map((l) => {
      const t = l.trim();
      if (!t) return l;
      if (t.startsWith('#'))
        return l.replace(/URI="([^"]*)"/g, (_m, r: string) => `URI="${ubah(r)}"`);
      return ubah(t);
    })
    .join('\n');
}

export async function mulaiRelayHls(sumber: string): Promise<RelayHls> {
  const dasar = new URL(sumber);
  const perantara = await ambilPerantara(dasar);
  const ca = perantara.length ? [...tls.rootCertificates, ...perantara] : undefined;
  const hulu = (u: URL) =>
    fetch(u, {
      signal: AbortSignal.timeout(WAKTU_HULU_MS),
      ...(ca ? { tls: { ca } } : {}),
    } as RequestInit);
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const p = new URL(req.url);
      let tujuan: URL;
      if (p.pathname === '/m.m3u8') tujuan = dasar;
      else if (p.pathname.startsWith('/r/') && !p.pathname.includes('..'))
        tujuan = new URL(`${dasar.origin}${p.pathname.slice(2)}${p.search}`);
      else return new Response('tidak ada', { status: 404 });
      try {
        const r = await hulu(tujuan);
        if (!r.ok) return new Response('hulu menolak', { status: 502 });
        if (p.pathname === '/m.m3u8') {
          const teks = tulisUlangDaftarPutar(await r.text(), dasar);
          return new Response(teks, {
            headers: { 'content-type': 'application/vnd.apple.mpegurl' },
          });
        }
        return new Response(r.body, {
          headers: { 'content-type': r.headers.get('content-type') ?? 'video/mp2t' },
        });
      } catch {
        return new Response('hulu gagal', { status: 502 });
      }
    },
  });
  return { url: `http://127.0.0.1:${server.port}/m.m3u8`, tutup: () => void server.stop(true) };
}
