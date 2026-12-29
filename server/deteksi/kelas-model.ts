/**
 * Pemetaan kelas model -> jenis internal dashboard, untuk model COCO 80 kelas maupun model hasil fine-tune
 * dengan kelas sendiri ([1, 4+nc, N], nc != 80).
 *
 * Id internal (angka di kolom kelas keluaran mesin, dipetakan ke nama lewat `KELAS_NAMA`): mobil 2, motor 3,
 * bus 5, truk 7 (sama dengan id COCO, jalur lama tidak berubah), sepeda 1, becak 100, bentor 101.
 *
 * Sumber nama kelas model (urutan prioritas): metadata ONNX `names` (ditulis Ultralytics saat ekspor), env
 * `DETEKSI_KELAS` (daftar dipisah koma menurut indeks, mis. `motor,mobil,bus,truk`), lalu urutan rencana bila
 * jumlah kelas cocok (4 = motor,mobil,bus,truk; 7 = + sepeda,becak,bentor). nc = 80 selalu jalur COCO lama.
 */
import { readFileSync } from 'node:fs';

export const KELAS_NAMA: Readonly<Record<number, string>> = {
  1: 'sepeda',
  2: 'mobil',
  3: 'motor',
  5: 'bus',
  7: 'truk',
  100: 'becak',
  101: 'bentor',
};

/** Jenis internal COCO lama (kesetaraan 3e): hanya 4 kelas ini. */
export const KELAS_COCO: Readonly<Record<number, string>> = {
  2: 'mobil',
  3: 'motor',
  5: 'bus',
  7: 'truk',
};

const NAMA_KE_ID: Readonly<Record<string, number>> = Object.fromEntries(
  Object.entries(KELAS_NAMA).map(([id, nama]) => [nama, Number(id)]),
);

/** Urutan kelas rencana (eksperimen 0 hanya 4 pertama). */
export const URUTAN_RENCANA = [
  'motor',
  'mobil',
  'bus',
  'truk',
  'sepeda',
  'becak',
  'bentor',
] as const;

/** indeks kelas model -> id internal. Kelas tak dikenal tidak ada di peta (diabaikan). */
export type PetaKelas = ReadonlyMap<number, number>;

export const PETA_COCO: PetaKelas = new Map([
  [2, 2],
  [3, 3],
  [5, 5],
  [7, 7],
]);

export interface HasilPeta {
  peta: PetaKelas;
  /** Nama kelas model yang tidak dikenal (diabaikan); untuk peringatan log. */
  takDikenal: string[];
  sumber: 'coco' | 'metadata' | 'env' | 'rencana';
}

/** Bakukan nama: huruf kecil, spasi/garis bawah dibuang; alias bahasa Inggris COCO. */
function bakukan(nama: string): string {
  const n = nama.trim().toLowerCase();
  const alias: Record<string, string> = {
    car: 'mobil',
    motorcycle: 'motor',
    motorbike: 'motor',
    truck: 'truk',
    bicycle: 'sepeda',
  };
  return alias[n] ?? n;
}

export function petakanNama(nama: readonly string[]): {
  peta: Map<number, number>;
  takDikenal: string[];
} {
  const peta = new Map<number, number>();
  const takDikenal: string[] = [];
  nama.forEach((n, i) => {
    const id = NAMA_KE_ID[bakukan(n)];
    if (id === undefined) takDikenal.push(n.slice(0, 30));
    else peta.set(i, id);
  });
  return { peta, takDikenal };
}

/** Urai `DETEKSI_KELAS` ("motor,mobil,bus,truk"); kosong = null. */
export function kelasDariEnv(nilai: string | undefined): string[] | null {
  const v = (nilai ?? '').trim();
  if (!v) return null;
  return v.split(',').map((s) => s.trim());
}

/** Urai nilai metadata Ultralytics `names`: "{0: 'motor', 1: 'mobil'}" (repr dict Python) -> daftar menurut indeks. */
export function uraiNamaMetadata(nilai: string): string[] | null {
  const hasil: string[] = [];
  const re = /(\d+)\s*:\s*(['"])(.*?)\2/g;
  let m: RegExpExecArray | null = re.exec(nilai);
  while (m) {
    hasil[Number(m[1])] = m[3] as string;
    m = re.exec(nilai);
  }
  if (hasil.length === 0) return null;
  for (let i = 0; i < hasil.length; i++) if (hasil[i] === undefined) return null;
  return hasil;
}

/**
 * Baca `metadata_props` (ModelProto field 14: StringStringEntryProto key=1 value=2) dari berkas ONNX tanpa
 * mengurai graf (field besar dilewati lewat panjangnya). Mengembalikan peta kunci -> nilai (kosong bila gagal).
 */
export function bacaMetadataOnnx(data: Uint8Array): Record<string, string> {
  const hasil: Record<string, string> = {};
  const dec = new TextDecoder();
  const varint = (p: { i: number }): number => {
    let x = 0;
    let geser = 1;
    for (;;) {
      if (p.i >= data.length) throw new Error('akhir data');
      const b = data[p.i++] as number;
      x += (b & 0x7f) * geser;
      if (!(b & 0x80)) return x;
      geser *= 128;
    }
  };
  try {
    const p = { i: 0 };
    while (p.i < data.length) {
      const tag = varint(p);
      const field = Math.floor(tag / 8);
      const tipe = tag & 7;
      if (tipe === 0) varint(p);
      else if (tipe === 1) p.i += 8;
      else if (tipe === 5) p.i += 4;
      else if (tipe === 2) {
        const len = varint(p);
        if (field === 14) {
          const q = { i: p.i };
          const akhir = p.i + len;
          let kunci = '';
          let nilai = '';
          while (q.i < akhir) {
            const t = varint(q);
            const l = varint(q);
            const s = dec.decode(data.subarray(q.i, q.i + l));
            q.i += l;
            if (t >> 3 === 1) kunci = s;
            else if (t >> 3 === 2) nilai = s;
          }
          if (kunci) hasil[kunci] = nilai;
        }
        p.i += len;
      } else break;
    }
  } catch {
    /* berkas tidak terbaca sebagai ONNX: metadata kosong */
  }
  return hasil;
}

/** Nama kelas dari metadata ONNX (kunci `names`); null bila tidak ada. Berkas dibaca sekali saat model dimuat. */
export function namaDariBerkasOnnx(jalur: string): string[] | null {
  try {
    const m = bacaMetadataOnnx(readFileSync(jalur));
    return m.names ? uraiNamaMetadata(m.names) : null;
  } catch {
    return null;
  }
}

/**
 * Tentukan peta kelas untuk model berkeluaran 4+nc saluran. nc = 80 -> COCO lama persis (nama diabaikan).
 * Galat bila nama kelas tidak bisa ditentukan atau jumlahnya tidak sama dengan nc.
 */
export function tentukanPeta(
  nc: number,
  o: { metadata?: readonly string[] | null; env?: readonly string[] | null } = {},
): HasilPeta {
  if (nc === 80) return { peta: PETA_COCO, takDikenal: [], sumber: 'coco' };
  let nama: readonly string[] | null = null;
  let sumber: HasilPeta['sumber'] = 'metadata';
  if (o.metadata) nama = o.metadata;
  else if (o.env) {
    nama = o.env;
    sumber = 'env';
  } else if (nc === 4 || nc === 7) {
    nama = URUTAN_RENCANA.slice(0, nc);
    sumber = 'rencana';
  }
  if (!nama)
    throw new Error(
      `model berkelas ${nc} tanpa nama kelas: isi DETEKSI_KELAS (daftar dipisah koma, ${nc} nama) atau ekspor ulang ONNX dengan metadata names`,
    );
  if (nama.length !== nc)
    throw new Error(
      `jumlah nama kelas (${nama.length}, sumber ${sumber}) tidak sama dengan keluaran model (${nc})`,
    );
  const { peta, takDikenal } = petakanNama(nama);
  if (peta.size === 0) throw new Error('tidak ada kelas model yang dikenal dashboard');
  return { peta, takDikenal, sumber };
}
