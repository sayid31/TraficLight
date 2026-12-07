/**
 * Entri dev: SQLite (storage/app.db, migrasi otomatis saat server/db dimuat), lalu Vite.
 * Versi PostgreSQL/RustFS tertanam asli: lihat server/local-pg dan server/local-s3 (dinonaktifkan, tidak dipanggil).
 */
export {};

await import('./dev');
