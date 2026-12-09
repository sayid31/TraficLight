import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type BarisCctv,
  type EntriPilihan,
  gabungkanPilihan,
  keBaris,
  parseCsv,
  parseDaftarPutar,
  periksaDaftarPutar,
  pilihKamera,
  pilihWajib,
  sampelBedaLokasi,
  saringPersimpangan,
  tulisAtomik,
  uraiId,
  uraiPilihanLama,
} from '../../tools/pilih-cctv';

const URL_RAHASIA = 'https://kamera.contoh.invalid/hidup/index.m3u8?token=rahasia123';

const CSV = [
  '﻿kelompok,lokasi,no,id,nama,format,keterangan,url',
  'kota,Kota A,1,a1,Simpang Lima,HLS,,https://a.invalid/1.m3u8',
  'kota,Kota A,2,a2,"Perempatan, Pasar ""Lama""",HLS,,https://a.invalid/2.m3u8',
  'kota,Kota A,3,a3,Jalan Raya,HLS,,https://a.invalid/3.m3u8',
  'kota,Kota B,1,b1,BUNDARAN HI,HLS,,https://b.invalid/1.m3u8',
  'kota,Kota B,2,b2,Pertigaan Barat,FLV,,https://b.invalid/2.flv',
  'kota,Kota B,3,b3,Lampu Merah Timur,HLS,,https://b.invalid/3.m3u8',
  'tol,Kota C,1,c1,Persimpangan Tol,HLS,,https://c.invalid/1.m3u8',
  'tol,Kota C,2,c2,Jalan Lampung,HLS,,https://c.invalid/2.m3u8',
  'kota,Kota D,1,d1,Simpang Empat,HLS,,ftp://d.invalid/1',
  'kota,Kota D,2,d2,Simpang Tiga,HLS,,https://d.invalid/2.m3u8',
  '',
].join('\r\n');

const semua = (): BarisCctv[] => parseCsv(CSV).map(keBaris);

describe('parseCsv dan penyaringan', () => {
  test('kutip, koma dalam kutip, "" , CRLF, BOM', () => {
    const r = parseCsv(CSV);
    expect(r.length).toBe(10);
    expect(r[1].nama).toBe('Perempatan, Pasar "Lama"');
    expect(r[0].kelompok).toBe('kota');
  });

  test('hanya HLS + kata persimpangan + URL http(s); "Lampung" tidak cocok', () => {
    const id = saringPersimpangan(semua()).map((b) => b.id);
    expect(id).toEqual(['a1', 'a2', 'b1', 'b3', 'c1', 'd2']);
  });

  test('sampel: lokasi berbeda dulu, deterministik per seed, seed lain boleh beda', () => {
    const k = saringPersimpangan(semua());
    const s1 = sampelBedaLokasi(k, 4, 7);
    expect(new Set(s1.map((b) => b.lokasi)).size).toBe(4);
    expect(sampelBedaLokasi(k, 4, 7).map((b) => b.id)).toEqual(s1.map((b) => b.id));
    const banyak = sampelBedaLokasi(k, 100, 1);
    expect(banyak.length).toBe(k.length);
    const urutan = new Set(
      [1, 2, 3, 4, 5, 6].map((sd) =>
        sampelBedaLokasi(k, 4, sd)
          .map((b) => b.id)
          .join(),
      ),
    );
    expect(urutan.size).toBeGreaterThan(1);
  });
});

describe('parseDaftarPutar', () => {
  test('media dengan PDT', () => {
    const f = parseDaftarPutar(
      '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-PROGRAM-DATE-TIME:2026-11-19T00:00:00Z\n#EXTINF:6.0,\na.ts\n#EXTINF:6.0,\nb.ts\n',
    );
    expect(f).toEqual({
      jenis: 'media',
      targetDurasiDetik: 6,
      jumlahSegmen: 2,
      adaProgramDateTime: true,
      resolusi: null,
    });
  });
  test('master dengan RESOLUTION', () => {
    const f = parseDaftarPutar(
      '#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1280x720\r\nx.m3u8\r\n',
    );
    expect(f.jenis).toBe('master');
    expect(f.resolusi).toBe('1280x720');
  });
  test('rusak: bukan #EXTM3U atau tanpa tag berguna', () => {
    expect(parseDaftarPutar('<html>404</html>').jenis).toBe('rusak');
    expect(parseDaftarPutar('#EXTM3U\n').jenis).toBe('rusak');
    expect(parseDaftarPutar('').jenis).toBe('rusak');
  });
});

describe('periksaDaftarPutar (fetch palsu)', () => {
  const teksOk = '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\ns.ts\n';
  const palsu = (impl: (u: string, i?: RequestInit) => Promise<Response>) =>
    impl as unknown as typeof fetch;

  test('hidup', async () => {
    const r = await periksaDaftarPutar(URL_RAHASIA, {
      fetchFn: palsu(async () => new Response(teksOk, { status: 200 })),
    });
    expect(r.hidup).toBe(true);
    expect(r.fakta?.jenis).toBe('media');
  });
  test('4xx, 5xx, bukan daftar putar, jaringan', async () => {
    const mk = (s: number, b = '') => palsu(async () => new Response(b, { status: s }));
    expect((await periksaDaftarPutar(URL_RAHASIA, { fetchFn: mk(404) })).alasan).toBe('http-4xx');
    expect((await periksaDaftarPutar(URL_RAHASIA, { fetchFn: mk(503) })).alasan).toBe('http-5xx');
    expect((await periksaDaftarPutar(URL_RAHASIA, { fetchFn: mk(200, '<html/>') })).alasan).toBe(
      'bukan-daftar-putar',
    );
    const galat = palsu(async () => {
      throw new Error(`ECONNREFUSED ${URL_RAHASIA}`);
    });
    const r = await periksaDaftarPutar(URL_RAHASIA, { fetchFn: galat });
    expect(r.alasan).toBe('jaringan');
    expect(JSON.stringify(r)).not.toContain('contoh.invalid');
  });
  test('batas waktu', async () => {
    const lambat = palsu(
      (_u, i) =>
        new Promise((_res, rej) =>
          i?.signal?.addEventListener('abort', () => rej(new DOMException('x', 'AbortError'))),
        ),
    );
    const r = await periksaDaftarPutar(URL_RAHASIA, { fetchFn: lambat, timeoutMs: 20 });
    expect(r.alasan).toBe('batas-waktu');
  });
  test('ukuran respons dibatasi', async () => {
    const besar = palsu(
      async () =>
        new Response(`#EXTM3U\n#EXT-X-TARGETDURATION:4\n${'#EXTINF:4,\ns.ts\n'.repeat(100000)}`),
    );
    const r = await periksaDaftarPutar(URL_RAHASIA, { fetchFn: besar, maksByte: 1000 });
    expect(r.hidup).toBe(true);
    expect(r.fakta?.jumlahSegmen).toBeLessThan(200);
  });
});

describe('pilihKamera', () => {
  test('ganti kamera mati dengan kandidat lain, 1 permintaan per kamera, URL tidak bocor', async () => {
    const kandidat = saringPersimpangan(semua());
    const dipanggil: string[] = [];
    const log: string[] = [];
    const mati = new Set(['https://a.invalid/1.m3u8', 'https://b.invalid/1.m3u8']);
    const hasil = await pilihKamera(kandidat, {
      n: 3,
      seed: 3,
      jedaMs: 0,
      tidur: async () => {},
      log: (t) => log.push(t),
      periksa: async (u) => {
        dipanggil.push(u);
        return mati.has(u)
          ? { hidup: false, alasan: 'http-4xx', kodeHttp: 404, fakta: null }
          : {
              hidup: true,
              alasan: null,
              kodeHttp: 200,
              fakta: {
                jenis: 'media',
                targetDurasiDetik: 4,
                jumlahSegmen: 3,
                adaProgramDateTime: false,
                resolusi: null,
              },
            };
      },
    });
    expect(new Set(dipanggil).size).toBe(dipanggil.length);
    expect(hasil.filter((h) => h.status === 'hidup').length).toBe(3);
    const teks = JSON.stringify(hasil) + log.join('\n');
    expect(teks).not.toContain('invalid');
    expect(teks).not.toContain('://');
  });
});

describe('--tambah (pilihWajib, uraiId, wajib di pilihKamera)', () => {
  test('uraiId: koma, berulang, spasi, duplikat', () => {
    expect(uraiId(['a1, a3', 'a1', ''])).toEqual(['a1', 'a3']);
  });

  test('pilihWajib melewati filter nama', () => {
    expect(pilihWajib(semua(), ['a3']).map((b) => b.id)).toEqual(['a3']);
  });

  test('galat jelas: id tak ada, bukan HLS, URL bukan http(s), id tak valid', () => {
    expect(() => pilihWajib(semua(), ['zzz'])).toThrow('tidak ditemukan');
    expect(() => pilihWajib(semua(), ['b2'])).toThrow('bukan HLS');
    expect(() => pilihWajib(semua(), ['d1'])).toThrow('URL http(s)');
    expect(() => pilihWajib(semua(), ['../x'])).toThrow('tidak valid');
  });

  test('wajib diperiksa, tidak dihitung ke n, tidak digandakan, mati tetap dicatat', async () => {
    const wajib = pilihWajib(semua(), ['a3', 'a1']);
    const kand = saringPersimpangan(semua());
    const dipanggil: string[] = [];
    const hasil = await pilihKamera(kand, {
      n: 1,
      seed: 1,
      wajib,
      tidur: async () => {},
      periksa: async (u) => {
        dipanggil.push(u);
        const mati = u.includes('a.invalid/3');
        return {
          hidup: !mati,
          alasan: mati ? 'jaringan' : null,
          kodeHttp: mati ? null : 200,
          fakta: null,
        };
      },
    });
    const ids = hasil.map((h) => h.id);
    expect(ids.slice(0, 2)).toEqual(['a3', 'a1']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(hasil[0].status).toBe('mati');
    expect(hasil.filter((h) => h.status === 'hidup' && h.id !== 'a1').length).toBe(1);
    expect(ids.length).toBe(3);
  });

  test('tanpa wajib perilaku lama', async () => {
    const hasil = await pilihKamera(saringPersimpangan(semua()), {
      n: 2,
      seed: 1,
      tidur: async () => {},
      periksa: async () => ({ hidup: true, alasan: null, kodeHttp: 200, fakta: null }),
    });
    expect(hasil.length).toBe(2);
  });
});

describe('gabung (--gabung)', () => {
  const e = (id: string, status: 'hidup' | 'mati' = 'hidup'): EntriPilihan => ({
    id,
    lokasi: 'L',
    nama: id,
    status,
    alasan: status === 'mati' ? 'jaringan' : null,
    kodeHttp: null,
    fakta: null,
  });
  const lama = () =>
    uraiPilihanLama(
      JSON.stringify({
        dibuat: 'x',
        seed: 7,
        jumlahCsv: 1,
        jumlahKandidat: 1,
        diperiksa: 2,
        hidup: 1,
        kamera: [e('p'), e('q', 'mati')],
      }),
    );
  const meta = { dibuat: 'baru', jumlahCsv: 10, jumlahKandidat: 5 };

  test('pertahankan lama dan tambah baru di akhir', () => {
    const h = gabungkanPilihan(lama(), [e('r'), e('s', 'mati')], meta);
    expect(h.kamera.map((k) => k.id)).toEqual(['p', 'q', 'r', 's']);
    expect(h.diperiksa).toBe(4);
    expect(h.hidup).toBe(2);
    expect(h.seed).toBe(7);
    expect(h.dibuat).toBe('baru');
  });

  test('id sama diganti di tempat, tanpa duplikat', () => {
    const h = gabungkanPilihan(lama(), [e('q', 'hidup'), e('q', 'mati'), e('r')], meta);
    expect(h.kamera.map((k) => k.id)).toEqual(['p', 'q', 'r']);
    expect(h.kamera[1].status).toBe('mati');
  });

  test('tanpa entri baru, isi lama tetap', () => {
    const h = gabungkanPilihan(lama(), [], meta);
    expect(h.kamera.map((k) => k.id)).toEqual(['p', 'q']);
  });

  test('berkas rusak ditolak dengan galat jelas', () => {
    expect(() => uraiPilihanLama('{bukan json')).toThrow('bukan JSON valid');
    expect(() => uraiPilihanLama('{"a":1}')).toThrow('larik "kamera"');
    expect(() => uraiPilihanLama('{"kamera":[{"nama":"x"}]}')).toThrow('tanpa id');
    expect(() => uraiPilihanLama('null')).toThrow('larik "kamera"');
  });

  test('tulisAtomik menulis isi dan tidak meninggalkan berkas sementara', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pilih-'));
    try {
      const f = join(dir, 'a.json');
      writeFileSync(f, 'lama');
      tulisAtomik(f, 'baru');
      expect(readFileSync(f, 'utf8')).toBe('baru');
      expect(readdirSync(dir)).toEqual(['a.json']);
      expect(existsSync(f)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
