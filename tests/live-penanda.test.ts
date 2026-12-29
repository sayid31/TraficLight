import { describe, expect, test } from 'bun:test';
import { KlienLive, type StatusKlien } from '../app/lib/live/klien-live';
import {
  adaGarisMasukPenanda,
  CATATAN_WARNA,
  kedipAktif,
  keVideo,
  LAMA_KEDIP_MS,
  legendaWarna,
  WARNA_KOTAK,
  warnaKotak,
} from '../app/lib/live/penanda-live';
import type { PenandaLive } from '../server/deteksi/kontrak-live';

describe('warna kotak', () => {
  test('menurut status; tanpa status = kuning (klien lama); terkunci = abu', () => {
    expect(warnaKotak({}).warna).toBe(WARNA_KOTAK.luar);
    expect(warnaKotak({ status: 'luar' }).warna).toBe(WARNA_KOTAK.luar);
    expect(warnaKotak({ status: 'antrean' }).warna).toBe(WARNA_KOTAK.antrean);
    expect(warnaKotak({ status: 'antrean', tersembunyi: true }).warna).toBe(WARNA_KOTAK.terkunci);
  });
  test('hijau memudar: alpha turun mengikuti pudar dan tidak hilang total', () => {
    const penuh = warnaKotak({ status: 'keluar', pudar: 1 });
    const separuh = warnaKotak({ status: 'keluar', pudar: 0.5 });
    const habis = warnaKotak({ status: 'keluar', pudar: 0 });
    expect(penuh.warna).toBe(WARNA_KOTAK.keluar);
    expect(penuh.alpha).toBe(1);
    expect(separuh.alpha).toBeLessThan(penuh.alpha);
    expect(habis.alpha).toBeGreaterThan(0);
    expect(habis.alpha).toBeLessThan(separuh.alpha);
    expect(warnaKotak({ status: 'keluar' }).alpha).toBe(1);
  });
  test('legenda: biru hanya bila ada garis masuk; catatan ID pelacak ada', () => {
    expect(legendaWarna(false).map((l) => l.warna)).toEqual([WARNA_KOTAK.luar, WARNA_KOTAK.keluar]);
    expect(legendaWarna(true).length).toBe(3);
    expect(CATATAN_WARNA).toContain('ID pelacak');
  });
});

describe('kedip garis berhenti', () => {
  test('hanya dalam jendela ±0,5 dtk dan berselang-seling', () => {
    expect(kedipAktif(1000, null)).toBe(false);
    expect(kedipAktif(1000, 1000)).toBe(true);
    expect(kedipAktif(1130, 1000)).toBe(false);
    expect(kedipAktif(1260, 1000)).toBe(true);
    expect(kedipAktif(1000 + LAMA_KEDIP_MS, 1000)).toBe(false);
    expect(kedipAktif(900, 1000)).toBe(false);
  });
});

describe('skala geometri ke video', () => {
  test('titik 0..1 menjadi piksel video', () => {
    expect(keVideo([0.5, 0.25], { lebar: 1280, tinggi: 574 })).toEqual([640, 143.5]);
    expect(keVideo([1, 1], { lebar: 640, tinggi: 360 })).toEqual([640, 360]);
  });
  test('ada garis masuk dikenali dari penanda', () => {
    const g = {
      a: [0, 0],
      b: [1, 0],
      dari: [0.5, 0.5],
    } as PenandaLive['kaki'][number]['garisBerhenti'];
    const dasar = { nama: 'k', zonaAntrean: [], garisBerhenti: g };
    expect(adaGarisMasukPenanda(null)).toBe(false);
    expect(adaGarisMasukPenanda({ kaki: [dasar], areaLain: [] })).toBe(false);
    expect(adaGarisMasukPenanda({ kaki: [{ ...dasar, garisMasuk: g }], areaLain: [] })).toBe(true);
  });
});

describe('KlienLive: pesan penanda opsional', () => {
  class Soket {
    binaryType = 'blob';
    readyState = 1;
    onopen: ((e: unknown) => void) | null = null;
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onclose: ((e: unknown) => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    send() {}
    close() {}
  }
  const buat = (onPenanda?: (p: PenandaLive | null) => void) => {
    const s = new Soket();
    const status: StatusKlien[] = [];
    const k = new KlienLive({
      url: 'ws://x',
      onStatus: (x) => status.push(x),
      onFrame: () => {},
      ...(onPenanda ? { onPenanda } : {}),
      buatSoket: () => s,
    });
    k.mulai('cam', 'cctv');
    return { s, status };
  };
  test('diteruskan ke onPenanda; tanpa onPenanda (klien lama) diabaikan tanpa galat', () => {
    const diterima: (PenandaLive | null)[] = [];
    const a = buat((p) => diterima.push(p));
    a.s.onmessage?.({
      data: JSON.stringify({ t: 'penanda', kameraId: 'cam', penanda: { kaki: [], areaLain: [] } }),
    });
    a.s.onmessage?.({ data: JSON.stringify({ t: 'penanda', kameraId: 'cam', penanda: null }) });
    expect(diterima).toEqual([{ kaki: [], areaLain: [] }, null]);
    const b = buat();
    const n = b.status.length;
    b.s.onmessage?.({ data: JSON.stringify({ t: 'penanda', kameraId: 'cam', penanda: null }) });
    expect(b.status.length).toBe(n);
  });
});

describe('pesanArahTerbalikLive', () => {
  const zona: [number, number][] = [
    [0.3, 0.3],
    [0.7, 0.3],
    [0.7, 0.7],
    [0.3, 0.7],
  ];
  const kaki = (dari: [number, number]) => ({
    nama: 'Timur',
    zonaAntrean: zona,
    garisBerhenti: { a: [0.3, 0.7] as [number, number], b: [0.7, 0.7] as [number, number], dari },
    areaLain: [],
  });
  test('terbalik -> pesan; benar atau tanpa penanda -> kosong', async () => {
    const { pesanArahTerbalikLive } = await import('../app/lib/live/penanda-live');
    expect(pesanArahTerbalikLive(null)).toEqual([]);
    expect(pesanArahTerbalikLive({ kaki: [kaki([0.5, 0.5])], areaLain: [] })).toEqual([]);
    const h = pesanArahTerbalikLive({ kaki: [kaki([0.5, 0.9])], areaLain: [] });
    expect(h).toHaveLength(1);
    expect(h[0]).toContain('kendaraan keluar tidak akan dihitung');
  });
});
