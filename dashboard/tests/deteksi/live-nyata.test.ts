/**
 * UJI NYATA tampilan live (model ONNX asli, ffmpeg asli). DILEWATI kecuali diminta lewat env, karena lama dan
 * memakai CPU/jaringan:
 *   LIVE_UJI_NYATA=1  [LIVE_UJI_DETIK=180]  : mode rekaman pada riset/asset/clip_60s.mp4 (butuh FFMPEG_PATH)
 *   LIVE_UJI_CCTV=auto|<id> [LIVE_UJI_CCTV_DETIK=45] : SATU sesi CCTV live (cek status dulu), HANYA angka.
 * Keluaran hanya angka (FPS, latensi, jumlah kotak, ukuran frame); isi frame tidak dilihat dan tidak ditulis ke
 * disk; alamat CCTV tidak pernah dicetak. Basis data = berkas sementara dari tests/preload.ts.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { layananCctv } from '../../server/cctv/layanan';
import {
  type DataWsLive,
  JALUR_WS_LIVE,
  upgradeBun,
  websocketBun,
} from '../../server/deteksi/gerbang-live';
import type { PesanServer } from '../../server/deteksi/kontrak-live';
import { pengelolaLive } from '../../server/deteksi/pengelola-bawaan';
import { dariKonfigPython, periksaKonfigPython } from '../../server/lalin/konfig';
import { simpanVersi } from '../../server/penanda/layanan';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from '../helpers/sesi';

const DIR = path.resolve(import.meta.dir, '../..');
const ROOT = path.resolve(DIR, '..');
const REKAMAN = process.env.LIVE_UJI_NYATA === '1';
const CCTV = process.env.LIVE_UJI_CCTV?.trim() || '';
const ASAL = 'http://localhost:3005';

const superIds = new Set<string>();
spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
  id: string;
  role?: string | null;
}) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);

let pengguna: PenggunaUji;
let server: ReturnType<typeof Bun.serve<DataWsLive>>;

beforeAll(async () => {
  pengguna = await buatPengguna({ peran: 'user' });
  superIds.add(pengguna.id);
  server = Bun.serve<DataWsLive>({
    port: 0,
    hostname: '127.0.0.1',
    websocket: websocketBun(pengelolaLive),
    fetch(request, srv) {
      return new URL(request.url).pathname === JALUR_WS_LIVE
        ? (upgradeBun(request, srv) as never)
        : new Response('tidak ada', { status: 404 });
    },
  });
});
afterAll(async () => {
  await pengelolaLive().tutupSemua();
  server?.stop(true);
  await hapusPengguna(pengguna);
});

interface Hasil {
  pesan: PesanServer[];
  tutup: () => Promise<void>;
  kirim: (o: object) => void;
}

function sambung(): Promise<Hasil> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}${JALUR_WS_LIVE}`, {
      headers: { Cookie: pengguna.cookie, Origin: ASAL },
    } as never);
    const pesan: PesanServer[] = [];
    ws.onmessage = (e) => pesan.push(JSON.parse(String(e.data)) as PesanServer);
    ws.onopen = () =>
      resolve({
        pesan,
        kirim: (o) => ws.send(JSON.stringify(o)),
        tutup: async () => {
          ws.close();
          await new Promise((r) => setTimeout(r, 300));
        },
      });
    ws.onerror = () => reject(new Error('koneksi ditolak'));
  });
}

const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rata = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const persen = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? 0;
};
const r1 = (v: number) => Math.round(v * 10) / 10;

describe.skipIf(!REKAMAN)('uji nyata mode rekaman (clip_60s.mp4, model asli)', () => {
  test(
    'sesi beberapa menit: FPS efektif, latensi, kotak per frame, perbandingan kasar dengan fixture Python',
    async () => {
      const detik = Number(process.env.LIVE_UJI_DETIK ?? 180);
      // penanda klip-uji dari riset/asset/config.json (BASIS DATA UJI sementara; basis data pengguna tidak disentuh)
      const cfg = periksaKonfigPython(
        JSON.parse(readFileSync(path.join(ROOT, 'riset/asset/config.json'), 'utf8')),
      );
      simpanVersi({
        kameraId: 'klip-uji',
        konfig: dariKonfigPython(cfg, {
          kameraId: 'klip-uji',
          ukuran: { lebar: 1280, tinggi: 574 },
        }),
        versiDasar: null,
        penulis: { id: pengguna.id, nama: 'uji', email: pengguna.email },
      });
      const k = await sambung();
      k.kirim({ t: 'mulai', kameraId: 'klip-uji', sumber: 'rekaman' });
      await tidur(detik * 1000);
      const fr = k.pesan.filter((p) => p.t === 'frame');
      const st = k.pesan.filter((p) => p.t === 'status');
      const galat = k.pesan.filter((p) => p.t === 'galat');
      await k.tutup();
      await pengelolaLive().tutupSemua();

      // per putaran klip (pts turun = putaran baru; mesin dan pelacak dibuat ulang tiap putaran)
      const putaran: (typeof fr)[] = [];
      let akhirPts = Number.POSITIVE_INFINITY;
      for (const f of fr) {
        if (f.t !== 'frame') continue;
        if (f.pts < akhirPts) putaran.push([]);
        putaran[putaran.length - 1]?.push(f);
        akhirPts = f.pts;
      }
      const satu = (putaran[0] ?? []).filter((f) => f.t === 'frame');

      // fixture Python (hanya bila ada)
      const jalurFx = path.join(DIR, 'storage/fixture/keluaran_python.jsonl');
      let banding: Record<string, unknown> | null = null;
      if (existsSync(jalurFx)) {
        const baris = readFileSync(jalurFx, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((b) => JSON.parse(b) as Record<string, unknown>);
        const zonaN = (b: Record<string, unknown>) =>
          Object.values(b.zona as Record<string, { n: number }>).reduce((s, z) => s + z.n, 0);
        const menungguZ = (b: Record<string, unknown>) =>
          Object.values(b.zona as Record<string, { menunggu: number }>).reduce(
            (s, z) => s + z.menunggu,
            0,
          );
        const antreanZ = (b: Record<string, unknown>) => {
          const z = Object.values(b.zona as Record<string, { antrean?: number }>).find(
            (x) => x.antrean !== undefined,
          );
          return z?.antrean ?? 0;
        };
        const akhir = baris.at(-1) as {
          total: Record<string, { masuk: Record<string, number>; keluar: Record<string, number> }>;
        };
        const jml = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
        const py = {
          totalDiZonaRata: r1(rata(baris.map(zonaN))),
          menungguRata: r1(rata(baris.map(menungguZ))),
          antreanRata: r1(rata(baris.map(antreanZ))),
          masuk: Object.values(akhir.total).reduce((s, t) => s + jml(t.masuk), 0),
          keluar: Object.values(akhir.total).reduce((s, t) => s + jml(t.keluar), 0),
        };
        const selisih: number[] = [];
        for (const f of satu) {
          if (f.t !== 'frame') continue;
          const i = Math.round(f.pts * 10);
          const b = baris[i];
          if (b) selisih.push(Math.abs(f.hitungan.totalDiZona - zonaN(b)));
        }
        const akhirTs = satu.at(-1);
        banding = {
          python: py,
          ts: {
            frameDalamPutaran1: satu.length,
            totalDiZonaRata: r1(
              rata(satu.map((f) => (f.t === 'frame' ? f.hitungan.totalDiZona : 0))),
            ),
            menungguRata: r1(rata(satu.map((f) => (f.t === 'frame' ? f.hitungan.menunggu : 0)))),
            antreanRata: r1(
              rata(satu.map((f) => (f.t === 'frame' ? (f.hitungan.antreanPersen ?? 0) : 0))),
            ),
            masuk: akhirTs?.t === 'frame' ? akhirTs.hitungan.masuk : null,
            keluar: akhirTs?.t === 'frame' ? akhirTs.hitungan.keluar : null,
            selisihAbsRataTotalDiZonaPerFrame: r1(rata(selisih)),
          },
        };
      }

      const ringkasan = {
        detik,
        frameTotal: fr.length,
        putaranKlip: putaran.length,
        fpsEfektifRata: r1(rata(fr.map((f) => (f.t === 'frame' ? f.fps : 0)).filter((v) => v > 0))),
        fpsMin: r1(Math.min(...fr.map((f) => (f.t === 'frame' ? f.fps : 99)).filter((v) => v > 0))),
        latensiMsRata: Math.round(rata(fr.map((f) => (f.t === 'frame' ? f.latensiMs : 0)))),
        latensiMsP95: Math.round(
          persen(
            fr.map((f) => (f.t === 'frame' ? f.latensiMs : 0)),
            0.95,
          ),
        ),
        kotakPerFrameRata: r1(rata(fr.map((f) => (f.t === 'frame' ? f.kotak.length : 0)))),
        kotakPerFrameMaks: Math.max(...fr.map((f) => (f.t === 'frame' ? f.kotak.length : 0))),
        ukuranJpegKBRata: r1(
          rata(fr.map((f) => (f.t === 'frame' ? (f.jpegBase64.length * 0.75) / 1024 : 0))),
        ),
        frameSize: fr[0]?.t === 'frame' ? `${fr[0].lebar}x${fr[0].tinggi}` : null,
        adaPenanda: fr[0]?.t === 'frame' ? fr[0].hitungan.adaPenanda : null,
        antreanTersedia: fr.some((f) => f.t === 'frame' && f.hitungan.antreanPersen !== null),
        peringatanFpsMuncul: st.some((s) => s.t === 'status' && s.peringatanFps),
        keadaan: [...new Set(st.map((s) => (s.t === 'status' ? s.keadaan : '')))],
        galat: galat.length,
        banding,
      };
      console.log(`[live-nyata:rekaman] ${JSON.stringify(ringkasan)}`);
      expect(galat).toHaveLength(0);
      expect(fr.length).toBeGreaterThan(10);
    },
    (Number(process.env.LIVE_UJI_DETIK ?? 180) + 60) * 1000,
  );
});

describe.skipIf(!CCTV)('uji nyata CCTV live (SATU sesi, hanya angka)', () => {
  test(
    'satu kamera hidup: FPS, ukuran frame, jumlah kotak; tanpa alamat; tanpa menulis disk',
    async () => {
      const detik = Math.min(60, Number(process.env.LIVE_UJI_CCTV_DETIK ?? 45));
      let id = CCTV;
      if (id === 'auto') {
        const pilihan = JSON.parse(
          readFileSync(path.join(DIR, 'storage/cctv-pilihan.json'), 'utf8'),
        ) as { kamera: Array<{ id: string; status?: string }> };
        id = pilihan.kamera.find((c) => c.status === 'hidup')?.id ?? '';
      }
      expect(id).not.toBe('');
      const { status } = layananCctv();
      const s = await status.periksaSekarang(id);
      console.log(`[live-nyata:cctv] status kamera ${id}: ${s.status}`);
      if (s.status !== 'hidup') return; // jangan membuka sesi pada kamera mati
      const k = await sambung();
      k.kirim({ t: 'mulai', kameraId: id, sumber: 'cctv' });
      await tidur(detik * 1000);
      const fr = k.pesan.filter((p) => p.t === 'frame');
      const st = k.pesan.filter((p) => p.t === 'status');
      const galat = k.pesan.filter((p) => p.t === 'galat');
      await k.tutup();
      await pengelolaLive().tutupSemua();
      const semua = JSON.stringify(
        k.pesan.map((p) => (p.t === 'frame' ? { ...p, jpegBase64: '' } : p)),
      );
      const ringkasan = {
        kameraId: id,
        detik,
        frame: fr.length,
        fpsEfektifRata: r1(rata(fr.map((f) => (f.t === 'frame' ? f.fps : 0)).filter((v) => v > 0))),
        latensiMsRata: Math.round(rata(fr.map((f) => (f.t === 'frame' ? f.latensiMs : 0)))),
        frameSize: fr[0]?.t === 'frame' ? `${fr[0].lebar}x${fr[0].tinggi}` : null,
        ukuranJpegKBRata: r1(
          rata(fr.map((f) => (f.t === 'frame' ? (f.jpegBase64.length * 0.75) / 1024 : 0))),
        ),
        kotakPerFrameRata: r1(rata(fr.map((f) => (f.t === 'frame' ? f.kotak.length : 0)))),
        kotakPerFrameMaks: Math.max(0, ...fr.map((f) => (f.t === 'frame' ? f.kotak.length : 0))),
        adaPenanda: fr[0]?.t === 'frame' ? fr[0].hitungan.adaPenanda : null,
        peringatanFps: st.some((x) => x.t === 'status' && x.peringatanFps),
        keadaan: [...new Set(st.map((x) => (x.t === 'status' ? x.keadaan : '')))],
        galat: galat.map((g) => (g.t === 'galat' ? g.kode : '')),
        adaUrlDiPesan: /https?:\/\//i.test(semua),
      };
      console.log(`[live-nyata:cctv] ${JSON.stringify(ringkasan)}`);
      expect(ringkasan.adaUrlDiPesan).toBe(false);
    },
    (Math.min(60, Number(process.env.LIVE_UJI_CCTV_DETIK ?? 45)) + 90) * 1000,
  );
});

test('berkas uji nyata terdaftar (tidak berjalan tanpa env)', () => {
  expect(typeof REKAMAN).toBe('boolean');
});
