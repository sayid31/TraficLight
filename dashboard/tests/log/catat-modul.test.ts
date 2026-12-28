import { describe, expect, test } from 'bun:test';
import { catatModul, levelUntuk } from '../../server/log/catat';

function loggerPalsu() {
  const panggilan: Array<{ level: string; meta: Record<string, unknown>; pesan: string }> = [];
  const buat = (level: string) => (meta: Record<string, unknown>, pesan: string) =>
    panggilan.push({ level, meta, pesan });
  return {
    panggilan,
    info: buat('info'),
    warn: buat('warn'),
    error: buat('error'),
  };
}

describe('levelUntuk', () => {
  test('pesan biasa = info', () => {
    expect(levelUntuk('live: sesi dimulai')).toBe('info');
    expect(levelUntuk('cctv: status hidup')).toBe('info');
  });
  test('kata kegagalan = warn', () => {
    expect(levelUntuk('live: sumber gagal')).toBe('warn');
    expect(levelUntuk('cctv: status mati (http-403)')).toBe('warn');
    expect(levelUntuk('pantau otomatis: putaran gagal')).toBe('warn');
    expect(levelUntuk('Pembuatan gambar latar ditolak')).toBe('warn');
  });
  test('galat tak terduga = error', () => {
    expect(levelUntuk('cctv: galat tak terduga')).toBe('error');
  });
  test('meta.level menang atas pesan', () => {
    expect(levelUntuk('live: sumber gagal', { level: 'info' })).toBe('info');
    expect(levelUntuk('sesi dimulai', { level: 'error' })).toBe('error');
    expect(levelUntuk('sesi dimulai', { level: 'ngawur' })).toBe('info');
  });
});

describe('catatModul', () => {
  test('memanggil level yang benar, menambah modul, dan tidak meneruskan meta.level', () => {
    const l = loggerPalsu();
    const catat = catatModul(l as never, 'live');
    catat('live: sumber gagal', { kameraId: 'c1', level: 'error' });
    catat('live: sesi dimulai');
    expect(l.panggilan).toEqual([
      { level: 'error', meta: { modul: 'live', kameraId: 'c1' }, pesan: 'live: sumber gagal' },
      { level: 'info', meta: { modul: 'live' }, pesan: 'live: sesi dimulai' },
    ]);
  });

  test('tanpa modul: meta apa adanya', () => {
    const l = loggerPalsu();
    catatModul(l as never)('x gagal', { a: 1 });
    expect(l.panggilan[0]).toEqual({ level: 'warn', meta: { a: 1 }, pesan: 'x gagal' });
  });
});
