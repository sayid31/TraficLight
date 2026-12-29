/**
 * Kontrak keluaran lampu bayangan untuk `GET /api/app/simpang/:id/pantau` (bagian `bayangan`) + penyusunnya
 * (logika murni). Salinan tipe di klien: `app/lib/simpang/bayangan.ts` (klien tidak mengimpor server).
 * Teks keputusan disusun di sini dari keputusan terstruktur (mesin tidak membuat teks).
 */
import {
  type AlasanPindah,
  type Keputusan,
  type MesinBayangan,
  type ModeBayangan,
  type ParamBayangan,
  type Perpindahan,
  rencanaTimer,
  type StatusKamera,
  type Tahap,
  type WarnaLampu,
} from './mesin';

export const LABEL_SIMULASI = 'SIMULASI, bukan lampu sebenarnya';

export const NAMA_ARAH_BAYANGAN: Record<string, string> = {
  U: 'Utara',
  T: 'Timur',
  S: 'Selatan',
  B: 'Barat',
};

export type SumberKaki = 'kamera' | 'tanpa-data';

export interface KakiBayangan {
  arah: string;
  kameraId: string;
  nama: string | null;
  lampu: WarnaLampu;
  lamaS: number;
  sisaMinS: number;
  sisaMaksS: number;
  /** Kedatangan 60 detik terakhir dari kamera (kendaraan, hitungan mesin); null bila jendela belum ada. */
  datangPerMenit: number | null;
  datangTotal: number;
  /** Antrean MODEL (kendaraan), bukan antrean yang terlihat di kamera. */
  antreanModel: number;
  sumber: SumberKaki;
  kamera: StatusKamera;
  /** Alasan "tanpa data" / kamera tidak sehat (teks Indonesia), atau null. */
  alasan: string | null;
}

export interface BayanganPantau {
  aktif: boolean;
  /** Alasan tidak aktif, atau null. */
  alasan: string | null;
  label: typeof LABEL_SIMULASI;
  algoritma: 'max-pressure';
  /** Detik simulasi sejak instans dimulai (tick 1 Hz). */
  detik: number;
  mode: ModeBayangan | null;
  /** Mode yang akan berlaku di batas fase berikut bila berbeda dari `mode`. */
  modeBerikut: ModeBayangan | null;
  /** Teks spanduk mode timer, atau null. */
  spanduk: string | null;
  sehatBeruntunS: number;
  tahap: Tahap | null;
  faseArah: string | null;
  satuan: 'kendaraan';
  catatan: string[];
  param: {
    hijauMinS: number;
    hijauMaksS: number;
    kuningS: number;
    semuaMerahS: number;
    intervalKeputusanS: number;
    merahMaksS: number;
    ambangMp: number;
    timerHijauS: number;
    arusJenuhKendJam: number;
    hilangAwalS: number;
    putusS: number;
    pulihS: number;
  } | null;
  keputusan: { detik: number; teks: string } | null;
  /** Pilihan fase terakhir (perpindahan terakhir) beserta alasannya; opsional (klien lama mengabaikan). */
  pilihan?: { detik: number; dari: string; ke: string; mode: ModeBayangan; teks: string } | null;
  riwayat: Array<{
    detik: number;
    arah: string;
    lamaHijauS: number;
    /** Mode yang benar-benar memutuskan hijau ini (timer = waktu tetap). */
    mode: ModeBayangan;
    algoritma: 'max-pressure' | 'waktu-tetap';
    alasan: string;
  }>;
  kaki: KakiBayangan[];
}

export function bayanganMati(alasan: string): BayanganPantau {
  return {
    aktif: false,
    alasan,
    label: LABEL_SIMULASI,
    algoritma: 'max-pressure',
    detik: 0,
    mode: null,
    modeBerikut: null,
    spanduk: null,
    sehatBeruntunS: 0,
    tahap: null,
    faseArah: null,
    satuan: 'kendaraan',
    catatan: [],
    param: null,
    keputusan: null,
    pilihan: null,
    riwayat: [],
    kaki: [],
  };
}

const fmt1 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
const bulat1 = (v: number) => Math.round(v * 10) / 10;
const namaArah = (a: string | undefined) => (a ? (NAMA_ARAH_BAYANGAN[a] ?? a) : '?');

export function teksKeputusan(k: Keputusan, arah: string[]): string {
  const n = (i: number) => namaArah(arah[i]);
  if (k.algoritma === 'waktu-tetap')
    return `Timer: hijau ${n(k.fase)} ${fmt1.format(k.lamaHijau)} dtk ${k.pindah ? '>=' : '<'} rencana ${fmt1.format(k.rencana)} dtk -> ${k.pindah ? 'pindah' : 'pertahankan'}`;
  if (k.aturan === 'satu-kaki' || k.jMaks === null)
    return `Max Pressure: hanya satu kaki (${n(k.fase)}) -> pertahankan`;
  if (k.ke !== undefined) {
    const t = (i: number) => fmt1.format(k.tekanan[i]);
    if (k.aturan === 'pengaman-tunggu')
      return `Pengaman tunggu: ${n(k.ke)} menunggu ${fmt1.format(k.lamaS ?? 0)} dtk`;
    if (k.aturan === 'hijau-maks')
      return `Hijau maksimum ${fmt1.format(k.lamaS ?? 0)} dtk, pindah ke ${n(k.ke)}`;
    if (k.aturan === 'hijau-kosong')
      return `${n(k.ke)} dipilih: hijau ${n(k.fase)} kosong, ${n(k.ke)} berisi ${t(k.ke)}`;
    if (k.aturan === 'tekanan')
      return `${n(k.ke)} dipilih: tekanan ${t(k.ke)} lawan ${n(k.fase)} ${t(k.fase)}`;
    return `${n(k.fase)} dipertahankan: tekanan ${t(k.fase)} lawan ${n(k.jMaks)} ${t(k.jMaks)} (ambang ${fmt1.format(k.ambang)})`;
  }
  const dasar =
    `Max Pressure: ${n(k.fase)} ${fmt1.format(k.tekanan[k.fase])} vs terbesar lain ${n(k.jMaks)} ` +
    `${fmt1.format(k.tekanan[k.jMaks])} kend, selisih ${fmt1.format(k.selisih)}, ambang ${fmt1.format(k.ambang)}`;
  if (k.aturan === 'hijau-kosong') return `${dasar}; hijau kosong, kaki lain berisi -> pindah`;
  return `${dasar} -> ${k.pindah ? 'pindah' : 'pertahankan'}`;
}

export function teksAlasanPindah(a: AlasanPindah, arah: string[]): string {
  if (a.jenis === 'hijau_maks') return 'hijau maksimum tercapai';
  if (a.jenis === 'merah_maks')
    return `merah terlama (${namaArah(arah[a.kaki])} hampir melewati batas)`;
  return teksKeputusan(a.keputusan, arah);
}

/**
 * Alasan pilihan fase satu kalimat dari satu perpindahan (dipakai log keputusan dan kartu Lampu), mis.
 * "Selatan dipilih setelah Timur: Max Pressure: Timur 1 vs terbesar Barat 7 kend, ...". Di mode timer ditambah
 * alasan timer (spanduk) bila diberikan.
 */
export function pilihanTeks(p: Perpindahan, arah: string[], spanduk: string | null): string {
  const n = (i: number) => namaArah(arah[i]);
  const kep = p.alasan.jenis === 'algoritma' ? p.alasan.keputusan : null;
  // Mode 'tekanan': teks keputusan sudah menyebut fase pilihan dan alasannya.
  if (kep?.algoritma === 'max-pressure' && kep.ke !== undefined) return teksKeputusan(kep, arah);
  const dasar = `${n(p.ke)} dipilih setelah ${n(p.fase)}: ${teksAlasanPindah(p.alasan, arah)}`;
  return p.algoritma === 'waktu-tetap' && spanduk ? `${dasar}. ${spanduk}` : dasar;
}

export interface KakiMasukan {
  arah: string;
  kameraId: string;
  nama: string | null;
  kamera: StatusKamera;
  /** Kamera mengirim hitungan dengan penanda (garis/zona). null = belum ada sampel sama sekali. */
  adaPenanda: boolean | null;
  /** Bila `kamera === 'dilewati'`: alasan singkat, mis. "batas kamera server 1". */
  alasanDilewati?: string | null;
}

/** Mode yang berlaku untuk hijau berjalan: timer begitu target timer (langsung), MP hanya bila keduanya MP. */
export function modeEfektif(m: MesinBayangan): ModeBayangan {
  return m.mode.mode === 'max-pressure' && m.mode.target === 'max-pressure'
    ? 'max-pressure'
    : 'timer';
}

export function teksSpanduk(m: MesinBayangan, kaki: KakiMasukan[]): string | null {
  const { target, sehatBeruntun, tidakSehat } = m.mode;
  const daftar = (st: StatusKamera) =>
    tidakSehat.filter((i) => kaki[i]?.kamera === st).map((i) => namaArah(kaki[i]?.arah));
  const putus = daftar('putus');
  const belum = daftar('belum');
  const bagian: string[] = [];
  if (putus.length) bagian.push(`kamera ${putus.join(', ')} putus`);
  // Kaki yang tidak dijalankan koleksi live, dikelompokkan per alasan.
  const perAlasan = new Map<string, string[]>();
  for (const i of tidakSehat) {
    const k = kaki[i];
    if (k?.kamera !== 'dilewati') continue;
    const al = k.alasanDilewati ?? 'tidak dijalankan live';
    perAlasan.set(al, [...(perAlasan.get(al) ?? []), namaArah(k.arah)]);
  }
  for (const [al, arah] of perAlasan)
    bagian.push(`kamera ${arah.join(', ')} tidak dijalankan: ${al}; Max Pressure butuh semua kaki`);
  if (belum.length) bagian.push(`menunggu kamera ${belum.join(', ')} tersambung`);
  if (modeEfektif(m) === 'timer') {
    if (bagian.length) return `Mode timer: ${bagian.join('; ')}`;
    if (target === 'max-pressure')
      return 'Mode timer: semua kamera sehat, kembali ke Max Pressure di pergantian fase berikut';
    return `Mode timer: semua kamera sehat ${sehatBeruntun}/${m.p.pulihS} dtk berturut-turut sebelum kembali ke Max Pressure`;
  }
  return null;
}

export const CATATAN_BAYANGAN = [
  'Simulasi bayangan: tidak mengendalikan lampu sebenarnya. Lampu asli di video bisa berbeda.',
  'Masukan = kendaraan yang datang (masuk) per kaki dari kamera live; antrean dibentuk model (kedatangan dikurangi pelepasan saat hijau), bukan antrean yang terlihat di kamera.',
  'Satuan kendaraan (PCU menyusul). Arus kamera = hitungan mesin (bisa lebih rendah dari kenyataan), bukan akurasi.',
  'Kaki tanpa data (tanpa penanda atau belum ada sampel) dianggap tanpa kedatangan.',
];

function alasanKaki(k: KakiMasukan, putusS: number): string | null {
  if (k.kamera === 'putus') return `Kamera putus (tidak ada frame > ${putusS} dtk).`;
  if (k.kamera === 'belum') return 'Kamera belum mengirim frame.';
  if (k.kamera === 'dilewati')
    return `Tidak dijalankan: ${k.alasanDilewati ?? 'tidak ikut live simpang'}. Max Pressure butuh semua kaki, jadi simpang memakai timer.`;
  if (k.adaPenanda === false)
    return 'Kamera tanpa penanda (garis/zona), kedatangan tidak dihitung.';
  if (k.adaPenanda === null) return 'Belum ada sampel dari kamera.';
  return null;
}

function pilihanTerakhir(m: MesinBayangan, arah: string[]): BayanganPantau['pilihan'] {
  const p = m.riwayat[m.riwayat.length - 1];
  if (!p) return null;
  return {
    detik: p.detik,
    dari: arah[p.fase] ?? '?',
    ke: arah[p.ke] ?? '?',
    mode: p.algoritma === 'max-pressure' ? 'max-pressure' : 'timer',
    // Alasan timer (kamera putus, dst.) tampil terpisah di spanduk kartu; di sini hanya alasan perpindahan.
    teks: pilihanTeks(p, arah, null),
  };
}

export function susunBayangan(
  m: MesinBayangan,
  kaki: KakiMasukan[],
  p: ParamBayangan,
): BayanganPantau {
  const arah = kaki.map((k) => k.arah);
  const sisa = m.sisa();
  const kep = m.keputusanTerakhir;
  return {
    aktif: true,
    alasan: null,
    label: LABEL_SIMULASI,
    algoritma: 'max-pressure',
    detik: m.detik,
    mode: modeEfektif(m),
    modeBerikut: modeEfektif(m) !== m.mode.target ? m.mode.target : null,
    spanduk: teksSpanduk(m, kaki),
    sehatBeruntunS: m.mode.sehatBeruntun,
    tahap: m.lampu.tahap,
    faseArah: arah[m.lampu.fase] ?? null,
    satuan: 'kendaraan',
    catatan: CATATAN_BAYANGAN,
    param: {
      hijauMinS: p.lampu.hijauMin,
      hijauMaksS: p.lampu.hijauMaks,
      kuningS: p.lampu.kuning,
      semuaMerahS: p.lampu.semuaMerah,
      intervalKeputusanS: p.lampu.intervalKeputusan,
      merahMaksS: p.lampu.merahMaks,
      ambangMp: p.mp.ambang,
      timerHijauS: rencanaTimer(p),
      arusJenuhKendJam: p.antrean.arusJenuhKendJam,
      hilangAwalS: p.antrean.hilangAwalS,
      putusS: p.putusS,
      pulihS: p.pulihS,
    },
    keputusan: kep ? { detik: kep.detik, teks: teksKeputusan(kep.keputusan, arah) } : null,
    pilihan: pilihanTerakhir(m, arah),
    riwayat: m.riwayat
      .slice(-10)
      .reverse()
      .map((r) => ({
        detik: r.detik,
        arah: arah[r.fase] ?? '?',
        lamaHijauS: r.lamaHijau,
        mode: r.algoritma === 'max-pressure' ? ('max-pressure' as const) : ('timer' as const),
        algoritma: r.algoritma,
        alasan: teksAlasanPindah(r.alasan, arah),
      })),
    kaki: kaki.map((k, i) => {
      const w = m.datangJendela(i);
      const s = sisa[i];
      const berdata = k.kamera === 'sehat' && k.adaPenanda === true;
      return {
        arah: k.arah,
        kameraId: k.kameraId,
        nama: k.nama,
        lampu: s.warna,
        lamaS: bulat1(s.lamaS),
        sisaMinS: bulat1(s.sisaMinS),
        sisaMaksS: bulat1(s.sisaMaksS),
        datangPerMenit:
          w.detik > 0 && k.adaPenanda === true ? bulat1((w.jumlah * 60) / w.detik) : null,
        datangTotal: bulat1(m.datangTotal[i]),
        antreanModel: bulat1(m.antrean[i]),
        sumber: berdata ? 'kamera' : 'tanpa-data',
        kamera: k.kamera,
        alasan: alasanKaki(k, p.putusS),
      };
    }),
  };
}
