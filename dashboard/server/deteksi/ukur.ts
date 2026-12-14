/**
 * Pengukuran kinerja deteksi (Tahap 0 plan video-mse). Hanya aktif bila env `DETEKSI_UKUR=1` (bawaan MATI).
 * Saat mati: `ukurKamera()` mengembalikan null, tidak ada timer, tidak ada log, tidak ada alokasi per frame.
 *
 * Isi log hanya angka dan id kamera (bukan URL, bukan isi frame, bukan nama sumber). Tiap 10 detik tercetak satu baris
 * per kamera dan satu baris global:
 *   [ukur] kamera=<id> fpsSumber=.. res=WxH deteksi/s=.. antreKolam=..ms(n=..) infer=..ms(p95 ..) pasca=..ms
 *          lacak=..ms siar=..ms tile=..ms jpeg=..ms dibuang=sumber/kolam provider=.. anggaran=..
 *   [ukur] global lagLoop=..ms(maks ..) cpu=..% (inti ..%) kameraBersesi=..
 * Logika (jendela, p95, format) murni dan diuji tanpa YOLO/Worker (`tests/deteksi/ukur.test.ts`).
 */
import { cpus } from 'node:os';
import { monitorEventLoopDelay } from 'node:perf_hooks';

export const JENDELA_UKUR_MS = 10_000;

/** Saklar dari env (hanya "1"/"true" yang menyalakan). */
export function ukurDiminta(env: Readonly<Record<string, string | undefined>>): boolean {
  const v = env.DETEKSI_UKUR?.trim().toLowerCase();
  return v === '1' || v === 'true';
}

export interface RingkasDurasi {
  n: number;
  rata: number;
  p95: number;
}

/** Ringkasan sederhana: rata-rata dan persentil 95 (peringkat terdekat). Kosong = n 0. */
export function ringkasDurasi(nilai: readonly number[]): RingkasDurasi {
  const n = nilai.length;
  if (n === 0) return { n: 0, rata: 0, p95: 0 };
  let jumlah = 0;
  for (const v of nilai) jumlah += v;
  const urut = [...nilai].sort((a, b) => a - b);
  const idx = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
  return { n, rata: jumlah / n, p95: urut[idx] as number };
}

export interface RingkasKamera {
  kameraId: string;
  /** Lama jendela sebenarnya (dtk). */
  detik: number;
  durasi: Record<string, RingkasDurasi>;
  hitung: Record<string, number>;
  label: Record<string, string>;
}

/** Penghitung satu kamera. `ambilRingkas()` mengembalikan jendela yang berjalan lalu mengosongkannya. */
export class PenghitungKamera {
  private durasi = new Map<string, number[]>();
  private hitung = new Map<string, number>();
  private label = new Map<string, string>();
  private mulaiMs: number;

  constructor(
    readonly kameraId: string,
    private readonly sekarang: () => number = Date.now,
  ) {
    this.mulaiMs = sekarang();
  }

  catatDurasi(nama: string, ms: number): void {
    if (!Number.isFinite(ms) || ms < 0) return;
    const d = this.durasi.get(nama);
    if (d) d.push(ms);
    else this.durasi.set(nama, [ms]);
  }

  tambah(nama: string, n = 1): void {
    if (!Number.isFinite(n) || n <= 0) return;
    this.hitung.set(nama, (this.hitung.get(nama) ?? 0) + n);
  }

  setel(nama: string, nilai: string): void {
    this.label.set(nama, nilai);
  }

  ambilRingkas(): RingkasKamera {
    const now = this.sekarang();
    const detik = Math.max(0.001, (now - this.mulaiMs) / 1000);
    const hasil: RingkasKamera = {
      kameraId: this.kameraId,
      detik,
      durasi: {},
      hitung: Object.fromEntries(this.hitung),
      label: Object.fromEntries(this.label),
    };
    for (const [k, v] of this.durasi) hasil.durasi[k] = ringkasDurasi(v);
    this.durasi.clear();
    this.hitung.clear();
    this.mulaiMs = now;
    return hasil;
  }
}

const r1 = (x: number): string => (Math.round(x * 10) / 10).toString();

/** Id kamera hanya karakter aman (bukan URL): selain itu diganti '_' dan dipotong. */
export function idAman(id: string): string {
  return id.replace(/[^A-Za-z0-9_.:-]/g, '_').slice(0, 64);
}

function teksDurasi(r: RingkasKamera, nama: string, denganP95 = false): string {
  const d = r.durasi[nama];
  if (!d || d.n === 0) return '-';
  return denganP95 ? `${r1(d.rata)}ms(p95 ${r1(d.p95)})` : `${r1(d.rata)}ms`;
}

/** Satu baris log per kamera. Hanya angka, id kamera, dan label pendek (provider, resolusi). */
export function formatBarisKamera(r: RingkasKamera): string {
  const per = (n: string) => r1((r.hitung[n] ?? 0) / r.detik);
  const antre = r.durasi.antre;
  const panjang = r.durasi.panjang;
  const tampilAntre = antre ? `${r1(antre.rata)}ms(n=${r1(panjang?.rata ?? 0)})` : '-';
  // infer = praolah + session.run (diukur di Worker); pasca (NMS) terpisah.
  const infer = r.durasi.infer;
  const tampilInfer = infer ? `${r1(infer.rata)}ms(p95 ${r1(infer.p95)})` : '-';
  const bersih = (s: string | undefined) =>
    (s ?? '-').replace(/[^A-Za-z0-9x./_-]/g, '').slice(0, 24) || '-';
  return [
    `[ukur] kamera=${idAman(r.kameraId)}`,
    `fpsSumber=${per('sumber')}`,
    `res=${bersih(r.label.res)}`,
    `deteksi/s=${per('deteksi')}`,
    `antreKolam=${tampilAntre}`,
    `infer=${tampilInfer}`,
    `pasca=${teksDurasi(r, 'pasca')}`,
    `lacak=${teksDurasi(r, 'lacak')}`,
    `siar=${teksDurasi(r, 'siar')}`,
    `tile=${teksDurasi(r, 'tile')}`,
    `jpeg=${teksDurasi(r, 'jpeg')}`,
    `dibuang=${r.hitung.dibuangSumber ?? 0}/${r.hitung.dibuangKolam ?? 0}`,
    `provider=${bersih(r.label.provider)}`,
    `anggaran=${bersih(r.label.anggaran)}`,
  ].join(' ');
}

export interface RingkasGlobal {
  lagRataMs: number;
  lagMaksMs: number;
  /** % dari seluruh inti (seperti Task Manager). */
  cpuPersen: number;
  /** % dari satu inti (100 = satu inti penuh). */
  cpuInti: number;
  kameraBersesi: number | null;
}

export function formatBarisGlobal(g: RingkasGlobal): string {
  return [
    '[ukur] global',
    `lagLoop=${r1(g.lagRataMs)}ms(maks ${r1(g.lagMaksMs)})`,
    `cpu=${r1(g.cpuPersen)}%(inti ${r1(g.cpuInti)}%)`,
    `kameraBersesi=${g.kameraBersesi ?? '-'}`,
  ].join(' ');
}

/** Pengukur global: lag event loop dan CPU proses (Worker dihitung; proses ffmpeg anak TIDAK). */
export class PengukurGlobal {
  private hist: ReturnType<typeof monitorEventLoopDelay> | null = null;
  private timerLag: ReturnType<typeof setInterval> | null = null;
  private lagTotal = 0;
  private lagN = 0;
  private lagMaks = 0;
  private cpuAwal = process.cpuUsage();
  private wallAwal = performance.now();

  mulai(): void {
    try {
      const h = monitorEventLoopDelay({ resolution: 20 });
      h.enable();
      // Bun bisa mengembalikan histogram kosong: dianggap tidak tersedia bila fungsi dasarnya tidak ada.
      if (typeof h.mean !== 'number' || typeof h.max !== 'number')
        throw new Error('tidak tersedia');
      this.hist = h;
    } catch {
      this.hist = null;
    }
    if (!this.hist) {
      // Cadangan: selisih waktu antar tick setInterval 100 ms (lag = keterlambatan dari yang dijadwalkan).
      let terakhir = performance.now();
      this.timerLag = setInterval(() => {
        const now = performance.now();
        const lag = Math.max(0, now - terakhir - 100);
        terakhir = now;
        this.lagTotal += lag;
        this.lagN++;
        if (lag > this.lagMaks) this.lagMaks = lag;
      }, 100);
      (this.timerLag as { unref?: () => void }).unref?.();
    }
    this.cpuAwal = process.cpuUsage();
    this.wallAwal = performance.now();
  }

  berhenti(): void {
    this.hist?.disable();
    this.hist = null;
    if (this.timerLag) clearInterval(this.timerLag);
    this.timerLag = null;
  }

  /** Ambil angka sejak panggilan sebelumnya lalu setel ulang. */
  ambil(kameraBersesi: number | null): RingkasGlobal {
    let lagRata: number;
    let lagMaks: number;
    if (this.hist) {
      const m = this.hist.mean;
      lagRata = Number.isFinite(m) ? m / 1e6 : 0;
      lagMaks = this.hist.max / 1e6;
      this.hist.reset();
    } else {
      lagRata = this.lagN ? this.lagTotal / this.lagN : 0;
      lagMaks = this.lagMaks;
      this.lagTotal = 0;
      this.lagN = 0;
      this.lagMaks = 0;
    }
    const cpu = process.cpuUsage(this.cpuAwal);
    const wall = Math.max(1, performance.now() - this.wallAwal);
    this.cpuAwal = process.cpuUsage();
    this.wallAwal = performance.now();
    const inti = ((cpu.user + cpu.system) / 1000 / wall) * 100;
    return {
      lagRataMs: lagRata,
      lagMaksMs: lagMaks,
      cpuInti: inti,
      cpuPersen: inti / Math.max(1, cpus().length),
      kameraBersesi,
    };
  }
}

/** Registri proses: penghitung per kamera + satu timer 10 dtk yang mencetak semua baris. */
export class RegistriUkur {
  private readonly kamera = new Map<string, PenghitungKamera>();
  private readonly globalLabel = new Map<string, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private pengukur: PengukurGlobal | null = null;

  constructor(
    private readonly tulis: (baris: string) => void = (b) => console.log(b),
    private readonly sekarang: () => number = Date.now,
    private readonly jendelaMs: number = JENDELA_UKUR_MS,
  ) {}

  untuk(kameraId: string): PenghitungKamera {
    let p = this.kamera.get(kameraId);
    if (!p) {
      p = new PenghitungKamera(kameraId, this.sekarang);
      this.kamera.set(kameraId, p);
      this.mulaiTimer();
    }
    return p;
  }

  lepas(kameraId: string): void {
    this.kamera.delete(kameraId);
    if (this.kamera.size === 0) this.hentikanTimer();
  }

  setelGlobal(nama: string, nilai: number): void {
    this.globalLabel.set(nama, nilai);
  }

  /** Cetak satu putaran (dipanggil timer; terbuka untuk tes). */
  cetak(): void {
    for (const p of this.kamera.values()) {
      try {
        this.tulis(formatBarisKamera(p.ambilRingkas()));
      } catch {
        /* pengukuran tidak boleh mengganggu */
      }
    }
    try {
      this.tulis(
        formatBarisGlobal(
          this.pengukur?.ambil(this.globalLabel.get('kameraBersesi') ?? null) ?? kosongGlobal(),
        ),
      );
    } catch {
      /* abaikan */
    }
  }

  private mulaiTimer(): void {
    if (this.timer) return;
    this.pengukur = new PengukurGlobal();
    this.pengukur.mulai();
    this.timer = setInterval(() => this.cetak(), this.jendelaMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  hentikanTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.pengukur?.berhenti();
    this.pengukur = null;
  }
}

function kosongGlobal(): RingkasGlobal {
  return { lagRataMs: 0, lagMaksMs: 0, cpuPersen: 0, cpuInti: 0, kameraBersesi: null };
}

// --- Singleton proses (dibaca sekali dari env; tes memakai `aturUkurUntukTes`) ---

let diminta: boolean | null = null;
let registri: RegistriUkur | null = null;

export function ukurAktif(): boolean {
  if (diminta === null) diminta = ukurDiminta(process.env);
  return diminta;
}

/** Penghitung kamera, atau null bila pengukuran mati (satu-satunya pemeriksaan di jalur panas). */
export function ukurKamera(kameraId: string): PenghitungKamera | null {
  if (!ukurAktif()) return null;
  registri ??= new RegistriUkur();
  return registri.untuk(kameraId);
}

export function lepasUkurKamera(kameraId: string): void {
  registri?.lepas(kameraId);
}

export function ukurGlobal(nama: string, nilai: number): void {
  if (!ukurAktif()) return;
  registri ??= new RegistriUkur();
  registri.setelGlobal(nama, nilai);
}

/** Hanya tes: paksa saklar dan registri (null = kembali ke env). */
export function aturUkurUntukTes(nilai: {
  aktif: boolean | null;
  registri?: RegistriUkur | null;
}): void {
  registri?.hentikanTimer();
  diminta = nilai.aktif;
  registri = nilai.registri ?? null;
}
