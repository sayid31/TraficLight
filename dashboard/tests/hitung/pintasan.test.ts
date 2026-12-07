import { describe, expect, test } from 'bun:test';
import {
  akhirPotongan,
  aksiCatat,
  DAFTAR_PINTASAN,
  formatWaktu,
  harusJedaPotongan,
  jedaCobaUlang,
  kecepatanBerikut,
  mulaiPotongan,
  potonganBerikut,
  putuskanTombol,
  sedangMengetikEl,
  statusPapan,
} from '../../app/lib/hitung/pintasan';

const t = (key: string, o: Partial<Parameters<typeof putuskanTombol>[0]> = {}) =>
  putuskanTombol({
    key,
    ctrl: false,
    shift: false,
    alt: false,
    tag: 'BODY',
    mengetik: false,
    dialogTerbuka: false,
    ...o,
  });

describe('pintasan hitung', () => {
  test('angka 1-7 = jenis berurutan', () => {
    expect(t('1')).toEqual({ tipe: 'catat', jenis: 'motor' });
    expect(t('2')).toEqual({ tipe: 'catat', jenis: 'mobil' });
    expect(t('7')).toEqual({ tipe: 'catat', jenis: 'bentor' });
    expect(t('8')).toBeNull();
  });
  test('mode A/S/D dan kontrol', () => {
    expect(t('a')).toEqual({ tipe: 'mode', mode: 'masuk' });
    expect(t('S')).toEqual({ tipe: 'mode', mode: 'masuk_sisi' });
    expect(t('d')).toEqual({ tipe: 'mode', mode: 'keluar' });
    expect(t(' ')).toEqual({ tipe: 'putar' });
    expect(t('k')).toEqual({ tipe: 'putar' });
    expect(t('ArrowLeft')).toEqual({ tipe: 'lompat', detik: -5 });
    expect(t('.')).toEqual({ tipe: 'frame', arah: 1 });
    expect(t('[')).toEqual({ tipe: 'kecepatan', arah: -1 });
    expect(t('n')).toEqual({ tipe: 'antre' });
  });
  test('Ctrl+Z/Y/Shift+Z/S', () => {
    expect(t('z', { ctrl: true })).toEqual({ tipe: 'undo' });
    expect(t('z', { ctrl: true, shift: true })).toEqual({ tipe: 'redo' });
    expect(t('y', { ctrl: true })).toEqual({ tipe: 'redo' });
    expect(t('s', { ctrl: true })).toEqual({ tipe: 'simpan' });
    expect(t('a', { ctrl: true })).toBeNull();
  });
  test('diabaikan saat mengetik, dialog terbuka, atau Alt; spasi diabaikan di tombol', () => {
    expect(t('1', { mengetik: true })).toBeNull();
    expect(t('1', { dialogTerbuka: true })).toBeNull();
    expect(t('1', { alt: true })).toBeNull();
    expect(t(' ', { tag: 'BUTTON' })).toBeNull();
    expect(t('1', { tag: 'BUTTON' })).toEqual({ tipe: 'catat', jenis: 'motor' });
  });
  test('kecepatan dan format waktu', () => {
    expect(kecepatanBerikut(1, 1)).toBe(1);
    expect(kecepatanBerikut(1, -1)).toBe(0.75);
    expect(kecepatanBerikut(0.25, -1)).toBe(0.1);
    expect(kecepatanBerikut(0.1, -1)).toBe(0.1);
    expect(kecepatanBerikut(0.3, 1)).toBe(1);
    expect(formatWaktu(65.34)).toBe('1:05.3');
    expect(formatWaktu(-2)).toBe('0:00.0');
  });
  test('radio/checkbox/range bukan isian teks; input teks dan contenteditable ya', () => {
    expect(sedangMengetikEl({ tag: 'INPUT', tipeInput: 'radio' })).toBe(false);
    expect(sedangMengetikEl({ tag: 'INPUT', tipeInput: 'checkbox' })).toBe(false);
    expect(sedangMengetikEl({ tag: 'INPUT', tipeInput: 'range' })).toBe(false);
    expect(sedangMengetikEl({ tag: 'INPUT', tipeInput: 'text' })).toBe(true);
    expect(sedangMengetikEl({ tag: 'INPUT' })).toBe(true);
    expect(sedangMengetikEl({ tag: 'TEXTAREA' })).toBe(true);
    expect(sedangMengetikEl({ tag: 'DIV', editable: true })).toBe(true);
    expect(sedangMengetikEl({ tag: 'BUTTON' })).toBe(false);
  });
  test('fokus di radio: angka tetap bekerja, panah/spasi dibiarkan ke kontrol', () => {
    expect(t('1', { tag: 'INPUT', tipeInput: 'radio' })).toEqual({ tipe: 'catat', jenis: 'motor' });
    expect(t('ArrowRight', { tag: 'INPUT', tipeInput: 'radio' })).toBeNull();
    expect(t(' ', { tag: 'INPUT', tipeInput: 'radio' })).toBeNull();
  });
  test('target role slider/tab diabaikan (cegah seek ganda)', () => {
    expect(t('ArrowRight', { tag: 'DIV', role: 'slider' })).toBeNull();
    expect(t('1', { tag: 'DIV', role: 'slider' })).toBeNull();
    expect(t('ArrowLeft', { tag: 'BUTTON', role: 'tab' })).toBeNull();
  });
  test('backoff coba ulang simpan', () => {
    expect(jedaCobaUlang(1)).toBe(2000);
    expect(jedaCobaUlang(2)).toBe(4000);
    expect(jedaCobaUlang(10)).toBe(30000);
  });
});

describe('pintasan baru', () => {
  test('J/L langkah 0,5 dtk, R/F potongan, ? bantuan', () => {
    expect(t('j')).toEqual({ tipe: 'lompat', detik: -0.5 });
    expect(t('L')).toEqual({ tipe: 'lompat', detik: 0.5 });
    expect(t('r')).toEqual({ tipe: 'potonganUlang' });
    expect(t('f')).toEqual({ tipe: 'potonganBerikut' });
    expect(t('?')).toEqual({ tipe: 'bantuan' });
  });
  test('mati saat mengetik atau dialog terbuka', () => {
    for (const k of ['j', 'l', 'r', 'f', '?']) {
      expect(t(k, { mengetik: true })).toBeNull();
      expect(t(k, { dialogTerbuka: true })).toBeNull();
    }
  });
  test('tiap tombol di daftar bantuan unik dan tidak bentrok antaraksi', () => {
    const peta = ['1', 'a', 's', 'd', 'k', ',', '.', '[', ']', 'n', 'j', 'l', 'r', 'f', '?'].map(
      (k) => JSON.stringify(t(k)),
    );
    expect(new Set(peta).size).toBe(peta.length);
    expect(DAFTAR_PINTASAN.length).toBeGreaterThan(10);
  });
});

describe('potongan', () => {
  test('mulai dan akhir sejajar kelipatan', () => {
    expect(mulaiPotongan(0, 5)).toBe(0);
    expect(mulaiPotongan(4.99, 5)).toBe(0);
    expect(mulaiPotongan(5, 5)).toBe(5);
    expect(mulaiPotongan(12.3, 10)).toBe(10);
    expect(akhirPotongan(10, 10, 14)).toBe(14);
    expect(akhirPotongan(0, 5, 60)).toBe(5);
  });
  test('berikut tidak melewati potongan terakhir', () => {
    expect(potonganBerikut(0, 5, 60)).toBe(5);
    expect(potonganBerikut(55, 5, 60)).toBe(55);
    expect(potonganBerikut(10, 10, 14)).toBe(10);
  });
  test('jeda di ujung dengan toleransi', () => {
    expect(harusJedaPotongan(4.9, 5)).toBe(false);
    expect(harusJedaPotongan(4.99, 5)).toBe(true);
    expect(harusJedaPotongan(5.03, 5)).toBe(true);
  });
  test('potongan 5 dtk yang melintasi detik ke-30: ujung 30 jeda, mulai 30 potongan baru', () => {
    expect(akhirPotongan(mulaiPotongan(27, 5), 5, 120)).toBe(30);
    expect(mulaiPotongan(30, 5)).toBe(30);
  });
});

describe('aksiCatat (klik sel)', () => {
  test('memakai tipe sel, bukan mode, dan waktu video', () => {
    expect(
      aksiCatat({ waktu: 12.3, durasi: 60, jenis: 'bus', tipe: 'keluar', kecepatan: 0.5 }),
    ).toEqual({
      tipe: 'tambah',
      t: 12.3,
      jenis: 'bus',
      jenisTipe: 'keluar',
      kecepatan: 0.5,
    });
  });
  test('waktu dijepit ke dalam klip', () => {
    expect(
      aksiCatat({ waktu: 99, durasi: 60, jenis: 'motor', tipe: 'masuk', kecepatan: 1 }).t,
    ).toBe(59.999);
    expect(
      aksiCatat({ waktu: -2, durasi: 60, jenis: 'motor', tipe: 'masuk', kecepatan: 1 }).t,
    ).toBe(0);
  });
});

describe('statusPapan', () => {
  test('aktif hanya bila tab Hitung, tanpa dialog, tidak mengetik', () => {
    expect(statusPapan({ tabHitung: true, dialog: false, mengetik: false }).aktif).toBe(true);
    expect(statusPapan({ tabHitung: false, dialog: false, mengetik: false }).aktif).toBe(false);
    expect(statusPapan({ tabHitung: true, dialog: true, mengetik: false }).teks).toContain(
      'dialog',
    );
    expect(statusPapan({ tabHitung: true, dialog: false, mengetik: true }).teks).toContain(
      'mengetik',
    );
  });
});
