/**
 * Analisis pola per jam dari `sampel_menit` (Tahap 5 plan video-mse/pola; awal A3 plan analisis). LOGIKA MURNI: tanpa
 * DB, jaringan, atau jam global (waktu disuntik lewat `sekarang`). Pemuat data: `muat-pola.ts`.
 *
 * Semua angka adalah hitungan mesin (YOLO, belum dikoreksi). Indeks macet = fungsi yang sama dengan ringkasan pantau
 * (`indeksMenit`), ambang dari `bacaAmbang` (`PANTAU_*`), EKSPERIMENTAL. PCU memakai bobot PLACEHOLDER.
 *
 * Aturan inti:
 *  - Sel = (hari lokal, jam lokal, kaki), valid bila >= 30 menit berdata (ada baris `sampel_menit`; celah bukan nol).
 *  - Arus per sel = jumlah masuk / menit berdata x 60 (kendaraan/jam). Antarhari: median (rata-rata ikut). Jam
 *    berprofil bila >= 2 hari valid. P25-P75 hanya bila >= 5 hari.
 *  - Jam lokal dihitung dengan Intl.DateTimeFormat pada zona simpang (bukan jam server).
 */
import { PCU_PLACEHOLDER } from '../lalin/mesin';
import { bacaJenis } from '../sampel/jenis';
import { AMBANG_BAWAAN, type Ambang, CELAH_MENIT_MS, indeksMenit } from '../simpang/ringkasan';

export const MENIT_SEL_MIN = 30;
export const HARI_PROFIL_MIN = 2;
export const HARI_PERSENTIL_MIN = 5;
export const JAM_PUNCAK_MIN = 6;
export const HARI_MACET_MIN = 3;
export const KOMPOSISI_MIN_KENDARAAN = 200;
export const HARI_MAKS = 90;
export const JENIS_KOMPOSISI = ['motor', 'mobil', 'bus', 'truk', 'lain'] as const;
export type JenisKomposisi = (typeof JENIS_KOMPOSISI)[number];

const HARI_MS = 86_400_000;

export interface MenitPola {
  /** Awal menit, epoch ms. */
  waktu: number;
  antreanKotakRata: number | null;
  antreanRata: number | null;
  masuk: number;
  /** null = data lama (sebelum 15 Des 2026) atau tanpa penanda. */
  masukJenis: Record<string, number> | null;
}
export interface KakiPola {
  kameraId: string;
  arah: string | null;
  nama: string | null;
  /** Urut waktu naik. */
  menit: readonly MenitPola[];
}

export interface JamProfil {
  jam: number;
  /** Kendaraan/jam (median antarhari; gabungan = jumlah median kaki); null = jam kosong. */
  arus: number | null;
  rata: number | null;
  p25: number | null;
  p75: number | null;
  /** Jumlah hari valid (gabungan: terkecil di antara kaki yang berdata). */
  jumlahHari: number;
  kakiBerdata: number;
  /** Semua kaki yang diminta berdata di jam ini. */
  penuh: boolean;
  /** PCU/jam (median) dari komposisi masuk; bobot PLACEHOLDER. null bila belum ada data jenis cukup. */
  pcu: number | null;
}
export interface JamMacet {
  jam: number;
  /** Hari valid pada jam ini (gabungan: hari yang valid di minimal satu kaki). */
  hariValid: number;
  hariMacet: number;
  /** 0..1 = hariMacet / hariValid; null bila belum ada hari valid. */
  frekuensi: number | null;
  /** Rata-rata menit macet per hari valid. */
  menitPerHari: number | null;
  jumlahEpisode: number;
  durasiMedian: number | null;
  durasiMaks: number | null;
}
export interface JamKomposisi {
  jam: number;
  /** Menit yang kolom jenisnya tidak null. */
  menitJenis: number;
  /** Total kendaraan tercatat per jenis pada menit itu. */
  total: number;
  /** Persen 0..100 per jenis; null bila total < KOMPOSISI_MIN_KENDARAAN. */
  persen: Record<JenisKomposisi, number> | null;
}
export interface JendelaJam {
  /** Jam awal (0-23) dan jam akhir eksklusif (0-23, modulo 24). */
  dari: number;
  sampai: number;
  nilai: number;
}

export interface PolaSimpang {
  zonaWaktu: string;
  labelZona: string;
  hari: number;
  mode: 'gabungan' | 'kaki';
  kameraId: string | null;
  kaki: Array<{ kameraId: string; arah: string | null; nama: string | null }>;
  cakupan: {
    jamBerdata: number;
    hariBerdata: number;
    menitBerdata: number;
    kakiDiminta: number;
    kakiBerdata: number;
    status: 'kosong' | 'sedikit' | 'cukup';
    pesan: string;
  };
  profil: JamProfil[];
  macet: JamMacet[];
  komposisi: JamKomposisi[];
  puncakArus: JendelaJam[];
  jendelaMacet: JendelaJam[];
  jenisDominan: JenisKomposisi | null;
  kalimat: string | null;
  alasanTanpaKalimat: string | null;
  ambang: Ambang & { eksperimental: true };
  catatan: string[];
}

export const CATATAN_POLA = [
  'Hitungan mesin (YOLO), belum dikoreksi; deteksi bisa kurang dari jumlah sebenarnya, terutama motor di antrean padat.',
  'Indeks macet dan ambangnya eksperimental, belum disepakati.',
  'Arus saat macet bisa tampak turun karena deteksi tertinggal, jadi profil arus dan jam macet bisa tampak bertentangan.',
  'Data hanya terkumpul saat live menyala. Data per jenis kendaraan baru ada sejak 15 Des 2026; deteksi motor dan truk bias.',
  'PCU memakai bobot placeholder (mobil 1, motor 0,25, bus 1,2, truk 1,3), bukan nilai resmi.',
];

// ---- zona waktu ----

export const ZONA_WAKTU_SAH = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] as const;

export function labelZonaWaktu(zona: string): string {
  if (zona === 'Asia/Jakarta') return 'WIB';
  if (zona === 'Asia/Makassar') return 'WITA';
  if (zona === 'Asia/Jayapura') return 'WIT';
  return zona;
}

const fmtZona = new Map<string, Intl.DateTimeFormat>();
function pemformat(zona: string): Intl.DateTimeFormat {
  let f = fmtZona.get(zona);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zona,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    });
    fmtZona.set(zona, f);
  }
  return f;
}

/** Hari lokal (YYYY-MM-DD) dan jam lokal (0-23) untuk epoch ms pada zona IANA. */
export function jamLokal(ms: number, zona: string): { hari: string; jam: number } {
  const bagian = pemformat(zona).formatToParts(new Date(ms));
  const ambil = (t: string) => bagian.find((p) => p.type === t)?.value ?? '00';
  return {
    hari: `${ambil('year')}-${ambil('month')}-${ambil('day')}`,
    jam: Number(ambil('hour')) % 24,
  };
}

// ---- statistik ----

export function persentil(urut: readonly number[], p: number): number | null {
  if (!urut.length) return null;
  const idx = (urut.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const a = urut[lo] as number;
  const b = urut[hi] as number;
  return a + (b - a) * (idx - lo);
}
export function median(xs: readonly number[]): number | null {
  return persentil(
    [...xs].sort((a, b) => a - b),
    0.5,
  );
}
const rata = (xs: readonly number[]) =>
  xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
const bulat1 = (n: number) => Math.round(n * 10) / 10;
const bulatOrNull = (n: number | null) => (n === null ? null : bulat1(n));

// ---- per kaki ----

interface Sel {
  menit: number;
  masuk: number;
  menitJenis: number;
  pcuJumlah: number;
  macetMenit: number;
}
interface Episode {
  hari: string;
  jam: number;
  menit: number;
}
interface KomposisiJamAkum {
  menitJenis: number;
  jumlah: Record<JenisKomposisi, number>;
}
interface AnalisisKaki {
  /** kunci `${hari}|${jam}` */
  sel: Map<string, Sel>;
  episode: Episode[];
  komposisi: KomposisiJamAkum[];
  menitBerdata: number;
}

const kosongJumlah = (): Record<JenisKomposisi, number> => ({
  motor: 0,
  mobil: 0,
  bus: 0,
  truk: 0,
  lain: 0,
});
const kelompokJenis = (j: string): JenisKomposisi =>
  (JENIS_KOMPOSISI as readonly string[]).includes(j) ? (j as JenisKomposisi) : 'lain';

function analisisKaki(
  k: KakiPola,
  zona: string,
  awal: number,
  akhir: number,
  a: Ambang,
): AnalisisKaki {
  const sel = new Map<string, Sel>();
  const komposisi: KomposisiJamAkum[] = Array.from({ length: 24 }, () => ({
    menitJenis: 0,
    jumlah: kosongJumlah(),
  }));
  const episode: Episode[] = [];
  const cacheJam = new Map<number, { hari: string; jam: number }>();
  const lokal = (ms: number) => {
    // Zona Indonesia berselisih jam penuh; kunci 15 menit aman untuk offset kelipatan 15 menit.
    const kunci = Math.floor(ms / 900_000);
    let v = cacheJam.get(kunci);
    if (!v) {
      v = jamLokal(ms, zona);
      cacheJam.set(kunci, v);
    }
    return v;
  };
  let menitBerdata = 0;
  let berjalan: {
    hari: string;
    jam: number;
    menit: number;
    terakhir: number;
    anggota: Sel[];
  } | null = null;
  // Episode sah hanya bila >= menitMacet menit berturut-turut. Menit macet sel dihitung dari episode sah saja (satu
  // menit di atas ambang BUKAN macet). Episode melewati batas jam: menitnya dibagi per jam (macetMenit tiap sel),
  // sedangkan durasi utuhnya dicatat sekali pada jam mulai.
  const tutup = () => {
    if (berjalan && berjalan.menit >= a.menitMacet) {
      episode.push({ hari: berjalan.hari, jam: berjalan.jam, menit: berjalan.menit });
      for (const sel of berjalan.anggota) sel.macetMenit++;
    }
    berjalan = null;
  };
  const urut = [...k.menit].sort((x, y) => x.waktu - y.waktu);
  let sebelum: number | null = null;
  for (const m of urut) {
    if (!Number.isFinite(m.waktu) || m.waktu <= awal || m.waktu > akhir) continue;
    if (sebelum === m.waktu) continue; // duplikat
    sebelum = m.waktu;
    menitBerdata++;
    const { hari, jam } = lokal(m.waktu);
    const key = `${hari}|${jam}`;
    let s = sel.get(key);
    if (!s) {
      s = { menit: 0, masuk: 0, menitJenis: 0, pcuJumlah: 0, macetMenit: 0 };
      sel.set(key, s);
    }
    s.menit++;
    s.masuk += Number.isFinite(m.masuk) ? m.masuk : 0;
    const jenis = bacaJenis(m.masukJenis);
    if (jenis) {
      s.menitJenis++;
      const kj = komposisi[jam] as KomposisiJamAkum;
      kj.menitJenis++;
      for (const [j, v] of Object.entries(jenis)) {
        kj.jumlah[kelompokJenis(j)] += v;
        s.pcuJumlah += v * (PCU_PLACEHOLDER[j] ?? 1);
      }
    }
    // Episode macet: menit berturut >= ambang macet; celah > 2 menit memutus.
    const idx = indeksMenit(m);
    const macet = idx !== null && idx >= a.macet;
    if (macet) {
      if (berjalan && m.waktu - berjalan.terakhir <= CELAH_MENIT_MS) {
        berjalan.menit++;
        berjalan.terakhir = m.waktu;
        berjalan.anggota.push(s);
      } else {
        tutup();
        berjalan = { hari, jam, menit: 1, terakhir: m.waktu, anggota: [s] };
      }
    } else tutup();
  }
  tutup();
  return { sel, episode, komposisi, menitBerdata };
}

// ---- profil per jam ----

interface ProfilKaki {
  hari: number;
  arus: number | null;
  rata: number | null;
  p25: number | null;
  p75: number | null;
  pcu: number | null;
}
function profilKaki(ak: AnalisisKaki, jam: number): ProfilKaki {
  const arus: number[] = [];
  const pcu: number[] = [];
  for (const [key, s] of ak.sel) {
    if (Number(key.split('|')[1]) !== jam || s.menit < MENIT_SEL_MIN) continue;
    arus.push((s.masuk / s.menit) * 60);
    if (s.menitJenis >= MENIT_SEL_MIN) pcu.push((s.pcuJumlah / s.menitJenis) * 60);
  }
  if (arus.length < HARI_PROFIL_MIN)
    return { hari: arus.length, arus: null, rata: null, p25: null, p75: null, pcu: null };
  const urut = [...arus].sort((x, y) => x - y);
  const punyaPersentil = arus.length >= HARI_PERSENTIL_MIN;
  return {
    hari: arus.length,
    arus: persentil(urut, 0.5),
    rata: rata(arus),
    p25: punyaPersentil ? persentil(urut, 0.25) : null,
    p75: punyaPersentil ? persentil(urut, 0.75) : null,
    pcu: pcu.length >= HARI_PROFIL_MIN ? median(pcu) : null,
  };
}

function gabungProfil(jam: number, daftar: ProfilKaki[], kakiDiminta: number): JamProfil {
  const ada = daftar.filter((p) => p.arus !== null);
  if (!ada.length)
    return {
      jam,
      arus: null,
      rata: null,
      p25: null,
      p75: null,
      jumlahHari: 0,
      kakiBerdata: 0,
      penuh: false,
      pcu: null,
    };
  const jumlah = (f: (p: ProfilKaki) => number | null) => {
    const xs = ada.map(f);
    return xs.every((x) => x !== null) ? bulat1(xs.reduce((s, x) => s + (x as number), 0)) : null;
  };
  return {
    jam,
    arus: jumlah((p) => p.arus),
    rata: jumlah((p) => p.rata),
    p25: jumlah((p) => p.p25),
    p75: jumlah((p) => p.p75),
    jumlahHari: Math.min(...ada.map((p) => p.hari)),
    kakiBerdata: ada.length,
    penuh: ada.length === kakiDiminta,
    pcu: jumlah((p) => p.pcu),
  };
}

// ---- jam macet ----

function hitungMacet(analisis: AnalisisKaki[], jam: number): JamMacet {
  const hariValid = new Set<string>();
  const menitHari = new Map<string, number>();
  const hariMacet = new Set<string>();
  const durasi: number[] = [];
  for (const ak of analisis) {
    for (const [key, s] of ak.sel) {
      const [hari, j] = key.split('|') as [string, string];
      if (Number(j) !== jam || s.menit < MENIT_SEL_MIN) continue;
      hariValid.add(hari);
      // Gabungan: menit macet terburuk antar kaki pada hari itu (bukan jumlah).
      menitHari.set(hari, Math.max(menitHari.get(hari) ?? 0, s.macetMenit));
      if (s.macetMenit > 0) hariMacet.add(hari);
    }
    // Episode dari sel tidak valid (< 30 menit berdata di jam mulai) tidak dihitung.
    for (const e of ak.episode)
      if (e.jam === jam && (ak.sel.get(`${e.hari}|${e.jam}`)?.menit ?? 0) >= MENIT_SEL_MIN)
        durasi.push(e.menit);
  }
  const n = hariValid.size;
  const hariMacetValid = [...hariMacet].filter((h) => hariValid.has(h)).length;
  return {
    jam,
    hariValid: n,
    hariMacet: hariMacetValid,
    frekuensi: n ? Math.round((hariMacetValid / n) * 1000) / 1000 : null,
    menitPerHari: n ? bulat1([...menitHari.values()].reduce((s, x) => s + x, 0) / n) : null,
    jumlahEpisode: durasi.length,
    durasiMedian: bulatOrNull(median(durasi)),
    durasiMaks: durasi.length ? Math.max(...durasi) : null,
  };
}

// ---- jendela dan kalimat ----

/** Jam berurutan (tanpa melingkar) dengan nilai >= `ambangRel` x maksimum, digabung jadi jendela, urut nilai turun. */
export function jendelaPuncak(
  nilai: ReadonlyArray<number | null>,
  ambangRel = 0.8,
  maks = 2,
): JendelaJam[] {
  const ada = nilai.filter((x): x is number => x !== null && x > 0);
  if (!ada.length) return [];
  const batas = Math.max(...ada) * ambangRel;
  const hasil: JendelaJam[] = [];
  let mulai: number | null = null;
  let puncak = 0;
  const tutup = (akhirEksklusif: number) => {
    if (mulai === null) return;
    hasil.push({ dari: mulai, sampai: akhirEksklusif % 24, nilai: puncak });
    mulai = null;
    puncak = 0;
  };
  for (let j = 0; j < 24; j++) {
    const v = nilai[j] ?? null;
    if (v !== null && v > 0 && v >= batas) {
      if (mulai === null) mulai = j;
      puncak = Math.max(puncak, v);
    } else tutup(j);
  }
  tutup(24);
  return hasil.sort((x, y) => y.nilai - x.nilai || x.dari - y.dari).slice(0, maks);
}

const dua = (n: number) => String(n).padStart(2, '0');
export const teksJendela = (j: JendelaJam) => `${dua(j.dari)} sampai ${dua(j.sampai)}`;

export function susunKalimat(p: {
  profil: JamProfil[];
  macet: JamMacet[];
  puncakArus: JendelaJam[];
  jendelaMacet: JendelaJam[];
  jenisDominan: JenisKomposisi | null;
  hariBerdata: number;
  adaEpisode: boolean;
  jamPenuh: number;
}): { kalimat: string | null; alasan: string | null } {
  const klausa: string[] = [];
  const alasan: string[] = [];
  if (p.jamPenuh >= JAM_PUNCAK_MIN && p.hariBerdata >= HARI_PROFIL_MIN && p.puncakArus.length)
    klausa.push(`Puncak arus ${p.puncakArus.map(teksJendela).join(' dan ')}`);
  else
    alasan.push(
      `puncak arus butuh minimal ${JAM_PUNCAK_MIN} jam berdata dan ${HARI_PROFIL_MIN} hari (baru ${p.jamPenuh} jam, ${p.hariBerdata} hari)`,
    );
  if (p.hariBerdata >= HARI_MACET_MIN && p.adaEpisode && p.jendelaMacet.length)
    klausa.push(
      `macet paling sering ${p.jendelaMacet.map(teksJendela).join(' dan ')} (eksperimental)`,
    );
  else if (p.hariBerdata < HARI_MACET_MIN)
    alasan.push(`jam macet butuh minimal ${HARI_MACET_MIN} hari data`);
  else if (!p.adaEpisode) alasan.push('belum ada episode macet tercatat');
  if (p.jenisDominan) klausa.push(`${p.jenisDominan} mendominasi`);
  if (!klausa.length)
    return { kalimat: null, alasan: `Belum ada kesimpulan: ${alasan.join('; ')}.` };
  const teks = klausa.join('; ');
  return { kalimat: `${teks[0]?.toUpperCase()}${teks.slice(1)}.`, alasan: null };
}

// ---- titik masuk ----

export interface OpsiPola {
  zonaWaktu: string;
  hari: number;
  sekarang: number;
  ambang?: Ambang;
  /** Isi untuk satu kaki saja (mode "kaki"); null/tidak ada = gabungan semua kaki. */
  kameraId?: string | null;
}

/** Zona IANA dikenal Intl; selain itu jatuh ke Asia/Jakarta (data DB rusak tidak boleh menjadi 500). */
export function zonaSah(zona: string): string {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zona });
    return zona;
  } catch {
    return 'Asia/Jakarta';
  }
}

export function hitungPola(semuaKaki: readonly KakiPola[], opsiAsal: OpsiPola): PolaSimpang {
  const zonaWaktu = zonaSah(opsiAsal.zonaWaktu);
  const o = { ...opsiAsal, zonaWaktu };
  const a = o.ambang ?? AMBANG_BAWAAN;
  const hari = Math.min(HARI_MAKS, Math.max(1, Math.trunc(o.hari)));
  const dipilih = o.kameraId ? semuaKaki.filter((k) => k.kameraId === o.kameraId) : [...semuaKaki];
  const akhir = o.sekarang;
  const awal = akhir - hari * HARI_MS;
  const analisis = dipilih.map((k) => analisisKaki(k, o.zonaWaktu, awal, akhir, a));

  const profil: JamProfil[] = [];
  const macet: JamMacet[] = [];
  const komposisi: JamKomposisi[] = [];
  for (let jam = 0; jam < 24; jam++) {
    profil.push(
      gabungProfil(
        jam,
        analisis.map((ak) => profilKaki(ak, jam)),
        dipilih.length,
      ),
    );
    macet.push(hitungMacet(analisis, jam));
    const jumlah = kosongJumlah();
    let menitJenis = 0;
    for (const ak of analisis) {
      const kj = ak.komposisi[jam] as KomposisiJamAkum;
      menitJenis += kj.menitJenis;
      for (const j of JENIS_KOMPOSISI) jumlah[j] += kj.jumlah[j];
    }
    const total = JENIS_KOMPOSISI.reduce((s, j) => s + jumlah[j], 0);
    const persen =
      total >= KOMPOSISI_MIN_KENDARAAN
        ? (Object.fromEntries(
            JENIS_KOMPOSISI.map((j) => [j, Math.round((jumlah[j] / total) * 1000) / 10]),
          ) as Record<JenisKomposisi, number>)
        : null;
    komposisi.push({ jam, menitJenis, total, persen });
  }

  // Jam dengan sel valid (data cukup) dan hari berdata.
  const hariBerdata = new Set<string>();
  let menitBerdata = 0;
  for (const ak of analisis) {
    menitBerdata += ak.menitBerdata;
    for (const [key, s] of ak.sel)
      if (s.menit >= MENIT_SEL_MIN) hariBerdata.add(key.split('|')[0] as string);
  }
  const jamBerdata = profil.filter((p) => p.arus !== null).length;
  const jamPenuh = profil.filter((p) => p.arus !== null && p.penuh).length;
  const kakiBerdata = analisis.filter((ak) => ak.menitBerdata > 0).length;

  const puncakArus = jendelaPuncak(profil.map((p) => (p.penuh ? p.arus : null)));
  const jendelaMacet = jendelaPuncak(
    // Jam dengan kurang dari HARI_MACET_MIN hari valid tidak dipakai (frekuensi dari 1-2 hari menyesatkan).
    macet.map((m) => (m.frekuensi !== null && m.hariValid >= HARI_MACET_MIN ? m.frekuensi : null)),
    0.8,
    2,
  );
  // Urut ulang jendela macet: frekuensi dulu, lalu arus puncak jendela itu.
  jendelaMacet.sort((x, y) => {
    if (y.nilai !== x.nilai) return y.nilai - x.nilai;
    const arusJ = (w: JendelaJam) => profil[w.dari]?.arus ?? 0;
    return arusJ(y) - arusJ(x) || x.dari - y.dari;
  });
  const adaEpisode = macet.some((m) => m.jumlahEpisode > 0);

  const totalKomp = JENIS_KOMPOSISI.map((j) => ({
    j,
    n: komposisi.reduce((s, k) => s + (k.persen ? (k.persen[j] / 100) * k.total : 0), 0),
  }));
  const totalSemua = totalKomp.reduce((s, x) => s + x.n, 0);
  const teratas = [...totalKomp].sort((x, y) => y.n - x.n)[0];
  const jenisDominan: JenisKomposisi | null =
    teratas && totalSemua >= KOMPOSISI_MIN_KENDARAAN && teratas.n / totalSemua >= 0.4
      ? teratas.j
      : null;

  const { kalimat, alasan } = susunKalimat({
    profil,
    macet,
    puncakArus,
    jendelaMacet,
    jenisDominan,
    hariBerdata: hariBerdata.size,
    adaEpisode,
    jamPenuh,
  });

  const status: PolaSimpang['cakupan']['status'] =
    jamBerdata === 0 ? 'kosong' : jamBerdata < JAM_PUNCAK_MIN ? 'sedikit' : 'cukup';
  const pesan =
    jamBerdata === 0
      ? `Belum ada jam yang punya data cukup (${hariBerdata.size} hari berdata). Data hanya terkumpul saat live menyala.`
      : `Baru ${jamBerdata} dari 24 jam punya data (${hariBerdata.size} hari). Data hanya terkumpul saat live menyala.`;

  return {
    zonaWaktu: o.zonaWaktu,
    labelZona: labelZonaWaktu(o.zonaWaktu),
    hari,
    mode: o.kameraId ? 'kaki' : 'gabungan',
    kameraId: o.kameraId ?? null,
    kaki: dipilih.map((k) => ({ kameraId: k.kameraId, arah: k.arah, nama: k.nama })),
    cakupan: {
      jamBerdata,
      hariBerdata: hariBerdata.size,
      menitBerdata,
      kakiDiminta: dipilih.length,
      kakiBerdata,
      status,
      pesan,
    },
    profil: profil.map((p) => ({
      ...p,
      arus: bulatOrNull(p.arus),
      rata: bulatOrNull(p.rata),
      p25: bulatOrNull(p.p25),
      p75: bulatOrNull(p.p75),
      pcu: bulatOrNull(p.pcu),
    })),
    macet,
    komposisi,
    puncakArus,
    jendelaMacet,
    jenisDominan,
    kalimat,
    alasanTanpaKalimat: alasan,
    ambang: { ...a, eksperimental: true },
    catatan: [
      ...CATATAN_POLA,
      ...(zonaWaktu !== opsiAsal.zonaWaktu
        ? ['Zona waktu simpang tidak dikenal; jam dihitung dengan WIB (Asia/Jakarta).']
        : []),
    ],
  };
}
