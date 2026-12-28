/**
 * Validasi SSRF alamat CCTV tambahan (server/cctv/validasi-url.ts): sintaks, IP (v4/v6/desimal/oktal/heksa/mapped),
 * resolusi DNS palsu, redirect manual, isi daftar putar. Murni sintetis: tidak ada jaringan nyata.
 */
import { describe, expect, test } from 'bun:test';
import {
  GalatUrl,
  ipDilarang,
  ipv6KeBytes,
  type Penyelesai,
  periksaDaftarPutarAman,
  periksaHost,
  periksaSintaks,
  probeDaftarPutar,
  urlAbsolutDalam,
} from '../server/cctv/validasi-url';

const PUBLIK = ['93.184.216.34'];
const dnsPalsu =
  (peta: Record<string, string[]>): Penyelesai =>
  async (h) => {
    const v = peta[h];
    if (!v) throw new Error('NXDOMAIN');
    return v;
  };
const resolverPublik: Penyelesai = async () => PUBLIK;

function kodeSintaks(url: unknown): string | null {
  try {
    periksaSintaks(url);
    return null;
  } catch (e) {
    return e instanceof GalatUrl ? e.kode : 'LAIN';
  }
}

describe('periksaSintaks', () => {
  const dilarang: Array<[string, string]> = [
    ['http://127.0.0.1/x.m3u8', 'HOST_DILARANG'],
    ['http://127.1/', 'HOST_DILARANG'],
    ['http://2130706433/', 'HOST_DILARANG'], // desimal
    ['http://017700000001/', 'HOST_DILARANG'], // oktal
    ['http://0177.0.0.1/', 'HOST_DILARANG'], // oktal bertitik
    ['http://0x7f000001/', 'HOST_DILARANG'], // heksa
    ['http://0x7f.0.0.1/', 'HOST_DILARANG'],
    ['http://0/', 'HOST_DILARANG'],
    ['http://0.0.0.0/', 'HOST_DILARANG'],
    ['http://10.0.0.1/', 'HOST_DILARANG'],
    ['http://172.16.0.1/', 'HOST_DILARANG'],
    ['http://172.31.255.255/', 'HOST_DILARANG'],
    ['http://192.168.1.1/', 'HOST_DILARANG'],
    ['http://169.254.169.254/latest/meta-data', 'HOST_DILARANG'], // metadata cloud
    ['http://100.64.0.1/', 'HOST_DILARANG'], // CGNAT
    ['http://224.0.0.1/', 'HOST_DILARANG'], // multicast
    ['http://255.255.255.255/', 'HOST_DILARANG'],
    ['http://[::1]/', 'HOST_DILARANG'],
    ['http://[::]/', 'HOST_DILARANG'],
    ['http://[::ffff:127.0.0.1]/', 'HOST_DILARANG'], // IPv4-mapped
    ['http://[::ffff:7f00:1]/', 'HOST_DILARANG'],
    ['http://[::ffff:8.8.8.8]/', 'HOST_DILARANG'], // mapped ditolak seluruhnya
    ['http://[fe80::1]/', 'HOST_DILARANG'],
    ['http://[fc00::1]/', 'HOST_DILARANG'], // ULA
    ['http://[fd12:3456:789a::1]/', 'HOST_DILARANG'],
    ['http://[ff02::1]/', 'HOST_DILARANG'],
    ['http://[64:ff9b::7f00:1]/', 'HOST_DILARANG'], // NAT64 ke loopback
    ['http://[2002:7f00:1::1]/', 'HOST_DILARANG'], // 6to4
    ['http://localhost/', 'HOST_DILARANG'],
    ['http://LOCALHOST./', 'HOST_DILARANG'],
    ['http://app.localhost/', 'HOST_DILARANG'],
    ['http://intranet/', 'HOST_DILARANG'], // tanpa titik
    ['http://kamera.local/', 'HOST_DILARANG'],
    ['http://db.internal/', 'HOST_DILARANG'],
    ['http://example.org:22/', 'HOST_DILARANG'], // port di luar daftar putih
    ['http://example.org:6379/', 'HOST_DILARANG'],
  ];
  for (const [u, kode] of dilarang)
    test(`tolak ${u}`, () => {
      expect(kodeSintaks(u)).toBe(kode);
    });

  const tidakValid: unknown[] = [
    '',
    '   ',
    'bukan url',
    'ftp://example.org/x',
    'rtsp://example.org/stream',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/plain,hai',
    'http://user:pw@example.org/x.m3u8',
    'http://user@example.org/x.m3u8',
    'http://',
    'http://example.org/a b',
    'http://exam\nple.org/x',
    `http://example.org/${'a'.repeat(3000)}`,
    null,
    undefined,
    42,
    { href: 'http://example.org/' },
  ];
  for (const u of tidakValid)
    test(`tidak valid ${typeof u === 'string' ? u.slice(0, 40) : String(u)}`, () => {
      expect(kodeSintaks(u)).toBe('URL_TIDAK_VALID');
    });

  test('terima http/https publik, port daftar putih, titik di ujung host, IP publik literal', () => {
    for (const u of [
      'https://cctv.example.org/live/index.m3u8?token=abc',
      'http://cctv.example.org:8080/a.m3u8',
      'https://cctv.example.org:8443/a.m3u8',
      'http://cctv.example.org./a.m3u8',
      'http://8.8.8.8/a.m3u8',
      'http://[2606:4700::1111]/a.m3u8',
    ])
      expect(kodeSintaks(u)).toBeNull();
  });

  test('galat memuat kode saja, bukan URL atau host', () => {
    try {
      periksaSintaks('http://rahasia-host-91ab.local/jalur-rahasia?kunci=XYZ');
      throw new Error('harus melempar');
    } catch (e) {
      const teks = `${(e as Error).message}${JSON.stringify(e)}`;
      expect(teks).toContain('HOST_DILARANG');
      expect(teks).not.toContain('rahasia');
      expect(teks).not.toContain('XYZ');
    }
  });
});

describe('ipDilarang dan ipv6KeBytes', () => {
  test('IPv4 batas rentang', () => {
    expect(ipDilarang('172.15.255.255')).toBe(false);
    expect(ipDilarang('172.16.0.0')).toBe(true);
    expect(ipDilarang('172.32.0.0')).toBe(false);
    expect(ipDilarang('100.63.255.255')).toBe(false);
    expect(ipDilarang('100.128.0.0')).toBe(false);
    expect(ipDilarang('169.253.0.1')).toBe(false);
    expect(ipDilarang('8.8.8.8')).toBe(false);
    expect(ipDilarang('93.184.216.34')).toBe(false);
    expect(ipDilarang('223.255.255.255')).toBe(false);
    expect(ipDilarang('240.0.0.1')).toBe(true);
  });
  test('IPv6', () => {
    expect(ipDilarang('::1')).toBe(true);
    expect(ipDilarang('::')).toBe(true);
    expect(ipDilarang('::7f00:1')).toBe(true); // IPv4-compatible
    expect(ipDilarang('::ffff:10.0.0.1')).toBe(true);
    expect(ipDilarang('0:0:0:0:0:ffff:a00:1')).toBe(true);
    expect(ipDilarang('fe80::1%eth0')).toBe(true);
    expect(ipDilarang('feb0::1')).toBe(true);
    expect(ipDilarang('fec0::1')).toBe(true);
    expect(ipDilarang('2001:db8::1')).toBe(true);
    expect(ipDilarang('2001:0:4136:e378:8000:63bf:3fff:fdd2')).toBe(true); // Teredo
    expect(ipDilarang('2606:4700:4700::1111')).toBe(false);
    expect(ipDilarang('2a00:1450:4001:81b::200e')).toBe(false);
  });
  test('bukan IP dianggap dilarang; parser menolak bentuk rusak', () => {
    expect(ipDilarang('contoh.org')).toBe(true);
    expect(ipv6KeBytes('1:2:3')).toBeNull();
    expect(ipv6KeBytes('1::2::3')).toBeNull();
    expect(ipv6KeBytes('12345::1')).toBeNull();
    expect(ipv6KeBytes('::1')?.at(15)).toBe(1);
    expect(ipv6KeBytes('::ffff:1.2.3.4')?.slice(10)).toEqual([255, 255, 1, 2, 3, 4]);
  });
});

describe('periksaHost (DNS palsu)', () => {
  const kode = async (u: unknown, r: Penyelesai) => {
    try {
      await periksaHost(u, r);
      return null;
    } catch (e) {
      return e instanceof GalatUrl ? e.kode : 'LAIN';
    }
  };
  test('host publik lolos; semua alamat hasil dicek', async () => {
    expect(await kode('https://cctv.example.org/a.m3u8', resolverPublik)).toBeNull();
    expect(await kode('https://a.example.org/', dnsPalsu({ 'a.example.org': ['10.1.2.3'] }))).toBe(
      'HOST_DILARANG',
    );
    expect(
      await kode(
        'https://a.example.org/',
        dnsPalsu({ 'a.example.org': ['93.184.216.34', '127.0.0.1'] }),
      ),
    ).toBe('HOST_DILARANG');
    expect(
      await kode('https://a.example.org/', dnsPalsu({ 'a.example.org': ['::ffff:192.168.0.1'] })),
    ).toBe('HOST_DILARANG');
    expect(await kode('https://a.example.org/', dnsPalsu({ 'a.example.org': ['fd00::5'] }))).toBe(
      'HOST_DILARANG',
    );
  });
  test('DNS gagal atau kosong = TIDAK_HIDUP', async () => {
    expect(await kode('https://tak-ada.example.org/', dnsPalsu({}))).toBe('TIDAK_HIDUP');
    expect(await kode('https://kosong.example.org/', dnsPalsu({ 'kosong.example.org': [] }))).toBe(
      'TIDAK_HIDUP',
    );
  });
  test('IP literal tidak memanggil resolver', async () => {
    let n = 0;
    const r: Penyelesai = async () => {
      n++;
      return PUBLIK;
    };
    expect(await kode('http://8.8.8.8/a.m3u8', r)).toBeNull();
    expect(await kode('http://127.0.0.1/a.m3u8', r)).toBe('HOST_DILARANG');
    expect(n).toBe(0);
  });
});

const PLAYLIST_OK =
  '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4.0,\nseg1.ts\n#EXTINF:4.0,\nseg2.ts\n';

const teksRes = (teks: string, status = 200) => new Response(teks, { status });
const alihan = (lokasi: string, status = 302) =>
  new Response(null, { status, headers: { location: lokasi } });

describe('probeDaftarPutar', () => {
  test('hidup: hanya angka/status, redirect manual dipakai', async () => {
    const panggilan: Array<{ url: string; redirect: unknown }> = [];
    const f = (async (url: string, init?: RequestInit) => {
      panggilan.push({ url: String(url), redirect: init?.redirect });
      return teksRes(PLAYLIST_OK);
    }) as unknown as typeof fetch;
    const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      resolver: resolverPublik,
    });
    expect(h).toEqual({
      hidup: true,
      kode: null,
      kodeHttp: 200,
      jenis: 'media',
      jumlahSegmen: 2,
      targetDurasiDetik: 4,
      resolusi: null,
    });
    expect(panggilan).toHaveLength(1);
    expect(panggilan[0]?.redirect).toBe('manual');
  });

  test('URL terlarang tidak pernah di-fetch', async () => {
    let n = 0;
    const f = (async () => {
      n++;
      return teksRes(PLAYLIST_OK);
    }) as unknown as typeof fetch;
    for (const u of [
      'http://127.0.0.1/a.m3u8',
      'http://[::1]/a',
      'ftp://x.org/a',
      'http://2130706433/',
    ])
      expect((await probeDaftarPutar(u, { fetchFn: f, resolver: resolverPublik })).hidup).toBe(
        false,
      );
    expect(
      (
        await probeDaftarPutar('https://dalam.example.org/a', {
          fetchFn: f,
          resolver: dnsPalsu({ 'dalam.example.org': ['10.0.0.9'] }),
        })
      ).kode,
    ).toBe('HOST_DILARANG');
    expect(n).toBe(0);
  });

  test('redirect ke host privat (literal, via DNS, metadata) ditolak sebelum di-fetch', async () => {
    for (const tujuan of [
      'http://169.254.169.254/latest/meta-data',
      'http://10.0.0.1/a.m3u8',
      'http://[::ffff:127.0.0.1]/a',
      'http://dalam.example.org/a.m3u8',
      '//127.0.0.1/a.m3u8',
    ]) {
      const dilihat: string[] = [];
      const f = (async (url: string) => {
        dilihat.push(String(url));
        return dilihat.length === 1 ? alihan(tujuan) : teksRes(PLAYLIST_OK);
      }) as unknown as typeof fetch;
      const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
        fetchFn: f,
        resolver: dnsPalsu({
          'cctv.example.org': PUBLIK,
          'dalam.example.org': ['192.168.5.5'],
        }),
      });
      expect(h.hidup).toBe(false);
      expect(h.kode).toBe('HOST_DILARANG');
      expect(dilihat).toHaveLength(1);
    }
  });

  test('redirect relatif sah diikuti; lebih dari 3 hop = TIDAK_HIDUP', async () => {
    let i = 0;
    const f = (async () => {
      i++;
      return i <= 2 ? alihan('/baru/a.m3u8') : teksRes(PLAYLIST_OK);
    }) as unknown as typeof fetch;
    const ok = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      resolver: resolverPublik,
    });
    expect(ok.hidup).toBe(true);
    expect(i).toBe(3);

    let j = 0;
    const loop = (async () => {
      j++;
      return alihan('/lagi');
    }) as unknown as typeof fetch;
    const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: loop,
      resolver: resolverPublik,
    });
    expect(h.hidup).toBe(false);
    expect(h.kode).toBe('TIDAK_HIDUP');
    expect(j).toBe(4); // permintaan awal + 3 redirect
  });

  test('DNS rebinding antar-hop: host yang sama kini menunjuk alamat privat', async () => {
    let dns = 0;
    const r: Penyelesai = async () => (++dns === 1 ? PUBLIK : ['127.0.0.1']);
    const f = (async () => alihan('https://cctv.example.org/b.m3u8')) as unknown as typeof fetch;
    const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      resolver: r,
    });
    expect(h.kode).toBe('HOST_DILARANG');
  });

  test('alamat absolut di dalam daftar putar ikut diperiksa (segmen dan URI=)', async () => {
    const dalamSegmen = `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nhttp://10.0.0.1/seg.ts\n`;
    const dalamKunci = `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-KEY:METHOD=AES-128,URI="http://169.254.169.254/k"\n#EXTINF:4,\nseg.ts\n`;
    const publikAbs = `#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nhttps://cdn.example.org/seg.ts\n`;
    for (const isi of [dalamSegmen, dalamKunci]) {
      const f = (async () => teksRes(isi)) as unknown as typeof fetch;
      const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
        fetchFn: f,
        resolver: resolverPublik,
      });
      expect(h.kode).toBe('HOST_DILARANG');
    }
    const f = (async () => teksRes(publikAbs)) as unknown as typeof fetch;
    expect(
      (
        await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
          fetchFn: f,
          resolver: resolverPublik,
        })
      ).hidup,
    ).toBe(true);
    expect(urlAbsolutDalam(dalamKunci)).toEqual(['http://169.254.169.254/k']);
  });

  test('HTTP 4xx/5xx, isi bukan daftar putar, jaringan gagal, dan timeout = TIDAK_HIDUP', async () => {
    const coba = async (f: typeof fetch, opsi: { timeoutMs?: number } = {}) =>
      probeDaftarPutar('https://cctv.example.org/a.m3u8', {
        fetchFn: f,
        resolver: resolverPublik,
        ...opsi,
      });
    const h404 = await coba((async () => teksRes('x', 404)) as unknown as typeof fetch);
    expect(h404).toMatchObject({ hidup: false, kode: 'TIDAK_HIDUP', kodeHttp: 404 });
    expect(
      (await coba((async () => teksRes('<html>hai</html>')) as unknown as typeof fetch)).kode,
    ).toBe('TIDAK_HIDUP');
    expect(
      (
        await coba((async () => {
          throw new Error('ECONNREFUSED rahasia-host-91ab');
        }) as unknown as typeof fetch)
      ).kode,
    ).toBe('TIDAK_HIDUP');
    const gantung = ((_u: string, init?: RequestInit) =>
      new Promise((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new Error('abort')));
      })) as unknown as typeof fetch;
    expect((await coba(gantung, { timeoutMs: 30 })).kode).toBe('TIDAK_HIDUP');
  });

  test('isi sangat besar dibaca terbatas dan tidak menggantung', async () => {
    const besar = `#EXTM3U\n#EXT-X-TARGETDURATION:4\n${'#EXTINF:4,\nseg.ts\n'.repeat(100_000)}`;
    const f = (async () => teksRes(besar)) as unknown as typeof fetch;
    const h = await probeDaftarPutar('https://cctv.example.org/a.m3u8', {
      fetchFn: f,
      resolver: resolverPublik,
      maksByte: 1024,
    });
    expect(h.hidup).toBe(true);
    expect(h.jumlahSegmen ?? 0).toBeLessThan(200);
  });

  test('hasil probe tidak memuat URL atau host uji', async () => {
    const f = (async () => {
      throw new Error('gagal ke http://rahasia-host-91ab.example.org/kunci');
    }) as unknown as typeof fetch;
    const h = await probeDaftarPutar('https://rahasia-host-91ab.example.org/kunci/a.m3u8?k=XYZ', {
      fetchFn: f,
      resolver: resolverPublik,
    });
    expect(JSON.stringify(h)).not.toContain('rahasia');
    expect(JSON.stringify(h)).not.toContain('XYZ');
  });
});

describe('perbaikan review', () => {
  test('resolver DNS yang menggantung dibatasi waktu (TIDAK_HIDUP)', async () => {
    const gantung: Penyelesai = () => new Promise(() => {});
    const t0 = Date.now();
    await expect(periksaHost('https://cctv.example.org/a', gantung, 30)).rejects.toMatchObject({
      kode: 'TIDAK_HIDUP',
    });
    expect(Date.now() - t0).toBeLessThan(1000);
    const h = await probeDaftarPutar('https://cctv.example.org/a', {
      resolver: gantung,
      timeoutDnsMs: 30,
      fetchFn: (async () => teksRes(PLAYLIST_OK)) as unknown as typeof fetch,
    });
    expect(h).toMatchObject({ hidup: false, kode: 'TIDAK_HIDUP' });
  });

  test('blok tambahan: 64:ff9b:1::/48, 100::/64, 2001:10::/28', () => {
    expect(ipDilarang('64:ff9b:1::1')).toBe(true);
    expect(ipDilarang('64:ff9b:1:ffff::1')).toBe(true);
    expect(ipDilarang('100::1')).toBe(true);
    expect(ipDilarang('100:0:0:1::1')).toBe(false);
    expect(ipDilarang('2001:10::1')).toBe(true);
    expect(ipDilarang('2001:1f::1')).toBe(true);
    expect(ipDilarang('2001:20::1')).toBe(false);
    expect(kodeSintaks('http://[64:ff9b:1::1]/a')).toBe('HOST_DILARANG');
    expect(kodeSintaks('http://[100::1]/a')).toBe('HOST_DILARANG');
    expect(kodeSintaks('http://[2001:10::1]/a')).toBe('HOST_DILARANG');
  });

  test('periksaDaftarPutarAman: bentuk HasilPeriksa; redirect ke privat = mati tanpa fetch kedua', async () => {
    const hidup = await periksaDaftarPutarAman('https://cctv.example.org/a.m3u8', {
      fetchFn: (async () => teksRes(PLAYLIST_OK)) as unknown as typeof fetch,
      resolver: resolverPublik,
    });
    expect(hidup).toMatchObject({
      hidup: true,
      alasan: null,
      fakta: { jenis: 'media', jumlahSegmen: 2 },
    });
    let n = 0;
    const mati = await periksaDaftarPutarAman('https://cctv.example.org/a.m3u8', {
      fetchFn: (async () => {
        n++;
        return alihan('http://10.0.0.1/x');
      }) as unknown as typeof fetch,
      resolver: resolverPublik,
    });
    expect(mati).toMatchObject({ hidup: false, alasan: 'jaringan', fakta: null });
    expect(n).toBe(1);
    const h404 = await periksaDaftarPutarAman('https://cctv.example.org/a.m3u8', {
      fetchFn: (async () => teksRes('x', 404)) as unknown as typeof fetch,
      resolver: resolverPublik,
    });
    expect(h404).toMatchObject({ hidup: false, alasan: 'http-4xx', kodeHttp: 404 });
  });

  test('alasan rinci: 403, 429, DNS gagal, batas waktu, galat fetch ENOTFOUND (objek galat sintetis)', async () => {
    const dengan = (o: Parameters<typeof periksaDaftarPutarAman>[1]) =>
      periksaDaftarPutarAman('https://cctv.example.org/a.m3u8', { resolver: resolverPublik, ...o });
    expect(
      await dengan({ fetchFn: (async () => teksRes('x', 403)) as unknown as typeof fetch }),
    ).toMatchObject({ alasan: 'http-403', kodeHttp: 403 });
    expect(
      await dengan({ fetchFn: (async () => teksRes('x', 429)) as unknown as typeof fetch }),
    ).toMatchObject({ alasan: 'http-429', kodeHttp: 429 });
    expect(
      await dengan({
        resolver: async () => {
          throw new Error('NXDOMAIN');
        },
      }),
    ).toMatchObject({ hidup: false, alasan: 'dns', kodeHttp: null });
    expect(
      await dengan({
        resolver: () => new Promise(() => {}),
        timeoutDnsMs: 10,
      }),
    ).toMatchObject({ alasan: 'batas-waktu' });
    const galatDns = Object.assign(new Error('getaddrinfo ENOTFOUND host'), { code: 'ENOTFOUND' });
    expect(
      await dengan({
        fetchFn: (async () => {
          throw galatDns;
        }) as unknown as typeof fetch,
      }),
    ).toMatchObject({ alasan: 'dns' });
    expect(
      await dengan({
        fetchFn: (async () => {
          throw new Error('connection refused');
        }) as unknown as typeof fetch,
      }),
    ).toMatchObject({ alasan: 'jaringan' });
  });
});
