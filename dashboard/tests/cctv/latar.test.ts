/**
 * Gambar latar CCTV (`server/cctv/latar.ts`) dengan data SINTETIS (tanpa CCTV, tanpa ffmpeg): median setara
 * `np.median(...).astype(np.uint8)` (termasuk N genap), PNG, privasi, berkas atomik + basi > 6 jam, ukuran tidak
 * cocok, dan `PembuatLatar` (kunci satu-kamera 409, menumpang frame sesi yang sama, sambungan sendiri, batal, tidak
 * ada alamat di status/log). Folder tulis dialihkan lewat FRAME_DIR.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';
import { teksLatarLive } from '../../app/lib/live/format';
import {
  BATAS_BASI_MS,
  type DepLatar,
  dekodePng,
  dimensiPng,
  jalurLatar,
  kodePng,
  medianFrame,
  muatLatarCctv,
  PESAN_TIDAK_COCOK,
  PembuatLatar,
  type PendengarFrameLatar,
  simpanLatar,
  statusLatar,
  tutupPrivasi,
} from '../../server/cctv/latar';
import { turunanRahasia } from '../../server/cctv/penyamaran';
import type { FrameMentah, InfoSumber, SumberVideo } from '../../server/deteksi/sumber';

let dir = '';
let envFrame: string | undefined;
beforeAll(() => {
  envFrame = process.env.FRAME_DIR;
  dir = mkdtempSync(join(tmpdir(), 'cctv-latar-'));
  process.env.FRAME_DIR = join(dir, 'frame');
});
afterAll(() => {
  if (envFrame === undefined) delete process.env.FRAME_DIR;
  else process.env.FRAME_DIR = envFrame;
  rmSync(dir, { recursive: true, force: true });
});

/** Pembangkit acak deterministik (mulberry32). */
function acak(benih: number) {
  let a = benih >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function framesAcak(n: number, byte: number, benih: number): Uint8Array[] {
  const r = acak(benih);
  return Array.from({ length: n }, () => {
    const f = new Uint8Array(byte);
    for (let i = 0; i < byte; i++) f[i] = Math.floor(r() * 256);
    return f;
  });
}

/** Rujukan langsung definisi numpy: urutkan, nilai tengah / rata-rata dua tengah (float), lalu potong ke uint8. */
function medianRujukan(frames: Uint8Array[]): Uint8Array {
  const n = frames.length;
  const out = new Uint8Array(frames[0]?.length ?? 0);
  for (let p = 0; p < out.length; p++) {
    const v = frames.map((f) => f[p] as number).sort((a, b) => a - b);
    const m =
      n % 2 ? (v[(n - 1) / 2] as number) : ((v[n / 2 - 1] as number) + (v[n / 2] as number)) / 2;
    out[p] = Math.trunc(m);
  }
  return out;
}

const PYTHON = path.resolve(import.meta.dir, '../../../.venv/Scripts/python.exe');

describe('median per piksel', () => {
  for (const n of [1, 2, 3, 4, 5, 6, 7, 20, 59, 60]) {
    test(`N=${n} sama dengan rujukan numpy (genap: rata-rata dua tengah lalu dipotong)`, async () => {
      const frames = framesAcak(n, 7 * 5 * 3, 1000 + n);
      expect(Array.from(await medianFrame(frames))).toEqual(Array.from(medianRujukan(frames)));
    });
  }

  test('N genap memotong ke bawah: (3 + 4) / 2 = 3.5 -> 3, (254 + 255) / 2 -> 254', async () => {
    const a = new Uint8Array([3, 254, 0]);
    const b = new Uint8Array([4, 255, 1]);
    expect(Array.from(await medianFrame([a, b]))).toEqual([3, 254, 0]);
  });

  test('kendaraan lewat (kurang dari separuh frame) hilang dari latar', async () => {
    const W = 16;
    const H = 8;
    const frames: Uint8Array[] = [];
    for (let k = 0; k < 9; k++) {
      const f = new Uint8Array(W * H * 3).fill(100);
      // "kendaraan" gelap 4x4 bergerak 2 piksel per frame
      for (let y = 2; y < 6; y++)
        for (let x = k * 2; x < Math.min(W, k * 2 + 4); x++)
          f.fill(10, (y * W + x) * 3, (y * W + x) * 3 + 3);
      frames.push(f);
    }
    const m = await medianFrame(frames);
    expect(m.every((v) => v === 100)).toBe(true);
  });

  const adaPython = existsSync(PYTHON);
  (adaPython ? test : test.skip)(
    'setara np.median(...).astype(np.uint8) asli (Python .venv; N = 4, 5, 60)',
    async () => {
      for (const n of [4, 5, 60]) {
        const byte = 6 * 4 * 3;
        const frames = framesAcak(n, byte, 77 + n);
        const masuk = join(dir, `median-${n}.bin`);
        const keluar = join(dir, `median-${n}.out`);
        const gabung = new Uint8Array(n * byte);
        for (const [k, f] of frames.entries()) gabung.set(f, k * byte);
        writeFileSync(masuk, gabung);
        const kode = `import numpy as np,sys\na=np.fromfile(sys.argv[1],dtype=np.uint8).reshape(${n},4,6,3)\nnp.median(a,axis=0).astype(np.uint8).tofile(sys.argv[2])`;
        const r = spawnSync(PYTHON, ['-I', '-c', kode, masuk, keluar], { encoding: 'utf8' });
        expect(r.status).toBe(0);
        const py = new Uint8Array(readFileSync(keluar));
        expect(Array.from(await medianFrame(frames))).toEqual(Array.from(py));
      }
    },
    60_000,
  );
});

describe('PNG dan privasi', () => {
  test('kode -> dekode PNG sama persis; dimensi dari IHDR; byte deterministik', () => {
    const W = 33;
    const H = 17;
    const rgb = framesAcak(1, W * H * 3, 5)[0] as Uint8Array;
    const png = kodePng(rgb, W, H);
    expect(dimensiPng(png)).toEqual({ lebar: W, tinggi: H });
    const c = dekodePng(png);
    expect(c?.lebar).toBe(W);
    expect(c?.tinggi).toBe(H);
    expect(Array.from(c?.data ?? [])).toEqual(Array.from(rgb));
    expect(
      createHash('sha256')
        .update(kodePng(rgb, W, H))
        .digest('hex'),
    ).toBe(createHash('sha256').update(png).digest('hex'));
    expect(dekodePng(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  test('kotak dan lingkaran privasi ditutup hitam (koordinat ternormalisasi seperti drawbox)', () => {
    const W = 20;
    const H = 10;
    const d = new Uint8Array(W * H * 3).fill(200);
    tutupPrivasi(d, W, H, {
      kotak: [{ x: 0.5, y: 0.5, lebar: 0.5, tinggi: 0.5 }],
      lingkaran: [{ x: 0.1, y: 0.2, r: 0.05 }],
    });
    const px = (x: number, y: number) => d[(y * W + x) * 3] as number;
    expect(px(10, 5)).toBe(0);
    expect(px(19, 9)).toBe(0);
    expect(px(9, 5)).toBe(200);
    expect(px(10, 4)).toBe(200);
    // lingkaran: pusat (2,2), r = 1 piksel (terhadap lebar) -> kotak [1,3) x [1,3)
    expect(px(1, 1)).toBe(0);
    expect(px(2, 2)).toBe(0);
    expect(px(3, 3)).toBe(200);
    expect(px(0, 0)).toBe(200);
  });
});

describe('berkas latar', () => {
  const penulis = { id: 'u1', nama: 'Uji' };
  test('simpan atomik (tanpa .tmp), status: ukuran, frame, waktu, sha256; basi setelah 6 jam', () => {
    const rgb = new Uint8Array(8 * 4 * 3).fill(50);
    const t = Date.parse('2026-11-25T00:00:00Z');
    const m = simpanLatar({
      kameraId: 'kam-a',
      rgb,
      lebar: 8,
      tinggi: 4,
      jumlahFrame: 5,
      mulaiMs: t - 60_000,
      selesaiMs: t - 1000,
      mode: 'sambungan-sendiri',
      privasiDitutup: false,
      penulis,
      sekarang: () => t,
    });
    const { png, json } = jalurLatar('kam-a');
    expect(readdirSync(path.dirname(png)).sort()).toEqual(['latar.json', 'latar.png']);
    expect(createHash('sha256').update(readFileSync(png)).digest('hex')).toBe(m.sha256);
    const meta = JSON.parse(readFileSync(json, 'utf8'));
    expect(meta).toMatchObject({ lebar: 8, tinggi: 4, jumlahFrame: 5, sha256: m.sha256, penulis });
    const s = statusLatar('kam-a', t + BATAS_BASI_MS - 1);
    expect(s).toMatchObject({ ada: true, lebar: 8, tinggi: 4, jumlahFrame: 5, basi: false });
    expect(s.byte).toBe(readFileSync(png).length);
    expect(statusLatar('kam-a', t + BATAS_BASI_MS + 1).basi).toBe(true);
    expect(statusLatar('kam-kosong').ada).toBe(false);
  });

  test('id tidak valid ditolak 400 (tanpa path traversal)', () => {
    expect(() => jalurLatar('../luar')).toThrow();
    expect(() => statusLatar('A/B')).toThrow();
  });

  test('muat untuk sesi: ukuran cocok = citra; beda = null + "Gambar latar tidak cocok, buat ulang"', () => {
    const rgb = new Uint8Array(8 * 4 * 3);
    for (let i = 0; i < rgb.length; i++) rgb[i] = i % 251;
    simpanLatar({
      kameraId: 'kam-b',
      rgb,
      lebar: 8,
      tinggi: 4,
      jumlahFrame: 3,
      mulaiMs: 0,
      selesaiMs: 1,
      mode: 'menumpang-live',
      privasiDitutup: false,
      penulis,
    });
    const ok = muatLatarCctv('kam-b', 8, 4);
    expect(ok.info).toMatchObject({ ada: true, cocok: true, pesan: null });
    expect(Array.from(ok.citra?.data ?? [])).toEqual(Array.from(rgb));
    const beda = muatLatarCctv('kam-b', 16, 4);
    expect(beda.citra).toBeNull();
    expect(beda.info).toMatchObject({ ada: true, cocok: false, pesan: PESAN_TIDAK_COCOK });
    expect(muatLatarCctv('kam-tidak-ada', 8, 4).info).toMatchObject({ ada: false, cocok: false });
    // latar baru (sha beda) langsung terpakai walau ada cache
    const rgb2 = new Uint8Array(8 * 4 * 3).fill(9);
    simpanLatar({
      kameraId: 'kam-b',
      rgb: rgb2,
      lebar: 8,
      tinggi: 4,
      jumlahFrame: 3,
      mulaiMs: 0,
      selesaiMs: 1,
      mode: 'menumpang-live',
      privasiDitutup: false,
      penulis,
    });
    expect(muatLatarCctv('kam-b', 8, 4).citra?.data[0]).toBe(9);
  });
});

// ---------------------------------------------------------------------------------------------- pembuat

const W = 12;
const H = 6;
const RAHASIA = 'KUNCIrahasia9f3a';
const URL_PALSU = `https://cctv.contoh/${RAHASIA}/index.m3u8?token=${RAHASIA}`;

function frameNilai(seq: number, nilai: (seq: number) => number, w = W, h = H): FrameMentah {
  return {
    pts: seq,
    lebar: w,
    tinggi: h,
    data: new Uint8Array(w * h * 3).fill(nilai(seq)),
    seq,
    diterimaMs: Date.now(),
  };
}

class SumberPalsu implements SumberVideo {
  readonly info: InfoSumber = {
    label: 'palsu',
    status: 'baru',
    lebar: W,
    tinggi: H,
    fps: 10,
    dibuang: 0,
    sambungUlang: 0,
    tertinggalMs: 0,
    galatTerakhir: null,
  };
  ditutup = false;
  constructor(
    private readonly nilai: (seq: number) => number = (s) => s % 7,
    private readonly o: { gagal?: boolean } = {},
  ) {}
  async buka() {
    if (this.o.gagal) throw new Error(`gagal membuka ${URL_PALSU}`);
    this.info.status = 'berjalan';
  }
  async *bingkai() {
    let i = 0;
    while (!this.ditutup) {
      yield frameNilai(i++, this.nilai);
      await new Promise((r) => setTimeout(r, 3));
    }
  }
  async tutup() {
    this.ditutup = true;
  }
}

function rakit(o: Partial<DepLatar> & { sesi?: ReturnType<DepLatar['sesiLive']> } = {}) {
  let kunci: string | null = null;
  const riwayatKunci: Array<string | null> = [];
  const log: string[] = [];
  const audit: unknown[] = [];
  const sumber: SumberPalsu[] = [];
  const pendengar: PendengarFrameLatar[] = [];
  const dep: DepLatar = {
    adaKamera: (id) => id !== 'tidak-ada',
    sesiLive: () => o.sesi ?? null,
    dengarFrame: (id, p) => {
      if (!o.sesi || o.sesi.kameraId !== id) return null;
      pendengar.push(p);
      return () => {
        const i = pendengar.indexOf(p);
        if (i >= 0) pendengar.splice(i, 1);
      };
    },
    kunciAktif: () => kunci,
    setKunci: (id) => {
      kunci = id;
      riwayatKunci.push(id);
    },
    snapshotAktif: () => null,
    bukaSumber: () => {
      const s = new SumberPalsu();
      sumber.push(s);
      return { sumber: s, rahasia: [RAHASIA] };
    },
    privasi: () => null,
    audit: (e) => audit.push(e),
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
    ...o,
  };
  return {
    dep,
    log,
    audit,
    sumber,
    pendengar,
    riwayatKunci,
    kunci: () => kunci,
    setKunci: (k: string | null) => {
      kunci = k;
    },
  };
}

const penulis = { id: 'u1', nama: 'Uji' };
const konteks = { actor: { id: 'u1' }, headers: null };

async function galatDari(
  f: () => unknown,
): Promise<{ status: number; code: string; message: string }> {
  try {
    await f();
  } catch (e) {
    return e as { status: number; code: string; message: string };
  }
  throw new Error('tidak melempar');
}

describe('PembuatLatar', () => {
  test('sambungan sendiri: N frame, kunci satu-kamera dipegang lalu dilepas, sumber ditutup, PNG = median', async () => {
    const r = rakit();
    const p = new PembuatLatar(r.dep, { frame: 5, durasiMs: 40, jedaCekMs: 1 });
    const st = p.mulai('kam-c', penulis, konteks);
    expect(st).toMatchObject({ mode: 'sambungan-sendiri', total: 5 });
    expect(r.kunci()).toBe('kam-c');
    await p.tunggu();
    const akhir = p.status('kam-c');
    expect(akhir?.keadaan).toBe('selesai');
    expect(akhir?.n).toBe(5);
    expect(r.kunci()).toBeNull();
    expect(r.riwayatKunci).toEqual(['kam-c', null]);
    expect(r.sumber[0]?.ditutup).toBe(true);
    const { png } = jalurLatar('kam-c');
    const b = new Uint8Array(readFileSync(png));
    expect(createHash('sha256').update(b).digest('hex')).toBe(akhir?.sha256 ?? '');
    expect(dimensiPng(b)).toEqual({ lebar: W, tinggi: H });
    expect(akhir?.memoriPuncakMb).toBeGreaterThan(0);
    expect(r.audit).toHaveLength(1);
    expect(p.aktif).toBeNull();
  });

  test('kamera LAIN sedang ditayangkan live: 409 KAMERA_LAIN_AKTIF (tanpa sambungan, tanpa kunci)', async () => {
    const r = rakit({ sesi: { kameraId: 'kam-lain', sumber: 'cctv', nama: 'Simpang Lain' } });
    const p = new PembuatLatar(r.dep, { frame: 3, durasiMs: 10 });
    const g = await galatDari(() => p.mulai('kam-d', penulis, konteks));
    expect(g.status).toBe(409);
    expect(g.code).toBe('KAMERA_LAIN_AKTIF');
    expect(g.message).toContain('Simpang Lain');
    expect(r.sumber).toHaveLength(0);
    expect(r.riwayatKunci).toEqual([]);
  });

  test('kunci satu-kamera dipegang kamera lain (tanpa sesi live) atau proses lain berjalan: 409', async () => {
    const r = rakit();
    r.setKunci('kam-x');
    const p = new PembuatLatar(r.dep, { frame: 3, durasiMs: 10 });
    expect((await galatDari(() => p.mulai('kam-e', penulis, konteks))).status).toBe(409);
    r.setKunci(null);
    p.mulai('kam-e', penulis, konteks);
    const g = await galatDari(() => p.mulai('kam-f', penulis, konteks));
    expect(g).toMatchObject({ status: 409, code: 'LATAR_SEDANG_DIBUAT' });
    await p.tunggu();
    expect((await galatDari(() => p.mulai('tidak-ada', penulis, konteks))).status).toBe(404);
  });

  test('sesi video saja (tanpa deteksi): latar ditolak 409 jelas, tidak menumpang (tidak macet), kamera sama maupun lain', async () => {
    for (const id of ['kam-v', 'kam-lain']) {
      const r = rakit({
        sesi: { kameraId: 'kam-v', sumber: 'cctv', nama: null, tanpaDeteksi: true },
      });
      const p = new PembuatLatar(r.dep, { frame: 3, durasiMs: 10, jedaCekMs: 1 });
      const g = await galatDari(() => p.mulai(id, penulis, konteks));
      expect(g.status).toBe(409);
      expect(g.message).toContain('video saja');
    }
  });

  test('kamera YANG SAMA sedang tayang: frame dari sesi (tanpa sambungan kedua, kunci tidak diubah)', async () => {
    const r = rakit({ sesi: { kameraId: 'kam-g', sumber: 'cctv', nama: null } });
    const p = new PembuatLatar(r.dep, { frame: 4, durasiMs: 20, jedaCekMs: 1 });
    expect(p.mulai('kam-g', penulis, konteks).mode).toBe('menumpang-live');
    // nilai 10,20,30,40 -> median genap (20+30)/2 = 25
    let seq = 0;
    const t = setInterval(() => {
      for (const l of r.pendengar) l.frame(frameNilai(seq, (s) => ((s % 4) + 1) * 10));
      seq++;
    }, 2);
    await p.tunggu();
    clearInterval(t);
    expect(p.status('kam-g')?.keadaan).toBe('selesai');
    expect(r.sumber).toHaveLength(0);
    expect(r.riwayatKunci).toEqual([]);
    expect(r.pendengar).toHaveLength(0); // dilepas
    const c = dekodePng(new Uint8Array(readFileSync(jalurLatar('kam-g').png)));
    expect(c?.data.length).toBe(W * H * 3);
  });

  test('sesi live berhenti di tengah jalan: gagal dengan pesan jelas, latar lama tidak ditimpa', async () => {
    const r = rakit({ sesi: { kameraId: 'kam-h', sumber: 'cctv', nama: null } });
    const p = new PembuatLatar(r.dep, { frame: 10, durasiMs: 1000, jedaCekMs: 1 });
    p.mulai('kam-h', penulis, konteks);
    for (const l of r.pendengar) l.frame(frameNilai(0, () => 1));
    await new Promise((x) => setTimeout(x, 10));
    for (const l of [...r.pendengar]) l.selesai();
    await p.tunggu();
    expect(p.status('kam-h')).toMatchObject({ keadaan: 'gagal' });
    expect(p.status('kam-h')?.pesan).toContain('Sesi live berhenti');
    expect(existsSync(jalurLatar('kam-h').png)).toBe(false);
  });

  test('batal: proses berhenti, sumber ditutup, kunci dilepas, tidak ada berkas', async () => {
    const r = rakit();
    const p = new PembuatLatar(r.dep, { frame: 50, durasiMs: 5000, jedaCekMs: 1 });
    p.mulai('kam-i', penulis, konteks);
    await new Promise((x) => setTimeout(x, 30));
    expect(p.batal('kam-i')).toBe(true);
    await p.tunggu();
    expect(p.status('kam-i')?.keadaan).toBe('dibatalkan');
    expect(r.sumber[0]?.ditutup).toBe(true);
    expect(r.kunci()).toBeNull();
    expect(existsSync(jalurLatar('kam-i').png)).toBe(false);
  });

  test('privasi: area privasi hitam pada PNG tersimpan', async () => {
    const r = rakit({
      privasi: () => ({ kotak: [{ x: 0, y: 0, lebar: 0.5, tinggi: 1 }], lingkaran: [] }),
    });
    r.dep.bukaSumber = () => {
      const s = new SumberPalsu(() => 180);
      r.sumber.push(s);
      return { sumber: s, rahasia: [] };
    };
    const p = new PembuatLatar(r.dep, { frame: 3, durasiMs: 10, jedaCekMs: 1 });
    p.mulai('kam-j', penulis, konteks);
    await p.tunggu();
    const c = dekodePng(new Uint8Array(readFileSync(jalurLatar('kam-j').png)));
    expect(c?.data[0]).toBe(0); // kiri: tertutup
    expect(c?.data[(W - 1) * 3]).toBe(180); // kanan: tidak
    expect(JSON.parse(readFileSync(jalurLatar('kam-j').json, 'utf8')).privasiDitutup).toBe(true);
  });

  test('alamat kamera tidak muncul di status, log, atau audit saat sumber gagal', async () => {
    const r = rakit();
    r.dep.bukaSumber = () => ({
      sumber: new SumberPalsu(undefined, { gagal: true }),
      rahasia: turunanRahasia(URL_PALSU),
    });
    const p = new PembuatLatar(r.dep, { frame: 3, durasiMs: 10 });
    p.mulai('kam-k', penulis, konteks);
    await p.tunggu();
    const st = p.status('kam-k');
    expect(st?.keadaan).toBe('gagal');
    const semua = JSON.stringify([st, r.log, r.audit]);
    expect(semua).not.toContain(RAHASIA);
    expect(semua).not.toContain('cctv.contoh');
    expect(semua).not.toContain('m3u8');
    expect(r.kunci()).toBeNull();
  });

  test('batas memori: N dikurangi agar tumpukan muat', async () => {
    const r = rakit();
    const byte = W * H * 3;
    const p = new PembuatLatar(r.dep, {
      frame: 10,
      durasiMs: 20,
      maksByte: byte * 4,
      jedaCekMs: 1,
    });
    p.mulai('kam-l', penulis, konteks);
    await p.tunggu();
    expect(p.status('kam-l')).toMatchObject({ keadaan: 'selesai', total: 4, n: 4 });
    expect(JSON.parse(readFileSync(jalurLatar('kam-l').json, 'utf8')).jumlahFrame).toBe(4);
  });
});

describe('teks latar di kartu hitungan live', () => {
  const t = Date.parse('2026-11-25T12:00:00Z');
  const ditulis = (ms: number) => new Date(t - ms).toISOString();
  test('"Latar dibuat X jam lalu" tanpa label basi (latar permanen); tidak cocok/tidak ada = masalah', () => {
    expect(
      teksLatarLive({ ada: true, cocok: true, ditulis: ditulis(2 * 3600_000), pesan: null }, t),
    ).toEqual({
      teks: 'Latar dibuat 2 jam lalu.',
      masalah: false,
    });
    const lama = teksLatarLive(
      { ada: true, cocok: true, ditulis: ditulis(7 * 24 * 3600_000), pesan: null },
      t,
    );
    expect(lama).toEqual({ teks: 'Latar dibuat 7 hari lalu.', masalah: false });
    expect(lama?.teks).not.toContain('basi');
    expect(
      teksLatarLive({ ada: true, cocok: false, ditulis: null, pesan: PESAN_TIDAK_COCOK }, t),
    ).toMatchObject({ teks: PESAN_TIDAK_COCOK, masalah: true });
    expect(
      teksLatarLive({ ada: false, cocok: false, ditulis: null, pesan: null }, t)?.masalah,
    ).toBe(true);
    expect(teksLatarLive(undefined, t)).toBeNull();
  });
});
