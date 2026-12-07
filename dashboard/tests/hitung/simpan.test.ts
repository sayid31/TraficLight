import { describe, expect, test } from 'bun:test';
import { bangunLog } from '../../app/components/hitung/useSimpanHitung';
import { keadaanAwal, reducerHitung } from '../../app/lib/hitung/kejadian';
import type { LogGt } from '../../app/lib/hitung/tipe';

const awal = {
  versi: 1,
  klip: 'k',
  sid: 's20260101-000000-abcd',
  jenis: 'utama',
  revisi: 1,
  sumberWaktu: 'rvfc',
  klipInfo: { fps: 30, lebar: 1280, tinggi: 574, durasi: 60 },
  penanda: null,
  kejadian: [],
  sampelAntre: [],
  catatanKlip: '',
} satisfies LogGt;

describe('bangunLog', () => {
  test('memakai isi state, revisi server terbaru, dan mempertahankan meta', () => {
    let s = reducerHitung(keadaanAwal(), {
      tipe: 'tambah',
      t: 3,
      jenis: 'motor',
      jenisTipe: 'masuk',
      kecepatan: 1,
    });
    s = reducerHitung(s, { tipe: 'catatanKlip', teks: 'hujan' });
    const l = bangunLog(awal, s, 7);
    expect(l.revisi).toBe(7);
    expect(l.kejadian).toHaveLength(1);
    expect(l.catatanKlip).toBe('hujan');
    expect(l.sid).toBe(awal.sid);
    expect(l.klipInfo).toEqual(awal.klipInfo);
  });
});
