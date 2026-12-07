/**
 * Log hitung manual v1: jalur, validasi, simpan atomik, daftar. Log ada di `<LATIH_DIR>/gt/<klip>/<sid>.json`
 * (di luar `rekaman/`, jadi TIDAK ikut terhapus saat klip dihapus). Semua nama divalidasi sebelum jadi jalur.
 */
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { NamaTidakSah } from '../latih/jalur';
import { namaKlipSah } from '../latih/nama';
import { GalatHitung } from './galat';
import {
  type AwalZona,
  JENIS,
  type Kejadian,
  type LogGt,
  type PerJenis,
  type RingkasSesi,
  type SampelAntre,
  TIPE,
} from './tipe';

export const RE_SID = /^s\d{8}-\d{6}-[0-9a-f]{4}$/;
export const BATAS_BYTE_LOG = 2 * 1024 * 1024;
export const BATAS_KEJADIAN = 20000;
export const BATAS_SAMPEL = 2000;
export const BATAS_SESI_PER_KLIP = 30;

export const dirGt = (dir: string) => path.join(dir, 'gt');

function pastikanNama(klip: string, sid?: string): void {
  if (!namaKlipSah(klip)) throw new NamaTidakSah();
  if (sid !== undefined && !RE_SID.test(sid))
    throw new GalatHitung(400, 'SID_TIDAK_VALID', 'Id sesi tidak valid.');
}

export function jalurSesi(dir: string, klip: string, sid: string): string {
  pastikanNama(klip, sid);
  return path.join(dirGt(dir), klip, `${sid}.json`);
}

export function jalurBanding(dir: string, klip: string, sid: string): string {
  pastikanNama(klip, sid);
  return path.join(dirGt(dir), klip, `${sid}.banding.json`);
}

const dua = (n: number) => String(n).padStart(2, '0');

/** `sYYYYMMDD-HHMMSS-xxxx` (UTC). */
export function buatSid(ms: number): string {
  const d = new Date(ms);
  return `s${d.getUTCFullYear()}${dua(d.getUTCMonth() + 1)}${dua(d.getUTCDate())}-${dua(d.getUTCHours())}${dua(d.getUTCMinutes())}${dua(d.getUTCSeconds())}-${randomBytes(2).toString('hex')}`;
}

export function tulisJsonAtomik(jalur: string, isi: unknown): void {
  mkdirSync(path.dirname(jalur), { recursive: true });
  const tmp = `${jalur}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(isi));
    renameSync(tmp, jalur);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

const tidakSah = (pesan: string) =>
  new GalatHitung(400, 'LOG_TIDAK_VALID', `Log tidak valid: ${pesan}`);

const obj = (v: unknown, nama: string): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v))
    throw tidakSah(`${nama} bukan objek`);
  return v as Record<string, unknown>;
};
const angka = (v: unknown, nama: string, min: number, maks: number): number => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > maks)
    throw tidakSah(`${nama} di luar rentang`);
  return v;
};
const bulat = (v: unknown, nama: string, min: number, maks: number): number => {
  const n = angka(v, nama, min, maks);
  if (!Number.isInteger(n)) throw tidakSah(`${nama} harus bilangan bulat`);
  return n;
};
const teks = (v: unknown, nama: string, maks: number): string => {
  if (typeof v !== 'string' || v.length > maks) throw tidakSah(`${nama} bukan teks (maks ${maks})`);
  return v;
};

/**
 * Validasi bentuk log yang dikirim klien (atau dibaca dari disk). `klip` dan `sid` WAJIB sama dengan jalur.
 * Mengembalikan salinan bersih (field tak dikenal dibuang). `revisi`, `dibuat`, `diubah`, `selesai` diatur server
 * oleh pemanggil.
 */
export function validasiLog(mentah: unknown, klip: string, sid: string): LogGt {
  const o = obj(mentah, 'log');
  if (o.versi !== 1) throw tidakSah('versi harus 1');
  if (o.klip !== klip) throw tidakSah('klip tidak cocok dengan jalur');
  if (o.sid !== sid) throw tidakSah('sid tidak cocok dengan jalur');
  if (o.jenis !== 'utama' && o.jenis !== 'ulang') throw tidakSah('jenis harus utama atau ulang');
  if (o.sumberWaktu !== 'rvfc' && o.sumberWaktu !== 'currentTime')
    throw tidakSah('sumberWaktu harus rvfc atau currentTime');
  const ki = obj(o.klipInfo, 'klipInfo');
  const klipInfo = {
    fps: angka(ki.fps, 'klipInfo.fps', 0.001, 1000),
    lebar: bulat(ki.lebar, 'klipInfo.lebar', 1, 20000),
    tinggi: bulat(ki.tinggi, 'klipInfo.tinggi', 1, 20000),
    durasi: angka(ki.durasi, 'klipInfo.durasi', 0.001, 86400),
  };
  let penanda: LogGt['penanda'] = null;
  if (o.penanda !== null && o.penanda !== undefined) {
    const p = obj(o.penanda, 'penanda');
    penanda = {
      kameraId: teks(p.kameraId, 'penanda.kameraId', 120),
      nomor: bulat(p.nomor, 'penanda.nomor', 0, 1_000_000),
    };
  }
  if (!Array.isArray(o.kejadian)) throw tidakSah('kejadian bukan larik');
  if (o.kejadian.length > BATAS_KEJADIAN) throw tidakSah(`kejadian maksimal ${BATAS_KEJADIAN}`);
  const nomor = new Set<number>();
  const kejadian: Kejadian[] = o.kejadian.map((x, i) => {
    const e = obj(x, `kejadian[${i}]`);
    const n = bulat(e.n, `kejadian[${i}].n`, 0, 1_000_000_000);
    if (nomor.has(n)) throw tidakSah(`kejadian[${i}].n ganda`);
    nomor.add(n);
    if (!(JENIS as readonly unknown[]).includes(e.jenis)) throw tidakSah(`kejadian[${i}].jenis`);
    if (!(TIPE as readonly unknown[]).includes(e.tipe)) throw tidakSah(`kejadian[${i}].tipe`);
    const hasil: Kejadian = {
      n,
      t: angka(e.t, `kejadian[${i}].t`, 0, 86400),
      jenis: e.jenis as Kejadian['jenis'],
      tipe: e.tipe as Kejadian['tipe'],
      kecepatan: angka(e.kecepatan, `kejadian[${i}].kecepatan`, 0.01, 16),
    };
    if (e.catatan !== undefined && e.catatan !== '')
      hasil.catatan = teks(e.catatan, `kejadian[${i}].catatan`, 500);
    return hasil;
  });
  if (!Array.isArray(o.sampelAntre)) throw tidakSah('sampelAntre bukan larik');
  if (o.sampelAntre.length > BATAS_SAMPEL) throw tidakSah(`sampelAntre maksimal ${BATAS_SAMPEL}`);
  const sampelAntre: SampelAntre[] = o.sampelAntre.map((x, i) => {
    const s = obj(x, `sampelAntre[${i}]`);
    const pj = obj(s.perJenis, `sampelAntre[${i}].perJenis`);
    const perJenis = {} as PerJenis;
    for (const j of JENIS)
      perJenis[j] = bulat(pj[j] ?? 0, `sampelAntre[${i}].perJenis.${j}`, 0, 100000);
    const hasil: SampelAntre = {
      menit: bulat(s.menit, `sampelAntre[${i}].menit`, 0, 1440),
      t: angka(s.t, `sampelAntre[${i}].t`, 0, 86400),
      perJenis,
    };
    if (s.catatan !== undefined && s.catatan !== '')
      hasil.catatan = teks(s.catatan, `sampelAntre[${i}].catatan`, 500);
    if (s.otomatis !== undefined) {
      if (typeof s.otomatis !== 'boolean')
        throw tidakSah(`sampelAntre[${i}].otomatis bukan boolean`);
      if (s.otomatis) hasil.otomatis = true;
    }
    return hasil;
  });
  let awalZona: AwalZona | undefined;
  if (o.awalZona !== undefined && o.awalZona !== null) {
    const a = obj(o.awalZona, 'awalZona');
    const pj = obj(a.perJenis, 'awalZona.perJenis');
    const perJenis = {} as PerJenis;
    for (const j of JENIS) perJenis[j] = bulat(pj[j] ?? 0, `awalZona.perJenis.${j}`, 0, 100000);
    awalZona = { perJenis };
    if (a.dilewati !== undefined) {
      if (typeof a.dilewati !== 'boolean') throw tidakSah('awalZona.dilewati bukan boolean');
      if (a.dilewati) awalZona.dilewati = true;
    }
  }
  return {
    versi: 1,
    klip,
    sid,
    jenis: o.jenis,
    revisi: bulat(o.revisi ?? 0, 'revisi', 0, 1_000_000_000),
    sumberWaktu: o.sumberWaktu,
    klipInfo,
    penanda,
    kejadian,
    sampelAntre,
    catatanKlip: teks(o.catatanKlip ?? '', 'catatanKlip', 2000),
    ...(awalZona ? { awalZona } : {}),
  };
}

/** Baca log dari disk (null bila tak ada atau rusak). Dibaca apa adanya + validasi bentuk. */
export function bacaLog(dir: string, klip: string, sid: string): LogGt | null {
  const j = jalurSesi(dir, klip, sid);
  if (!existsSync(j)) return null;
  try {
    const mentah = JSON.parse(readFileSync(j, 'utf8')) as Record<string, unknown>;
    const v = validasiLog(mentah, klip, sid);
    return {
      ...v,
      revisi: typeof mentah.revisi === 'number' ? mentah.revisi : 0,
      ...(typeof mentah.dibuat === 'string' ? { dibuat: mentah.dibuat } : {}),
      ...(typeof mentah.diubah === 'string' ? { diubah: mentah.diubah } : {}),
      selesai: mentah.selesai === true,
    };
  } catch {
    return null;
  }
}

export function ringkasLog(l: LogGt): RingkasSesi {
  return {
    sid: l.sid,
    jenis: l.jenis,
    revisi: l.revisi,
    diubah: l.diubah ?? l.dibuat ?? '',
    selesai: l.selesai === true,
    jumlahKejadian: l.kejadian.length,
  };
}

/** Daftar sid satu klip (urut naik), dari nama berkas. */
export function daftarSid(dir: string, klip: string): string[] {
  if (!namaKlipSah(klip)) throw new NamaTidakSah();
  try {
    return readdirSync(path.join(dirGt(dir), klip))
      .filter((f) => f.endsWith('.json') && !f.endsWith('.banding.json'))
      .map((f) => f.slice(0, -5))
      .filter((s) => RE_SID.test(s))
      .sort();
  } catch {
    return [];
  }
}

export function daftarRingkas(dir: string, klip: string): RingkasSesi[] {
  const hasil: RingkasSesi[] = [];
  for (const sid of daftarSid(dir, klip)) {
    const l = bacaLog(dir, klip, sid);
    if (l) hasil.push(ringkasLog(l));
  }
  return hasil.sort((a, b) => (a.diubah < b.diubah ? 1 : a.diubah > b.diubah ? -1 : 0));
}

/** Hapus log sesi + hasil bandingnya. true bila log ada. */
export function hapusLog(dir: string, klip: string, sid: string): boolean {
  const j = jalurSesi(dir, klip, sid);
  const ada = existsSync(j);
  rmSync(j, { force: true });
  rmSync(jalurBanding(dir, klip, sid), { force: true });
  return ada;
}

/** Ukuran berkas (byte); 0 bila tak ada. */
export function ukuranBerkas(jalur: string): number {
  try {
    return statSync(jalur).size;
  } catch {
    return 0;
  }
}

/** Sapu sisa tulis atomik (`*.tmp`) di `gt/<klip>/` dari proses yang mati; dipanggil saat server mulai. */
export function sapuSisaGt(dir: string): number {
  let n = 0;
  try {
    for (const k of readdirSync(dirGt(dir))) {
      const d = path.join(dirGt(dir), k);
      let isi: string[];
      try {
        isi = readdirSync(d);
      } catch {
        continue;
      }
      for (const f of isi)
        if (f.endsWith('.tmp')) {
          rmSync(path.join(d, f), { force: true });
          n++;
        }
    }
  } catch {
    /* folder gt belum ada */
  }
  return n;
}
