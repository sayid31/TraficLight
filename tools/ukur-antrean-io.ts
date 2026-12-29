/**
 * Ukur antrean input-output (27 Nov 2026) pada `riset/asset/clip_60s.mp4` stride 3, tanpa membuka video: deteksi pasca-NMS
 * tersimpan (`storage/kesetaraan/mentah_onnx_nms.jsonl`) dan antrean % per frame (`antrean_ts.jsonl`, dari latar.png)
 * buatan `tools/kesetaraan-3e.ts --kepala nms`. Jalur sama dengan pengelola live (dedup nyala): dedupDeteksi ->
 * ByteTrack -> PenyambungTrack -> LapisAntrean (suara terbanyak + kotak terkunci) -> MesinLalin -> AntreanIo.
 *
 * `riset/asset/config.json` tidak punya garis masuk; untuk uji ini dipakai garis masuk SINTETIS di tepi atas zona
 * "antrean timur" (kendaraan datang dari atas). Ini bukti TIDAK LANGSUNG (tanpa hitungan manual), bukan akurasi.
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/ukur-antrean-io.ts
 * Keluaran ringkas di konsol + `storage/kesetaraan/antrean-io-1des.json (baru vs sebelum: tanpa masuk lewat sisi/lahir dekat tepi)`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  type HasilKakiIo,
  LapisAntrean,
  type OpsiAntreanIo,
  type OpsiKunci,
} from '../server/lalin/antrean-io';
import { dedupDeteksi, PenyambungTrack } from '../server/lalin/dedup';
import { garisMasukPiksel, type KonfigKamera, keKonfigPython } from '../server/lalin/konfig';
import { MesinLalin } from '../server/lalin/mesin';
import { ByteTrack, KONFIG_BYTETRACK_PADAT } from '../server/lalin/pelacak/bytetrack';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';
import type { DetMentah } from './kesetaraan-3e';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
const OUT = path.join(DIR, 'storage', 'kesetaraan');
const MENTAH = path.join(OUT, 'mentah_onnx_nms.jsonl');
const ANTREAN = path.join(OUT, 'antrean_ts.jsonl');
const FPS_EFEKTIF = 10;
/** Garis masuk sintetis (piksel 1280x574): tepi atas zona antrean timur; `dari` = sisi luar (atas). */
const GARIS_MASUK_PX = { a: [893, 178], b: [998, 184], dari: [945, 120] } as const;

const r2 = (v: number) => Math.round(v * 100) / 100;
const stat = (a: readonly number[]) => ({
  min: a.length ? Math.min(...a) : 0,
  maks: a.length ? Math.max(...a) : 0,
  rata: a.length ? r2(a.reduce((x, y) => x + y, 0) / a.length) : 0,
});

function jalan(
  mentah: readonly DetMentah[][],
  persen: readonly number[],
  konfig: KonfigKamera,
  lebar: number,
  tinggi: number,
  kunci: Partial<OpsiKunci>,
  io: Partial<OpsiAntreanIo> = {},
) {
  const ukuran = { lebar, tinggi };
  const cfg = keKonfigPython(konfig, ukuran);
  const gm = garisMasukPiksel(konfig, ukuran);
  const p = konfig.parameter;
  const mesin = new MesinLalin(cfg, {
    lebar,
    tinggi,
    fpsEfektif: FPS_EFEKTIF,
    garisMasuk: gm,
    anchor: p.anchor,
    stillSec: p.menunggu.stillSec,
    stillFrac: p.menunggu.stillFrac,
  });
  const lapis = new LapisAntrean(cfg, gm, {
    lebar,
    tinggi,
    fpsEfektif: FPS_EFEKTIF,
    anchor: p.anchor,
    kunci,
    io,
  });
  const pelacak = new ByteTrack(KONFIG_BYTETRACK_PADAT);
  const sambung = new PenyambungTrack();
  const zona = mesin.zonaAntrean[0] as string;
  const deretIo: number[] = [];
  const deretTerlihat: number[] = [];
  const deretSelisih: number[] = [];
  const deretKotak: number[] = [];
  const deretLatar: number[] = [];
  const akhir: { r: HasilKakiIo | null } = { r: null };
  let tersembunyiFrame = 0;
  let selisihBesarFrame = 0;
  let masuk = 0;
  let keluar = 0;
  let koreksi = 0;
  const waktuKoreksi: number[] = [];
  let awal: unknown = null;
  mentah.forEach((dets, seq) => {
    const lacak = sambung.perbarui(
      pelacak.perbarui(
        dedupDeteksi(
          dets.map(([x1, y1, x2, y2, skor, kelas]) => ({
            kotak: [x1, y1, x2, y2] as [number, number, number, number],
            skor,
            kelas,
          })),
        ).simpan,
        seq,
      ),
      seq,
    );
    const { tampil, tersembunyi } = lapis.sebelumMesin(lacak);
    if (tersembunyi.length) tersembunyiFrame++;
    const h = mesin.perbarui(tampil);
    for (const e of h.peristiwaAntrean) e.arah === 'masuk' ? masuk++ : keluar++;
    const waktuMs = (seq * 1000) / FPS_EFEKTIF;
    const r = lapis.sesudahMesin(waktuMs, tampil, h.peristiwaAntrean, {
      [zona]: persen[seq] ?? null,
    })[zona];
    if (!r) return;
    akhir.r = r;
    deretKotak.push(lapis.antreanKotak(tampil)[zona]?.persen ?? 0);
    deretLatar.push(persen[seq] ?? 0);
    if (r.awal && !awal) awal = { ...r.awal, detik: waktuMs / 1000 };
    if (r.jumlahKoreksi > koreksi) {
      koreksi = r.jumlahKoreksi;
      waktuKoreksi.push(r2(waktuMs / 1000));
    }
    if (r.awal) {
      deretIo.push(r.total);
      deretTerlihat.push(r.terlihat.total);
      deretSelisih.push(r.total - r.terlihat.total);
      if (r.selisihBesar) selisihBesarFrame++;
    }
  });
  const s = lapis.suara;
  return {
    frame: mentah.length,
    nilaiAwal: awal,
    antreanIo: stat(deretIo),
    terlihatDiZona: stat(deretTerlihat),
    selisihIoMinusTerlihat: stat(deretSelisih),
    antreanKotakPersen: stat(deretKotak),
    antreanLatarPersen: stat(deretLatar),
    masukIoSejakAwal: akhir.r?.masuk ?? 0,
    masukLewatSisiAtauTepi: akhir.r?.masukSisi ?? 0,
    keluarIoSejakAwal: akhir.r?.keluar ?? 0,
    penyesuaian: akhir.r?.penyesuaian ?? 0,
    masukMacet: akhir.r?.masukMacet ?? false,
    lintasMasuk: masuk,
    lintasKeluar: keluar,
    koreksiOtomatis: koreksi,
    detikKoreksi: waktuKoreksi,
    frameSelisihBesar: selisihBesarFrame,
    kotakDisembunyikan: lapis.kunci.statistik.kotakDisembunyikan,
    trackDisembunyikan: lapis.kunci.statistik.trackDisembunyikan,
    trackDilepas: lapis.kunci.statistik.dilepas,
    frameAdaKotakTersembunyi: tersembunyiFrame,
    gantiKelasPerFrame: s.gantiFrame,
    trackBergantiKelas: s.trackBerganti.size,
    gantiSuaraTerbanyak: s.gantiPemimpin,
    deretIoTiapDetik: deretIo.filter((_, i) => i % FPS_EFEKTIF === 0),
    deretTerlihatTiapDetik: deretTerlihat.filter((_, i) => i % FPS_EFEKTIF === 0),
  };
}

if (import.meta.main) {
  if (!existsSync(MENTAH) || !existsSync(ANTREAN)) {
    console.error(
      'Butuh mentah_onnx_nms.jsonl dan antrean_ts.jsonl: jalankan tools/kesetaraan-3e.ts --kepala nms',
    );
    process.exit(1);
  }
  const baca = <T>(f: string) =>
    readFileSync(f, 'utf8')
      .split('\n')
      .filter((x) => x.trim())
      .map((x) => JSON.parse(x) as T);
  const mentah = baca<{ dets: DetMentah[] }>(MENTAH).map((b) => b.dets);
  const persen = baca<{ persen: number }>(ANTREAN).map((b) => b.persen);
  const info = JSON.parse(readFileSync(path.join(OUT, 'info_ts_nms.json'), 'utf8')) as {
    lebar: number;
    tinggi: number;
  };
  const konfig = bangunKonfigKlipUji(
    readFileSync(path.join(ROOT, 'riset', 'asset', 'config.json'), 'utf8'),
  );
  const kaki = konfig.kaki[0];
  if (!kaki) throw new Error('klip uji tanpa kaki');
  const n = (p: readonly [number, number]) =>
    [p[0] / info.lebar, p[1] / info.tinggi] as [number, number];
  kaki.garisMasuk = {
    id: 'masuk-sintetis',
    nama: 'masuk sintetis',
    a: n(GARIS_MASUK_PX.a),
    b: n(GARIS_MASUK_PX.b),
    dari: n(GARIS_MASUK_PX.dari),
  };
  const nyala = jalan(mentah, persen, konfig, info.lebar, info.tinggi, {});
  // Pembanding = perilaku sebelum 1 Des 2026: masuk hanya lewat garis masuk (tanpa sisi zona/lahir dekat tepi).
  const tanpaKunci = jalan(
    mentah,
    persen,
    konfig,
    info.lebar,
    info.tinggi,
    {},
    {
      masukSisi: false,
      lahirTepi: false,
    },
  );
  // Rincian sumber masuk: hanya lewat sisi zona, hanya lahir dekat tepi masuk.
  const hanyaSisi = jalan(
    mentah,
    persen,
    konfig,
    info.lebar,
    info.tinggi,
    {},
    { lahirTepi: false },
  );
  const hanyaTepi = jalan(
    mentah,
    persen,
    konfig,
    info.lebar,
    info.tinggi,
    {},
    { masukSisi: false },
  );
  console.log(
    `masuk IO sejak awal | garis saja ${tanpaKunci.masukIoSejakAwal} | garis+sisi ${hanyaSisi.masukIoSejakAwal} (rata antrean ${hanyaSisi.antreanIo.rata}) | garis+tepi ${hanyaTepi.masukIoSejakAwal} (rata antrean ${hanyaTepi.antreanIo.rata}) | semua ${nyala.masukIoSejakAwal}`,
  );
  writeFileSync(
    path.join(OUT, 'antrean-io-1des.json'),
    JSON.stringify(
      {
        dibuat: new Date().toISOString(),
        garisMasukPx: GARIS_MASUK_PX,
        baru: nyala,
        sebelum: tanpaKunci,
      },
      null,
      2,
    ),
  );
  for (const [k, v] of Object.entries(nyala)) {
    if (k.startsWith('deret')) continue;
    console.log(
      `${k} | baru ${JSON.stringify(v)} | sebelum (tanpa masuk sisi/tepi) ${JSON.stringify((tanpaKunci as Record<string, unknown>)[k])}`,
    );
  }
  console.log(`deret io/detik: ${nyala.deretIoTiapDetik.join(',')}`);
  console.log(`deret terlihat/detik: ${nyala.deretTerlihatTiapDetik.join(',')}`);
}
