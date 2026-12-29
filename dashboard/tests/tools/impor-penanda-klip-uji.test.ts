/**
 * Alat impor penanda `klip-uji` (C(2)). Basis data = SQLite sementara dari tests/preload.ts; kameraId unik per
 * berkas supaya tidak bertabrakan dengan tes lain yang memakai `klip-uji`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '../../server/db';
import { auditLog, penandaVersi } from '../../server/db/schema';
import { keKonfigPython } from '../../server/lalin/konfig';
import { riwayat, versiAktif } from '../../server/penanda/layanan';
import {
  bangunKonfigKlipUji,
  CATATAN_IMPOR,
  imporPenanda,
  JALUR_CONFIG_BAWAAN,
} from '../../tools/impor-penanda-klip-uji';

const ID = `impor-uji-${Math.random().toString(36).slice(2, 8)}`;
const TEKS = readFileSync(
  path.join(import.meta.dir, '..', 'fixtures', 'lalin', 'config.json'),
  'utf8',
);

afterAll(() => {
  db.delete(penandaVersi).where(eq(penandaVersi.kameraId, ID)).run();
  db.delete(auditLog).where(eq(auditLog.targetId, ID)).run();
});

describe('impor penanda klip-uji dari config.json', () => {
  test('konversi sah dan kembali ke piksel asal SAMA persis (round-trip)', () => {
    const k = bangunKonfigKlipUji(TEKS, { kameraId: ID });
    expect(k.kameraId).toBe(ID);
    expect(k.ukuranAcuan).toEqual({ lebar: 1280, tinggi: 574 });
    expect(k.kaki.length).toBeGreaterThan(0);
    const asal = JSON.parse(TEKS) as { lines: unknown[]; zones: unknown[] };
    const balik = keKonfigPython(k);
    expect(balik.lines).toEqual(asal.lines as never);
    expect(balik.zones).toEqual(asal.zones as never);
  });

  test('jalur bawaan menunjuk riset/asset/config.json', () => {
    expect(path.basename(JALUR_CONFIG_BAWAAN)).toBe('config.json');
    expect(path.basename(path.dirname(JALUR_CONFIG_BAWAAN))).toBe('asset');
    expect(path.basename(path.dirname(path.dirname(JALUR_CONFIG_BAWAAN)))).toBe('riset');
  });

  test('config tidak sah ditolak dengan pesan jelas', () => {
    expect(() => bangunKonfigKlipUji('{"lines": 1}', { kameraId: ID })).toThrow('config.json');
    const rusak = JSON.parse(TEKS) as { zones: { garis_henti?: string }[] };
    for (const z of rusak.zones) if (z.garis_henti) z.garis_henti = 'tidak-ada';
    expect(() => bangunKonfigKlipUji(JSON.stringify(rusak), { kameraId: ID })).toThrow(
      'tidak ada di daftar garis',
    );
  });

  test('impor pertama membuat versi 1 (catatan + penulis sistem + audit); impor ulang idempoten', async () => {
    const k = bangunKonfigKlipUji(TEKS, { kameraId: ID });
    const h1 = await imporPenanda(k);
    expect(h1).toEqual({ status: 'dibuat', nomor: 1, sebelumnya: null });
    const aktif = versiAktif(ID);
    expect(aktif?.catatan).toBe(CATATAN_IMPOR);
    expect(aktif?.penulis).toEqual({ id: 'sistem', nama: 'sistem' });
    expect(aktif?.konfig).toEqual(k);
    const jejak = db.select().from(auditLog).where(eq(auditLog.targetId, ID)).all();
    expect(jejak).toHaveLength(1);
    expect(jejak[0]?.action).toBe('penanda.simpan');
    expect(jejak[0]?.actorId).toBeNull();

    const h2 = await imporPenanda(bangunKonfigKlipUji(TEKS, { kameraId: ID }));
    expect(h2).toEqual({ status: 'sama', nomor: 1 });
    expect(riwayat(ID)).toHaveLength(1);
  });

  test('versi aktif berbeda: ditolak tanpa --timpa, versi baru dengan timpa', async () => {
    const lain = bangunKonfigKlipUji(TEKS, { kameraId: ID });
    lain.parameter.marginAbuPx = 12;
    const { simpanVersi } = await import('../../server/penanda/layanan');
    simpanVersi({
      kameraId: ID,
      konfig: lain,
      versiDasar: 1,
      penulis: { id: 'u', nama: 'pengguna', email: 'u@contoh.test' },
    });
    const k = bangunKonfigKlipUji(TEKS, { kameraId: ID });
    expect(await imporPenanda(k)).toEqual({ status: 'beda', nomor: 2 });
    expect(riwayat(ID)).toHaveLength(2);
    expect(await imporPenanda(k, { timpa: true })).toEqual({
      status: 'dibuat',
      nomor: 3,
      sebelumnya: 2,
    });
    expect(versiAktif(ID)?.konfig).toEqual(k);
  });
});
