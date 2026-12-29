/**
 * Ukur kotak ganda (26 Nov 2026) pada `riset/asset/clip_60s.mp4` stride 3: deteksi pasca-NMS tersimpan dari jalur TS
 * (`storage/kesetaraan/mentah_onnx_nms.jsonl`, dibuat `tools/kesetaraan-3e.ts --kepala nms`: ffmpeg -> ONNX
 * `-nms` -> NMS TS, conf 0,1) -> ByteTrack TS -> MesinLalin (penanda dari `riset/asset/config.json`).
 *
 * Sumber kotak ganda per frame:
 *   (a) pasangan beda kelas IoU > 0,5 (lolos NMS per kelas);
 *   (b) pasangan kelas sama IoU <= 0,5 tetapi terkandung (IoA >= 0,8, rasio luas >= 0,3);
 *       info: terkandung beda kelas (TIDAK ditekan dedup);
 *   (c) dua track aktif pada objek sama (IoU > 0,6 atau terkandung kelas sama);
 *   (d) ID berganti: track baru lahir di dalam zona (bukan frame pertama), umur pendek, dan kandidat sambung.
 * Dibandingkan dedup MATI vs NYALA (`server/lalin/dedup.ts`). Ini bukti TIDAK LANGSUNG (tanpa hitungan manual).
 *
 * Pemakaian: bun run --cwd "<jalur>\dashboard" tools/ukur-kotak-ganda.ts
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  dedupDeteksi,
  hitungPasanganGanda,
  ioaDua,
  iouDua,
  jenisGanda,
  OPSI_PENYAMBUNG_BAWAAN,
  PenyambungTrack,
  rasioLuas,
  type TrackMasuk,
} from '../server/lalin/dedup';
import { type Titik, titikAcuan, titikDalamPoligon } from '../server/lalin/geometri';
import { keKonfigPython } from '../server/lalin/konfig';
import { MesinLalin } from '../server/lalin/mesin';
import { ByteTrack, KONFIG_BYTETRACK_PADAT } from '../server/lalin/pelacak/bytetrack';
import { bangunKonfigKlipUji } from './impor-penanda-klip-uji';
import type { DetMentah } from './kesetaraan-3e';

const DIR = path.resolve(import.meta.dir, '..');
const ROOT = DIR; // akar repo (folder induk `tools/`)
const OUT = path.join(DIR, 'storage', 'kesetaraan');
const MENTAH = path.join(OUT, 'mentah_onnx_nms.jsonl');
const FPS_EFEKTIF = 10;

const r2 = (v: number) => Math.round(v * 100) / 100;

interface Hasil {
  frame: number;
  kotakPerFrame: number;
  a_antarKelasPerFrame: number;
  b_terkandungPerFrame: number;
  info_terkandungBedaKelasPerFrame: number;
  persenFrameAdaGandaAB: number;
  /** Kotak besar yang menelan >= 2 kotak lain (risiko kendaraan unik hilang bila dedup). */
  kotakMenelanDuaPlus: number;
  c_trackGandaPerFrame: number;
  persenFrameAdaTrackGanda: number;
  idUnik: number;
  idUmurKurang3: number;
  d_idLahirDiZona: number;
  d_kandidatSambung: number;
  trackPerFrame: number;
  diZonaRata: Record<string, number>;
  dedupDibuangPerFrame: number;
  /** Kejadian kotak tersimpan menekan >= 2 kotak yang satu sama lain bukan ganda (kendaraan unik bisa hilang). */
  frameKotakMenekanDuaObjek: number;
  /** Kotak dibuang yang titik acuannya > 0,3 x diagonal (kotak lebih kecil) dari kotak penekannya. */
  dibuangAcuanJauhPerFrame: number;
  peristiwa: string;
  hitungan: Record<string, unknown>;
}

export function ukur(
  mentah: readonly DetMentah[][],
  dedup: boolean,
  cfg: ReturnType<typeof keKonfigPython>,
  lebar: number,
  tinggi: number,
): Hasil {
  const pelacak = new ByteTrack(KONFIG_BYTETRACK_PADAT);
  const penyambung = dedup ? new PenyambungTrack() : null;
  const pengukurSambung = new PenyambungTrack(); // hanya untuk menghitung kandidat (d) pada jalur tanpa dedup
  const mesin = new MesinLalin(cfg, {
    lebar,
    tinggi,
    fpsEfektif: FPS_EFEKTIF,
  });
  const zona = cfg.zones.map((z) => ({
    nama: z.name,
    poligon: z.points.map((p) => [p[0], p[1]] as Titik),
  }));
  let kotak = 0;
  let a = 0;
  let b = 0;
  let bInfo = 0;
  let frameAB = 0;
  let menelan = 0;
  let c = 0;
  let frameC = 0;
  let nTrack = 0;
  const dilihat = new Map<number, number>();
  let lahirDiZona = 0;
  let potensiHilang = 0;
  let dibuang = 0;
  let acuanJauh = 0;
  const diZona: Record<string, number> = Object.fromEntries(zona.map((z) => [z.nama, 0]));
  mentah.forEach((baris, seq) => {
    let dets = baris.map(([x1, y1, x2, y2, skor, kelas]) => ({
      kotak: [x1, y1, x2, y2] as [number, number, number, number],
      skor,
      kelas,
    }));
    if (dedup) {
      const asal = dets;
      dets = dedupDeteksi(dets).simpan;
      // Potensi hilang: kotak tersimpan yang menekan >= 2 kotak yang satu sama lain BUKAN ganda.
      const ditekan = asal.filter((d) => !dets.includes(d));
      for (const s of dets) {
        const milik = ditekan.filter((d) => jenisGanda(s, d) !== null);
        let lepas = false;
        for (let i = 0; i < milik.length && !lepas; i++)
          for (let j = i + 1; j < milik.length; j++)
            if (jenisGanda(milik[i] as never, milik[j] as never) === null) {
              lepas = true;
              break;
            }
        if (lepas) potensiHilang++;
      }
      dibuang += ditekan.length;
      // Titik acuan (tengah-bawah) kotak yang dibuang jauh dari kotak penekannya = mungkin kendaraan lain.
      for (const x of ditekan) {
        const s = dets.find((k) => jenisGanda(k, x) !== null);
        if (!s) continue;
        const [ax, ay] = titikAcuan(x.kotak, 'bottom');
        const [bx, by] = titikAcuan(s.kotak, 'bottom');
        const kecil = Math.min(
          Math.hypot(x.kotak[2] - x.kotak[0], x.kotak[3] - x.kotak[1]),
          Math.hypot(s.kotak[2] - s.kotak[0], s.kotak[3] - s.kotak[1]),
        );
        if (Math.hypot(ax - bx, ay - by) > 0.3 * kecil) acuanJauh++;
      }
    }
    kotak += dets.length;
    const p = hitungPasanganGanda(dets);
    a += p.antarKelas;
    b += p.terkandung;
    bInfo += p.terkandungAntarKelas;
    if (p.antarKelas + p.terkandung > 0) frameAB++;
    for (const besar of dets) {
      let n = 0;
      for (const kecil of dets)
        if (
          kecil !== besar &&
          kecil.kelas === besar.kelas &&
          ioaDua(besar.kotak, kecil.kotak) >= 0.8 &&
          rasioLuas(besar.kotak, kecil.kotak) >= 0.3 &&
          iouDua(besar.kotak, kecil.kotak) <= 0.5 &&
          (kecil.kotak[2] - kecil.kotak[0]) * (kecil.kotak[3] - kecil.kotak[1]) <
            (besar.kotak[2] - besar.kotak[0]) * (besar.kotak[3] - besar.kotak[1])
        )
          n++;
      if (n >= 2) menelan++;
    }
    const mentahTrack: TrackMasuk[] = pelacak.perbarui(dets, seq);
    if (!penyambung) pengukurSambung.perbarui(mentahTrack, seq);
    const tracks = penyambung ? penyambung.perbarui(mentahTrack, seq) : mentahTrack;
    nTrack += tracks.length;
    let cIni = 0;
    for (let i = 0; i < tracks.length; i++)
      for (let j = i + 1; j < tracks.length; j++) {
        const x = tracks[i] as TrackMasuk;
        const y = tracks[j] as TrackMasuk;
        if (
          iouDua(x.kotak, y.kotak) > OPSI_PENYAMBUNG_BAWAAN.iouGanda ||
          (x.kelas === y.kelas &&
            ioaDua(x.kotak, y.kotak) >= OPSI_PENYAMBUNG_BAWAAN.ioaGanda &&
            rasioLuas(x.kotak, y.kotak) >= OPSI_PENYAMBUNG_BAWAAN.rasioLuasMin)
        )
          cIni++;
      }
    c += cIni;
    if (cIni) frameC++;
    for (const t of tracks) {
      if (!dilihat.has(t.id) && seq > 0) {
        const q = titikAcuan(t.kotak, 'bottom');
        if (zona.some((z) => titikDalamPoligon(z.poligon, q))) lahirDiZona++;
      }
      dilihat.set(t.id, (dilihat.get(t.id) ?? 0) + 1);
    }
    const h = mesin.perbarui(tracks.map((t) => ({ id: t.id, kotak: t.kotak, kelas: t.kelas })));
    for (const [nama, s] of Object.entries(h.zona)) diZona[nama] = (diZona[nama] ?? 0) + s.n;
  });
  const n = Math.max(1, mentah.length);
  const ring = mesin.ringkasan();
  const ant = mesin.ringkasanAntrean();
  return {
    frame: mentah.length,
    kotakPerFrame: r2(kotak / n),
    a_antarKelasPerFrame: r2(a / n),
    b_terkandungPerFrame: r2(b / n),
    info_terkandungBedaKelasPerFrame: r2(bInfo / n),
    persenFrameAdaGandaAB: r2((100 * frameAB) / n),
    kotakMenelanDuaPlus: menelan,
    c_trackGandaPerFrame: r2(c / n),
    persenFrameAdaTrackGanda: r2((100 * frameC) / n),
    idUnik: dilihat.size,
    idUmurKurang3: [...dilihat.values()].filter((v) => v < 3).length,
    d_idLahirDiZona: lahirDiZona,
    d_kandidatSambung: penyambung
      ? penyambung.statistik.disambung
      : pengukurSambung.statistik.disambung,
    trackPerFrame: r2(nTrack / n),
    diZonaRata: Object.fromEntries(Object.entries(diZona).map(([k, v]) => [k, r2(v / n)])),
    dedupDibuangPerFrame: r2(dibuang / n),
    frameKotakMenekanDuaObjek: potensiHilang,
    dibuangAcuanJauhPerFrame: r2(acuanJauh / n),
    peristiwa: mesin.peristiwa.map((e) => `${e.bingkai}:${e.arah}:${e.id}:${e.kelas}`).join(' '),
    hitungan: {
      garis: Object.fromEntries(
        Object.entries(ring).map(([g, r]) => [
          g,
          { masuk: r.masuk.perKelas, keluar: r.keluar.perKelas },
        ]),
      ),
      keluarAntreanUmur3: ant.keluar,
      ...(penyambung ? { penyambung: penyambung.statistik } : {}),
    },
  };
}

if (import.meta.main) {
  if (!existsSync(MENTAH)) {
    console.error(
      'mentah_onnx_nms.jsonl belum ada: jalankan dulu tools/kesetaraan-3e.ts --kepala nms --tanpa-python',
    );
    process.exit(1);
  }
  const mentah = readFileSync(MENTAH, 'utf8')
    .split('\n')
    .filter((s) => s.trim())
    .map((s) => (JSON.parse(s) as { dets: DetMentah[] }).dets);
  const info = JSON.parse(readFileSync(path.join(OUT, 'info_ts_nms.json'), 'utf8')) as {
    lebar: number;
    tinggi: number;
  };
  const konfig = bangunKonfigKlipUji(
    readFileSync(path.join(ROOT, 'riset', 'asset', 'config.json'), 'utf8'),
  );
  const cfg = keKonfigPython(konfig, { lebar: info.lebar, tinggi: info.tinggi });
  const mati = ukur(mentah, false, cfg, info.lebar, info.tinggi);
  const nyala = ukur(mentah, true, cfg, info.lebar, info.tinggi);
  const hasil = { dibuat: new Date().toISOString(), dedupMati: mati, dedupNyala: nyala };
  writeFileSync(path.join(OUT, 'kotak-ganda.json'), JSON.stringify(hasil, null, 2));
  console.log(`ukuran | dedup mati | dedup nyala`);
  for (const k of Object.keys(mati) as (keyof Hasil)[])
    console.log(`${k} | ${JSON.stringify(mati[k])} | ${JSON.stringify(nyala[k])}`);
}
