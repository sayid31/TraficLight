// Sumber berkas video lokal lewat ffmpeg. Stride meniru `--vid-stride` Python (frame 0, N, 2N, ...).
import { type OpsiSumberFfmpeg, SumberFfmpeg } from './ffmpeg';
import type { SumberVideo } from './sumber';

export type OpsiBerkas = Partial<Omit<OpsiSumberFfmpeg, 'sumber' | 'jenis' | 'sambungUlang'>> & {
  jalur: string;
  stride?: number;
};

export function BerkasVideo(o: OpsiBerkas): SumberVideo {
  const { jalur, ...sisa } = o;
  return new SumberFfmpeg({
    label: sisa.label ?? 'berkas',
    kebijakan: 'berurutan', // berkas: jangan membuang frame, tahan ffmpeg
    ...sisa,
    sumber: jalur,
    jenis: 'berkas',
    sambungUlang: false,
  });
}
