/**
 * API model hasil latih (`/api/app/latih/model...`): hanya super-admin (401/403), galat `{error, code}`, `no-store`,
 * unggah multipart (.onnx) -> 202 -> tugas selesai, aktifkan (konfirmasi), hapus aktif 409, catatan, banding tidak
 * ada 404. Layanan memakai dependensi palsu (tanpa onnxruntime).
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../../server/api';
import { lepasGerbangBerat } from '../../server/deteksi/tugas-berat';
import { LayananModel } from '../../server/model/layanan';
import { gantiLayananModel } from '../../server/model/nyata';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const dibuat: PenggunaUji[] = [];
const superIds = new Set<string>();
const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
let dir = '';
let layanan: LayananModel;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'model-api-'));
  layanan = new LayananModel({
    dir,
    env: {},
    pemeriksa: async () => ({
      masukan: [1, 3, 448, 960],
      keluaran: [1, 11, 8820],
      metadata: {
        names:
          "{0: 'motor', 1: 'mobil', 2: 'bus', 3: 'truk', 4: 'sepeda', 5: 'becak', 6: 'bentor'}",
      },
      inferMs: 33,
    }),
    fabrikDetektor: () => {
      throw new Error('tidak dipakai');
    },
    bukaKlip: async () => {
      throw new Error('tidak dipakai');
    },
    liveAktif: () => false,
    mulaiUlangLive: async () => false,
    pralabelSibuk: () => false,
    tutupPralabel: async () => {},
    latihSibuk: () => false,
  });
  gantiLayananModel(layanan);
});

afterAll(async () => {
  gantiLayananModel(null);
  lepasGerbangBerat();
  roleSpy.mockRestore();
  rmSync(dir, { recursive: true, force: true });
  for (const p of dibuat) await hapusPengguna(p);
});

async function pengguna(peran: 'user' | 'admin' | 'super') {
  const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
  dibuat.push(p);
  if (peran === 'super') superIds.add(p.id);
  return p;
}

// biome-ignore lint/suspicious/noExplicitAny: isi JSON respons bebas bentuk di tes
type Isi = Record<string, any>;
async function panggil(
  method: string,
  jalur: string,
  cookie?: string,
  body?: unknown | FormData,
  tanpaPanjang = false,
) {
  const form = body instanceof FormData;
  // multipart: diserialkan dulu supaya Content-Length terisi (wajib untuk unggah model), seperti dari browser
  let mentah: Uint8Array<ArrayBuffer> | undefined;
  let jenis = '';
  if (form) {
    const resp = new Response(body as FormData);
    jenis = resp.headers.get('content-type') ?? '';
    mentah = new Uint8Array(await resp.arrayBuffer());
  }
  const r = await api.handle(
    new Request(`http://localhost/api/app/latih${jalur}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined && !form ? { 'content-type': 'application/json' } : {}),
        ...(form && !tanpaPanjang
          ? { 'content-type': jenis, 'content-length': String(mentah?.length ?? 0) }
          : form
            ? { 'content-type': jenis }
            : {}),
      },
      body: form
        ? tanpaPanjang
          ? new Blob([mentah as Uint8Array<ArrayBuffer>]).stream()
          : mentah
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
    }),
  );
  const teks = await r.text();
  return { status: r.status, isi: (teks ? JSON.parse(teks) : {}) as Isi, header: r.headers };
}

function formOnnx(nama: string, isi = 1): FormData {
  const data = new Uint8Array(128);
  data[0] = 0x08;
  data[1] = isi;
  const f = new FormData();
  f.set('berkas', new File([data], nama, { type: 'application/octet-stream' }));
  f.set('catatan', 'eks0 dari Colab');
  return f;
}

describe('otorisasi', () => {
  test('anonim 401; user dan admin 403 di semua rute model', async () => {
    const user = await pengguna('user');
    const admin = await pengguna('admin');
    const rute: Array<[string, string, unknown?]> = [
      ['GET', '/model'],
      ['POST', '/model', formOnnx('a.onnx')],
      ['GET', '/model/tugas'],
      ['POST', '/model/tugas/batal'],
      ['POST', '/model/bawaan/aktifkan', { konfirmasi: 'bawaan' }],
      ['POST', '/model/kembalikan', {}],
      ['POST', '/model/bawaan/banding', { klip: 'klip-uji' }],
      ['GET', '/model/bawaan/banding/b20261203-080000-abcdef'],
      ['PATCH', '/model/bawaan', { catatan: 'x' }],
      ['DELETE', '/model/bawaan'],
    ];
    for (const [m, j, b] of rute) {
      const a = await panggil(m, j, undefined, b);
      expect([m, j, a.status]).toEqual([m, j, 401]);
      for (const c of [user.cookie, admin.cookie]) {
        const r = await panggil(m, j, c, b);
        expect([m, j, r.status, r.isi.code]).toEqual([m, j, 403, 'FORBIDDEN']);
      }
    }
  });
});

describe('alur super-admin', () => {
  test('GET model, unggah, tugas, aktifkan, hapus, catatan, banding tidak ada', async () => {
    const s = await pengguna('super');
    const awal = await panggil('GET', '/model', s.cookie);
    expect(awal.status).toBe(200);
    expect(awal.header.get('cache-control')).toBe('no-store');
    expect(awal.isi).toMatchObject({
      aktif: 'bawaan',
      sebelumnya: null,
      dikunciEnv: false,
      liveAktif: false,
    });
    expect(awal.isi.versi[0]).toMatchObject({ id: 'bawaan', bawaan: true });

    const tanpa411 = await panggil('POST', '/model', s.cookie, formOnnx('a.onnx'), true);
    expect([tanpa411.status, tanpa411.isi.code]).toEqual([411, 'PANJANG_DIBUTUHKAN']);
    const pt = await panggil('POST', '/model', s.cookie, formOnnx('best.pt'));
    expect(pt.status).toBe(415);
    expect(pt.isi).toMatchObject({ code: 'JENIS_BERKAS' });
    const tanpa = await panggil('POST', '/model', s.cookie, new FormData());
    expect(tanpa.status).toBe(415);

    const u = await panggil('POST', '/model', s.cookie, formOnnx('eks0-448x960-nms.onnx'));
    expect(u.status).toBe(202);
    expect(u.isi.tugas).toMatchObject({ jenis: 'validasi', keadaan: 'berjalan' });
    await layanan.tungguTugas();
    const t = await panggil('GET', '/model/tugas', s.cookie);
    expect(t.isi.tugas).toMatchObject({ jenis: 'validasi', keadaan: 'selesai' });
    const id = t.isi.tugas.modelId as string;
    const dua = await panggil('POST', '/model', s.cookie, formOnnx('ulang.onnx'));
    expect(dua.status).toBe(409);
    expect(dua.isi.code).toBe('MODEL_SUDAH_ADA');

    const daftar = await panggil('GET', '/model', s.cookie);
    expect(daftar.isi.versi[1]).toMatchObject({
      id,
      nc: 7,
      kelas: ['motor', 'mobil', 'bus', 'truk', 'sepeda', 'becak', 'bentor'],
      catatan: 'eks0 dari Colab',
    });

    const salah = await panggil('POST', `/model/${id}/aktifkan`, s.cookie, { konfirmasi: 'x' });
    expect(salah.status).toBe(400);
    const tidakAda = await panggil('POST', '/model/m20990101-000000-00000000/aktifkan', s.cookie, {
      konfirmasi: 'm20990101-000000-00000000',
    });
    expect([tidakAda.status, tidakAda.isi.code]).toEqual([404, 'MODEL_TIDAK_ADA']);
    const ak = await panggil('POST', `/model/${id}/aktifkan`, s.cookie, { konfirmasi: id });
    expect(ak.status).toBe(200);
    expect(ak.isi).toEqual({ aktif: id, sebelumnya: 'bawaan', liveDimulaiUlang: false });

    const hapus = await panggil('DELETE', `/model/${id}`, s.cookie);
    expect([hapus.status, hapus.isi.code]).toEqual([409, 'MODEL_AKTIF']);
    const cat = await panggil('PATCH', `/model/${id}`, s.cookie, { catatan: 'mAP 0,6 (Colab)' });
    expect(cat.isi.catatan).toBe('mAP 0,6 (Colab)');
    const bd = await panggil('GET', `/model/${id}/banding/b20261203-080000-abcdef`, s.cookie);
    expect([bd.status, bd.isi.code]).toEqual([404, 'BANDING_TIDAK_ADA']);
    const trav = await panggil('DELETE', '/model/..%2Fx', s.cookie);
    expect(trav.status).toBe(400);

    const kb = await panggil('POST', '/model/kembalikan', s.cookie, {});
    expect(kb.isi).toMatchObject({ aktif: 'bawaan', sebelumnya: id });
  });
});
