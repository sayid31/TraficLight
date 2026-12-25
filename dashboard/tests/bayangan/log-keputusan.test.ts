/** Log keputusan bayangan (L2): baris dari mesin, alasan, CSV, ringkasan, dan penulisan aman lewat koordinator. */
import { describe, expect, test } from 'bun:test';
import { PARAM_BAYANGAN_BAWAAN } from '../../server/bayangan/konfig';
import { type KakiMasukan, pilihanTeks, susunBayangan } from '../../server/bayangan/kontrak';
import { type DepKoordinator, KoordinatorBayangan } from '../../server/bayangan/koordinator';
import {
  type BarisKeputusan,
  barisDariMesin,
  KOLOM_CSV,
  keCsv,
  ringkas,
} from '../../server/bayangan/log-keputusan';
import { MesinBayangan, type StatusKamera } from '../../server/bayangan/mesin';

const ARAH = ['U', 'T', 'S', 'B'];
const kakiMasukan = (kamera: StatusKamera = 'sehat'): KakiMasukan[] =>
  ARAH.map((a) => ({ arah: a, kameraId: `k-${a}`, nama: null, kamera, adaPenanda: true }));

/** Jalankan mesin sampai ada `n` perpindahan; kaki Barat selalu ramai. */
function jalankan(kamera: StatusKamera, n = 1): MesinBayangan {
  // Urutan tetap: tes ini menguji teks alasan Max Pressure lama; pilih-fase di tests/bayangan/pilih-fase.test.ts.
  const m = new MesinBayangan(4, { ...PARAM_BAYANGAN_BAWAAN, urutan: 'tetap' });
  for (let t = 0; t < 600 && m.riwayat.length < n; t++)
    m.langkah({ datang: [0, 0, 0, 0.5], status: Array(4).fill(kamera) });
  return m;
}

describe('barisDariMesin', () => {
  test('null bila belum ada perpindahan', () => {
    const m = new MesinBayangan(4, PARAM_BAYANGAN_BAWAAN);
    expect(barisDariMesin('sp', 1, m, kakiMasukan(), null)).toBeNull();
  });

  test('mode timer: kamera putus -> alasan memuat alasan timer, fase dipilih = berikutnya', () => {
    const m = jalankan('putus');
    const kaki = kakiMasukan('putus');
    const b = barisDariMesin('sp', 123456, m, kaki, 'Mode timer: kamera Utara putus');
    expect(b).not.toBeNull();
    const r = b as BarisKeputusan;
    expect(r.mode).toBe('timer');
    expect(r.fasePrev).toBe('U');
    expect(r.faseDipilih).toBe('T');
    expect(r.simpangId).toBe('sp');
    expect(r.waktu).toBe(123456);
    expect(r.alasan).toContain('Timur dipilih setelah Utara');
    expect(r.alasan).toContain('Timer: hijau Utara');
    expect(r.alasan).toContain('Mode timer: kamera Utara putus');
    expect(Object.keys(r.tekanan)).toEqual(ARAH);
    expect(r.masukan.B.masukTotal).toBeGreaterThan(0);
    expect(r.masukan.B.masukPerMenit).toBeCloseTo(30, 0);
    expect(r.masukan.U.masukPerMenit).toBe(0);
  });

  test('mode max-pressure: tekanan = antrean model, alasan menyebut tekanan terbesar dan ambang', () => {
    const m = jalankan('sehat', 3);
    const semua = m.riwayat.filter((p) => p.algoritma === 'max-pressure');
    expect(semua.length).toBeGreaterThan(0);
    const b = barisDariMesin('sp', 1, m, kakiMasukan(), null) as BarisKeputusan;
    // perpindahan terakhir adalah max-pressure bila mode sudah pulih; periksa konsistensi tekanan <-> antrean
    expect(b.tekanan.B).toBeCloseTo(Math.round(m.antrean[3] * 10) / 10, 5);
    const mp = m.riwayat.find((p) => p.algoritma === 'max-pressure');
    if (!mp) throw new Error('perpindahan max-pressure tidak ditemukan');
    const teks = pilihanTeks(mp, ARAH, null);
    expect(teks).toContain('Max Pressure:');
    expect(teks).toContain('ambang');
  });

  test('pilihanTeks timer tanpa spanduk tidak menambah teks; kartu memakai pilihan terakhir', () => {
    const m = jalankan('putus');
    const p = m.riwayat[m.riwayat.length - 1];
    expect(pilihanTeks(p, ARAH, null)).not.toContain('kamera');
    const bay = susunBayangan(m, kakiMasukan('putus'), PARAM_BAYANGAN_BAWAAN);
    expect(bay.pilihan?.dari).toBe('U');
    expect(bay.pilihan?.ke).toBe('T');
    expect(bay.pilihan?.teks).toBe(pilihanTeks(p, ARAH, null));
    const awal = susunBayangan(
      new MesinBayangan(4, PARAM_BAYANGAN_BAWAAN),
      kakiMasukan(),
      PARAM_BAYANGAN_BAWAAN,
    );
    expect(awal.pilihan).toBeNull();
  });
});

const contoh = (o: Partial<BarisKeputusan> = {}): BarisKeputusan => ({
  simpangId: 'sp',
  waktu: Date.UTC(2026, 11, 25, 1, 2, 3),
  detikSimulasi: 40,
  mode: 'max-pressure',
  jenis: 'algoritma',
  fasePrev: 'U',
  faseDipilih: 'T',
  lamaHijauS: 20,
  tekanan: { U: 1, T: 3, S: 0, B: 7 },
  masukan: { U: { masukTotal: 4, masukPerMenit: 6, antrean: 1 } },
  alasan: 'Timur dipilih, "tanda kutip", koma',
  ...o,
});

describe('keCsv', () => {
  test('header Indonesia, kutip untuk koma dan kutip, satu baris per keputusan', () => {
    const csv = keCsv([contoh(), contoh({ mode: 'timer', faseDipilih: 'S' })]);
    const baris = csv.trimEnd().split('\r\n');
    expect(baris).toHaveLength(3);
    expect(baris[0]).toBe(KOLOM_CSV.join(','));
    expect(baris[0]).toContain('fase_dipilih');
    expect(baris[0]).toContain('tekanan_per_kaki_kend');
    expect(baris[1]).toContain('2026-12-25T01:02:03.000Z');
    expect(baris[1]).toContain('U=1 T=3 S=0 B=7');
    expect(baris[1]).toContain('"Timur dipilih, ""tanda kutip"", koma"');
  });

  test('tanpa baris: hanya header', () => {
    expect(keCsv([]).trimEnd()).toBe(KOLOM_CSV.join(','));
  });
});

describe('ringkas', () => {
  test('kosong: persen null', () => {
    const r = ringkas([]);
    expect(r.jumlah).toBe(0);
    expect(r.persenMode).toEqual({ maxPressure: null, timer: null });
    expect(r.pertama).toBeNull();
  });

  test('persen waktu per mode dari lama hijau, distribusi fase, pemicu', () => {
    const r = ringkas([
      contoh({ waktu: 100, mode: 'max-pressure', lamaHijauS: 30, faseDipilih: 'T' }),
      contoh({ waktu: 200, mode: 'timer', lamaHijauS: 10, faseDipilih: 'S', jenis: 'hijau_maks' }),
      contoh({ waktu: 300, mode: 'max-pressure', lamaHijauS: 20, faseDipilih: 'T' }),
    ]);
    expect(r.jumlah).toBe(3);
    expect(r.totalHijauS).toBe(60);
    expect(r.persenMode.maxPressure).toBeCloseTo(83.3, 1);
    expect(r.persenMode.timer).toBeCloseTo(16.7, 1);
    expect(r.distribusiFase.T).toEqual({ jumlah: 2, persen: 66.7 });
    expect(r.distribusiFase.S.jumlah).toBe(1);
    expect(r.pemicu).toEqual({ algoritma: 2, hijau_maks: 1, merah_maks: 0 });
    expect([r.pertama, r.terakhir]).toEqual([100, 300]);
  });
});

describe('koordinator menulis log keputusan', () => {
  function rakit(simpan: DepKoordinator['simpanKeputusan'], log: string[] = []) {
    const s = { t: 1_000_000, gagalLog: log };
    const dep: DepKoordinator = {
      aktif: () => ({ simpangId: 'sp-uji', mulai: 'm1' }),
      ambilKaki: () => ARAH.map((a) => ({ arah: a, kameraId: `k-${a}` })),
      param: () => PARAM_BAYANGAN_BAWAAN,
      sekarang: () => s.t,
      jadwal: () => () => {},
      log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
      simpanKeputusan: simpan,
    };
    const k = new KoordinatorBayangan(dep);
    const detik = (n: number) => {
      for (let i = 0; i < n; i++) {
        s.t += 1000;
        for (const a of ARAH)
          k.catat(`k-${a}`, s.t, { masuk: Math.floor((s.t / 1000) * 0.2), adaPenanda: true });
        k.tick();
      }
    };
    return { k, detik };
  }

  test('keputusan pindah fase ditulis per batch; tiap baris punya tekanan, masukan, alasan', () => {
    const batch: BarisKeputusan[][] = [];
    const { k, detik } = rakit((b) => batch.push(b));
    detik(120);
    k.hentikan();
    const semua = batch.flat();
    expect(semua.length).toBeGreaterThanOrEqual(3);
    // Batch: penulisan tiap 30 dtk (+ sisa saat berhenti), bukan per detik/frame.
    expect(batch.length).toBeLessThanOrEqual(120 / 30 + 1);
    expect(batch.some((b) => b.length > 1)).toBe(true);
    for (const b of semua) {
      expect(b.simpangId).toBe('sp-uji');
      expect(Object.keys(b.tekanan)).toEqual(ARAH);
      expect(Object.keys(b.masukan)).toEqual(ARAH);
      expect(b.alasan.length).toBeGreaterThan(10);
      expect(['max-pressure', 'timer']).toContain(b.mode);
    }
    // Detik simulasi naik dan fase mengikuti urutan U,T,S,B.
    expect(semua[0].fasePrev).toBe('U');
    expect(semua[0].faseDipilih).toBe('T');
    expect(JSON.stringify(semua)).not.toContain('http');
  });

  test('kegagalan tulis tidak melempar, dicatat tanpa isi baris, dan live lanjut', () => {
    const log: string[] = [];
    const { k, detik } = rakit(() => {
      throw new Error('disk penuh');
    }, log);
    expect(() => detik(120)).not.toThrow();
    k.hentikan();
    expect(
      log.some((l) => l.includes('gagal menulis log keputusan') && l.includes('disk penuh')),
    ).toBe(true);
    expect(log.join('\n')).not.toContain('dipilih setelah');
    expect(k.instans).toBeNull();
  });
});
