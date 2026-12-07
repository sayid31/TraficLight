import { describe, expect, test } from 'bun:test';
import { BATAS_UNDO, keadaanAwalLabel, reducerLabel } from '../../app/lib/label/reducer';

const baru = (x = 0.1) => ({ kelas: 1, x1: x, y1: 0.1, x2: x + 0.1, y2: 0.2 });
const muat = reducerLabel(keadaanAwalLabel(), {
  tipe: 'muat',
  kotak: [
    { kelas: 0, cx: 0.5, cy: 0.5, w: 0.2, h: 0.2 },
    { kelas: 3, cx: 0.2, cy: 0.2, w: 0.1, h: 0.1 },
  ],
});

describe('reducer label', () => {
  test('muat: ID berurutan, bersih, tanpa undo', () => {
    expect(muat.kotak.map((k) => k.id)).toEqual([1, 2]);
    expect(muat.kotor).toBe(false);
    expect(muat.undo).toHaveLength(0);
    expect(muat.idBerikut).toBe(3);
  });
  test('tambah: terpilih, kotor, undo/redo', () => {
    const s = reducerLabel(muat, { tipe: 'tambah', kotak: baru() });
    expect(s.kotak).toHaveLength(3);
    expect(s.terpilih).toBe(3);
    expect(s.kotor).toBe(true);
    const u = reducerLabel(s, { tipe: 'undo' });
    expect(u.kotak).toHaveLength(2);
    expect(u.terpilih).toBeNull();
    const r = reducerLabel(u, { tipe: 'redo' });
    expect(r.kotak).toHaveLength(3);
  });
  test('perubahan baru mengosongkan redo', () => {
    const s = reducerLabel(muat, { tipe: 'tambah', kotak: baru() });
    const u = reducerLabel(s, { tipe: 'undo' });
    const t = reducerLabel(u, { tipe: 'hapus', id: 1 });
    expect(t.redo).toHaveLength(0);
  });
  test('hapus kotak terpilih melepas pilihan', () => {
    const s = reducerLabel(reducerLabel(muat, { tipe: 'pilih', id: 1 }), { tipe: 'hapus', id: 1 });
    expect(s.terpilih).toBeNull();
    expect(s.kotak.map((k) => k.id)).toEqual([2]);
  });
  test('ubah kelas kotak terpilih; kelas tak sah dan tanpa perubahan diabaikan', () => {
    const p = reducerLabel(muat, { tipe: 'pilih', id: 2 });
    const s = reducerLabel(p, { tipe: 'ubahKelas', kelas: 5 });
    expect(s.kotak[1]?.kelas).toBe(5);
    expect(reducerLabel(s, { tipe: 'ubahKelas', kelas: 5 })).toBe(s);
    expect(reducerLabel(s, { tipe: 'ubahKelas', kelas: 9 })).toBe(s);
    expect(reducerLabel(muat, { tipe: 'ubahKelas', kelas: 2 })).toBe(muat);
  });
  test('kelas aktif', () => {
    expect(reducerLabel(muat, { tipe: 'kelasAktif', kelas: 4 }).kelasAktif).toBe(4);
    expect(reducerLabel(muat, { tipe: 'kelasAktif', kelas: 7 }).kelasAktif).toBe(0);
  });
  test('ganti: kotak tak dikenal diabaikan', () => {
    expect(reducerLabel(muat, { tipe: 'ganti', kotak: { id: 99, ...baru() } })).toBe(muat);
    const s = reducerLabel(muat, { tipe: 'ganti', kotak: { id: 1, ...baru(0.3) } });
    expect(s.kotak[0]?.x1).toBe(0.3);
  });
  test('undo dibatasi 50', () => {
    let s = muat;
    for (let i = 0; i < 70; i++) s = reducerLabel(s, { tipe: 'tambah', kotak: baru() });
    expect(s.undo).toHaveLength(BATAS_UNDO);
  });
  test('tersimpan: hanya bersih bila revisi sama (ada perubahan sejak snapshot = tetap kotor)', () => {
    const s1 = reducerLabel(muat, { tipe: 'tambah', kotak: baru() });
    const s2 = reducerLabel(s1, { tipe: 'tambah', kotak: baru(0.5) });
    expect(reducerLabel(s2, { tipe: 'tersimpan', revisi: s1.revisi }).kotor).toBe(true);
    expect(reducerLabel(s2, { tipe: 'tersimpan', revisi: s2.revisi }).kotor).toBe(false);
  });
  test('undo setelah tersimpan menjadikan kotor lagi', () => {
    const s = reducerLabel(muat, { tipe: 'tambah', kotak: baru() });
    const b = reducerLabel(s, { tipe: 'tersimpan', revisi: s.revisi });
    expect(reducerLabel(b, { tipe: 'undo' }).kotor).toBe(true);
  });
  test('batas 500 kotak', () => {
    let s = muat;
    for (let i = 0; i < 510; i++) s = reducerLabel(s, { tipe: 'tambah', kotak: baru() });
    expect(s.kotak).toHaveLength(500);
  });
  test('revisi monoton: tersimpan basi sebelum muat tidak membersihkan edit baru', () => {
    const s1 = reducerLabel(muat, { tipe: 'tambah', kotak: baru() });
    const dimuat = reducerLabel(s1, { tipe: 'muat', kotak: [] });
    expect(dimuat.revisi).toBeGreaterThan(s1.revisi);
    const edit = reducerLabel(dimuat, { tipe: 'tambah', kotak: baru() });
    const basi = reducerLabel(edit, { tipe: 'tersimpan', revisi: s1.revisi });
    expect(basi.kotor).toBe(true);
  });
});
