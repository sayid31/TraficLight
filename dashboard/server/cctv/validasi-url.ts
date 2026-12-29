/**
 * Validasi alamat CCTV tambahan (pencegahan SSRF) dan probe daftar putar HLS.
 * - Hanya http/https, tanpa userinfo, port dari daftar putih, panjang terbatas.
 * - Tolak `localhost`, nama tanpa titik, `.local`, `.internal`, dan IP privat/loopback/link-local/CGNAT/multicast/
 *   metadata/ULA/IPv4-mapped (literal MAUPUN hasil resolusi DNS). `new URL` menormalkan IPv4 desimal/oktal/heksa
 *   ke bentuk titik, jadi pemeriksaan memakai bentuk kanonik itu.
 * - Probe: redirect manual maks 3 hop (tiap hop divalidasi ulang, termasuk DNS), timeout 8 detik, batas 256 KB,
 *   alamat absolut di dalam daftar putar juga diperiksa.
 * Galat HANYA berupa kode kategori (`URL_TIDAK_VALID`, `HOST_DILARANG`, `TIDAK_HIDUP`); URL/host tidak pernah ikut.
 * Sisa risiko yang diakui: DNS rebinding antara pemeriksaan dan koneksi, dan daftar putar yang berubah belakangan.
 */
import { lookup } from 'node:dns/promises';
import {
  alasanDariKodeHttp,
  type HasilPeriksa,
  parseDaftarPutar,
  sebabGalatFetch,
} from '../../tools/pilih-cctv';
import { type HeaderSumber, headerFetch, headerKeFetch } from './header-sumber';

export type KodeUrl = 'URL_TIDAK_VALID' | 'HOST_DILARANG' | 'TIDAK_HIDUP';

export const PANJANG_URL_MAKS = 2048;
export const PORT_DIIZINKAN: readonly number[] = [80, 443, 8000, 8080, 8081, 8443, 8888];
export const REDIRECT_MAKS = 3;
export const TIMEOUT_PROBE_MS = 8000;
export const BYTE_PROBE_MAKS = 256 * 1024;
const URL_ABSOLUT_MAKS = 20;
export const TIMEOUT_DNS_MS = 3000;

export type Penyelesai = (host: string) => Promise<string[]>;

/** Resolver bawaan: semua alamat A/AAAA host (bisa melempar). */
export const penyelesaiDns: Penyelesai = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

export class GalatUrl extends Error {
  readonly kode: KodeUrl;
  /** Sebab teknis yang boleh dilaporkan (tanpa host): DNS gagal atau batas waktu DNS. */
  readonly sebab: 'dns' | 'batas-waktu' | null;
  constructor(kode: KodeUrl, sebab: 'dns' | 'batas-waktu' | null = null) {
    super(kode); // pesan = kode saja, tanpa URL/host
    this.name = 'GalatUrl';
    this.kode = kode;
    this.sebab = sebab;
  }
}

// ---------- IP ----------

function ipv4KeBytes(s: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return null;
  const b = [m[1], m[2], m[3], m[4]].map(Number);
  return b.every((x) => x >= 0 && x <= 255) ? b : null;
}

/** Urai IPv6 (termasuk `::` dan ekor titik-desimal) ke 16 byte; null bila bukan IPv6 sah. */
export function ipv6KeBytes(mentah: string): number[] | null {
  let s = mentah.trim().toLowerCase();
  const zona = s.indexOf('%');
  if (zona >= 0) s = s.slice(0, zona);
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  if (!s.includes(':') || !/^[0-9a-f:.]+$/.test(s)) return null;
  let ekor: number[] = [];
  const titik = s.lastIndexOf('.');
  if (titik >= 0) {
    const kolon = s.lastIndexOf(':');
    const v4 = ipv4KeBytes(s.slice(kolon + 1));
    if (!v4) return null;
    ekor = v4;
    s = `${s.slice(0, kolon + 1)}0:0`;
  }
  const dua = s.split('::');
  if (dua.length > 2) return null;
  const urai = (p: string): number[] | null => {
    if (p === '') return [];
    const hasil: number[] = [];
    for (const g of p.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      const n = Number.parseInt(g, 16);
      hasil.push(n >> 8, n & 255);
    }
    return hasil;
  };
  const kiri = urai(dua[0] ?? '');
  if (!kiri) return null;
  let bytes: number[];
  if (dua.length === 2) {
    const kanan = urai(dua[1] ?? '');
    if (!kanan) return null;
    const sisa = 16 - kiri.length - kanan.length;
    if (sisa < 2) return null;
    bytes = [...kiri, ...new Array<number>(sisa).fill(0), ...kanan];
  } else {
    bytes = kiri;
  }
  if (bytes.length !== 16) return null;
  if (ekor.length === 4) bytes.splice(12, 4, ...ekor);
  return bytes;
}

function ipv4Dilarang(b: number[]): boolean {
  const [a = 0, c = 0, d = 0] = b;
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 ||
    (a === 100 && c >= 64 && c <= 127) || // CGNAT
    a === 127 ||
    (a === 169 && c === 254) || // link-local + metadata 169.254.169.254
    (a === 172 && c >= 16 && c <= 31) ||
    (a === 192 && c === 0 && (d === 0 || d === 2)) || // 192.0.0/24, 192.0.2/24
    (a === 192 && c === 88 && d === 99) ||
    (a === 192 && c === 168) ||
    (a === 198 && (c === 18 || c === 19)) ||
    (a === 198 && c === 51 && d === 100) ||
    (a === 203 && c === 0 && d === 113) ||
    a >= 224 // multicast, dicadangkan, broadcast
  );
}

function ipv6Dilarang(b: number[]): boolean {
  const g = (i: number) => (b[i] ?? 0) * 256 + (b[i + 1] ?? 0);
  const nolAwal = (n: number) => b.slice(0, n).every((x) => x === 0);
  const v4 = (i: number) => b.slice(i, i + 4);
  if (nolAwal(10) && g(10) === 0xffff) return true; // IPv4-mapped ::ffff:a.b.c.d (semua ditolak)
  if (nolAwal(12)) return true; // ::, ::1, IPv4-compatible ::a.b.c.d
  if (nolAwal(8) && g(8) === 0xffff && g(10) === 0) return true; // ::ffff:0:a.b.c.d (SIIT)
  if (g(0) === 0x64 && g(2) === 0xff9b && g(4) === 1) return true; // 64:ff9b:1::/48 (NAT64 lokal)
  if (g(0) === 0x100 && g(2) === 0 && g(4) === 0 && g(6) === 0) return true; // 100::/64 discard
  if (g(0) === 0x2001 && (g(2) & 0xfff0) === 0x10) return true; // 2001:10::/28 ORCHID
  if (g(0) === 0x64 && g(2) === 0xff9b && g(4) === 0 && g(6) === 0 && g(8) === 0 && g(10) === 0)
    return ipv4Dilarang(v4(12)); // NAT64 64:ff9b::/96
  if (g(0) === 0x2002) return true; // 6to4: ditolak seluruhnya
  if (g(0) === 0x2001 && g(2) === 0) return true; // Teredo 2001::/32
  if (g(0) === 0x2001 && g(2) === 0xdb8) return true; // dokumentasi
  if ((b[0] ?? 0) >= 0xfc && (b[0] ?? 0) <= 0xfd) return true; // ULA fc00::/7
  if ((b[0] ?? 0) === 0xfe && ((b[1] ?? 0) & 0xc0) >= 0x80) return true; // fe80::/10 dan fec0::/10
  if ((b[0] ?? 0) === 0xff) return true; // multicast
  return false;
}

/** true bila alamat IP (v4 atau v6, string apa pun) tidak boleh dihubungi. String bukan-IP dianggap dilarang. */
export function ipDilarang(ip: string): boolean {
  const v4 = ipv4KeBytes(ip);
  if (v4) return ipv4Dilarang(v4);
  const v6 = ipv6KeBytes(ip);
  if (v6) return ipv6Dilarang(v6);
  return true;
}

// ---------- sintaks ----------

const AKHIRAN_DILARANG = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.intranet',
  '.corp',
  '.home',
  '.private',
  '.home.arpa',
];

/** Bentuk host kanonik (WHATWG) yang sudah lolos sintaks. */
export interface UrlSah {
  url: URL;
  host: string;
  /** host adalah IP literal (v4 atau v6)? */
  literalIp: boolean;
}

/**
 * Pemeriksaan sintaks saja (tanpa DNS). Melempar `GalatUrl`. `new URL` menormalkan bentuk desimal/oktal/heksa
 * (`http://2130706433/`, `http://0177.1/`, `http://0x7f.1/`) menjadi IPv4 titik sehingga ikut tertangkap.
 */
export function periksaSintaks(mentah: unknown): UrlSah {
  if (typeof mentah !== 'string') throw new GalatUrl('URL_TIDAK_VALID');
  const teks = mentah.trim();
  if (teks.length === 0 || teks.length > PANJANG_URL_MAKS) throw new GalatUrl('URL_TIDAK_VALID');
  // Karakter kontrol/spasi di tengah: ditolak (bukan dibersihkan diam-diam oleh parser URL).
  // biome-ignore lint/suspicious/noControlCharactersInRegex: sengaja menolak karakter kontrol
  if (/[\u0000- \u007f\\]/.test(teks)) throw new GalatUrl('URL_TIDAK_VALID');
  let u: URL;
  try {
    u = new URL(teks);
  } catch {
    throw new GalatUrl('URL_TIDAK_VALID');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new GalatUrl('URL_TIDAK_VALID');
  if (u.username !== '' || u.password !== '') throw new GalatUrl('URL_TIDAK_VALID');
  if (u.hostname === '') throw new GalatUrl('URL_TIDAK_VALID');
  const port = u.port === '' ? (u.protocol === 'https:' ? 443 : 80) : Number(u.port);
  if (!PORT_DIIZINKAN.includes(port)) throw new GalatUrl('HOST_DILARANG');
  let host = u.hostname.toLowerCase();
  const literalIp = host.startsWith('[') || ipv4KeBytes(host) !== null;
  if (literalIp) {
    if (ipDilarang(host.startsWith('[') ? host.slice(1, -1) : host))
      throw new GalatUrl('HOST_DILARANG');
    return { url: u, host, literalIp: true };
  }
  // Angka murni / heksa yang lolos normalisasi (tidak mungkin, tapi pertahanan berlapis).
  if (/^[0-9.x]+$/i.test(host)) throw new GalatUrl('HOST_DILARANG');
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host === 'localhost' || !host.includes('.')) throw new GalatUrl('HOST_DILARANG');
  if (AKHIRAN_DILARANG.some((a) => host.endsWith(a))) throw new GalatUrl('HOST_DILARANG');
  return { url: u, host, literalIp: false };
}

/** Sintaks + resolusi DNS lalu cek ulang setiap alamat hasil. Melempar `GalatUrl`. Dipakai tiap hop. */
export async function periksaHost(
  mentah: unknown,
  resolver: Penyelesai = penyelesaiDns,
  timeoutDnsMs: number = TIMEOUT_DNS_MS,
): Promise<UrlSah> {
  const sah = periksaSintaks(mentah);
  if (sah.literalIp) return sah;
  let alamat: string[];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Resolver yang menggantung tidak boleh menahan permintaan: batas waktu lewat Promise.race.
    alamat = await Promise.race([
      resolver(sah.host),
      new Promise<never>((_, tolak) => {
        timer = setTimeout(() => tolak(new Error('dns-timeout')), timeoutDnsMs);
      }),
    ]);
  } catch (e) {
    throw new GalatUrl(
      'TIDAK_HIDUP',
      e instanceof Error && e.message === 'dns-timeout' ? 'batas-waktu' : 'dns',
    );
  } finally {
    clearTimeout(timer);
  }
  if (alamat.length === 0) throw new GalatUrl('TIDAK_HIDUP', 'dns');
  if (alamat.some((a) => ipDilarang(a))) throw new GalatUrl('HOST_DILARANG');
  return sah;
}

// ---------- probe ----------

export interface HasilProbe {
  hidup: boolean;
  /** Kode kategori bila gagal; null bila hidup. */
  kode: KodeUrl | null;
  kodeHttp: number | null;
  /** Sebab teknis bila gagal sebelum/tanpa jawaban HTTP: DNS gagal atau batas waktu. */
  sebab?: 'dns' | 'batas-waktu' | null;
  jenis: 'master' | 'media' | null;
  jumlahSegmen: number | null;
  targetDurasiDetik: number | null;
  resolusi: string | null;
  /** 403 tanpa Referer lalu diulang sekali dengan Referer/Origin = origin alamat itu. */
  cobaReferer?: boolean;
  /** Origin yang membuat percobaan ulang berhasil (RAHASIA: jangan dicatat atau dikirim ke klien). */
  refererOtomatis?: string;
}

export interface OpsiProbe {
  /** Id kamera: header Referer/Origin per sumber. */
  kameraId?: string;
  /** Header eksplisit (mis. dari form yang belum tersimpan); menggantikan header menurut `kameraId`. */
  header?: HeaderSumber;
  /** Bawaan true: 403 tanpa Referer diulang sekali (hop pertama saja) dengan Referer/Origin = origin alamat itu. */
  cobaReferer?: boolean;
  fetchFn?: typeof fetch;
  resolver?: Penyelesai;
  timeoutMs?: number;
  timeoutDnsMs?: number;
  maksByte?: number;
}

const gagal = (
  kode: KodeUrl,
  kodeHttp: number | null = null,
  sebab: 'dns' | 'batas-waktu' | null = null,
): HasilProbe => ({
  hidup: false,
  kode,
  kodeHttp,
  sebab,
  jenis: null,
  jumlahSegmen: null,
  targetDurasiDetik: null,
  resolusi: null,
});

async function bacaTerbatas(res: Response, maks: number): Promise<string> {
  if (!res.body) return '';
  const dec = new TextDecoder();
  let teks = '';
  let total = 0;
  const reader = res.body.getReader();
  try {
    while (total < maks) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      teks += dec.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return teks.slice(0, maks);
}

/** Alamat absolut (skema://) di dalam daftar putar: baris URI dan atribut URI="...". */
export function urlAbsolutDalam(teks: string): string[] {
  const hasil = new Set<string>();
  for (const baris of teks.split(/\r?\n/)) {
    const b = baris.trim();
    if (b === '') continue;
    if (b.startsWith('#')) {
      for (const m of b.matchAll(/URI="([^"]*)"/gi)) if (m[1]) hasil.add(m[1]);
    } else hasil.add(b);
  }
  return [...hasil].filter((s) => /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//'));
}

/**
 * Probe: GET daftar putar dengan redirect manual (maks 3), tiap hop lewat `periksaHost`; alamat absolut di dalam
 * daftar juga diperiksa. TIDAK menyimpan atau mengirim isi; hanya angka/status. Tidak pernah melempar.
 */
export async function probeDaftarPutar(mentah: unknown, o: OpsiProbe = {}): Promise<HasilProbe> {
  const info: Pick<HasilProbe, 'cobaReferer' | 'refererOtomatis'> = {};
  const h = await probeInti(mentah, o, info);
  // Percobaan ulang hanya dilaporkan bila terjadi; asal Referer otomatis hanya bila hasilnya hidup.
  if (!info.cobaReferer) return h;
  return h.hidup ? { ...h, ...info } : { ...h, cobaReferer: true };
}

async function probeInti(
  mentah: unknown,
  o: OpsiProbe,
  info: Pick<HasilProbe, 'cobaReferer' | 'refererOtomatis'>,
): Promise<HasilProbe> {
  const f = o.fetchFn ?? fetch;
  const resolver = o.resolver ?? penyelesaiDns;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? TIMEOUT_PROBE_MS);
  try {
    let sah = await periksaHost(mentah, resolver, o.timeoutDnsMs);
    let header = o.header ? headerKeFetch(o.header) : headerFetch(o.kameraId);
    const ambil = () =>
      f(sah.url.href, {
        signal: ctl.signal,
        redirect: 'manual',
        headers: {
          'user-agent': 'pemeriksa-cctv/1.0',
          accept: 'application/vnd.apple.mpegurl,*/*',
          ...header,
        },
      });
    for (let hop = 0; ; hop++) {
      let res = await ambil();
      if (
        hop === 0 &&
        res.status === 403 &&
        o.cobaReferer !== false &&
        !header.referer &&
        !header.origin
      ) {
        await res.body?.cancel().catch(() => {});
        const asal = sah.url.origin;
        header = { ...header, referer: asal, origin: asal };
        info.cobaReferer = true;
        res = await ambil();
        if (res.status < 400) info.refererOtomatis = asal;
      }
      if (res.status >= 300 && res.status < 400) {
        const lokasi = res.headers.get('location');
        await res.body?.cancel().catch(() => {});
        if (!lokasi || hop >= REDIRECT_MAKS) return gagal('TIDAK_HIDUP', res.status);
        let berikut: string;
        try {
          berikut = new URL(lokasi, sah.url).href;
        } catch {
          return gagal('URL_TIDAK_VALID', res.status);
        }
        sah = await periksaHost(berikut, resolver, o.timeoutDnsMs);
        continue;
      }
      if (res.status >= 400) {
        await res.body?.cancel().catch(() => {});
        return gagal('TIDAK_HIDUP', res.status);
      }
      const teks = await bacaTerbatas(res, o.maksByte ?? BYTE_PROBE_MAKS);
      const fakta = parseDaftarPutar(teks);
      if (fakta.jenis === 'rusak') return gagal('TIDAK_HIDUP', res.status);
      for (const abs of urlAbsolutDalam(teks).slice(0, URL_ABSOLUT_MAKS)) {
        const mutlak = abs.startsWith('//') ? `${sah.url.protocol}${abs}` : abs;
        await periksaHost(mutlak, resolver, o.timeoutDnsMs);
      }
      return {
        hidup: true,
        kode: null,
        kodeHttp: res.status,
        jenis: fakta.jenis,
        jumlahSegmen: fakta.jumlahSegmen,
        targetDurasiDetik: fakta.targetDurasiDetik,
        resolusi: fakta.resolusi,
      };
    }
  } catch (e) {
    if (e instanceof GalatUrl) return gagal(e.kode, null, e.sebab);
    const abort = ctl.signal.aborted || (e instanceof Error && e.name === 'AbortError');
    return gagal('TIDAK_HIDUP', null, abort ? 'batas-waktu' : sebabGalatFetch(e));
  } finally {
    clearTimeout(timer);
  }
}

/** Probe berpagar SSRF dalam bentuk `HasilPeriksa` (dipakai pemantau status untuk kamera asal 'ui'). */
export async function periksaDaftarPutarAman(
  url: string,
  o: OpsiProbe = {},
): Promise<HasilPeriksa> {
  const h = await probeDaftarPutar(url, o);
  const coba = {
    ...(h.cobaReferer ? { cobaReferer: true } : {}),
    ...(h.refererOtomatis ? { refererOtomatis: h.refererOtomatis } : {}),
  };
  if (h.hidup && h.jenis)
    return {
      hidup: true,
      alasan: null,
      kodeHttp: h.kodeHttp,
      ...coba,
      fakta: {
        jenis: h.jenis,
        targetDurasiDetik: h.targetDurasiDetik,
        jumlahSegmen: h.jumlahSegmen ?? 0,
        adaProgramDateTime: false,
        resolusi: h.resolusi,
      },
    };
  const k = h.kodeHttp;
  const alasan: HasilPeriksa['alasan'] =
    k !== null && k >= 400
      ? alasanDariKodeHttp(k)
      : k === 200
        ? 'bukan-daftar-putar'
        : (h.sebab ?? 'jaringan');
  return { hidup: false, alasan, kodeHttp: k, fakta: null, ...coba };
}
