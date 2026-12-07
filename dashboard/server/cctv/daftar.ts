/**
 * Daftar kamera CCTV sisi server. Sumber: `storage/cctv-pilihan.json` (hasil `tools/pilih-cctv.ts`: id, lokasi,
 * nama) dan `urlcctv.csv` (alamat; env `CCTV_CSV` menimpa jalur bawaan `../urlcctv.csv` dari folder dashboard).
 * Alamat hanya keluar lewat `urlUntuk` (dipakai modul server lain), TIDAK pernah masuk ke bentuk publik.
 * Id dicari di daftar pilihan; klien tidak pernah mengirim alamat.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { keBaris, parseCsv } from '../../tools/pilih-cctv';

export interface KameraCctv {
  id: string;
  lokasi: string;
  nama: string;
}

export interface IsiDaftar {
  /** `cctv-pilihan.json` ada dan terbaca. */
  pilihanAda: boolean;
  /** Berkas CSV alamat ada. */
  csvAda: boolean;
  kamera: KameraCctv[];
}

export const ID_CCTV_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

export interface OpsiDaftar {
  jalurCsv: () => string;
  jalurPilihan: () => string;
}

export class DaftarCctv {
  private readonly o: OpsiDaftar;
  private cacheCsv: { kunci: string; peta: Map<string, string> } | null = null;

  constructor(opsi: OpsiDaftar) {
    this.o = opsi;
  }

  /** Daftar publik (tanpa alamat). */
  muat(): IsiDaftar {
    const csvAda = existsSync(this.o.jalurCsv());
    const kamera = this.bacaPilihan();
    return { pilihanAda: kamera !== null, csvAda, kamera: kamera ?? [] };
  }

  cari(id: string): KameraCctv | null {
    if (!ID_CCTV_RE.test(id)) return null;
    return this.muat().kamera.find((k) => k.id === id) ?? null;
  }

  /** RAHASIA: alamat HLS untuk id yang ada di daftar pilihan; null bila id tak dikenal atau tak ada di CSV. */
  urlUntuk(id: string): string | null {
    if (!this.cari(id)) return null;
    const url = this.petaCsv().get(id);
    return url && /^https?:\/\//i.test(url) ? url : null;
  }

  private bacaPilihan(): KameraCctv[] | null {
    const jalur = this.o.jalurPilihan();
    if (!existsSync(jalur)) return null;
    let mentah: unknown;
    try {
      mentah = JSON.parse(readFileSync(jalur, 'utf8'));
    } catch {
      return null;
    }
    const daftar = (mentah as { kamera?: unknown } | null)?.kamera;
    if (!Array.isArray(daftar)) return null;
    const lihat = new Set<string>();
    const hasil: KameraCctv[] = [];
    for (const e of daftar) {
      if (typeof e !== 'object' || e === null) continue;
      const r = e as Record<string, unknown>;
      if (typeof r.id !== 'string' || !ID_CCTV_RE.test(r.id) || lihat.has(r.id)) continue;
      lihat.add(r.id);
      hasil.push({
        id: r.id,
        lokasi: typeof r.lokasi === 'string' ? r.lokasi.slice(0, 120) : '',
        nama: typeof r.nama === 'string' ? r.nama.slice(0, 200) : '',
      });
    }
    return hasil;
  }

  /** Peta id -> alamat dari CSV; di-cache menurut waktu ubah dan ukuran berkas. */
  private petaCsv(): Map<string, string> {
    const jalur = this.o.jalurCsv();
    let kunci: string;
    try {
      const s = statSync(jalur);
      kunci = `${jalur}|${s.mtimeMs}|${s.size}`;
    } catch {
      return new Map();
    }
    if (this.cacheCsv?.kunci === kunci) return this.cacheCsv.peta;
    const peta = new Map<string, string>();
    try {
      for (const baris of parseCsv(readFileSync(jalur, 'utf8')).map(keBaris)) {
        if (baris.id && baris.url && !peta.has(baris.id)) peta.set(baris.id, baris.url);
      }
    } catch {
      return new Map();
    }
    this.cacheCsv = { kunci, peta };
    return peta;
  }
}
