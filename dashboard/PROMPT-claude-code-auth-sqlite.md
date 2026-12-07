# Prompt untuk Claude Code — Auth &amp; RBAC (super-admin → admin → user) dengan SQLite

> Cara pakai: buka Claude Code di folder project tujuan Anda, lalu paste seluruh isi mulai dari baris "## Peran Anda" ke bawah. Sesuaikan bagian "Stack" kalau project Anda bukan Bun + Elysia + React Router.

---

## Peran Anda

Anda adalah engineer senior yang memindahkan (port) **sistem login &amp; hak akses** dari sebuah template referensi ke project saya. Kerjakan langsung di repo ini, jangan hanya memberi contoh kode. Database **SQLite**, bukan PostgreSQL. Baca dulu struktur project saya, lalu buat rencana singkat (maksimal 10 baris) sebelum menulis kode, dan jalankan bertahap: skema → migrasi → konfigurasi auth → guard → API → halaman → test.

Jangan pernah mencetak isi `.env` atau secret ke chat/log. Jangan commit secret.

---

## Stack target

- Runtime **Bun** (`bun:sqlite`), TypeScript strict.
- Server HTTP + API: **Elysia** (kalau project saya beda framework, adaptasi idiomnya, jangan paksa Elysia).
- SSR/UI: **React Router v7** (SSR) + Mantine.
- ORM: **Drizzle ORM** dengan driver `drizzle-orm/bun-sqlite`.
- Auth: **Better Auth** + plugin `admin`, `multiSession`, `anonymous` (demo, opsional), via `betterAuth` + `drizzleAdapter`.
- Kalau project saya bukan Bun: pakai `better-sqlite3` + `drizzle-orm/better-sqlite3` dan sesuaikan config Drizzle.

## Aturan database (WAJIB)

1. File DB: `data/app.db` (buat folder `data/`, tambahkan ke `.gitignore`). Konfigurasi lewat env `DATABASE_FILE=./data/app.db`.
2. Saat membuka koneksi, jalankan pragma ini sekali di `server/db/index.ts`:
   - `PRAGMA journal_mode = WAL;`
   - `PRAGMA busy_timeout = 5000;`
   - `PRAGMA foreign_keys = ON;`
   - `PRAGMA synchronous = NORMAL;`
3. Drizzle config:
   ```ts
    // drizzle.config.ts
    import { defineConfig } from 'drizzle-kit';
    export default defineConfig({
      dialect: 'sqlite',
      schema: './server/db/schema.ts',
      out: './drizzle',
      dbCredentials: { url: process.env.DATABASE_FILE ?? './data/app.db' },
    });
   ```
4. Migrasi: `bunx drizzle-kit generate`, lalu apply lewat script `bun run db:migrate` yang memakai `migrate` dari `drizzle-orm/bun-sqlite/migrator` dengan `migrationsFolder: './drizzle'`. Jangan pakai `drizzle-kit migrate` untuk bun-sqlite (rawan salah dialect).
5. Skema Better Auth: jalankan `bunx @better-auth/cli generate` setelah `server/auth.ts` selesai, bukan menulis tabel auth dari nol.
6. Pemetaan tipe PostgreSQL → SQLite:
   - `timestamptz`/`timestamp` → `integer('...', { mode: 'timestamp' })`
   - `boolean` → `integer('...', { mode: 'boolean' })`
   - `jsonb` → `text('...', { mode: 'json' })`
   - `uuid`/`text` id → `text` (Better Auth membuat id string; JANGAN `integer autoIncrement` untuk tabel auth)
   - `enum` Postgres → `text` + validasi di level aplikasi (zod), bukan CHECK constraint yang bikin migrasi kaku
   - `citext`/`ILIKE` → simpan email `lower(trim(...))` dan query `where(eq(user.email, email))`
7. Semua operasi multi-tabel yang harus atomik (ganti role + audit, ban + revoke sesi) dibungkus `db.transaction(...)`.
8. SQLite hanya satu penulis; jangan buka beberapa koneksi tulis di proses berbeda. Satu instance server = satu koneksi.

---

## Model peran (port apa adanya)

Tiga peran, string persis: `'user'`, `'admin'`, `'super-admin'`.

Aturan inti:

- `super-admin` **hanya** dari env `SUPER_ADMIN_EMAILS` (dipisah koma). Tidak bisa diberikan lewat UI/DB.
- `admin` diberikan oleh super-admin lewat UI.
- `user` adalah default semua akun baru.
- Role disimpan di kolom `user.role` (text, default `'user'`), tapi nilainya **direkonsiliasi setiap request**:
  - email ada di `SUPER_ADMIN_EMAILS` → `super-admin`
  - email tidak ada lagi di env tapi role tersimpan `super-admin` → turunkan ke `user`
  - selain itu → pertahankan role tersimpan
- Rekonsiliasi menulis ke DB hanya kalau berubah (murah dipanggil di request path).
- Email di `SUPER_ADMIN_EMAILS` **dilarang** mendaftar dengan email+password (cegah klaim role), harus lewat Google. Server harus menolak `POST /api/auth/sign-up/email` untuk email itu dengan error `SUPER_ADMIN_EMAIL_RESERVED`.

### Matriks izin (implementasikan sebagai fungsi murni yang bisa di-unit-test)


| Aksi                              | user                | admin                     | super-admin         |
| --------------------------------- | ------------------- | ------------------------- | ------------------- |
| Masuk area `/app`                 | ✅                   | ❌ (redirect `/dashboard`) | ❌ (redirect `/dev`) |
| Masuk area `/dashboard`           | ❌ (redirect `/app`) | ✅                         | ✅ (superset)        |
| Masuk area `/dev`                 | ❌                   | ✅                         | ✅                   |
| Lihat daftar user + statistik     | ❌                   | ✅                         | ✅                   |
| Ban / unban user biasa            | ❌                   | ✅                         | ✅                   |
| Ban admin lain / super-admin      | ❌                   | ❌                         | super-admin ❌ juga  |
| Ubah role user                    | ❌                   | ❌                         | ✅                   |
| Hapus user                        | ❌                   | ❌                         | ✅                   |
| Impersonate user                  | ❌                   | ❌                         | ✅                   |
| Lihat/pakai API key milik sendiri | ✅                   | ✅                         | ✅                   |


Fungsi wajib (nama boleh beda, perilaku sama):

- `normalizeRole(value)` → role valid, default `user`
- `isAdminRole(role)` → admin atau super-admin
- `homeFor(role)` → `super-admin: /dev`, `admin: /dashboard`, `user: /app`
- `canSetRole(actorRole)` → hanya super-admin
- `canActOnTarget(actorRole, targetRole)` → super-admin boleh siapa saja; admin hanya boleh target non-admin; user tidak boleh
- `canImpersonate(actorRole)` → hanya super-admin
- `isAssignableRole(role)` → hanya `user` dan `admin`
- `reconcileRole(email, currentRole, superAdminEmails)`

Tambahkan juga test unit untuk fungsi-fungsi di atas: rekonsiliasi (naik jadi super-admin, turun saat email dicabut, admin tetap admin), matriks `canActOnTarget`, dan `homeFor`.

---

## Perilaku autentikasi

1. **Metode login**:
   - Email + password (aktif/tidaknya mengikuti setting runtime, lihat poin 3).
   - Google OAuth, aktif hanya kalau `GOOGLE_CLIENT_ID` **dan** `GOOGLE_CLIENT_SECRET` terisi. Redirect URI: `${BETTER_AUTH_URL}/api/auth/callback/google`.
   - Demo (opsional, kalau saya minta): plugin `anonymous`, hanya bisa dibuat lewat `POST /api/demo/start`, punya TTL dan **berhenti berlaku tepat saat TTL habis** (cek di guard, jangan tunggu job pembersih).
2. **Sesi**:
   - Cookie-based, `BETTER_AUTH_SECRET` wajib.
   - `multiSession` maksimal 5 akun per browser + UI ganti akun (daftar akun dari device session, akun aktif di urutan pertama).
   - Revoke sesi per perangkat dari halaman profil.
3. **Setting runtime** (tabel `app_setting` satu baris, atau tabel key-value):
   - `email_auth_enabled` (default **false**)
   - `signup_enabled` (default **true**) — dicek di hook `databaseHooks.user.create.before` supaya berlaku untuk semua jalur pendaftaran (email, Google pertama kali, dsb), bukan hanya satu endpoint.
   - Kalau `email_auth_enabled=false` dan Google tidak dikonfigurasi, halaman login harus menampilkan teks "Login tidak tersedia. Hubungi administrator." — bukan form yang error.
4. **Ban**:
   - Kolom `banned`, `banReason`, `banExpires`.
   - Better Auth hanya memblokir sesi **baru**; guard harus menolak sesi lama yang masih hidup → user dibawa ke `/banned`.
   - Saat ban, revoke semua sesi user tersebut (hitung jumlahnya, catat ke audit).
5. **Impersonation**: hanya super-admin, durasi 1 jam, catat ke audit (`user.impersonate`).
6. **Catat login log**: setiap `session.create` → baris `login_log` berisi `userId`, `ip`, `userAgent`, `method` (`password` | `google` | `demo` | `impersonation`), waktu. Kegagalan menulis log tidak boleh menggagalkan login (cukup `logger.warn`).
7. **Audit log**: `audit_log` berisi `actorId`, `action`, `targetType`, `targetId`, `summary`, `meta` (JSON), `ip`, `createdAt`. Aksi minimal: `user.role.set`, `user.ban`, `user.unban`, `user.delete`, `user.impersonate`, `session.revoke`, `settings.auth.update`.
8. **Hapus akun sendiri** dari profil; akun dengan password wajib konfirmasi password dulu.
9. **Validasi env dengan zod** saat boot, dan **trim semua nilai** — terutama `GOOGLE_CLIENT_ID`. Bug klasik: spasi di ujung nilai membuat Google membalas `401 invalid_client`. Tolak boot (atau minimal warn) kalau ada whitespace/karakter non-ASCII di client id.

---

## Halaman &amp; guard

Rute:

- `/login` — halaman login. Kalau sudah punya sesi hidup, redirect ke `homeFor(role)`.
- `/go` — setelah OAuth callback: resolve sesi → redirect ke area sesuai role. (Role tidak diketahui saat callback, jadi jangan redirect langsung ke `/app`.)
- `/banned` — halaman untuk user terban.
- `/app` (layout + halaman) — semua role yang login; loader tiap halaman pakai `requireUser`.
- `/dashboard` — admin + super-admin.
- `/dev` — admin + super-admin; menu role management, user management, audit log, login log, sesi, setting auth.
- `/profile` — profil sendiri: ubah nama, ganti password, daftar sesi + revoke, hapus akun.

Guard:

- `requireRole(request, role)` / `requireAnyRole(request, allowed)`.
- Belum login → redirect `/login`; kalau cookie sesi dikirim tapi sesi tidak valid → `/login?notice=session`; kalau terban → `/banned`.
- Login tapi salah area → redirect ke `homeFor(role)`, bukan 403.
- Satu resolver `resolveActor(request)` yang mengembalikan `{ user, role, viaApiKey, isDemo }` atau `null`, dipakai semua guard dan API.

---

## API yang harus ada (`/api/admin/*`)

Semua endpoint wajib memeriksa role **di server** (jangan hanya menyembunyikan tombol di UI):


| Method + path                           | Izin                                  | Perilaku / error                                                                                                                                                          |
| --------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/users`                  | admin, super-admin                    | paginasi + pencarian (email/nama), filter role/status                                                                                                                     |
| `GET /api/admin/users/stats`            | admin, super-admin                    | total, per role, per status                                                                                                                                               |
| `POST /api/admin/users/:id/role`        | super-admin                           | body `{ role }`; 400 kalau role bukan `user`/`admin`, 400 kalau target super-admin, 400 kalau mengubah diri sendiri, 404 kalau tidak ada, lalu `auth.api.setRole` + audit |
| `POST /api/admin/users/:id/ban`         | admin (target non-admin), super-admin | body `{ reason?, expiresIn? }`; tolak ban diri sendiri dan super-admin; revoke sesi; audit                                                                                |
| `POST /api/admin/users/:id/unban`       | idem                                  | audit                                                                                                                                                                     |
| `DELETE /api/admin/users/:id`           | super-admin                           | tolak hapus diri sendiri dan super-admin; audit                                                                                                                           |
| `POST /api/admin/users/:id/impersonate` | super-admin                           | buat sesi impersonation 1 jam + audit                                                                                                                                     |


Non-admin memanggil endpoint ini → `403 { error: 'Forbidden' }`.

---

## Yang TIDAK perlu dibawa

Analytics (visits, page views), rate-limit log, server log, file health, changelog, posts, MCP tools, avatar/S3 upload, retention/maintenance scheduler, API key management lanjutan (cukup kalau saya minta terpisah). Jangan port query analitik PostgreSQL (`date_trunc`, `jsonb`, `ILIKE`) — tidak dipakai di scope ini.

---

## Definition of done

1. `bun run typecheck` bersih, `bun test` hijau.
2. `bun run db:migrate` membuat DB kosong → jalan tanpa error; hapus `data/app.db*` lalu ulangi dari nol untuk membuktikan migrasi reproducible.
3. Login email+password berhasil, sesi bertahan setelah refresh, logout menghapus sesi.
4. Login Google berhasil **hanya** kalau kredensial valid; kalau tidak, tombol Google tidak muncul.
5. Login dengan email di `SUPER_ADMIN_EMAILS` → mendarat di `/dev`; role di DB berubah menjadi `super-admin` tanpa langkah manual.
6. Hapus email itu dari env → user tersebut turun jadi `user` pada request berikutnya.
7. `admin` mengakses `/dev` untuk melihat user, bisa ban user biasa, **tidak** bisa ubah role, **tidak** bisa ban admin lain, **tidak** bisa hapus user.
8. `user` membuka `/dashboard` → redirect `/app`; anonim membuka `/app` → redirect `/login`.
9. Ban user yang sedang login → request berikutnya langsung ke `/banned`, dan sesi di DB habis.
10. Super-admin membuka akun lain lewat impersonation → tercatat di `audit_log`.
11. Isi `.env` sengaja diberi spasi di ujung `GOOGLE_CLIENT_ID` → aplikasi menolak/menormalkan, bukan menghasilkan `invalid_client` yang membingungkan.
12. Tidak ada secret atau isi `.env` yang tercetak di output test/log.

Laporkan di akhir: file yang dibuat/diubah, perintah yang dijalankan beserta hasilnya, dan hal yang belum tercakup.

---

## ini baru diskusi jangan merubah apapun dulu berikan pendapat dan saran mu, karena di panel admin nanti perlu ada menu pengguna dan log login dari oarng yang login itu siapa terlihat terus user bisa apa saja, terus admin bisa apa aja terus super admin berkuasa seperti itu 