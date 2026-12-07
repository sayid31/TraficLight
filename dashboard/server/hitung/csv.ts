/**
 * `gtKeCsv`: log hitung manual -> `ground_truth.csv` (format `latih/PANDUAN.md` bagian B):
 * `klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan`. Murni (tanpa berkas).
 *  - `menit = floor(t/60)`, `t` dijepit ke [0, durasi); semua 7 jenis tiap menit dengan nol eksplisit.
 *  - `antre` dari sampel detik ke-30 (kosong bila menit tidak disampel). Menit terakhir parsial (klip berakhir di
 *    tengah menit, aturan `ringkasMenit`) diberi catatan; antre tetap diisi bila ada sampelnya.
 *  - Kolom `catatan`: catatan sampel antre menit itu, penanda parsial, dan (menit 0, motor) catatan klip, dipisah `; `.
 */
import { JENIS, type LogGt } from './tipe';

const selCsv = (v: string | number | null): string => {
  if (v === null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export const HEADER_CSV_GT = 'klip,menit,jenis,masuk,masuk_sisi,keluar,antre,catatan';

/** Jepit t ke [0, durasi) (durasi tak valid: hanya batas bawah). */
export function jepitWaktu(t: number, durasi: number): number {
  const bawah = Math.max(0, Number.isFinite(t) ? t : 0);
  return durasi > 0 ? Math.min(bawah, Math.max(0, durasi - 0.001)) : bawah;
}

export function gtKeCsv(log: LogGt): string {
  const durasi = log.klipInfo.durasi;
  const menitDari = (t: number) => Math.floor(jepitWaktu(t, durasi) / 60);
  let jumlahMenit = Math.max(1, Math.ceil(durasi / 60));
  for (const s of log.sampelAntre) jumlahMenit = Math.max(jumlahMenit, s.menit + 1);
  const hitung = new Map<string, number>();
  for (const e of log.kejadian) {
    const k = `${menitDari(e.t)}|${e.jenis}|${e.tipe}`;
    hitung.set(k, (hitung.get(k) ?? 0) + 1);
  }
  const sampel = new Map<number, (typeof log.sampelAntre)[number]>();
  for (const s of log.sampelAntre) {
    const lama = sampel.get(s.menit);
    if (!lama || s.t >= lama.t) sampel.set(s.menit, s);
  }
  const baris = [HEADER_CSV_GT];
  for (let m = 0; m < jumlahMenit; m++) {
    const parsial = durasi < (m + 1) * 60 - 1;
    const s = sampel.get(m);
    for (const j of JENIS) {
      const n = (tipe: string) => hitung.get(`${m}|${j}|${tipe}`) ?? 0;
      const catatan: string[] = [];
      if (m === 0 && j === JENIS[0] && log.catatanKlip.trim())
        catatan.push(`klip: ${log.catatanKlip.trim()}`);
      if (j === JENIS[0] && s?.catatan?.trim()) catatan.push(`antre: ${s.catatan.trim()}`);
      if (j === JENIS[0] && parsial) catatan.push('menit parsial (klip berakhir di tengah menit)');
      baris.push(
        [
          log.klip,
          m,
          j,
          n('masuk'),
          n('masuk_sisi'),
          n('keluar'),
          s ? s.perJenis[j] : null,
          catatan.join('; '),
        ]
          .map(selCsv)
          .join(','),
      );
    }
  }
  return `${baris.join('\n')}\n`;
}
