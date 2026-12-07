// Sumber HLS (URL daftar putar) lewat ffmpeg. Sambung ulang bertahap; URL tidak pernah masuk log/galat.
import { type OpsiSumberFfmpeg, SumberFfmpeg } from './ffmpeg';
import type { SumberVideo } from './sumber';

export type OpsiHls = Partial<Omit<OpsiSumberFfmpeg, 'sumber' | 'jenis'>> & {
  url: string;
  /** Wajib: nama pendek (mis. id kamera) untuk log; bukan URL. */
  label: string;
};

export function Hls(o: OpsiHls): SumberVideo {
  const { url, ...sisa } = o;
  return new SumberFfmpeg({
    kebijakan: 'terbaru', // langsung: buang frame lama bila pekerja tertinggal
    sambungUlang: true, // bawaan; false hanya untuk uji VOD yang berhingga
    ...sisa,
    sumber: url,
    jenis: 'hls',
  });
}
