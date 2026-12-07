import { describe, expect, test } from 'bun:test';
import {
  type AksiPenanda,
  BATAS_RIWAYAT,
  keadaanAwal,
  reducerPenanda,
  type StatePenanda,
} from '../../../../app/lib/penanda/reducer';
import {
  garisTerbalik,
  type KonfigKamera,
  PARAMETER_BAWAAN,
} from '../../../../server/lalin/konfig';

function dasar(): KonfigKamera {
  return {
    versi: 1,
    kameraId: 'cam-1',
    ukuranAcuan: { lebar: 1280, tinggi: 574 },
    kaki: [
      {
        id: 'k1',
        nama: 'Timur',
        zonaAntrean: {
          id: 'z1',
          nama: 'Antrean timur',
          titik: [
            [0.5, 0.4],
            [0.8, 0.4],
            [0.8, 0.7],
            [0.5, 0.7],
          ],
        },
        garisBerhenti: {
          id: 'g1',
          nama: 'Garis timur',
          a: [0.5, 0.8],
          b: [0.8, 0.8],
          dari: [0.65, 0.7],
        },
      },
    ],
    garisLain: [],
    zonaLain: [],
    privasi: { lingkaranWajah: [] },
    parameter: PARAMETER_BAWAAN,
  };
}

const ZA = { jenis: 'zonaAntrean' as const, kakiId: 'k1' };
const jalan = (s: StatePenanda, ...a: AksiPenanda[]) => a.reduce(reducerPenanda, s);
const edit = () => jalan(keadaanAwal(dasar(), 3), { tipe: 'masukModeEdit' });

describe('reducer penanda', () => {
  test('mode lihat menolak semua ubahan', () => {
    const s = keadaanAwal(dasar());
    const n = jalan(
      s,
      { tipe: 'geserTitik', rujukan: ZA, indeks: 0, ke: [0.1, 0.1] },
      { tipe: 'tambahKaki' },
      { tipe: 'undo' },
    );
    expect(n).toBe(s);
  });

  test('ubahan sah: kotor, riwayat bertambah, galat null', () => {
    const n = jalan(edit(), { tipe: 'geserTitik', rujukan: ZA, indeks: 0, ke: [0.45, 0.35] });
    expect(n.konfig.kaki[0]!.zonaAntrean.titik[0]).toEqual([0.45, 0.35]);
    expect(n.kotor).toBe(true);
    expect(n.riwayat.lalu.length).toBe(1);
    expect(n.galat).toBeNull();
  });

  test('gagal validasi: keadaan lama + pesan, tanpa riwayat', () => {
    const s = edit();
    // titik 0 digeser menyeberang jadi bowtie
    const n = jalan(s, { tipe: 'geserTitik', rujukan: ZA, indeks: 0, ke: [0.8, 0.7] });
    expect(n.konfig).toBe(s.konfig);
    expect(n.riwayat.lalu.length).toBe(0);
    expect(n.kotor).toBe(false);
    expect(n.galat).toContain('zona');
    expect(jalan(n, { tipe: 'hapusGalat' }).galat).toBeNull();
  });

  test('gagal prakondisi operasi: pesan, keadaan sama', () => {
    const s = edit();
    const n = jalan(s, { tipe: 'hapusPenanda', rujukan: { jenis: 'garisBerhenti', kakiId: 'k1' } });
    expect(n.konfig).toBe(s.konfig);
    expect(n.galat).toContain('wajib ada');
  });

  test('nama kosong ditolak', () => {
    const n = jalan(edit(), { tipe: 'ubahNamaKaki', kakiId: 'k1', nama: '   ' });
    expect(n.galat).toContain('Nama tidak boleh kosong');
    expect(n.konfig.kaki[0]!.nama).toBe('Timur');
  });

  test('konfigurasi lama yang sudah cacat tetap bisa diubah di bagian lain', () => {
    const k = dasar();
    k.kaki[0]!.garisBerhenti.dari = [0.65, 0.8]; // tepat di garis (cacat lama)
    const s = jalan(keadaanAwal(k), { tipe: 'masukModeEdit' });
    const n = jalan(s, { tipe: 'ubahNamaKaki', kakiId: 'k1', nama: 'Baru' });
    expect(n.galat).toBeNull();
    expect(n.konfig.kaki[0]!.nama).toBe('Baru');
  });

  test('undo/redo berulang', () => {
    let s = edit();
    const asal = s.konfig;
    for (let i = 0; i < 5; i++)
      s = jalan(s, { tipe: 'geserPenanda', rujukan: ZA, dx: 0.01, dy: 0 });
    const akhir = s.konfig;
    expect(s.riwayat.lalu.length).toBe(5);
    for (let i = 0; i < 5; i++) s = jalan(s, { tipe: 'undo' });
    expect(s.konfig).toBe(asal);
    expect(s.kotor).toBe(false);
    expect(s.riwayat.depan.length).toBe(5);
    s = jalan(s, { tipe: 'undo' }); // tidak ada lagi
    expect(s.konfig).toBe(asal);
    for (let i = 0; i < 5; i++) s = jalan(s, { tipe: 'redo' });
    expect(s.konfig).toBe(akhir);
    expect(s.kotor).toBe(true);
    // ubahan baru membuang riwayat depan
    s = jalan(s, { tipe: 'undo' }, { tipe: 'geserPenanda', rujukan: ZA, dx: -0.01, dy: 0 });
    expect(s.riwayat.depan.length).toBe(0);
  });

  test('batas riwayat 100', () => {
    let s = edit();
    for (let i = 0; i < BATAS_RIWAYAT + 20; i++)
      s = jalan(s, { tipe: 'geserPenanda', rujukan: ZA, dx: i % 2 === 0 ? 0.001 : -0.001, dy: 0 });
    expect(s.riwayat.lalu.length).toBe(BATAS_RIWAYAT);
  });

  test('tandaiTersimpan, batalEdit, muatKonfig', () => {
    let s = jalan(edit(), { tipe: 'ubahNamaKaki', kakiId: 'k1', nama: 'A' });
    expect(s.kotor).toBe(true);
    s = jalan(s, { tipe: 'tandaiTersimpan', versi: 4 });
    expect(s.kotor).toBe(false);
    expect(s.versiDasar).toBe(4);
    s = jalan(s, { tipe: 'ubahNamaKaki', kakiId: 'k1', nama: 'B' });
    s = jalan(s, { tipe: 'batalEdit' });
    expect(s.konfig.kaki[0]!.nama).toBe('A');
    expect(s.mode).toBe('lihat');
    expect(s.riwayat.lalu.length).toBe(0);
    s = jalan(s, { tipe: 'muatKonfig', konfig: dasar(), versi: 9 });
    expect(s.versiDasar).toBe(9);
    expect(s.konfig.kaki[0]!.nama).toBe('Timur');
  });

  test('tambah/hapus titik, penanda, kaki lewat reducer; hapus mereset terpilih', () => {
    let s = jalan(edit(), { tipe: 'tambahTitik', rujukan: ZA, indeksSisi: 1 });
    expect(s.konfig.kaki[0]!.zonaAntrean.titik.length).toBe(5);
    s = jalan(s, { tipe: 'hapusTitik', rujukan: ZA, indeks: 2 });
    expect(s.konfig.kaki[0]!.zonaAntrean.titik.length).toBe(4);
    s = jalan(s, { tipe: 'tambahPenanda', jenis: 'zonaKeluar', kakiId: 'k1' });
    const r = { jenis: 'zonaKeluar' as const, kakiId: 'k1' };
    s = jalan(s, { tipe: 'pilih', rujukan: r }, { tipe: 'hapusPenanda', rujukan: r });
    expect(s.terpilih).toBeNull();
    s = jalan(s, { tipe: 'tambahKaki' });
    expect(s.konfig.kaki.length).toBe(2);
    s = jalan(s, { tipe: 'hapusKaki', kakiId: 'k1' });
    expect(s.konfig.kaki.length).toBe(1);
  });

  test('gantiKonfig divalidasi', () => {
    const buruk = dasar();
    buruk.kaki[0]!.zonaAntrean.titik = [
      [0.1, 0.1],
      [0.4, 0.4],
      [0.4, 0.1],
      [0.1, 0.4],
    ];
    const s = edit();
    const n = jalan(s, { tipe: 'gantiKonfig', konfig: buruk });
    expect(n.konfig).toBe(s.konfig);
    expect(n.galat).not.toBeNull();
  });

  test('balikArah: membalik garis berhenti, bisa di-undo, ditolak di mode lihat', () => {
    const awal = edit();
    expect(garisTerbalik(awal.konfig)).toEqual([]);
    const miring = jalan(awal, {
      tipe: 'geserTitik',
      rujukan: { jenis: 'garisBerhenti', kakiId: 'k1' },
      indeks: 2,
      ke: [0.65, 0.95],
    });
    expect(garisTerbalik(miring.konfig)).toHaveLength(1);
    const n = jalan(miring, { tipe: 'balikArah', kakiId: 'k1', jenis: 'berhenti' });
    expect(garisTerbalik(n.konfig)).toEqual([]);
    expect(n.kotor).toBe(true);
    expect(jalan(n, { tipe: 'undo' }).konfig).toBe(miring.konfig);
    const lihat = keadaanAwal(dasar());
    expect(jalan(lihat, { tipe: 'balikArah', kakiId: 'k1', jenis: 'berhenti' })).toBe(lihat);
  });
});
