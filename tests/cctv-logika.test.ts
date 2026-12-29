/**
 * Logika CCTV tanpa jaringan dan tanpa CCTV nyata: penyamaran, backoff, status (jam dan pemeriksa palsu),
 * snapshot (proses ffmpeg palsu: mutex, jeda 5 detik, batas waktu, ukuran), area privasi, daftar dari CSV sintetis.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DaftarCctv } from '../server/cctv/daftar';
import { GalatCctv } from '../server/cctv/galat';
import { pesanGalatAman, samarkan, turunanRahasia } from '../server/cctv/penyamaran';
import {
  argsSnapshot,
  bacaPrivasi,
  dimensiJpeg,
  filterPrivasi,
  jpegUtuh,
  PengambilSnapshot,
} from '../server/cctv/snapshot';
import {
  JEDA_MAKS_MS,
  JEDA_MIN_MANUAL_MS,
  jedaBackoff,
  MASA_BASI_HIDUP_MS,
  PemantauStatus,
} from '../server/cctv/status';
import type { ProsesAnak } from '../server/deteksi/ffmpeg';
import type { HasilPeriksa } from '../tools/pilih-cctv';

const dirTmp = mkdtempSync(join(tmpdir(), 'cctv-logika-'));
afterAll(() => rmSync(dirTmp, { recursive: true, force: true }));

// Penanda unik: tidak boleh muncul di keluaran/log mana pun.
const HOST = 'kamera-rahasia-77.contoh.test:8443';
const JALUR = 'live-RHS9f3a1c/utama.m3u8';
const KUNCI = 'KUNCI55aa77bb99';
const URL_RAHASIA = `https://admin:SANDI4321x@${HOST}/${JALUR}?token=${KUNCI}`;
const SEMUA_PENANDA = [HOST, 'kamera-rahasia-77', 'RHS9f3a1c', KUNCI, 'SANDI4321x'];
const bocor = (teks: string) =>
  SEMUA_PENANDA.filter((p) => teks.toLowerCase().includes(p.toLowerCase()));

describe('penyamaran', () => {
  test('URL utuh, host tanpa skema, jalur, kueri, dan kata sandi hilang dari teks', () => {
    const rahasia = turunanRahasia(URL_RAHASIA);
    const teks = [
      `Opening '${URL_RAHASIA}' for reading`,
      `Failed to resolve hostname ${HOST.split(':')[0]}`,
      `${JALUR}: Server returned 404`,
      `token=${KUNCI} user admin:SANDI4321x`,
      `huruf besar ${HOST.toUpperCase()}`,
    ].join('\n');
    const hasil = samarkan(teks, rahasia);
    expect(bocor(hasil)).toEqual([]);
    expect(hasil).toContain('[sumber]');
  });

  test('skema lain (rtsp, file) ikut disamarkan walau tidak dikenal sebagai rahasia', () => {
    expect(samarkan('buka rtsp://10.1.2.3/kam1 gagal')).toBe('buka [url] gagal');
    expect(samarkan('buka file:///C:/rahasia/a.m3u8 gagal')).toBe('buka [url] gagal');
  });

  test('pesanGalatAman menyamarkan dan memotong', () => {
    const e = new Error(`gagal membuka ${URL_RAHASIA} ${'x'.repeat(1000)}`);
    const p = pesanGalatAman(e, turunanRahasia(URL_RAHASIA), 100);
    expect(p.length).toBeLessThanOrEqual(100);
    expect(bocor(p)).toEqual([]);
  });

  test('turunanRahasia terurut dari yang terpanjang', () => {
    const r = turunanRahasia(URL_RAHASIA);
    for (let i = 1; i < r.length; i++) expect(r[i - 1].length).toBeGreaterThanOrEqual(r[i].length);
  });
});

describe('status: kodeHttp dan log terstruktur', () => {
  test('kamera mati menyimpan kodeHttp dan log membawa meta { cctvId, alasan, kodeHttp }', async () => {
    const meta: Array<Record<string, unknown> | undefined> = [];
    const s = new PemantauStatus({
      urlUntuk: () => 'http://x/a.m3u8',
      periksa: async () => ({ hidup: false, alasan: 'http-403', kodeHttp: 403, fakta: null }),
      log: (_id, _p, m) => meta.push(m),
    });
    expect(s.keadaan('a').kodeHttp).toBeNull();
    const k = await s.periksaSekarang('a', false);
    expect(k).toMatchObject({ status: 'mati', alasan: 'http-403', kodeHttp: 403 });
    expect(meta.at(-1)).toEqual({ cctvId: 'a', alasan: 'http-403', kodeHttp: 403 });
  });

  test('kamera hidup mengosongkan kodeHttp; tanpa alamat kodeHttp null', async () => {
    let hidup = false;
    const s = new PemantauStatus({
      urlUntuk: (id) => (id === 'a' ? 'http://x/a.m3u8' : null),
      periksa: async () =>
        hidup ? hasilHidup : { hidup: false, alasan: 'http-429', kodeHttp: 429, fakta: null },
      sekarang: () => 1_000_000,
    });
    expect((await s.periksaSekarang('a', false)).kodeHttp).toBe(429);
    hidup = true;
    expect((await s.periksaSekarang('a', false)).kodeHttp).toBeNull();
    expect(await s.periksaSekarang('b', false)).toMatchObject({
      alasan: 'tidak-ada-url',
      kodeHttp: null,
    });
  });
});

describe('backoff status', () => {
  test('30 dtk, 60, 120, 240, 480, lalu mentok 10 menit', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(jedaBackoff)).toEqual([
      30_000, 60_000, 120_000, 240_000, 480_000, 600_000, 600_000, 600_000,
    ]);
    expect(jedaBackoff(0)).toBe(0);
    expect(JEDA_MAKS_MS).toBe(600_000);
  });
});

const hasilMati = (alasan: HasilPeriksa['alasan'] = 'jaringan'): HasilPeriksa => ({
  hidup: false,
  alasan,
  kodeHttp: null,
  fakta: null,
});
const hasilHidup: HasilPeriksa = {
  hidup: true,
  alasan: null,
  kodeHttp: 200,
  fakta: {
    jenis: 'media',
    targetDurasiDetik: 2,
    jumlahSegmen: 5,
    adaProgramDateTime: false,
    resolusi: null,
  },
};
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function buatStatus(
  urls: Record<string, string | null>,
  periksa: (u: string) => Promise<HasilPeriksa>,
) {
  const jam = { t: 1_000_000 };
  const log: string[] = [];
  const s = new PemantauStatus({
    urlUntuk: (id) => urls[id] ?? null,
    periksa,
    sekarang: () => jam.t,
    log: (id, p) => log.push(`${id}: ${p}`),
  });
  return { s, jam, log };
}

describe('PemantauStatus', () => {
  test('belum diperiksa -> diperiksa; mati dijadwalkan ulang mengikuti backoff; hidup mereset', async () => {
    let n = 0;
    let hidup = false;
    const { s, jam } = buatStatus({ a: 'http://x/a.m3u8' }, async () => {
      n++;
      return hidup ? hasilHidup : hasilMati('batas-waktu');
    });
    expect(s.keadaan('a').status).toBe('belum');
    s.jadwalkan(['a']);
    await tick();
    expect(n).toBe(1);
    let k = s.keadaan('a');
    expect(k.status).toBe('mati');
    expect(k.alasan).toBe('batas-waktu');
    expect(k.berikutnyaMs).toBe(jam.t + 30_000);

    // belum waktunya: tidak diperiksa
    jam.t += 29_000;
    s.jadwalkan(['a']);
    await tick();
    expect(n).toBe(1);
    // sudah waktunya -> gagal ke-2 -> jeda 60 dtk
    jam.t += 1_000;
    s.jadwalkan(['a']);
    await tick();
    expect(n).toBe(2);
    k = s.keadaan('a');
    expect(k.berikutnyaMs).toBe(jam.t + 60_000);
    // pulih
    hidup = true;
    jam.t += 60_000;
    s.jadwalkan(['a']);
    await tick();
    k = s.keadaan('a');
    expect(k.status).toBe('hidup');
    expect(k.berikutnyaMs).toBeNull();
    // hidup baru diperiksa ulang setelah masa basi
    jam.t += MASA_BASI_HIDUP_MS - 1;
    s.jadwalkan(['a']);
    await tick();
    expect(n).toBe(3);
    jam.t += 1;
    s.jadwalkan(['a']);
    await tick();
    expect(n).toBe(4);
  });

  test('paling banyak 2 pemeriksaan paralel', async () => {
    let aktif = 0;
    let puncak = 0;
    const urls = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((i) => [i, `http://x/${i}.m3u8`]),
    );
    const { s } = buatStatus(urls, async () => {
      aktif++;
      puncak = Math.max(puncak, aktif);
      await new Promise((r) => setTimeout(r, 15));
      aktif--;
      return hasilHidup;
    });
    s.jadwalkan(Object.keys(urls));
    await new Promise((r) => setTimeout(r, 150));
    expect(puncak).toBe(2);
    expect(Object.keys(urls).every((i) => s.keadaan(i).status === 'hidup')).toBe(true);
  });

  test('periksa ulang manual: ditolak < 5 dtk (hasil lama), diterima setelahnya; permintaan serentak digabung', async () => {
    let n = 0;
    const { s, jam } = buatStatus({ a: 'http://x/a.m3u8' }, async () => {
      n++;
      await tick();
      return hasilHidup;
    });
    const [p1, p2] = [s.periksaSekarang('a'), s.periksaSekarang('a')];
    await Promise.all([p1, p2]);
    expect(n).toBe(1);
    jam.t += JEDA_MIN_MANUAL_MS - 1;
    await s.periksaSekarang('a');
    expect(n).toBe(1);
    jam.t += 1;
    await s.periksaSekarang('a');
    expect(n).toBe(2);
  });

  test('id tanpa alamat -> mati (tidak-ada-url); pemeriksa melempar galat berisi URL -> tidak bocor ke log', async () => {
    const { s, log } = buatStatus({ ada: URL_RAHASIA, kosong: null }, async (u) => {
      throw new Error(`gagal ${u}`);
    });
    await s.periksaSekarang('kosong');
    expect(s.keadaan('kosong')).toMatchObject({ status: 'mati', alasan: 'tidak-ada-url' });
    await s.periksaSekarang('ada');
    expect(s.keadaan('ada')).toMatchObject({ status: 'mati', alasan: 'jaringan' });
    expect(bocor(log.join('\n'))).toEqual([]);
    expect(log.some((l) => l.includes('pemeriksaan gagal'))).toBe(true);
  });
});

// ---------- snapshot ----------

function jpegPalsu(w: number, h: number, panjang = 400): Uint8Array {
  const b = new Uint8Array(panjang);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03]);
  b[panjang - 2] = 0xff;
  b[panjang - 1] = 0xd9;
  return b;
}

interface OpsiProses {
  stdout?: Uint8Array;
  stderr?: string;
  kode?: number;
  tahan?: Promise<void>;
}

function prosesPalsu(o: OpsiProses, dicatat: { kill: number }): ProsesAnak {
  let berhenti!: () => void;
  const stop = new Promise<void>((r) => {
    berhenti = r;
  });
  let dibunuh = false;
  const stdout = new ReadableStream<Uint8Array>({
    async start(c) {
      await Promise.race([o.tahan ?? Promise.resolve(), stop]);
      if (!dibunuh && o.stdout) c.enqueue(o.stdout);
      c.close();
    },
  });
  const stderr = new ReadableStream<Uint8Array>({
    start(c) {
      if (o.stderr) c.enqueue(new TextEncoder().encode(o.stderr));
      c.close();
    },
  });
  const exited = (async () => {
    await Promise.race([o.tahan ?? Promise.resolve(), stop]);
    return dibunuh ? 137 : (o.kode ?? 0);
  })();
  return {
    stdout,
    stderr,
    exited,
    kill() {
      dibunuh = true;
      dicatat.kill++;
      berhenti();
    },
  };
}

function buatSnapshot(
  urls: Record<string, string | null>,
  proses: () => OpsiProses,
  extra: Partial<ConstructorParameters<typeof PengambilSnapshot>[0]> = {},
) {
  const jam = { t: 5_000_000 };
  const cat = { spawn: 0, kill: 0, args: [] as string[][] };
  const log: string[] = [];
  const s = new PengambilSnapshot({
    urlUntuk: (id) => urls[id] ?? null,
    privasi: () => null,
    ffmpeg: () => 'ffmpeg-palsu',
    pemijah: (_b, args) => {
      cat.spawn++;
      cat.args.push(args);
      return prosesPalsu(proses(), cat);
    },
    sekarang: () => jam.t,
    log: (id, p) => log.push(`${id}: ${p}`),
    ...extra,
  });
  return { s, jam, cat, log };
}

const gagal = async (p: Promise<unknown>): Promise<GalatCctv> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(GalatCctv);
    return e as GalatCctv;
  }
  throw new Error('seharusnya gagal');
};

describe('PengambilSnapshot', () => {
  const urls = { a: URL_RAHASIA, b: 'http://127.0.0.1/b.m3u8' };

  test('JPEG valid dikembalikan dengan dimensi; jeda 5 dtk per kamera memakai cache, lewat itu membuka ffmpeg lagi', async () => {
    const { s, jam, cat } = buatSnapshot(urls, () => ({ stdout: jpegPalsu(640, 360) }));
    const h1 = await s.ambil('a');
    expect(h1).toMatchObject({ lebar: 640, tinggi: 360, dariCache: false });
    expect(jpegUtuh(h1.jpeg)).toBe(true);
    jam.t += 4_999;
    const h2 = await s.ambil('a');
    expect(h2.dariCache).toBe(true);
    expect(cat.spawn).toBe(1);
    jam.t += 1;
    const h3 = await s.ambil('a');
    expect(h3.dariCache).toBe(false);
    expect(cat.spawn).toBe(2);
    // kamera lain tidak memakai cache kamera a
    await s.ambil('b');
    expect(cat.spawn).toBe(3);
  });

  test('argumen ffmpeg: satu frame ke pipe, hanya protokol jaringan, batas I/O, filter privasi bila ada', async () => {
    const privasi = { lingkaran: [], kotak: [{ x: 0.1, y: 0.2, lebar: 0.3, tinggi: 0.4 }] };
    const { s, cat } = buatSnapshot(urls, () => ({ stdout: jpegPalsu(10, 10) }), {
      privasi: () => privasi,
    });
    await s.ambil('b');
    const a = cat.args[0];
    expect(a).toContain('pipe:1');
    expect(a.join(' ')).toContain('-frames:v 1');
    expect(a.join(' ')).toContain('-protocol_whitelist http,https,tcp,tls,crypto');
    expect(a.join(' ')).toContain('-rw_timeout 10000000');
    expect(a.join(' ')).toContain('-vf drawbox=');
    expect(argsSnapshot('http://x/y.m3u8', null)).not.toContain('-vf');
  });

  test('satu kamera aktif: yang kedua ditolak 409 KAMERA_SIBUK selagi yang pertama berjalan', async () => {
    let lepas!: () => void;
    const tahan = new Promise<void>((r) => {
      lepas = r;
    });
    const { s } = buatSnapshot(urls, () => ({ stdout: jpegPalsu(320, 240), tahan }));
    const pertama = s.ambil('a');
    await tick();
    expect(s.kameraAktif).toBe('a');
    const e1 = await gagal(s.ambil('b'));
    expect([e1.status, e1.code]).toEqual([409, 'KAMERA_SIBUK']);
    const e2 = await gagal(s.ambil('a'));
    expect(e2.status).toBe(409);
    lepas();
    expect((await pertama).lebar).toBe(320);
    expect(s.kameraAktif).toBeNull();
    // setelah selesai, kamera lain boleh
    expect((await s.ambil('b')).lebar).toBe(320);
  });

  test('batas waktu: proses dibunuh dan galat 504', async () => {
    const { s, cat } = buatSnapshot(urls, () => ({ tahan: new Promise<void>(() => {}) }), {
      batasWaktuMs: 40,
    });
    const e = await gagal(s.ambil('a'));
    expect([e.status, e.code]).toEqual([504, 'SNAPSHOT_BATAS_WAKTU']);
    expect(cat.kill).toBeGreaterThan(0);
    expect(s.kameraAktif).toBeNull();
  });

  test('ffmpeg gagal (kode != 0): 502, stderr berisi URL tidak bocor ke pesan dan log', async () => {
    const { s, log } = buatSnapshot(urls, () => ({
      kode: 1,
      stderr: `[http @ 0x1] ${URL_RAHASIA}: Server returned 404 Not Found\nFailed to resolve hostname ${HOST.split(':')[0]}`,
    }));
    const e = await gagal(s.ambil('a'));
    expect([e.status, e.code]).toEqual([502, 'SNAPSHOT_GAGAL']);
    expect(bocor(e.message)).toEqual([]);
    expect(log.length).toBeGreaterThan(0);
    expect(bocor(log.join('\n'))).toEqual([]);
    expect(s.kameraAktif).toBeNull();
  });

  test('keluaran bukan JPEG, kosong, atau kebesaran ditolak', async () => {
    const bukanJpeg = buatSnapshot(urls, () => ({ stdout: new Uint8Array(500).fill(7) }));
    expect((await gagal(bukanJpeg.s.ambil('a'))).code).toBe('SNAPSHOT_GAGAL');
    const kosong = buatSnapshot(urls, () => ({ stdout: new Uint8Array(0) }));
    expect((await gagal(kosong.s.ambil('a'))).code).toBe('SNAPSHOT_GAGAL');
    const besar = buatSnapshot(urls, () => ({
      stdout: new Uint8Array(4 * 1024 * 1024 + 10).fill(1),
    }));
    expect((await gagal(besar.s.ambil('a'))).code).toBe('SNAPSHOT_GAGAL');
  });

  test('id tanpa alamat: 404 tanpa membuka ffmpeg', async () => {
    const { s, cat } = buatSnapshot(urls, () => ({ stdout: jpegPalsu(1, 1) }));
    const e = await gagal(s.ambil('tidak-ada'));
    expect([e.status, e.code]).toEqual([404, 'KAMERA_TIDAK_ADA']);
    expect(cat.spawn).toBe(0);
  });

  test('konfigurasi privasi rusak menahan snapshot (tidak lolos tanpa penutup)', async () => {
    const { s, cat } = buatSnapshot(urls, () => ({ stdout: jpegPalsu(10, 10) }), {
      privasi: () => {
        throw new GalatCctv(500, 'PRIVASI_TIDAK_VALID', 'rusak');
      },
    });
    const e = await gagal(s.ambil('a'));
    expect(e.code).toBe('PRIVASI_TIDAK_VALID');
    expect(cat.spawn).toBe(0);
  });
});

describe('dimensi JPEG', () => {
  test('SOF terbaca; bukan JPEG atau terpotong = null', () => {
    expect(dimensiJpeg(jpegPalsu(1280, 574))).toEqual({ lebar: 1280, tinggi: 574 });
    expect(dimensiJpeg(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]))).toBeNull();
    expect(dimensiJpeg(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull();
    expect(jpegUtuh(new Uint8Array(500))).toBe(false);
  });
});

describe('area privasi', () => {
  const tulis = (nama: string, isi: unknown) => {
    const j = join(dirTmp, nama);
    writeFileSync(j, typeof isi === 'string' ? isi : JSON.stringify(isi));
    return j;
  };

  test('tanpa berkas atau tanpa entri = tanpa penutup', () => {
    expect(bacaPrivasi(join(dirTmp, 'tidak-ada.json'), 'a')).toBeNull();
    expect(bacaPrivasi(tulis('kosong.json', {}), 'a')).toBeNull();
    expect(filterPrivasi(null)).toBeNull();
    expect(filterPrivasi({ lingkaran: [], kotak: [] })).toBeNull();
  });

  test('entri valid -> filter drawbox hanya berisi angka', () => {
    const j = tulis('ok.json', {
      a: {
        lingkaran: [{ x: 0.5, y: 0.5, r: 0.1 }],
        kotak: [{ x: 0, y: 0, lebar: 0.2, tinggi: 0.3 }],
      },
    });
    const f = filterPrivasi(bacaPrivasi(j, 'a'));
    expect(f).toMatch(/^drawbox=.*,drawbox=/);
    expect(f).toContain('color=black:t=fill');
    expect(bacaPrivasi(j, 'b')).toBeNull();
  });

  test('berkas rusak, bentuk salah, atau angka di luar 0..1 -> galat 500 (fail-closed)', () => {
    const rusak = [
      tulis('r1.json', '{bukan json'),
      tulis('r2.json', []),
      tulis('r3.json', { a: 'x' }),
      tulis('r4.json', { a: { kotak: [{ x: 2, y: 0, lebar: 0.1, tinggi: 0.1 }] } }),
      tulis('r5.json', { a: { lingkaran: [{ x: 0.5, y: 0.5, r: 0 }] } }),
      tulis('r6.json', { a: { lingkaran: 'x' } }),
    ];
    for (const j of rusak) {
      try {
        bacaPrivasi(j, 'a');
        throw new Error(`seharusnya galat: ${j}`);
      } catch (e) {
        expect(e).toBeInstanceOf(GalatCctv);
        expect((e as GalatCctv).code).toBe('PRIVASI_TIDAK_VALID');
      }
    }
  });
});

describe('DaftarCctv (CSV sintetis)', () => {
  const csv = join(dirTmp, 'urlcctv.csv');
  const pilihan = join(dirTmp, 'cctv-pilihan.json');
  writeFileSync(
    csv,
    `\uFEFFkelompok,lokasi,no,id,nama,format,keterangan,url\r\n` +
      `ATCS,Kota A,1,kota-a-1,"Simpang, Satu",HLS,,${URL_RAHASIA}\r\n` +
      `ATCS,Kota B,2,kota-b-2,Simpang Dua,HLS,,http://127.0.0.1:1/dua.m3u8\r\n` +
      `ATCS,Kota C,3,kota-c-3,Tidak Dipilih,HLS,,http://127.0.0.1:1/tiga.m3u8\r\n`,
  );
  writeFileSync(
    pilihan,
    JSON.stringify({
      kamera: [
        {
          id: 'kota-a-1',
          lokasi: 'Kota A',
          nama: 'Simpang, Satu',
          status: 'hidup',
          fakta: { x: 1 },
        },
        { id: 'kota-b-2', lokasi: 'Kota B', nama: 'Simpang Dua' },
        { id: 'kota-b-2', lokasi: 'Duplikat', nama: 'x' },
        { id: '../buruk', lokasi: 'x', nama: 'x' },
        { id: 'tanpa-csv', lokasi: 'Kota Z', nama: 'Tanpa CSV' },
      ],
    }),
  );
  const d = new DaftarCctv({ jalurCsv: () => csv, jalurPilihan: () => pilihan });

  test('daftar publik hanya id, lokasi, nama dan tidak memuat alamat; id ganda/buruk dibuang', () => {
    const isi = d.muat();
    expect(isi).toMatchObject({ pilihanAda: true, csvAda: true });
    expect(isi.kamera.map((k) => k.id)).toEqual(['kota-a-1', 'kota-b-2', 'tanpa-csv']);
    expect(Object.keys(isi.kamera[0]).sort()).toEqual(['asal', 'id', 'lokasi', 'nama']);
    const json = JSON.stringify(isi);
    expect(bocor(json)).toEqual([]);
    expect(json).not.toContain('http');
  });

  test('urlUntuk: hanya id yang ada di daftar pilihan; id CSV lain, id tak dikenal, dan id berbahaya = null', () => {
    expect(d.urlUntuk('kota-a-1')).toBe(URL_RAHASIA);
    expect(d.urlUntuk('kota-b-2')).toBe('http://127.0.0.1:1/dua.m3u8');
    expect(d.urlUntuk('kota-c-3')).toBeNull(); // ada di CSV tapi tidak dipilih
    expect(d.urlUntuk('tanpa-csv')).toBeNull();
    expect(d.urlUntuk('../../etc/passwd')).toBeNull();
    expect(d.urlUntuk('')).toBeNull();
    expect(d.cari('kota-a-1')?.nama).toBe('Simpang, Satu');
    expect(d.cari('http://x/y')).toBeNull();
  });

  test('tanpa cctv-pilihan.json: pilihanAda=false dan daftar kosong; tanpa CSV: csvAda=false', () => {
    const tanpa = new DaftarCctv({
      jalurCsv: () => join(dirTmp, 'nihil.csv'),
      jalurPilihan: () => join(dirTmp, 'nihil.json'),
    });
    expect(tanpa.muat()).toEqual({ pilihanAda: false, csvAda: false, kamera: [] });
    const tanpaCsv = new DaftarCctv({
      jalurCsv: () => join(dirTmp, 'nihil.csv'),
      jalurPilihan: () => pilihan,
    });
    expect(tanpaCsv.muat().csvAda).toBe(false);
    expect(tanpaCsv.urlUntuk('kota-a-1')).toBeNull();
  });

  test('pilihan.json rusak dianggap belum ada (tidak melempar)', () => {
    const j = join(dirTmp, 'rusak.json');
    writeFileSync(j, '{bukan json');
    expect(new DaftarCctv({ jalurCsv: () => csv, jalurPilihan: () => j }).muat().pilihanAda).toBe(
      false,
    );
  });
});

describe('PengambilSnapshot: buang() selagi mengambil', () => {
  test('hasil yang selesai setelah buang() tidak ditulis ke cache; ambil berikutnya membuka ffmpeg lagi', async () => {
    let lepas: () => void = () => {};
    const tahan = new Promise<void>((r) => {
      lepas = r;
    });
    const { s, jam, cat } = buatSnapshot({ a: URL_RAHASIA }, () => ({
      stdout: jpegPalsu(64, 36),
      tahan,
    }));
    const p = s.ambil('a');
    await new Promise((r) => setTimeout(r, 10));
    s.buang('a'); // alamat/Referer berubah selagi ffmpeg berjalan
    lepas();
    const h = await p;
    expect(h.dariCache).toBe(false);
    jam.t += 1; // masih dalam jeda minimum: bila tertulis ke cache, hasilnya dariCache
    const h2 = await s.ambil('a');
    expect(h2.dariCache).toBe(false);
    expect(cat.spawn).toBe(2);
    // tanpa buang() di tengah: hasil tersimpan seperti biasa
    jam.t += 1;
    expect((await s.ambil('a')).dariCache).toBe(true);
  });
});
