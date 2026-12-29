/** Menjalankan migrasi SQLite secara manual (boot server juga melakukannya otomatis). */
import { db } from '../server/db';

console.log('Migrasi SQLite selesai:', db ? 'ok' : 'gagal');
