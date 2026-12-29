/** `start`: jalankan server produksi. SQLite memigrasi sendiri saat server/db dimuat (PostgreSQL/RustFS tertanam dinonaktifkan). */
export async function run(_argv: string[]): Promise<number> {
  await import('../prod');
  return 0;
}
