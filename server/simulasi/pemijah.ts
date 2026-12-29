/**
 * Pemijah proses simulasi: membaca stdout per baris (progres JSONL) dan bisa membunuh seluruh pohon proses
 * (di Windows `taskkill /PID <pid> /T /F` supaya `sumo.exe` anak tidak tertinggal; selain itu kill grup lalu proses).
 */
export interface SelesaiProses {
  kode: number;
  stderr: string;
}
export interface ProsesSimulasi {
  selesai: Promise<SelesaiProses>;
  bunuh(): void;
}
export type PemijahSimulasi = (
  biner: string,
  args: string[],
  env: Record<string, string | undefined>,
  onBaris: (baris: string) => void,
  /** Penanda unik (id hasil) yang muncul di baris perintah `sumo.exe` anak; dipakai menyapu yatim setelah bunuh. */
  penanda?: string,
) => ProsesSimulasi;

const MAKS_BARIS = 256 * 1024;

async function bacaBaris(s: ReadableStream<Uint8Array> | null, onBaris: (b: string) => void) {
  if (!s) return;
  const dec = new TextDecoder();
  let sisa = '';
  for await (const c of s) {
    sisa += dec.decode(c, { stream: true });
    let i = sisa.indexOf('\n');
    while (i >= 0) {
      const b = sisa.slice(0, i).replace(/\r$/, '');
      sisa = sisa.slice(i + 1);
      if (b) onBaris(b.slice(0, MAKS_BARIS));
      i = sisa.indexOf('\n');
    }
    if (sisa.length > MAKS_BARIS) sisa = sisa.slice(-MAKS_BARIS);
  }
  sisa = (sisa + dec.decode()).replace(/\r$/, '');
  if (sisa) onBaris(sisa.slice(0, MAKS_BARIS));
}

async function bacaBatas(s: ReadableStream<Uint8Array> | null, maks: number): Promise<string> {
  if (!s) return '';
  const dec = new TextDecoder();
  let teks = '';
  for await (const c of s) if (teks.length < maks) teks += dec.decode(c, { stream: true });
  return teks;
}

/**
 * Sapu `sumo.exe` yatim (Windows): anak yang lahir di sela `taskkill /T` kehilangan induknya dan tidak ikut terbunuh.
 * Hanya proses yang baris perintahnya memuat `penanda` (id hasil `h<12 hex>`, divalidasi) yang dibunuh.
 */
export function sapuYatimSumo(penanda: string): void {
  if (process.platform !== 'win32' || !/^h[0-9a-f]{12}$/.test(penanda)) return;
  try {
    Bun.spawn(
      [
        'powershell.exe',
        '-NoProfile',
        '-Command',
        `Get-CimInstance Win32_Process -Filter "Name='sumo.exe'" | Where-Object { $_.CommandLine -like '*${penanda}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
      ],
      { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' },
    );
  } catch {
    // powershell tidak ada
  }
}

/** Bunuh pohon proses; aman dipanggil berulang. */
export function bunuhPohon(pid: number | undefined, cadangan: () => void, penanda?: string): void {
  try {
    if (pid && process.platform === 'win32') {
      Bun.spawn(['taskkill', '/PID', String(pid), '/T', '/F'], {
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: 'ignore',
      });
    } else if (pid) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        // bukan pemimpin grup
      }
    }
  } catch {
    // taskkill tidak ada: lanjut ke cadangan
  }
  try {
    cadangan();
  } catch {
    // sudah mati
  }
  if (penanda) {
    // Python mungkin sempat melahirkan sumo.exe di sela pemindaian pohon: sapu berdasarkan penanda, dua kali.
    for (const ms of [1500, 4000]) {
      const t = setTimeout(() => sapuYatimSumo(penanda), ms);
      t.unref?.();
    }
  }
}

export const pemijahBun: PemijahSimulasi = (biner, args, env, onBaris, penanda) => {
  const p = Bun.spawn([biner, ...args], {
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: env as Record<string, string>,
  });
  const selesai = (async () => {
    const baca = Promise.all([bacaBaris(p.stdout, onBaris), bacaBatas(p.stderr, 4000)]);
    const kode = await p.exited;
    // Pipa bisa dipegang cucu yatim (sumo.exe): beri waktu singkat lalu lanjut agar tugas tidak menggantung.
    const hasil = await Promise.race([baca.then(([, e]) => e), Bun.sleep(3000).then(() => '')]);
    return { kode, stderr: hasil };
  })();
  return { selesai, bunuh: () => bunuhPohon(p.pid, () => p.kill(), penanda) };
};
