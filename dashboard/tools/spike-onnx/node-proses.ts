// SPIKE 2c skenario B: proses Node terpisah. Protokol stdio biner:
//   masuk : [u32 panjang][u8 jenis][isi]  jenis 0 = JSON (init/tutup), 1 = frame: u32 seq,u32 w,u32 h, rgb24
//   keluar: [u32 panjang][JSON utf8]
import { Mesin } from './mesin.ts';

let mesin: Mesin | null = null;
let rantai: Promise<void> = Promise.resolve();
const rssMb = () => process.memoryUsage().rss / 1048576;

function kirim(obj: unknown): void {
  const isi = Buffer.from(JSON.stringify(obj), 'utf8');
  const kepala = Buffer.alloc(4);
  kepala.writeUInt32LE(isi.length, 0);
  process.stdout.write(Buffer.concat([kepala, isi]));
}

async function tangani(jenis: number, isi: Buffer): Promise<void> {
  let seq = -1;
  try {
    if (jenis === 0) {
      const m = JSON.parse(isi.toString('utf8'));
      if (m.t === 'init') {
        mesin = new Mesin(m.opsi);
        const info = await mesin.muat();
        kirim({ t: 'siap', ...info, runtime: `node ${process.version}` });
      } else if (m.t === 'tutup') {
        await mesin?.lepas();
        kirim({ t: 'tutup' });
        setTimeout(() => process.exit(0), 50);
      }
    } else {
      seq = isi.readUInt32LE(0);
      const w = isi.readUInt32LE(4);
      const h = isi.readUInt32LE(8);
      const rgb = new Uint8Array(isi.buffer, isi.byteOffset + 12, w * h * 3);
      const r = await mesin!.deteksi(rgb, w, h);
      kirim({ t: 'hasil', seq, ...r, rssMb: rssMb() });
    }
  } catch (e: any) {
    kirim({ t: 'galat', seq, pesan: String(e?.stack ?? e) });
  }
}

let sisa: Buffer[] = [];
let panjangSisa = 0;
let butuh = 0;
process.stdin.on('data', (potongan: Buffer) => {
  sisa.push(potongan);
  panjangSisa += potongan.length;
  while (true) {
    if (butuh === 0) {
      if (panjangSisa < 4) return;
      const semua0 = sisa.length === 1 ? sisa[0] : Buffer.concat(sisa);
      sisa = [semua0];
      butuh = 4 + semua0.readUInt32LE(0);
    }
    if (panjangSisa < butuh) return;
    const semua = sisa.length === 1 ? sisa[0] : Buffer.concat(sisa);
    const n = butuh - 4;
    butuh = 0;
    const jenis = semua[4];
    const isi = Buffer.from(semua.subarray(5, 4 + n)); // salin: aman dari buffer bersama
    const rest = semua.subarray(4 + n);
    sisa = rest.length ? [Buffer.from(rest)] : [];
    panjangSisa = rest.length;
    rantai = rantai.then(() => tangani(jenis, isi));
  }
});
process.stdin.on('end', () => process.exit(0));
