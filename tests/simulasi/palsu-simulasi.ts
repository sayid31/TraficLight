/**
 * Pengganti `riset/sumo/simulasi_ui.py` untuk tes (dijalankan dengan `bun`, bukan Python). Perilaku diatur env PALSU_MODE:
 * ok (bawaan), galat (ok:false SUMO_GALAT dengan jalur di pesan), mati (exit 1 tanpa keterangan), lama (progres lalu
 * tidur lama), jenuh (rencana LEWAT_JENUH), tanpa_deret (hasil lama), deret_panjang/deret_fase_salah/deret_tahap_salah/deret_rusak, tanpa_sumo (periksa sumo:false). PALSU_PID_FILE: tulis pid proses.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [sub, ...rest] = process.argv.slice(2);
const mode = process.env.PALSU_MODE ?? 'ok';
const arg = (n: string) => rest[rest.indexOf(n) + 1] as string;
const out = (o: unknown) => console.log(JSON.stringify(o));

if (process.env.PALSU_PID_FILE) writeFileSync(process.env.PALSU_PID_FILE, String(process.pid));

if (sub === 'periksa') {
  out({ ok: true, sumo: mode !== 'tanpa_sumo', traci: true, versi_sumo: '1.28.0' });
} else if (sub === 'rencana') {
  const m = JSON.parse(readFileSync(arg('--masukan'), 'utf8'));
  if (mode === 'jenuh')
    out({
      ok: false,
      kode: 'LEWAT_JENUH',
      pesan: 'Y total 1,2 >= 1.',
      y: { U: 0.6, T: 0.6, S: 0, B: 0 },
      y_total: 1.2,
    });
  else
    out({
      ok: true,
      y: { U: 0.2, T: 0.1, S: 0.1, B: 0.1 },
      y_total: 0.5,
      siklus_s: 60,
      hijau_s: { U: 20, T: 10, S: 10, B: 10 },
      dipotong: Object.keys(m.kaki).length !== 4,
    });
} else if (sub === 'jalankan') {
  const m = JSON.parse(readFileSync(arg('--masukan'), 'utf8'));
  if (rest.includes('--kerja')) writeFileSync(join(arg('--kerja'), 'sisa.tmp'), 'x');
  if (mode === 'jenuh') {
    out({
      ok: false,
      kode: 'LEWAT_JENUH',
      pesan: 'Y total 1,2',
      y: { U: 0.6, T: 0.6, S: 0, B: 0 },
      y_total: 1.2,
    });
    process.exit(2);
  }
  const total = m.algoritma.length * m.seed.length;
  let run = 0;
  for (const al of m.algoritma)
    for (const sd of m.seed) {
      run++;
      out({
        jenis: 'progres',
        run,
        total,
        algoritma: al,
        seed: sd,
        t_sim: m.ukur_s,
        t_akhir: m.ukur_s,
      });
      if (mode === 'lama') await Bun.sleep(60_000);
      if (mode === 'mati') process.exit(1);
      if (mode === 'galat') {
        out({
          ok: false,
          kode: 'SUMO_GALAT',
          pesan: 'sumo gagal di C:\\Rahasia\\sumo\\x.sumocfg dan /home/rahasia/y.xml',
        });
        process.exit(4);
      }
    }
  const metrik = (r: number) => ({ rata: r, bawah: r - 1, atas: r + 1 });
  const perKaki = Object.fromEntries(
    ['U', 'T', 'S', 'B'].map((k) => [
      k,
      {
        tundaan_rata_s: metrik(30),
        tunggu_p95_s: { rata: 80, bawah: null, atas: null },
        antrean_rata_m: metrik(10),
        antrean_terpanjang_m: metrik(40),
        lolos_per_jam: metrik(500),
        berhenti_rata: metrik(1.5),
      },
    ]),
  );
  const deretOk = () => ({
    langkah_s: 5,
    t0: 600,
    fase: [
      [600, 0, 'hijau'],
      [620, 0, 'kuning'],
      [623, 0, 'semua_merah'],
      [625, 1, 'hijau'],
    ],
    antrean_m: { U: [0, 3.5, null, 7], T: [1, 1, 2, 2], S: [0, 0, 0, 0], B: [5, 4, 3, 2] },
  });
  const deretMode = (): unknown => {
    const d: Record<string, unknown> = deretOk();
    if (mode === 'deret_panjang') {
      d.fase = Array.from({ length: 2500 }, (_, i) => [i, i % 4, 'hijau']);
      d.antrean_m = Object.fromEntries(
        ['U', 'T', 'S', 'B'].map((k) => [k, Array.from({ length: 2500 }, (_, i) => i)]),
      );
    }
    if (mode === 'deret_fase_salah') d.fase = [[600, 4, 'hijau']];
    if (mode === 'deret_tahap_salah') d.fase = [[600, 0, 'oranye']];
    if (mode === 'deret_t_mundur')
      d.fase = [
        [600, 0, 'hijau'],
        [590, 1, 'hijau'],
      ];
    if (mode === 'deret_panjang_beda') d.antrean_m = { U: [1, 2], T: [1], S: [1], B: [1] };
    if (mode === 'deret_rusak') return 'bukan objek';
    return d;
  };
  const algoritma = Object.fromEntries(
    m.algoritma.map((a: string) => [
      a,
      {
        ...(mode === 'tanpa_deret' ? {} : { deret: deretMode() }),
        per_kaki: perKaki,
        mutu: { teleport: 0, tabrakan: 0, kekekalan_selisih: 0 },
        hijau_rata_per_kaki_s: { U: 20, T: 10, S: 10, B: 10 },
        per_seed: [],
      },
    ]),
  );
  writeFileSync(arg('--keluar'), JSON.stringify({ versi: 1, param: {}, algoritma }));
  out({ ok: true });
}
