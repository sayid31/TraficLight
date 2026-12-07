import { describe, expect, test } from 'bun:test';
import {
  type KonteksPintasan,
  pintasanAktif,
  putuskanPintasan,
  spasiUntukGeser,
} from '../../app/lib/label/pintasan';
import { responsBasi, usulanDariApi } from '../../app/lib/label/pralabel';
import { keadaanAwalLabel, reducerLabel } from '../../app/lib/label/reducer';

const k = (o: Partial<KonteksPintasan>): KonteksPintasan => ({
  key: 'Enter',
  tag: 'BODY',
  dialogTerbuka: false,
  jumlahUsulan: 0,
  usulanTerpilih: null,
  kotakTerpilih: null,
  ...o,
});

describe('putuskanPintasan', () => {
  test('dialog terbuka: semua pintasan diabaikan', () => {
    expect(pintasanAktif(true)).toBe(false);
    for (const key of ['Enter', 'Delete', 'Backspace', 'Escape'])
      expect(
        putuskanPintasan(k({ key, dialogTerbuka: true, jumlahUsulan: 2, kotakTerpilih: 1 })),
      ).toBeNull();
  });
  test('Enter: terima semua / terima terpilih / abaikan bila fokus tombol atau tautan', () => {
    expect(putuskanPintasan(k({ jumlahUsulan: 3 }))).toEqual({ tipe: 'terimaSemuaUsulan' });
    expect(putuskanPintasan(k({ jumlahUsulan: 3, usulanTerpilih: 2 }))).toEqual({
      tipe: 'terimaUsulan',
    });
    expect(putuskanPintasan(k({ jumlahUsulan: 3, tag: 'BUTTON' }))).toBeNull();
    expect(putuskanPintasan(k({ jumlahUsulan: 3, tag: 'A' }))).toBeNull();
    expect(putuskanPintasan(k({ jumlahUsulan: 0 }))).toBeNull();
  });
  test('Delete: usulan terpilih didahulukan, lalu kotak terpilih', () => {
    expect(putuskanPintasan(k({ key: 'Delete', usulanTerpilih: 1, kotakTerpilih: 5 }))).toEqual({
      tipe: 'buangUsulan',
    });
    expect(putuskanPintasan(k({ key: 'Backspace', kotakTerpilih: 5 }))).toEqual({
      tipe: 'hapusKotak',
      id: 5,
    });
    expect(putuskanPintasan(k({ key: 'Delete' }))).toBeNull();
  });
  test('Esc bertahap: lepas pilihan dulu, baru buang semua usulan', () => {
    expect(putuskanPintasan(k({ key: 'Escape', jumlahUsulan: 2, usulanTerpilih: 1 }))).toEqual({
      tipe: 'lepasPilihan',
    });
    expect(putuskanPintasan(k({ key: 'Escape', jumlahUsulan: 2, kotakTerpilih: 1 }))).toEqual({
      tipe: 'lepasPilihan',
    });
    expect(putuskanPintasan(k({ key: 'Escape', jumlahUsulan: 2 }))).toEqual({
      tipe: 'buangSemuaUsulan',
    });
    expect(putuskanPintasan(k({ key: 'Escape' }))).toBeNull();
  });
  test('Spasi untuk geser tidak dipakai di tombol/tautan', () => {
    expect(spasiUntukGeser('BODY')).toBe(true);
    expect(spasiUntukGeser('BUTTON')).toBe(false);
    expect(spasiUntukGeser('A')).toBe(false);
  });
});

describe('respons pra-label basi dan undo', () => {
  test('basi bila klip atau frame berganti', () => {
    const minta = { klip: 'a_20261101-0900', frame: 'f1.jpg' };
    expect(responsBasi(minta, { klip: 'a_20261101-0900', frame: 'f1.jpg' })).toBe(false);
    expect(responsBasi(minta, { klip: 'a_20261101-0900', frame: 'f2.jpg' })).toBe(true);
    expect(responsBasi(minta, { klip: 'b_20261101-0900', frame: 'f1.jpg' })).toBe(true);
    expect(responsBasi(minta, { klip: 'a_20261101-0900', frame: null })).toBe(true);
  });
  const us = usulanDariApi(
    [
      { kelas: 0, cx: 0.3, cy: 0.3, w: 0.1, h: 0.1, skor: 0.9 },
      { kelas: 1, cx: 0.7, cy: 0.7, w: 0.1, h: 0.1, skor: 0.8 },
    ],
    1,
  );
  test('terima semua lalu undo: kotak kembali, usulan tidak dipulihkan', () => {
    const a = reducerLabel(keadaanAwalLabel(), { tipe: 'usulan', usulan: us });
    const b = reducerLabel(a, { tipe: 'terimaSemuaUsulan' });
    expect(b.kotak).toHaveLength(2);
    const c = reducerLabel(b, { tipe: 'undo' });
    expect(c.kotak).toHaveLength(0);
    expect(c.usulan).toHaveLength(0);
  });
  test('usulan dari frame lama tidak bocor ke frame baru setelah muat', () => {
    const a = reducerLabel(keadaanAwalLabel(), { tipe: 'usulan', usulan: us });
    const b = reducerLabel(a, { tipe: 'muat', kotak: [] });
    expect(b.usulan).toHaveLength(0);
    // Respons basi ditolak penjaga hook (responsBasi) sebelum sampai ke reducer; tanpa dispatch, state tetap bersih.
    expect(b.usulanTerpilih).toBeNull();
  });
});
