/** Pembantu tes: potongan fMP4 sintetis (init + fragmen dengan penanda keyframe) tanpa ffmpeg. */
const enc = new TextEncoder();
const u32 = (n: number) =>
  new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

export function gabung(...b: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(b.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of b) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}

const kotak = (tipe: string, ...isi: Uint8Array[]) => {
  const p = gabung(...isi);
  return gabung(u32(8 + p.length), enc.encode(tipe), p);
};

/** Init segment (ftyp + moov dengan avcC). */
export const INIT_PALSU = gabung(
  kotak('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41')),
  kotak(
    'moov',
    kotak(
      'trak',
      kotak('stsd', enc.encode('avc1'), kotak('avcC', new Uint8Array([1, 0x64, 0x00, 0x1f, 0xff]))),
    ),
  ),
);

/** Fragmen (moof+mdat); `kunci` = sampel pertama sinkron (keyframe). `nomor` membedakan isi mdat. */
export function fragmenPalsu(kunci: boolean, nomor = 0): Uint8Array {
  // trun flags 0x5 = data_offset + first_sample_flags; bit 16 flag sampel = non-sinkron.
  const trun = kotak('trun', u32(0x000005), u32(1), u32(0), u32(kunci ? 0x02000000 : 0x01010000));
  const moof = kotak(
    'moof',
    kotak('mfhd', u32(0), u32(1)),
    kotak('traf', kotak('tfhd', u32(0)), trun),
  );
  return gabung(moof, kotak('mdat', new Uint8Array(20).fill(nomor % 256)));
}
