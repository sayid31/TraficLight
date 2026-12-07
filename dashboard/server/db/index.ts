/**
 * Koneksi SQLite (bun:sqlite + Drizzle). Berkas basis data: env DATABASE_FILE
 * (bawaan storage/app.db). Migrasi dijalankan otomatis saat modul ini dimuat
 * pertama kali (idempoten). Satu proses = satu koneksi (SQLite hanya satu penulis).
 * Versi PostgreSQL asli: server/db/arsip-pg/index.pg.ts.arsip
 */
import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { env } from '../env';
import * as schema from './schema';

/**
 * Kandidat folder migrasi, urut prioritas. Modul ini bisa dievaluasi dari tiga tempat:
 *  - skrip (dev/tes/prod.ts): import.meta.dir = server/db
 *  - bundel SSR build/server/index.js (salinan kedua modul ini): import.meta.dir = build/server,
 *    jadi folder sumber dicari di ../../server/db/migrations (akar proyek)
 *  - binary: import.meta.dir = /$bunfs/root (belum diverifikasi, lihat CLAUDE.md "Arsip")
 * Cadangan terakhir: <cwd>/server/db/migrations.
 */
export function kandidatFolderMigrasi(dir = import.meta.dir, cwd = process.cwd()): string[] {
  return [
    path.join(dir, 'migrations'),
    path.join(dir, '..', '..', 'server', 'db', 'migrations'),
    path.join(cwd, 'server', 'db', 'migrations'),
  ];
}

/** Folder migrasi pertama yang memuat meta/_journal.json; galat jelas bila tidak ada. */
export function migrationsFolder(dir = import.meta.dir, cwd = process.cwd()): string {
  const kandidat = kandidatFolderMigrasi(dir, cwd);
  const ada = kandidat.find((f) => existsSync(path.join(f, 'meta', '_journal.json')));
  if (!ada)
    throw new Error(`Folder migrasi SQLite tidak ditemukan. Dicari: ${kandidat.join(', ')}`);
  return ada;
}

function openDatabase(file: string): Database {
  if (file !== ':memory:') mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const sqlite = new Database(file, { create: true });
  sqlite.run('PRAGMA journal_mode = WAL;');
  sqlite.run('PRAGMA busy_timeout = 5000;');
  sqlite.run('PRAGMA foreign_keys = ON;');
  sqlite.run('PRAGMA synchronous = NORMAL;');
  return sqlite;
}

// Satu koneksi per proses: bundel SSR (build/server/index.js) adalah salinan kedua modul ini,
// dan hot reload di dev mengevaluasi ulang modul.
const g = globalThis as typeof globalThis & {
  __dashboardSqlite?: Database;
  __dashboardMigrated?: boolean;
};
g.__dashboardSqlite ??= openDatabase(env.DATABASE_FILE);
const client = g.__dashboardSqlite;

export const db = drizzle(client, { schema });
export { schema };

if (!g.__dashboardMigrated) {
  migrate(db, { migrationsFolder: migrationsFolder() });
  g.__dashboardMigrated = true;
}
