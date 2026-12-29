/**
 * Uji nyata simulasi (opsional): hanya jalan bila SIMULASI_NYATA=1. Memakai `.venv` + `riset/sumo/simulasi_ui.py` + SUMO
 * sungguhan lewat API: status, rencana, satu run pendek (1 algoritma x 1 seed x 1800 dtk), lalu batal di tengah dan
 * cek tidak ada `sumo.exe` baru tersisa (tasklist, Windows). Jalankan:
 *   $env:SIMULASI_NYATA='1'; bun test --cwd "<jalur>\dashboard" tests/simulasi/nyata.test.ts
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../../server/api';
import { lepasGerbangBerat } from '../../server/deteksi/tugas-berat';
import { jalurPython } from '../../server/latih/python';
import * as rolesMod from '../../server/roles';
import { LayananSimulasi } from '../../server/simulasi/layanan';
import { gantiLayananSimulasi } from '../../server/simulasi/nyata';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const jalan = process.env.SIMULASI_NYATA === '1';
const d = jalan ? describe : describe.skip;

let dir = '';
let layanan: LayananSimulasi;
let p: PenggunaUji;
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation(
  (async () => 'super-admin') as never,
);

// biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
type Isi = Record<string, any>;
async function panggil(method: string, jalur: string, body?: unknown) {
  const r = await api.handle(
    new Request(`http://localhost/api/app/simulasi${jalur}`, {
      method,
      headers: { cookie: p.cookie, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }),
  );
  const teks = await r.text();
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi };
}

async function jumlahSumo(): Promise<number> {
  if (process.platform !== 'win32') return 0;
  const o = Bun.spawnSync(['tasklist', '/FI', 'IMAGENAME eq sumo.exe', '/NH']);
  return (new TextDecoder().decode(o.stdout).match(/sumo\.exe/gi) ?? []).length;
}

const kaki = () => {
  const k = (m: number) => ({
    arus: { motor: m, mobil: 120, bus: 4, truk: 4 },
    belok: { kiri: 20, lurus: 60, kanan: 20 },
    sumber: 'manual',
  });
  return { U: k(300), T: k(200), S: k(200), B: k(200) };
};

beforeAll(async () => {
  if (!jalan) return;
  dir = mkdtempSync(join(tmpdir(), 'simulasi-nyata-'));
  layanan = new LayananSimulasi({
    dir,
    python: () => jalurPython(),
    sumoHome: process.env.SIMULASI_SUMO_HOME?.trim() || undefined,
    liveAktif: () => false,
    pralabelSibuk: () => false,
    latihSibuk: () => false,
  });
  gantiLayananSimulasi(layanan);
  p = await buatPengguna({ peran: 'user' });
});

afterAll(async () => {
  if (jalan) {
    await layanan.tutup();
    gantiLayananSimulasi(null);
    lepasGerbangBerat();
    rmSync(dir, { recursive: true, force: true });
    await hapusPengguna(p);
  }
  roleSpy.mockRestore();
});

d('simulasi nyata', () => {
  test('status dan rencana', async () => {
    const s = await panggil('GET', '/status');
    expect(s.isi.siap).toBe(true);
    console.log('versiSumo', s.isi.versiSumo);
    const r = await panggil('POST', '/rencana', { kaki: kaki() });
    expect(r.status).toBe(200);
    expect(r.isi.yTotal).toBeLessThan(1);
    console.log('rencana', JSON.stringify(r.isi));
  });

  test('batal di tengah tidak menyisakan sumo.exe', async () => {
    const sebelum = await jumlahSumo();
    const r = await panggil('POST', '/jalankan', {
      kaki: kaki(),
      algoritma: ['waktu_tetap'],
      jumlahSeed: 1,
      ukurS: 1800,
    });
    expect(r.status).toBe(202);
    let ada = false;
    for (let i = 0; i < 150 && !ada; i++) {
      await Bun.sleep(200);
      ada = (await jumlahSumo()) > sebelum || process.platform !== 'win32';
    }
    const b = await panggil('POST', '/tugas/batal');
    expect(b.isi.dibatalkan).toBe(true);
    await layanan.tunggu();
    // sapuan sumo.exe yatim berjalan sampai ±4 dtk setelah batal
    for (let i = 0; i < 40 && (await jumlahSumo()) > sebelum; i++) await Bun.sleep(250);
    expect((await panggil('GET', '/tugas')).isi.tugas.keadaan).toBe('batal');
    expect(await jumlahSumo()).toBe(sebelum);
  }, 60_000);

  test('satu run penuh selesai', async () => {
    const r = await panggil('POST', '/jalankan', {
      kaki: kaki(),
      algoritma: ['waktu_tetap'],
      jumlahSeed: 1,
      ukurS: 1800,
    });
    expect(r.status).toBe(202);
    await layanan.tunggu();
    const t = (await panggil('GET', '/tugas')).isi.tugas;
    console.log('tugas', JSON.stringify(t));
    expect(t.keadaan).toBe('selesai');
    const h = (await panggil('GET', `/hasil/${t.hid}`)).isi;
    console.log(
      'U',
      JSON.stringify(h.algoritma.waktu_tetap.perKaki.U),
      JSON.stringify(h.algoritma.waktu_tetap.mutu),
    );
    expect(h.algoritma.waktu_tetap.perKaki.U.tundaanRataS.rata).toBeGreaterThan(0);
  }, 300_000);
});
