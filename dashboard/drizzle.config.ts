import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

// SQLite. Versi PostgreSQL asli: server/db/arsip-pg/drizzle.config.pg.ts.arsip
export default defineConfig({
  dialect: 'sqlite',
  schema: [
    './server/db/schema.auth.ts',
    './server/db/schema.app.ts',
    './server/db/schema.logs.ts',
    './server/db/schema.keys.ts',
  ],
  out: './server/db/migrations',
  dbCredentials: { url: process.env.DATABASE_FILE || 'storage/app.db' },
  verbose: true,
  strict: true,
});
