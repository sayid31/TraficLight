/**
 * Preload tes (bunfig.toml): paksa mode test dan basis data SQLite sementara SEBELUM
 * tes mengimpor `server/env`. Tidak ada PostgreSQL/RustFS dan tidak ada unduhan.
 * Berkas sementara ada di folder temp sistem dan dihapus setelah semua tes selesai.
 * Migrasi berjalan otomatis saat `server/db` dimuat.
 */
import { afterAll, beforeEach } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
// Tes tidak boleh memakai kunci/kredensial dev: nilai tetap dan palsu.
process.env.BETTER_AUTH_SECRET ||= 'rahasia-hanya-untuk-tes-0123456789abcdef';
process.env.BETTER_AUTH_URL ||= 'http://localhost:3005';
// Tes tidak boleh menyalakan deteksi nyata/menghubungi CCTV: pemantauan otomatis dimatikan.
process.env.DETEKSI_PANTAU_OTOMATIS = '0';
// Singleton `layananCctv()` di tes membaca kamera dari berkas sintetis (env CCTV_CSV/CCTV_PILIHAN), bukan DB bersama
// satu proses; tes jalur DB memakai `buatLayananCctv({ db })` secara eksplisit.
process.env.CCTV_SUMBER ||= 'berkas';

const dir = mkdtempSync(path.join(tmpdir(), 'dashboard-test-'));
process.env.DATABASE_FILE = path.join(dir, 'tes.db');

// Semua berkas tes berjalan dalam satu proses dan berbagi satu pembatas laju `/api/*`
// (per IP, jendela 60 dtk). Tanpa ini, jatah terpakai bocor antartes dan sebagian
// permintaan acak mendapat 429. Hitungan dikosongkan sebelum SETIAP tes; konfigurasi
// (aktif, batas) tidak diubah, jadi limiter tetap menyala dan tes 429 tetap berlaku.
// Impor dinamis: `server/env` baru dimuat setelah env di atas terisi.
beforeEach(async () => {
  const { rateLimiter } = await import('../server/rate-limit');
  rateLimiter.reset();
});

afterAll(() => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows bisa menahan berkas WAL sebentar; folder temp dibersihkan sistem nanti.
  }
});
