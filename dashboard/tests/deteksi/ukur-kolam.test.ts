/** Kolam detektor bersama dengan DETEKSI_UKUR menyala (worker palsu): antre, panjang, dilayani, dibuang, provider. */
import { afterEach, expect, test } from 'bun:test';
import type { Detektor, HasilDetektor } from '../../server/deteksi/detektor';
import { KolamDetektor } from '../../server/deteksi/detektor-bersama';
import type { ProviderOrt } from '../../server/deteksi/mesin-ort';
import { aturUkurUntukTes, RegistriUkur } from '../../server/deteksi/ukur';

afterEach(() => aturUkurUntukTes({ aktif: null }));

class Palsu implements Detektor {
  provider: ProviderOrt | undefined = 'cpu';
  async muat() {}
  async deteksi(): Promise<HasilDetektor> {
    await new Promise((r) => setTimeout(r, 20));
    return { dets: [], inferMs: 1 };
  }
  async tutup() {}
}

test('ukur menyala: kolam mencatat antre, panjang, dilayani, dibuang, provider', async () => {
  const baris: string[] = [];
  const reg = new RegistriUkur((b) => baris.push(b), Date.now, 3_600_000);
  aturUkurUntukTes({ aktif: true, registri: reg });
  const k = new KolamDetektor({ buatWorker: () => new Palsu(), provider: () => 'cpu' });
  const a = k.pegang('kam-a');
  const b = k.pegang('kam-b');
  await a.muat();
  await b.muat();
  const f = new Uint8Array(3);
  const p1 = a.deteksi(f, 1, 1);
  const p2 = b.deteksi(f, 1, 1);
  const p3 = b.deteksi(f, 1, 1).catch(() => 'dibuang');
  await Promise.allSettled([p1, p2, p3]);
  reg.cetak();
  const sa = baris.find((x) => x.includes('kamera=kam-a')) ?? '';
  const sb = baris.find((x) => x.includes('kamera=kam-b')) ?? '';
  expect(sa).toContain('provider=cpu');
  expect(sa).toMatch(/antreKolam=\d/);
  expect(sb).toContain('dibuang=0/1');
  await a.tutup();
  await b.tutup();
  reg.hentikanTimer();
});

test('ukur mati: kolam tidak membuat penghitung dan tidak mencetak', async () => {
  const baris: string[] = [];
  const reg = new RegistriUkur((b) => baris.push(b), Date.now, 3_600_000);
  aturUkurUntukTes({ aktif: false, registri: reg });
  const k = new KolamDetektor({ buatWorker: () => new Palsu(), provider: () => 'cpu' });
  const a = k.pegang('kam-a');
  await a.muat();
  await a.deteksi(new Uint8Array(3), 1, 1);
  reg.cetak();
  expect(baris.filter((x) => x.includes('kam-a'))).toEqual([]);
  await a.tutup();
});
