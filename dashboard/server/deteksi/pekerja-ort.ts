/**
 * Worker thread Bun untuk inferensi ONNX (model dimuat sekali). Pesan sederhana, diproses SERIAL
 * (tensor masukan dipakai ulang). Hanya angka yang keluar; tidak ada gambar, alamat, atau jalur sumber.
 */
import { MesinOrt, type OpsiMesin, type ProviderOrt } from './mesin-ort';

export type PesanKePekerja =
  | { t: 'init'; opsi: OpsiMesin }
  | { t: 'frame'; seq: number; w: number; h: number; data: ArrayBuffer }
  | { t: 'tutup' };

export type PesanDariPekerja =
  | { t: 'siap'; msMuat: number; provider?: ProviderOrt }
  | { t: 'hasil'; seq: number; dets: number[]; pra: number; infer: number; pasca: number }
  | { t: 'galat'; seq?: number; pesan: string }
  | { t: 'tutup' };

declare const self: {
  postMessage(m: PesanDariPekerja): void;
  onmessage: ((e: MessageEvent<PesanKePekerja>) => void) | null;
};

let mesin: MesinOrt | null = null;
let rantai: Promise<void> = Promise.resolve();

async function tangani(m: PesanKePekerja): Promise<void> {
  try {
    if (m.t === 'init') {
      mesin = new MesinOrt(m.opsi);
      const info = await mesin.muat();
      self.postMessage({ t: 'siap', msMuat: info.msMuat, provider: mesin.provider });
    } else if (m.t === 'frame') {
      if (!mesin) throw new Error('model belum dimuat');
      const r = await mesin.deteksi(new Uint8Array(m.data), m.w, m.h);
      self.postMessage({ t: 'hasil', seq: m.seq, ...r });
    } else if (m.t === 'tutup') {
      await mesin?.lepas();
      self.postMessage({ t: 'tutup' });
    }
  } catch (e) {
    // Hanya pesan galat model (jalur model/nama berkas boleh); tidak ada data sumber di sini.
    self.postMessage({
      t: 'galat',
      seq: m.t === 'frame' ? m.seq : undefined,
      pesan: e instanceof Error ? e.message.slice(0, 300) : String(e).slice(0, 300),
    });
  }
}

self.onmessage = (e) => {
  rantai = rantai.then(() => tangani(e.data));
};
