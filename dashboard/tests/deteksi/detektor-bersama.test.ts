/**
 * Detektor bersama (S4 plan simpang) dengan worker PALSU (tanpa ONNX, tanpa GPU): ukuran kolam per penyedia,
 * keadilan antrean antarkamera, buang frame lama, fallback worker DML mati -> kolam CPU, tutup saat pegangan habis.
 */
import { describe, expect, test } from 'bun:test';
import type { Detektor, HasilDetektor } from '../../server/deteksi/detektor';
import { GalatFrameDibuang, KolamDetektor } from '../../server/deteksi/detektor-bersama';
import type { ProviderOrt } from '../../server/deteksi/mesin-ort';

const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Worker palsu: hasil `dets[0]` = nilai byte pertama frame (untuk melacak frame mana yang dikerjakan). */
class WorkerPalsu implements Detektor {
  static semua: WorkerPalsu[] = [];
  provider: ProviderOrt | undefined;
  ditutup = false;
  dikerjakan: number[] = [];
  mati = false;
  constructor(
    readonly diminta: ProviderOrt,
    private readonly o: { jedaMs?: number; jatuhKeCpu?: boolean; gagalMuat?: boolean } = {},
  ) {
    WorkerPalsu.semua.push(this);
  }
  async muat() {
    if (this.o.gagalMuat) throw new Error('DirectML tidak tersedia');
    this.provider = this.o.jatuhKeCpu ? 'cpu' : this.diminta;
  }
  async deteksi(rgb: Uint8Array): Promise<HasilDetektor> {
    await tidur(this.o.jedaMs ?? 5);
    if (this.mati) throw new Error('worker deteksi mati: crash palsu');
    this.dikerjakan.push(rgb[0] as number);
    return { dets: [rgb[0] as number], inferMs: 1 };
  }
  async tutup() {
    this.ditutup = true;
  }
}

const frame = (nilai: number) => new Uint8Array([nilai, 0, 0]);

function kolam(
  provider: ProviderOrt,
  o: ConstructorParameters<typeof WorkerPalsu>[1] & { gagalDml?: boolean } = {},
) {
  WorkerPalsu.semua = [];
  const log: string[] = [];
  const k = new KolamDetektor({
    buatWorker: (p) =>
      new WorkerPalsu(p, { ...o, gagalMuat: p === 'dml' && (o.gagalDml || o.gagalMuat) }),
    provider: () => provider,
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
  });
  return { k, log };
}

describe('KolamDetektor', () => {
  test('ukuran kolam: DML 2 worker, CPU 1 worker; dimuat sekali untuk banyak kamera', async () => {
    const dml = kolam('dml');
    const a = dml.k.pegang('kam-a');
    const b = dml.k.pegang('kam-b');
    await Promise.all([a.muat(), b.muat()]);
    expect(dml.k.jumlahPekerja).toBe(2);
    expect(WorkerPalsu.semua).toHaveLength(2);
    expect(a.provider).toBe('dml');
    await a.tutup();
    await b.tutup();
    const cpu = kolam('cpu');
    const c = cpu.k.pegang('kam-c');
    await c.muat();
    expect(cpu.k.jumlahPekerja).toBe(1);
    expect(c.provider).toBe('cpu');
    await c.tutup();
  });

  test('DML jatuh ke CPU saat dimuat (DLL tak ada): kolam CPU 1 worker, provider aktual cpu', async () => {
    const { k } = kolam('dml', { jatuhKeCpu: true });
    const a = k.pegang('kam-a');
    await a.muat();
    expect(k.provider).toBe('cpu');
    expect(k.jumlahPekerja).toBe(1);
    await a.tutup();
  });

  test('worker DML gagal dimuat (melempar): kolam dibuat di CPU dengan log aman', async () => {
    const { k, log } = kolam('dml', { gagalDml: true });
    const a = k.pegang('kam-a');
    await a.muat();
    expect(k.provider).toBe('cpu');
    expect(log.join('\n')).toContain('worker dml gagal dimuat');
    await a.tutup();
  });

  test('adil: 3 kamera, 1 worker -> dilayani bergiliran (tidak ada kamera yang menyalip dua kali)', async () => {
    const { k } = kolam('cpu', { jedaMs: 3 });
    const ids = ['kam-a', 'kam-b', 'kam-c'];
    const p = ids.map((id) => k.pegang(id));
    await Promise.all(p.map((x) => x.muat()));
    const urutan: string[] = [];
    // Tiap kamera memanggil berurutan (seperti PengelolaLive): frame berikut setelah hasil sebelumnya.
    await Promise.all(
      p.map(async (x, i) => {
        for (let n = 0; n < 6; n++) {
          await x.deteksi(frame(i), 1, 1);
          urutan.push(ids[i] as string);
        }
      }),
    );
    for (const id of ids) expect(k.dilayani.get(id)).toBe(6);
    // Dalam tiap jendela 3 hasil berurutan, tiap kamera muncul tepat sekali (round-robin).
    for (let j = 0; j + 3 <= urutan.length; j += 3)
      expect(new Set(urutan.slice(j, j + 3)).size).toBe(3);
    for (const x of p) await x.tutup();
  });

  test('frame terbaru saja: frame kamera yang sama yang belum dikerjakan diganti, yang lama ditolak "dibuang"', async () => {
    const { k } = kolam('cpu', { jedaMs: 20 });
    const a = k.pegang('kam-a');
    const b = k.pegang('kam-b');
    await Promise.all([a.muat(), b.muat()]);
    const sibuk = b.deteksi(frame(9), 1, 1); // memegang satu-satunya worker
    await tidur(1);
    const lama = a.deteksi(frame(1), 1, 1);
    const baru = a.deteksi(frame(2), 1, 1);
    const galat = await lama.catch((e) => e);
    expect(galat).toBeInstanceOf(GalatFrameDibuang);
    expect((galat as GalatFrameDibuang).dibuang).toBe(true);
    expect((await baru).dets).toEqual([2]);
    expect((await sibuk).dets).toEqual([9]);
    expect(k.dibuang.get('kam-a')).toBe(1);
    expect(WorkerPalsu.semua[0]?.dikerjakan).toEqual([9, 2]); // frame 1 tidak pernah dikerjakan
    await a.tutup();
    await b.tutup();
  });

  test('worker DML mati: seluruh kolam dibuat ulang di CPU, frame dicoba ulang, log tanpa alamat', async () => {
    const { k, log } = kolam('dml');
    const a = k.pegang('kam-a');
    await a.muat();
    expect(k.provider).toBe('dml');
    const awal = [...WorkerPalsu.semua];
    for (const w of awal) w.mati = true;
    const h = await a.deteksi(frame(5), 1, 1);
    expect(h.dets).toEqual([5]);
    expect(k.provider).toBe('cpu');
    expect(k.jumlahPekerja).toBe(1);
    expect(k.pemulihan).toBe(1);
    expect(awal.every((w) => w.ditutup)).toBe(true);
    const baru = WorkerPalsu.semua.filter((w) => !awal.includes(w));
    expect(baru.map((w) => w.diminta)).toEqual(['cpu']);
    expect(log.join('\n')).toContain('worker dml mati, kolam dibuat ulang di cpu');
    expect(log.join('\n')).not.toMatch(/https?:/);
    // Frame berikutnya tetap di CPU (tidak kembali ke DML).
    expect((await a.deteksi(frame(6), 1, 1)).dets).toEqual([6]);
    await a.tutup();
  });

  test('pegangan terakhir ditutup: semua worker ditutup; pegangan baru memuat kolam baru', async () => {
    const { k } = kolam('dml');
    const a = k.pegang('kam-a');
    const b = k.pegang('kam-b');
    await a.muat();
    await b.muat();
    await a.tutup();
    expect(k.jumlahPekerja).toBe(2);
    await b.tutup();
    expect(k.jumlahPekerja).toBe(0);
    expect(WorkerPalsu.semua.every((w) => w.ditutup)).toBe(true);
    const c = k.pegang('kam-c');
    await c.muat();
    expect(k.jumlahPekerja).toBe(2);
    await c.tutup();
    expect(await c.deteksi(frame(1), 1, 1).catch((e: Error) => e.message)).toContain(
      'belum dimuat',
    );
  });
  test('pembuatan ulang gagal: frame kamera lain ditolak jelas (tidak menggantung), percobaan muat terbatas', async () => {
    let n = 0;
    const k = new KolamDetektor({
      provider: () => 'cpu',
      batasFrameMs: 5000,
      buatWorker: () => {
        const id = ++n;
        return {
          provider: 'cpu' as const,
          async muat() {
            if (id >= 2) throw new Error('muat gagal');
          },
          async deteksi() {
            if (id === 1) throw new Error('worker deteksi mati: x');
            return { dets: [], inferMs: 1 };
          },
          async tutup() {},
        };
      },
    });
    const a = k.pegang('a');
    const b = k.pegang('b');
    await a.muat();
    await b.muat();
    expect(await a.deteksi(frame(1), 1, 1).catch((e: Error) => e.message)).toContain(
      'gagal dibuat ulang',
    );
    const t0 = Date.now();
    const pesan = await b.deteksi(frame(2), 1, 1).then(
      () => 'ok',
      (e: Error) => e.message,
    );
    expect(pesan).toContain('detektor tidak tersedia');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(k.jumlahAntre).toBe(0);
    const dibuatSebelum = n;
    // Tidak berulang tanpa batas: frame berikut langsung ditolak tanpa mencoba muat lagi.
    expect(await b.deteksi(frame(3), 1, 1).catch((e: Error) => e.message)).toContain(
      'tidak tersedia',
    );
    expect(n).toBe(dibuatSebelum);
    expect(n).toBeLessThanOrEqual(4); // 1 awal + pemulihan + maks 2 coba
  });

  test('worker CPU mati: dibuat ulang tetap di CPU dan frame dicoba ulang', async () => {
    const { k, log } = kolam('cpu');
    const a = k.pegang('kam-a');
    await a.muat();
    const awal = WorkerPalsu.semua[0] as WorkerPalsu;
    awal.mati = true;
    expect((await a.deteksi(frame(4), 1, 1)).dets).toEqual([4]);
    expect(k.provider).toBe('cpu');
    expect(k.pemulihan).toBe(1);
    expect(WorkerPalsu.semua.slice(1).map((w) => w.diminta)).toEqual(['cpu']);
    expect(log.join('\n')).toContain('worker deteksi mati, dibuat ulang');
    await a.tutup();
  });

  test('worker macet: deteksi ditolak setelah batas waktu (pengelola tidak menunggu selamanya)', async () => {
    WorkerPalsu.semua = [];
    const k = new KolamDetektor({
      provider: () => 'cpu',
      batasFrameMs: 40,
      buatWorker: () => ({
        provider: 'cpu' as const,
        async muat() {},
        deteksi: () => new Promise<never>(() => {}),
        async tutup() {},
      }),
    });
    const a = k.pegang('a');
    const b = k.pegang('b');
    await a.muat();
    await b.muat();
    const t0 = Date.now();
    const [ha, hb] = await Promise.all([
      a.deteksi(frame(1), 1, 1).catch((e: Error) => e.message),
      b.deteksi(frame(2), 1, 1).catch((e: Error) => e.message), // menunggu di antrean
    ]);
    expect(ha).toContain('melewati batas waktu');
    expect(hb).toContain('melewati batas waktu');
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(k.jumlahAntre).toBe(0);
  });

  test('tutup paksa: frame ditolak, worker ditutup, pegangan lama tidak merusak hitungan pegangan baru', async () => {
    const { k } = kolam('dml');
    const a = k.pegang('kam-a');
    await a.muat();
    await k.tutupPaksa();
    expect(k.jumlahPekerja).toBe(0);
    expect(await a.deteksi(frame(1), 1, 1).catch((e: Error) => e.message)).toContain('paksa');
    const b = k.pegang('kam-b');
    await b.muat();
    await a.tutup(); // pegangan generasi lama: diabaikan
    expect(k.jumlahPegangan).toBe(1);
    expect((await b.deteksi(frame(2), 1, 1)).dets).toEqual([2]);
    await b.tutup();
    expect(k.jumlahPekerja).toBe(0);
  });
  test('tutup paksa selagi muat macet: muat lama yang selesai belakangan tidak merusak kolam sesi baru', async () => {
    let lepasMuat: () => void = () => {};
    const tahan = new Promise<void>((r) => {
      lepasMuat = r;
    });
    let n = 0;
    const ditutup: number[] = [];
    const k = new KolamDetektor({
      provider: () => 'cpu',
      buatWorker: () => {
        const id = ++n;
        return {
          provider: 'cpu' as const,
          async muat() {
            if (id === 1) await tahan; // muat pertama macet (mis. kompilasi shader)
          },
          async deteksi(rgb: Uint8Array) {
            return { dets: [id, rgb[0] as number], inferMs: 1 };
          },
          async tutup() {
            ditutup.push(id);
          },
        };
      },
    });
    const lama = k.pegang('kam-a');
    const muatLama = lama.muat();
    await tidur(5);
    await k.tutupPaksa();
    const baru = k.pegang('kam-a');
    await baru.muat(); // tidak menunggu muat lama yang macet
    expect(k.jumlahPegangan).toBe(1);
    expect(k.jumlahPekerja).toBe(1);
    lepasMuat();
    await muatLama; // selesai belakangan: no-op terhadap kolam
    await tidur(5);
    expect(ditutup).toContain(1); // worker hasil muat lama ditutup, tidak dipasang
    expect(k.jumlahPegangan).toBe(1);
    expect(k.jumlahPekerja).toBe(1);
    expect(await lama.deteksi(frame(1), 1, 1).catch((e: Error) => e.message)).toContain('paksa');
    await lama.tutup(); // tidak menutup kolam sesi baru
    expect(k.jumlahPegangan).toBe(1);
    expect(k.jumlahPekerja).toBe(1);
    expect((await baru.deteksi(frame(7), 1, 1)).dets).toEqual([2, 7]);
    await baru.tutup();
    expect(k.jumlahPekerja).toBe(0);
  });
});
