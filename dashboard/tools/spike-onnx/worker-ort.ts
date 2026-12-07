// SPIKE 2c skenario A: worker thread Bun. Pesan sederhana; diproses SERIAL (tensor masukan dipakai ulang).
import { Mesin, type OpsiMesin } from './mesin.ts';

declare const self: any;
let mesin: Mesin | null = null;
let rantai: Promise<void> = Promise.resolve();

const rssMb = () => process.memoryUsage().rss / 1048576;

async function tangani(m: any): Promise<void> {
  try {
    if (m.t === 'init') {
      mesin = new Mesin(m.opsi as OpsiMesin);
      const info = await mesin.muat();
      self.postMessage({ t: 'siap', ...info, runtime: `bun ${Bun.version}` });
    } else if (m.t === 'frame') {
      const r = await mesin!.deteksi(new Uint8Array(m.data), m.w, m.h);
      self.postMessage({ t: 'hasil', seq: m.seq, ...r, rssMb: rssMb() });
    } else if (m.t === 'tutup') {
      await mesin?.lepas();
      self.postMessage({ t: 'tutup' });
    }
  } catch (e: any) {
    self.postMessage({ t: 'galat', seq: m.seq, pesan: String(e?.stack ?? e) });
  }
}

self.onmessage = (e: MessageEvent) => {
  rantai = rantai.then(() => tangani(e.data));
};
