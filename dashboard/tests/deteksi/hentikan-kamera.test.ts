/**
 * `PengelolaLive.hentikanKamera` (kamera CCTV diubah/dihapus): sesi kamera itu berhenti (alasan `kamera-diubah`) atau
 * dimulai ulang dengan penonton yang sama; kamera lain dan rekaman uji tidak disentuh. Sumber/detektor palsu.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import {
  type DepPengelola,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
  type PeristiwaAuditLive,
} from '../../server/deteksi/pengelola';
import { SumberPalsu, tunggu } from '../helpers/koleksi-palsu';

class Klien implements KlienLive {
  pesan: PesanServer[] = [];
  kirim(p: PesanServer) {
    this.pesan.push(p);
  }
  tutup() {}
  tersambung() {
    return true;
  }
}

const kx: KonteksLive = { actor: { id: 'u', role: 'user' }, headers: null };
const aktif: PengelolaLive[] = [];
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
});

function rakit() {
  const audit: PeristiwaAuditLive[] = [];
  const dep: DepPengelola = {
    periksa() {},
    buatSumber: (_id, _s, fpsMaks) => ({
      sumber: new SumberPalsu(fpsMaks),
      fpsEfektif: () => fpsMaks,
      rahasia: [],
    }),
    fabrikDetektor: () => ({
      muat: async () => {},
      deteksi: async () => ({ dets: [], inferMs: 1 }),
      tutup: async () => {},
    }),
    fabrikPengode: () => ({ kode: async () => new Uint8Array([1]), tutup() {} }),
    muatPenanda: () => null,
    muatPrivasi: () => null,
    muatLatar: async () => null,
    audit: (e) => audit.push(e),
  };
  const p = new PengelolaLive(dep, { jedaStatusMs: 20, fpsMaks: 50 });
  aktif.push(p);
  return { p, audit };
}

describe('hentikanKamera', () => {
  test('tanpa sesi atau kamera lain: false, sesi tidak terganggu', async () => {
    const { p } = rakit();
    expect(await p.hentikanKamera('cam-a', false)).toBe(false);
    const k = new Klien();
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, kx);
    expect(await p.hentikanKamera('cam-lain', false)).toBe(false);
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
  });

  test('tanpa ulang: sesi berhenti dengan alasan kamera-diubah dan ditunggu', async () => {
    const { p, audit } = rakit();
    const k = new Klien();
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, kx);
    expect(await p.hentikanKamera('cam-a', false)).toBe(true);
    expect(p.aktif).toBeNull();
    expect(audit.map((e) => `${e.aksi}:${e.alasan ?? ''}`)).toEqual([
      'mulai:',
      'henti:kamera-diubah',
    ]);
  });

  test('dengan ulang: sesi baru untuk kamera yang sama dengan penonton yang sama', async () => {
    const { p, audit } = rakit();
    const k = new Klien();
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, kx);
    expect(await p.hentikanKamera('cam-a', true)).toBe(true);
    await tunggu(() => audit.filter((e) => e.aksi === 'mulai').length === 2);
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
    expect(p.jumlahPenonton).toBe(1);
  });
});
