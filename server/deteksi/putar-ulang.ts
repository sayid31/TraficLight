/**
 * Putar ulang berkas video untuk alat ukur (diangkat dari `tools/kesetaraan-3e.ts`, dipakai bersama banding model
 * `server/model/banding.ts`): dekode SEKALI dengan stride tetap, jalankan satu atau lebih detektor BERURUTAN pada
 * frame yang sama, lalu rantai pelacakan yang sama dengan live (dedup -> ByteTrack -> PenyambungTrack).
 * Berbeda dari live (HLS ±5 fps, frame lama dibuang): di sini semua frame stride diproses (deterministik).
 */
import { dedupDeteksi, PenyambungTrack } from '../lalin/dedup';
import { ByteTrack, type Deteksi, KONFIG_BYTETRACK_PADAT } from '../lalin/pelacak/bytetrack';
import { KELAS_NAMA } from './kelas-model';
import type { FrameMentah, InfoSumber, SumberVideo } from './sumber';

/** Fungsi deteksi satu frame: daftar datar [x1,y1,x2,y2,skor,idKelas,...] + waktu infer (ms). */
export type FungsiDeteksi = (
  rgb: Uint8Array,
  lebar: number,
  tinggi: number,
) => Promise<{ dets: number[]; inferMs: number }>;

/** Daftar datar keluaran mesin -> deteksi berkelas nama (kelas tanpa nama dibuang), seperti pengelola live. */
export function keDeteksi(dets: readonly number[]): Deteksi[] {
  const hasil: Deteksi[] = [];
  for (let i = 0; i + 5 < dets.length; i += 6) {
    const kelas = KELAS_NAMA[dets[i + 5] as number];
    if (!kelas) continue;
    hasil.push({
      kotak: [
        dets[i] as number,
        dets[i + 1] as number,
        dets[i + 2] as number,
        dets[i + 3] as number,
      ],
      skor: dets[i + 4] as number,
      kelas,
    });
  }
  return hasil;
}

/** Rantai pelacakan live: (dedup) -> ByteTrack padat -> (PenyambungTrack). seq = nomor frame. */
export class RantaiLacak {
  private readonly pelacak = new ByteTrack(KONFIG_BYTETRACK_PADAT);
  private readonly sambung: PenyambungTrack | null;
  constructor(private readonly dedup: boolean) {
    this.sambung = dedup ? new PenyambungTrack() : null;
  }
  perbarui(dets: Deteksi[], seq: number) {
    const lacak = this.pelacak.perbarui(this.dedup ? dedupDeteksi(dets).simpan : dets, seq);
    return this.sambung ? this.sambung.perbarui(lacak, seq) : lacak;
  }
}

export interface OpsiPutarUlang {
  sumber: SumberVideo;
  /** Detektor dijalankan berurutan pada frame yang sama (urutan hasil = urutan larik). */
  detektor: readonly FungsiDeteksi[];
  /** Setelah sumber dibuka (ukuran/fps sudah diketahui), sebelum frame pertama. */
  siap?(info: InfoSumber): void | Promise<void>;
  perFrame(
    i: number,
    f: FrameMentah,
    hasil: ReadonlyArray<{ dets: number[]; inferMs: number; ms: number }>,
  ): void | Promise<void>;
  /** true = berhenti secepatnya (batal). */
  batal?(): boolean;
}

/** Dekode sekali + deteksi berurutan. Sumber selalu ditutup. Mengembalikan jumlah frame dan info sumber. */
export async function putarUlang(o: OpsiPutarUlang): Promise<{ frame: number; info: InfoSumber }> {
  let i = 0;
  try {
    // Sumber yang sudah dibuka pemanggil (mis. untuk membaca ukuran lebih dulu) tidak dibuka ulang.
    if (o.sumber.info.status === 'baru') await o.sumber.buka();
    await o.siap?.(o.sumber.info);
    for await (const f of o.sumber.bingkai()) {
      if (o.batal?.()) break;
      const hasil: Array<{ dets: number[]; inferMs: number; ms: number }> = [];
      for (const d of o.detektor) {
        const t0 = performance.now();
        const r = await d(f.data, f.lebar, f.tinggi);
        hasil.push({ ...r, ms: performance.now() - t0 });
      }
      await o.perFrame(i, f, hasil);
      i++;
    }
  } finally {
    await o.sumber.tutup().catch(() => {});
  }
  return { frame: i, info: o.sumber.info };
}
