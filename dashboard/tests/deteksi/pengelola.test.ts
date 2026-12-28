/**
 * Pengelola sesi live dengan sumber/detektor/pengode PALSU (tanpa ffmpeg, tanpa model, tanpa jaringan).
 * Yang diuji: satu sesi saja (penonton kamera yang sama bergabung), buang frame lama, peringatan FPS < 3, sambung ulang dengan jeda bertambah,
 * berhenti otomatis tanpa klien / saat klien menutup / `henti`, tidak ada alamat di pesan dan log, privasi.
 */
import { afterEach, describe, expect, test } from 'bun:test';
// Tes hitungan (26 Nov 2026): zona antrean saja, area lain terpisah, dedup kotak ganda, garis masuk antrean.
import { turunanRahasia } from '../../server/cctv/penyamaran';
import type { Detektor } from '../../server/deteksi/detektor';
import type { KeadaanLive, PesanServer } from '../../server/deteksi/kontrak-live';
import { ambilKunci, kameraLiveAktif, lepasKunci } from '../../server/deteksi/kunci-kamera';
import {
  type DepPengelola,
  GalatLive,
  type KlienLive,
  type KonteksLive,
  PengelolaLive,
  type PeristiwaAuditLive,
  SAMBUNG_LIVE,
  tambahKumulatif,
} from '../../server/deteksi/pengelola';
import type { PengodeJpeg } from '../../server/deteksi/pengode-jpeg';
import {
  AntreanBingkai,
  type FrameMentah,
  type InfoSumber,
  jedaSambung,
  type SumberVideo,
} from '../../server/deteksi/sumber';
import { dariKonfigPython, type KonfigKamera } from '../../server/lalin/konfig';
import { type BarisSampel, PenulisSampel } from '../../server/sampel/penulis';

const W = 64;
const H = 48;
const tidur = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function tunggu(kondisi: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!kondisi()) {
    if (Date.now() - t0 > ms) throw new Error('kondisi tidak tercapai tepat waktu');
    await tidur(5);
  }
}

class KlienPalsu implements KlienLive {
  pesan: PesanServer[] = [];
  hidup = true;
  ditutup = false;
  kirim(p: PesanServer) {
    this.pesan.push(p);
  }
  tutup() {
    this.ditutup = true;
  }
  tersambung() {
    return this.hidup;
  }
  frame() {
    return this.pesan.filter((p) => p.t === 'frame');
  }
  status() {
    return this.pesan.filter((p) => p.t === 'status');
  }
  galat() {
    return this.pesan.filter((p) => p.t === 'galat');
  }
  keadaan(): KeadaanLive[] {
    return this.status().map((s) => (s.t === 'status' ? s.keadaan : 'diam'));
  }
}

const info = (o: Partial<InfoSumber> = {}): InfoSumber => ({
  label: 'palsu',
  status: 'baru',
  lebar: W,
  tinggi: H,
  fps: 30,
  dibuang: 0,
  sambungUlang: 0,
  tertinggalMs: 0,
  galatTerakhir: null,
  ...o,
});

function frame(seq: number): FrameMentah {
  return {
    pts: seq / 10,
    lebar: W,
    tinggi: H,
    data: new Uint8Array(W * H * 3),
    seq,
    diterimaMs: Date.now(),
  };
}

interface OpsiSumberPalsu {
  jumlah?: number;
  jedaMs?: number;
  gagalBuka?: Error;
  /** Tanpa akhir: terus menghasilkan sampai ditutup. */
  tanpaAkhir?: boolean;
  /** Produsen cepat ke antrean 'terbaru' kapasitas 1 (menguji buang frame lama). */
  banjir?: boolean;
  statusAkhir?: InfoSumber['status'];
}

class SumberPalsu implements SumberVideo {
  readonly info: InfoSumber = info();
  private ditutup = false;
  private readonly antrean = new AntreanBingkai(1, 'terbaru');
  constructor(private readonly o: OpsiSumberPalsu = {}) {}
  async buka() {
    if (this.o.gagalBuka) throw this.o.gagalBuka;
    this.info.status = 'berjalan';
    void this.produksi();
  }
  private async produksi() {
    const n = this.o.tanpaAkhir || this.o.banjir ? Number.MAX_SAFE_INTEGER : (this.o.jumlah ?? 5);
    for (let i = 0; i < n && !this.ditutup; i++) {
      this.antrean.push(frame(i));
      await tidur(this.o.jedaMs ?? (this.o.banjir ? 2 : 20));
    }
    if (!this.ditutup) this.info.status = this.o.statusAkhir ?? 'putus';
    this.antrean.tutup();
  }
  async *bingkai() {
    while (true) {
      const f = await this.antrean.ambil();
      if (!f) return;
      this.info.dibuang = this.antrean.dibuang;
      yield f;
    }
  }
  async tutup() {
    this.ditutup = true;
    this.info.status = 'ditutup';
    this.antrean.tutup();
  }
}

class DetektorPalsu implements Detektor {
  dimuat = 0;
  ditutup = 0;
  panggilan = 0;
  constructor(
    private readonly o: { jedaMs?: number; gagalMuat?: boolean; kotak?: number[] } = {},
  ) {}
  async muat() {
    this.dimuat++;
    if (this.o.gagalMuat) throw new Error('berkas model rusak');
  }
  async deteksi() {
    this.panggilan++;
    if (this.o.jedaMs) await tidur(this.o.jedaMs);
    // dua kotak: motor (kelas 3) di dalam zona antrean, mobil (kelas 2) di luar
    return { dets: this.o.kotak ?? [10, 30, 20, 40, 0.9, 3, 30, 2, 40, 12, 0.8, 2], inferMs: 1 };
  }
  async tutup() {
    this.ditutup++;
  }
}

const pengodePalsu: PengodeJpeg = {
  kode: async () => new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]),
  tutup() {},
};

function konfigUji(): KonfigKamera {
  return dariKonfigPython(
    {
      lines: [{ name: 'henti', a: [0, 24], b: [64, 24], from: [32, 40] }],
      zones: [
        {
          name: 'antrean',
          garis_henti: 'henti',
          points: [
            [0, 24],
            [64, 24],
            [64, 48],
            [0, 48],
          ],
        },
      ],
    },
    { kameraId: 'klip-uji', ukuran: { lebar: W, tinggi: H } },
  );
}

interface Rakitan {
  dep: DepPengelola;
  audit: PeristiwaAuditLive[];
  log: string[];
  detektor: DetektorPalsu;
  sumber: SumberPalsu[];
  filterPengode: Array<string | null>;
  buatSumber: { n: number; berikut: (n: number) => SumberPalsu };
}

function rakit(
  o: {
    detektor?: ConstructorParameters<typeof DetektorPalsu>[0];
    sumber?: (n: number) => SumberPalsu;
    penanda?: KonfigKamera | null;
    privasi?: () => ReturnType<DepPengelola['muatPrivasi']>;
    rahasia?: readonly string[];
    periksa?: DepPengelola['periksa'];
  } = {},
): Rakitan {
  const detektor = new DetektorPalsu(o.detektor);
  const audit: PeristiwaAuditLive[] = [];
  const log: string[] = [];
  const sumber: SumberPalsu[] = [];
  const filterPengode: Array<string | null> = [];
  const buatSumber = {
    n: 0,
    berikut: o.sumber ?? (() => new SumberPalsu({ tanpaAkhir: true })),
  };
  const dep: DepPengelola = {
    periksa: o.periksa ?? (() => {}),
    buatSumber: () => {
      const s = buatSumber.berikut(buatSumber.n++);
      sumber.push(s);
      return { sumber: s, fpsEfektif: () => 10, rahasia: o.rahasia ?? [] };
    },
    fabrikDetektor: () => detektor,
    fabrikPengode: (p) => {
      filterPengode.push(p.filter);
      return pengodePalsu;
    },
    muatPenanda: () => (o.penanda === undefined ? konfigUji() : o.penanda),
    muatPrivasi: o.privasi ?? (() => null),
    muatLatar: async () => null,
    audit: (e) => audit.push(e),
    log: (pesan, meta) => log.push(`${pesan} ${JSON.stringify(meta ?? {})}`),
  };
  return { dep, audit, log, detektor, sumber, filterPengode, buatSumber };
}

const konteks: KonteksLive = { actor: { id: 'u1', email: 'a@b.c' }, headers: null };
const aktif: PengelolaLive[] = [];
function buat(dep: DepPengelola, o: ConstructorParameters<typeof PengelolaLive>[1] = {}) {
  const p = new PengelolaLive(dep, { jedaStatusMs: 25, fpsMaks: 50, ...o });
  aktif.push(p);
  return p;
}
afterEach(async () => {
  for (const p of aktif.splice(0)) await p.tutupSemua();
});

describe('PengelolaLive', () => {
  test('frame berisi kotak berpelacak, hitungan dari mesin, JPEG base64 dan kontrak bidang', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 2);
    const f = k.frame()[0];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(Object.keys(f).sort()).toEqual(
      [
        'fps',
        'hitungan',
        'jpegBase64',
        'kotak',
        'latensiMs',
        'lebar',
        'pts',
        'seq',
        't',
        'tinggi',
      ].sort(),
    );
    expect(f.lebar).toBe(W);
    expect(f.tinggi).toBe(H);
    expect(Buffer.from(f.jpegBase64, 'base64')[0]).toBe(0xff);
    expect(f.kotak).toHaveLength(2);
    expect(Object.keys(f.kotak[0] ?? {}).sort()).toEqual(
      ['id', 'kelas', 'skor', 'status', 'x1', 'x2', 'y1', 'y2'].sort(),
    );
    expect(new Set(f.kotak.map((b) => b.kelas))).toEqual(new Set(['motor', 'mobil']));
    expect(f.hitungan.adaPenanda).toBe(true);
    // motor (titik bawah-tengah 15,40) di zona; mobil (35,12) di luar
    expect(f.hitungan.totalDiZona).toBe(1);
    expect(f.hitungan.perKelasDiZona).toEqual({ motor: 1 });
    expect(f.hitungan.antreanPersen).toBeNull(); // tanpa latar
    expect(f.latensiMs).toBeGreaterThanOrEqual(0);
    expect(k.status()[0]).toMatchObject({
      t: 'status',
      keadaan: 'menghubungkan',
      kameraId: 'klip-uji',
      sumber: 'rekaman',
    });
    expect(k.keadaan()).toContain('berjalan');
    expect(p.aktif).toEqual({ kameraId: 'klip-uji', sumber: 'rekaman' });
  });

  test('tanpa penanda: hanya kotak dan jumlah total (adaPenanda false)', async () => {
    const r = rakit({ penanda: null });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    const f = k.frame()[0];
    if (f?.t !== 'frame') throw new Error();
    expect(f.hitungan).toEqual({
      perKelasDiZona: { motor: 1, mobil: 1 },
      totalDiZona: 2,
      masuk: 0,
      keluar: 0,
      menunggu: 0,
      antreanPersen: null,
      adaPenanda: false,
    });
  });

  test('hitungan: hanya zona antrean di total, area lain terpisah, kotak ganda beda kelas dibuang (dedup)', async () => {
    const konfig = dariKonfigPython(
      {
        lines: [{ name: 'henti', a: [0, 24], b: [64, 24], from: [32, 40] }],
        zones: [
          {
            name: 'antrean',
            garis_henti: 'henti',
            points: [
              [0, 24],
              [64, 24],
              [64, 48],
              [0, 48],
            ],
          },
          {
            name: 'area lain',
            points: [
              [0, 0],
              [64, 0],
              [64, 48],
              [0, 48],
            ],
          },
        ],
      },
      { kameraId: 'klip-uji', ukuran: { lebar: W, tinggi: H } },
    );
    // motor + "mobil" pada objek yang sama (beda kelas, IoU > 0,5) di zona antrean; mobil lain di luar antrean
    const kotak = [10, 30, 20, 40, 0.9, 3, 10, 30, 20, 41, 0.5, 2, 30, 2, 40, 12, 0.8, 2];
    const hasil = async (dedup: boolean) => {
      const r = rakit({ penanda: konfig, detektor: { kotak } });
      const k = new KlienPalsu();
      const p = buat(r.dep, { dedup });
      await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
      await tunggu(() => k.frame().length >= 1);
      const f = k.frame()[0];
      await p.tutupSemua();
      if (f?.t !== 'frame') throw new Error('bukan frame');
      return f;
    };
    const nyala = await hasil(true);
    expect(nyala.kotak).toHaveLength(2);
    expect(nyala.hitungan.totalDiZona).toBe(1);
    expect(nyala.hitungan.perKelasDiZona).toEqual({ motor: 1 });
    expect(nyala.hitungan.areaLain).toEqual({ total: 2, perKelas: { motor: 1, mobil: 1 } });
    expect(nyala.hitungan.adaGarisMasuk).toBe(false);
    const mati = await hasil(false);
    expect(mati.kotak).toHaveLength(3);
    expect(mati.hitungan.totalDiZona).toBe(2);
    expect(mati.hitungan.areaLain?.total).toBe(3);
  });

  test('kamera bergaris masuk antrean: adaGarisMasuk true dan rincian per kelas tersedia', async () => {
    const konfig = konfigUji();
    const kaki = konfig.kaki[0];
    if (!kaki) throw new Error('kaki tidak ada');
    kaki.garisMasuk = { id: 'm', nama: 'masuk', a: [0, 0.9], b: [1, 0.9], dari: [0.5, 1] };
    const r = rakit({ penanda: konfig });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 2);
    const f = k.frame()[1];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(f.hitungan.adaGarisMasuk).toBe(true);
    expect(f.hitungan.masuk).toBe(0);
    expect(f.hitungan.masukPerKelas).toEqual({});
    expect(f.hitungan.keluarPerKelas).toEqual({});
    // antrean input-output per kaki (27 Nov 2026): tersedia untuk kaki bergaris masuk
    expect(f.hitungan.kaki).toHaveLength(1);
    const io = f.hitungan.kaki?.[0]?.antreanIo;
    expect(io).not.toBeNull();
    expect(io?.total).toBe(f.hitungan.kaki?.[0]?.terlihat.total);
    expect(f.hitungan.antreanIo?.total).toBe(io?.total);
    expect(f.hitungan.kotakTersembunyi).toBe(0);
    // antrean % dari kotak (1 Des 2026): ada walau tanpa latar; angka latar tetap bidang terpisah
    const ak = f.hitungan.kaki?.[0]?.antreanKotakPersen;
    expect(typeof ak).toBe('number');
    expect(f.hitungan.antreanKotakPersen).toBe(ak ?? null);
    // rincian rumus tersedia
    expect(io?.masuk).toBe(0);
    expect(io?.keluar).toBe(0);
    expect(io?.penyesuaian).toBe(0);
    expect(io?.masukMacet).toBe(false);
  });

  test('kaki tanpa garis masuk: antreanIo null per kaki dan total', async () => {
    const r = rakit({ penanda: konfigUji() });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    const f = k.frame()[0];
    await p.tutupSemua();
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(f.hitungan.kaki?.[0]?.antreanIo).toBeNull();
    expect(f.hitungan.antreanIo).toBeNull();
  });

  test('satu sesi untuk seluruh server: penonton kedua bergabung; kamera lain ditolak; sesi baru setelah berhenti', async () => {
    const r = rakit();
    const a = new KlienPalsu();
    const b = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(a, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await p.mulai(b, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    expect(p.jumlahPenonton).toBe(2);
    expect(r.buatSumber.n).toBe(1); // satu sumber untuk dua penonton
    let galat: unknown;
    try {
      await p.mulai(new KlienPalsu(), { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    } catch (e) {
      galat = e;
    }
    expect(galat).toBeInstanceOf(GalatLive);
    expect((galat as GalatLive).kode).toBe('KAMERA_LAIN_AKTIF');
    // henti satu penonton hanya melepas penonton itu
    p.henti(b);
    expect(p.aktif).not.toBeNull();
    expect(p.jumlahPenonton).toBe(1);
    p.henti(a);
    await p.mulai(b, { kameraId: 'cam-a', sumber: 'cctv' }, konteks); // menunggu pembersihan, lalu mulai
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
  });

  test('masukan tidak sah ditolak; mode rekaman hanya untuk klip-uji', async () => {
    const r = rakit();
    const p = buat(r.dep);
    const k = new KlienPalsu();
    const kode = async (kameraId: unknown, sumber: unknown) => {
      try {
        await p.mulai(k, { kameraId, sumber }, konteks);
      } catch (e) {
        return (e as GalatLive).kode;
      }
      return 'ok';
    };
    expect(await kode(12, 'cctv')).toBe('KAMERA_TIDAK_VALID');
    expect(await kode('x'.repeat(200), 'cctv')).toBe('KAMERA_TIDAK_VALID');
    expect(await kode('a', 'hls')).toBe('SUMBER_TIDAK_VALID');
    expect(await kode('cam-lain', 'rekaman')).toBe('KAMERA_TIDAK_VALID');
    expect(p.aktif).toBeNull();
  });

  test('periksa() yang menolak membatalkan sesi dan tidak mengunci kamera', async () => {
    const r = rakit({
      periksa: () => {
        throw new GalatLive('KAMERA_TIDAK_ADA', 'Kamera tidak ada di daftar CCTV.');
      },
    });
    const p = buat(r.dep);
    let kode = '';
    try {
      await p.mulai(new KlienPalsu(), { kameraId: 'cam-x', sumber: 'cctv' }, konteks);
    } catch (e) {
      kode = (e as GalatLive).kode;
    }
    expect(kode).toBe('KAMERA_TIDAK_ADA');
    expect(p.aktif).toBeNull();
    expect(kameraLiveAktif()).toBeNull();
  });

  test('sesi cctv mengunci kamera selama berjalan dan melepasnya saat berhenti', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    expect(kameraLiveAktif()).toBe('cam-a');
    p.henti(k);
    await p.tutupSemua();
    expect(kameraLiveAktif()).toBeNull();
  });

  test('rekaman klip latih berjalan: live kamera SAMA boleh, kamera lain ditolak; kunci tiap pemilik saling terpisah', async () => {
    const r = rakit();
    const p = buat(r.dep);
    expect(ambilKunci('cam-a', 'rekam')).toBe(true); // rekaman klip memegang cam-a
    let kode = '';
    try {
      await p.mulai(new KlienPalsu(), { kameraId: 'cam-b', sumber: 'cctv' }, konteks);
    } catch (e) {
      kode = (e as GalatLive).kode;
    }
    expect(kode).toBe('SESI_SIBUK');
    expect(p.aktif).toBeNull();
    const k = new KlienPalsu();
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    expect(p.aktif).toEqual({ kameraId: 'cam-a', sumber: 'cctv' });
    p.henti(k);
    await p.tutupSemua();
    expect(kameraLiveAktif()).toBe('cam-a'); // live berhenti: kunci rekaman tetap
    // live baru saat rekam masih jalan, lalu rekam selesai: kunci live tetap
    const k2 = new KlienPalsu();
    await p.mulai(k2, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    lepasKunci('rekam');
    expect(kameraLiveAktif()).toBe('cam-a');
    p.henti(k2);
    await p.tutupSemua();
    expect(kameraLiveAktif()).toBeNull();
  });

  test('henti: status diam, audit mulai+henti tanpa alamat, sumber dan detektor ditutup', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    p.henti(k);
    await p.tutupSemua();
    expect(k.keadaan().at(-1)).toBe('diam');
    expect(r.audit.map((a) => a.aksi)).toEqual(['mulai', 'henti']);
    expect(r.audit[1]).toMatchObject({
      alasan: 'klien-henti',
      kameraId: 'klip-uji',
      sumber: 'rekaman',
    });
    expect(r.detektor.ditutup).toBeGreaterThanOrEqual(1);
    expect(r.sumber[0]?.info.status).toBe('ditutup');
    expect(p.aktif).toBeNull();
  });

  test('klien menutup sambungan: penonton dilepas, sesi berhenti setelah batas tanpa penonton', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep, { batasTanpaKlienMs: 150 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    p.lepas(k);
    expect(p.jumlahPenonton).toBe(0);
    expect(p.aktif).not.toBeNull(); // masih ada jeda (mis. halaman dimuat ulang)
    await tunggu(() => p.aktif === null, 2000);
    expect(r.audit.at(-1)?.alasan).toBe('tanpa-klien');
  });

  test('tidak ada klien tersambung selama batas waktu: berhenti otomatis', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep, { batasTanpaKlienMs: 120 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    k.hidup = false;
    await tunggu(() => p.aktif === null, 2000);
    expect(r.audit.at(-1)?.alasan).toBe('tanpa-klien');
  });

  test('klien tersambung terus: tidak berhenti walau melewati batas', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep, { batasTanpaKlienMs: 80 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tidur(300);
    expect(p.aktif).not.toBeNull();
  });

  test('buang frame lama: pemroses lambat selalu mengambil frame terbaru, tidak ada antrean menumpuk', async () => {
    const r = rakit({
      detektor: { jedaMs: 120 },
      sumber: () => new SumberPalsu({ banjir: true }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { fpsMaks: 50 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 5, 5000);
    const pts = k.frame().map((f) => (f.t === 'frame' ? f.pts * 10 : 0));
    // produsen 500 frame/dtk, pemroses ~8/dtk: nomor frame melompat jauh (yang lama dibuang)
    const lompatan = pts.slice(1).map((v, i) => v - (pts[i] ?? 0));
    expect(Math.min(...lompatan)).toBeGreaterThan(5);
    expect(r.sumber[0]?.info.dibuang).toBeGreaterThan(20);
    // latensi tidak membengkak seperti antrean (kira-kira satu siklus deteksi)
    const lat = k.frame().map((f) => (f.t === 'frame' ? f.latensiMs : 0));
    expect(Math.max(...lat)).toBeLessThan(600);
  });

  test('FPS efektif < 3 setelah beberapa detik: peringatanFps true; FPS normal: false', async () => {
    const lambat = rakit({ detektor: { jedaMs: 450 } }); // ~2 FPS
    const k = new KlienPalsu();
    const p = buat(lambat.dep, { fpsMaks: 50, jendelaFpsMs: 1500, awalPeringatanMs: 800 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.status().some((s) => s.t === 'status' && s.peringatanFps), 5000);
    const s = k
      .status()
      .filter((x) => x.t === 'status' && x.peringatanFps)
      .at(-1);
    expect(s?.t === 'status' && s.fps).toBeLessThan(3);
    expect(s?.t === 'status' && s.fps).toBeGreaterThan(0);
    await p.tutupSemua();

    const cepat = rakit({ detektor: { jedaMs: 10 } });
    const k2 = new KlienPalsu();
    const p2 = buat(cepat.dep, { fpsMaks: 20, jendelaFpsMs: 1500, awalPeringatanMs: 300 });
    await p2.mulai(k2, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tidur(900);
    expect(k2.status().some((x) => x.t === 'status' && x.peringatanFps)).toBe(false);
    const fpsAkhir = k2.status().at(-1);
    expect(fpsAkhir?.t === 'status' && fpsAkhir.fps).toBeGreaterThan(3);
  });

  test('FPS dibatasi fpsMaks walau sumber dan detektor cepat', async () => {
    const r = rakit({ detektor: { jedaMs: 1 }, sumber: () => new SumberPalsu({ banjir: true }) });
    const k = new KlienPalsu();
    const p = buat(r.dep, { fpsMaks: 10 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tidur(1000);
    await p.tutupSemua();
    expect(k.frame().length).toBeLessThanOrEqual(13); // 10/dtk (+ frame pertama, toleransi jitter)
    expect(k.frame().length).toBeGreaterThanOrEqual(6);
  });

  test('sambung ulang: jeda bertambah, percobaan dilaporkan, pulih ke berjalan dan percobaan kembali 0', async () => {
    const waktuBuka: number[] = [];
    const r = rakit({
      sumber: (n) => {
        waktuBuka.push(Date.now());
        return n < 3
          ? new SumberPalsu({ gagalBuka: new Error('koneksi ditolak') })
          : new SumberPalsu({ tanpaAkhir: true });
      },
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { sambung: { awalMs: 60, maksMs: 1000, faktor: 2, maksPercobaan: 1e9 } });
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    await tunggu(() => k.keadaan().includes('berjalan'), 5000);
    const ulang = k.status().filter((s) => s.t === 'status' && s.keadaan === 'menyambung-ulang');
    const percobaan = [...new Set(ulang.map((s) => (s.t === 'status' ? s.percobaanSambung : -1)))];
    expect(percobaan).toEqual([1, 2, 3]);
    expect(ulang.every((s) => s.t === 'status' && /percobaan \d/.test(s.pesan ?? ''))).toBe(true);
    // selang antar percobaan membesar: ~60, ~120, ~240 ms
    const selang = waktuBuka.slice(1).map((v, i) => v - (waktuBuka[i] ?? 0));
    expect(selang[0]).toBeGreaterThanOrEqual(50);
    expect(selang[1]).toBeGreaterThan(selang[0] as number);
    expect(selang[2]).toBeGreaterThan(selang[1] as number);
    await tunggu(() => k.frame().length >= 1);
    const akhir = k
      .status()
      .filter((s) => s.t === 'status' && s.keadaan === 'berjalan')
      .at(-1);
    expect(akhir?.t === 'status' && akhir.percobaanSambung).toBe(0);
  });

  test('kebijakan jeda bawaan: 2 -> 4 -> 8 ... maksimum 60 detik, tanpa menyerah', () => {
    const j = [1, 2, 3, 4, 5, 6, 7, 8, 20].map((n) => jedaSambung(n, SAMBUNG_LIVE));
    expect(j).toEqual([2000, 4000, 8000, 16000, 32000, 60000, 60000, 60000, 60000]);
    expect(SAMBUNG_LIVE.maksPercobaan).toBeGreaterThan(1e6);
  });

  test('sumber putus di tengah jalan: status menyambung-ulang lalu sesi menyambung lagi', async () => {
    const r = rakit({
      sumber: (n) =>
        n === 0
          ? new SumberPalsu({ jumlah: 3, statusAkhir: 'putus' })
          : new SumberPalsu({ tanpaAkhir: true }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { sambung: { awalMs: 40, maksMs: 200, faktor: 2, maksPercobaan: 1e9 } });
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    await tunggu(() => r.buatSumber.n >= 2 && k.frame().length >= 5, 5000);
    expect(k.keadaan()).toContain('menyambung-ulang');
  });

  test('rekaman yang selesai diulang dari awal (loop) tanpa jeda sambung ulang', async () => {
    const r = rakit({
      sumber: () => new SumberPalsu({ jumlah: 3, statusAkhir: 'selesai' }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => r.buatSumber.n >= 3 && k.frame().length >= 8, 5000);
    expect(k.keadaan()).not.toContain('menyambung-ulang');
  });

  test('model gagal dimuat: galat MODEL_GAGAL, sesi berakhir, pesan tanpa rincian internal', async () => {
    const r = rakit({ detektor: { gagalMuat: true } });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => p.aktif === null, 3000);
    const g = k.galat()[0];
    expect(g).toMatchObject({ t: 'galat', kode: 'MODEL_GAGAL' });
    expect(k.keadaan().at(-1)).toBe('galat');
    expect(JSON.stringify(k.pesan)).not.toContain('rusak');
    expect(r.audit.at(-1)?.alasan).toBe('galat');
  });

  test('berkas privasi rusak: sesi ditolak (tutup, bukan lolos), tidak ada frame terkirim', async () => {
    const r = rakit({
      privasi: () => {
        throw new Error('JSON rusak');
      },
    });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => p.aktif === null, 3000);
    expect(k.galat()[0]).toMatchObject({ kode: 'PRIVASI_TIDAK_VALID' });
    expect(k.frame()).toHaveLength(0);
  });

  test('privasi: entri berkas dan lingkaran wajah penanda ikut menjadi filter drawbox pengode', async () => {
    const konfig = konfigUji();
    konfig.privasi.lingkaranWajah = [{ pusat: [0.5, 0.5], jari2: 0.1 }];
    const r = rakit({
      penanda: konfig,
      privasi: () => ({ lingkaran: [], kotak: [{ x: 0.1, y: 0.2, lebar: 0.3, tinggi: 0.2 }] }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    const f = r.filterPengode[0] ?? '';
    expect(f.match(/drawbox/g)).toHaveLength(2);
    expect(f).toContain('iw*0.10000'); // kotak berkas
    expect(f).toContain('iw*0.50000-iw*0.10000'); // lingkaran wajah
  });

  test('tidak ada alamat/kunci di pesan klien maupun log walau galat sumber memuatnya', async () => {
    const url =
      'http://cam-HOSTRAHASIA77.example.test:8443/JALURRAHASIA55/index.m3u8?token=KUNCIRAHASIA99';
    const rahasia = turunanRahasia(url);
    const r = rakit({
      rahasia,
      sumber: () =>
        new SumberPalsu({
          gagalBuka: new Error(
            `Failed to resolve hostname cam-HOSTRAHASIA77.example.test ${url} /JALURRAHASIA55/index.m3u8 KUNCIRAHASIA99`,
          ),
        }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { sambung: { awalMs: 20, maksMs: 40, faktor: 2, maksPercobaan: 1e9 } });
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    await tunggu(() => r.buatSumber.n >= 3, 3000);
    await p.tutupSemua();
    const semua = JSON.stringify(k.pesan) + r.log.join('\n') + JSON.stringify(r.audit);
    for (const m of [
      'HOSTRAHASIA77',
      'JALURRAHASIA55',
      'KUNCIRAHASIA99',
      'index.m3u8',
      'http://',
    ]) {
      expect(semua).not.toContain(m);
    }
    expect(r.log.join('\n')).toContain('live: sumber gagal');
  });

  test('sumber gagal: log membawa jenis dan kodeHttp, status klien menyebut jenis galat', async () => {
    const r = rakit({
      sumber: () =>
        new SumberPalsu({ gagalBuka: new Error('Server returned 403 Forbidden (access denied)') }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { sambung: { awalMs: 20, maksMs: 40, faktor: 2, maksPercobaan: 1e9 } });
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    // 403 = ditolak: jeda panjang (5 menit), jadi tidak ada percobaan kedua; tutupSemua membangunkan tidur
    await tunggu(() => r.log.some((l) => l.startsWith('live: sumber gagal')), 3000);
    await tunggu(() => k.status().some((s) => s.t === 'status' && /403/.test(s.pesan ?? '')), 3000);
    await p.tutupSemua();
    expect(r.buatSumber.n).toBe(1);
    const baris = r.log.find((l) => l.startsWith('live: sumber gagal')) ?? '';
    expect(baris).toContain('"jenis":"http-403"');
    expect(baris).toContain('"kodeHttp":403');
    const pesan = k
      .status()
      .map((s) => (s.t === 'status' ? (s.pesan ?? '') : ''))
      .join('\n');
    expect(pesan).toContain('ditolak server kamera (403)');
    expect(pesan).toContain('mencoba lagi dalam 5 menit');
  });

  test('pulih dari 403: penonton baru membangunkan sesi, sumber kini hidup, status kembali berjalan', async () => {
    const r = rakit({
      sumber: (n) =>
        n === 0
          ? new SumberPalsu({
              gagalBuka: new Error('Server returned 403 Forbidden (access denied)'),
            })
          : new SumberPalsu({ tanpaAkhir: true }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'denpasar-atcs-a045-surabi', sumber: 'cctv' }, konteks);
    await tunggu(() => k.keadaan().includes('menyambung-ulang'));
    await p.mulai(
      new KlienPalsu(),
      { kameraId: 'denpasar-atcs-a045-surabi', sumber: 'cctv' },
      konteks,
    );
    await tunggu(() => k.keadaan().includes('berjalan') && k.frame().length >= 2);
    expect(r.buatSumber.n).toBe(2);
  });

  test('sesi tidur karena 403: penonton yang bergabung membangunkannya, paling sering sekali per 60 dtk', async () => {
    const r = rakit({
      sumber: () =>
        new SumberPalsu({ gagalBuka: new Error('Server returned 403 Forbidden (access denied)') }),
    });
    let geser = 0;
    const p = buat(r.dep, { sekarang: () => Date.now() + geser });
    const mulai = () =>
      p.mulai(new KlienPalsu(), { kameraId: 'denpasar-atcs-a045-surabi', sumber: 'cctv' }, konteks);
    await mulai();
    await tunggu(
      () => r.buatSumber.n === 1 && r.log.some((l) => l.startsWith('live: sumber gagal')),
    );
    await mulai(); // bergabung: sesi dibangunkan sekali
    await tunggu(() => r.buatSumber.n === 2, 3000);
    await mulai(); // dalam 60 dtk: tidak dibangunkan lagi
    await tidur(150);
    expect(r.buatSumber.n).toBe(2);
    geser += 61_000;
    await mulai();
    await tunggu(() => r.buatSumber.n === 3, 3000);
  });

  test('klien yang sibuk (antrean kirim penuh): frame dilewati, bukan ditumpuk', async () => {
    const r = rakit({ detektor: { jedaMs: 5 } });
    const k = new KlienPalsu();
    (k as KlienLive).sibuk = () => true;
    const p = buat(r.dep, { fpsMaks: 50 });
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => r.detektor.panggilan >= 5);
    expect(k.frame()).toHaveLength(0);
    expect(p.aktif).not.toBeNull();
  });
});

describe('PengelolaLive + kait sampel', () => {
  test('satu baris per detik, ditulis per batch, sisa ditulis saat sesi berhenti', async () => {
    const r = rakit();
    const tertulis: BarisSampel[][] = [];
    r.dep.sampel = new PenulisSampel({ simpan: (b) => tertulis.push(b), ukuranBatch: 1000 });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 3);
    await tidur(1100);
    expect(tertulis).toHaveLength(0); // batch belum penuh
    await p.tutupSemua();
    expect(tertulis).toHaveLength(1);
    const baris = tertulis[0] ?? [];
    expect(baris.length).toBeGreaterThanOrEqual(2);
    expect(new Set(baris.map((b) => b.waktu)).size).toBe(baris.length);
    for (const b of baris) {
      expect(b.waktu % 1000).toBe(0);
      expect(b).toMatchObject({
        kameraId: 'klip-uji',
        sumber: 'rekaman',
        totalDiZona: 1,
        perKelas: { motor: 1 },
        antreanPersen: null,
        adaPenanda: true,
      });
      expect(JSON.stringify(b)).not.toContain('http');
    }
  });

  test('galat penulis tidak menghentikan sesi', async () => {
    const r = rakit();
    r.dep.sampel = {
      catat: () => {
        throw new Error('db penuh');
      },
      selesai: () => {
        throw new Error('db penuh');
      },
    };
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 3);
    expect(p.keadaan).toBe('berjalan');
  });
});

test('tambahKumulatif: masuk/keluar sesi = dasar mesin lama + mesin sekarang, per kelas', () => {
  expect(
    tambahKumulatif(
      { masuk: { motor: 2 }, keluar: { mobil: 1 } },
      { masuk: { motor: 1, truk: 1 }, keluar: {} },
    ),
  ).toEqual({ masuk: { motor: 3, truk: 1 }, keluar: { mobil: 1 } });
});

describe('PengelolaLive: penanda dan status kotak (30 Nov 2026)', () => {
  const penandaDari = (k: KlienPalsu) => k.pesan.flatMap((m) => (m.t === 'penanda' ? [m] : []));

  test('penanda versi aktif dikirim saat sesi mulai dan ke penonton yang bergabung, tanpa alamat', async () => {
    const r = rakit();
    const k1 = new KlienPalsu();
    const k2 = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k1, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => penandaDari(k1).length >= 1);
    await tunggu(() => k1.frame().length >= 1);
    await p.mulai(k2, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => penandaDari(k2).length >= 1);
    const m = penandaDari(k2)[0];
    expect(m?.penanda?.kaki[0]?.nama).toBe('henti');
    expect(m?.penanda?.kaki[0]?.zonaAntrean.length).toBe(4);
    expect(m?.penanda?.kaki[0]?.garisBerhenti.dari[1]).toBeCloseTo(40 / H);
    expect(Object.keys(m ?? {}).sort()).toEqual(['kameraId', 'penanda', 't']);
    expect(JSON.stringify(m)).not.toContain('http');
  });

  test('sumber tersambung ulang: penanda dikirim lagi ke penonton', async () => {
    const r = rakit({
      sumber: (n) =>
        n === 0
          ? new SumberPalsu({ jumlah: 3, statusAkhir: 'putus' })
          : new SumberPalsu({ tanpaAkhir: true }),
    });
    const k = new KlienPalsu();
    const p = buat(r.dep, { sambung: { awalMs: 40, maksMs: 200, faktor: 2, maksPercobaan: 1e9 } });
    await p.mulai(k, { kameraId: 'cam-a', sumber: 'cctv' }, konteks);
    await tunggu(() => r.buatSumber.n >= 2 && penandaDari(k).length >= 2, 5000);
    expect(penandaDari(k).length).toBeGreaterThanOrEqual(2);
  });

  test('kamera tanpa penanda: pesan penanda null dan kotak tanpa status', async () => {
    const r = rakit({ penanda: null });
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 1);
    expect(penandaDari(k)[0]?.penanda).toBeNull();
    const f = k.frame()[0];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    for (const kotak of f.kotak) expect(kotak.status).toBeUndefined();
    expect(f.hitungan.keluarBaru).toBeUndefined();
  });

  test('kamera berpenanda tanpa garis masuk: kotak berstatus luar (kuning)', async () => {
    const r = rakit();
    const k = new KlienPalsu();
    const p = buat(r.dep);
    await p.mulai(k, { kameraId: 'klip-uji', sumber: 'rekaman' }, konteks);
    await tunggu(() => k.frame().length >= 2);
    const f = k.frame()[1];
    if (f?.t !== 'frame') throw new Error('bukan frame');
    expect(f.kotak.length).toBeGreaterThan(0);
    for (const kotak of f.kotak) expect(kotak.status).toBe('luar');
  });
});
