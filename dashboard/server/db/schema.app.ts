// Tabel aplikasi (SQLite): konten contoh, pengaturan runtime, daftar izin masuk, dan data dashboard.
// Versi PostgreSQL asli ada di server/db/arsip-pg/.
import { relations } from 'drizzle-orm';
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { user } from './schema.auth';

export const post = sqliteTable('post', {
  id: text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  title: text('title').notNull(),
  content: text('content'),
  authorId: text('author_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const postRelations = relations(post, ({ one }) => ({
  author: one(user, { fields: [post.authorId], references: [user.id] }),
}));

export const userRelations = relations(user, ({ many }) => ({
  posts: many(post),
}));

// appSetting: baris tunggal (id='singleton') untuk konfigurasi runtime.
export const appSetting = sqliteTable('app_setting', {
  id: text('id').primaryKey().default('singleton'),
  /** Login email+password diizinkan? Di produk ini dimatikan (hanya Google). */
  emailAuthEnabled: integer('email_auth_enabled', { mode: 'boolean' }).default(false).notNull(),
  /** Izinkan pendaftaran akun baru. */
  signupEnabled: integer('signup_enabled', { mode: 'boolean' }).default(true).notNull(),
  // Rate limit API. NULL = pakai bawaan env (RATE_LIMIT_*).
  rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' }).default(true).notNull(),
  rateLimitMax: integer('rate_limit_max'),
  rateLimitWindowMs: integer('rate_limit_window_ms'),
  /** Awalan path (satu per baris) yang tidak pernah dibatasi; NULL = daftar bawaan. */
  rateLimitExcludePrefixes: text('rate_limit_exclude_prefixes'),
  // Retensi log (hari). Fitur retensi dimatikan di produk ini; kolom dibiarkan.
  retentionVisitDays: integer('retention_visit_days'),
  retentionLoginDays: integer('retention_login_days'),
  retentionRateLimitDays: integer('retention_rate_limit_days'),
  retentionAuditDays: integer('retention_audit_days'),
  retentionApiUsageDays: integer('retention_api_usage_days'),
  retentionLastRunAt: integer('retention_last_run_at', { mode: 'timestamp_ms' }),
  retentionLastResult: text('retention_last_result', { mode: 'json' }),
  // Mode pemeliharaan: semua kecuali peran yang diizinkan mendapat 503.
  maintenanceEnabled: integer('maintenance_enabled', { mode: 'boolean' }).default(false).notNull(),
  maintenanceMessage: text('maintenance_message'),
  /** Peran (satu per baris) yang tetap boleh memakai app; NULL = hanya super-admin. */
  maintenanceAllowRoles: text('maintenance_allow_roles'),
  /** Feature flag: [{ key, enabled, description }]. */
  featureFlags: text('feature_flags', { mode: 'json' }),
  // Branding; NULL = bawaan.
  appName: text('app_name'),
  appTagline: text('app_tagline'),
  supportUrl: text('support_url'),
  // Demo (dimatikan di produk ini).
  demoEnabled: integer('demo_enabled', { mode: 'boolean' }).default(false).notNull(),
  demoTtlHours: integer('demo_ttl_hours'),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

/**
 * Daftar izin masuk (Google saja). Hanya email yang ada di sini (atau di
 * SUPER_ADMIN_EMAILS) yang boleh punya akun. Email disimpan huruf kecil.
 * Kolom peran berisi user (viewer) atau admin; dipakai saat akun dibuat.
 */
export const izinMasuk = sqliteTable('izin_masuk', {
  email: text('email').primaryKey(),
  peran: text('peran').notNull().default('user'),
  catatan: text('catatan'),
  dibuatOleh: text('dibuat_oleh'),
  dibuatPada: integer('dibuat_pada', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

/**
 * Versi penanda (garis dan zona) per kamera. Tambah-saja: versi aktif = nomor terbesar;
 * rollback = versi baru berisi salinan versi lama (dariVersi). Tanpa tabel kamera: kameraId = teks bebas
 * yang divalidasi di server (^[a-z0-9][a-z0-9_-]{0,63}$).
 */
export const penandaVersi = sqliteTable(
  'penanda_versi',
  {
    id: text('id')
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    kameraId: text('kamera_id').notNull(),
    nomor: integer('nomor').notNull(),
    /** KonfigKamera sebagai JSON teks. */
    konfigJson: text('konfig_json').notNull(),
    catatan: text('catatan'),
    penulisId: text('penulis_id').notNull(),
    penulisNama: text('penulis_nama').notNull(),
    penulisEmail: text('penulis_email').notNull(),
    dibuatPada: integer('dibuat_pada', { mode: 'timestamp_ms' })
      .$defaultFn(() => new Date())
      .notNull(),
    dariVersi: integer('dari_versi'),
  },
  (t) => [uniqueIndex('penanda_versi_kamera_nomor_uq').on(t.kameraId, t.nomor)],
);

/**
 * Sampel angka deteksi per detik per kamera (ditulis `server/sampel/`). Hanya angka: tanpa video, kotak, atau URL.
 * `waktu` = awal detik (epoch ms). `masuk`/`keluar` = SELISIH dalam detik itu (bukan kumulatif), jadi agregat
 * cukup dijumlah. Nilai lain = rata-rata frame dalam detik itu. Retensi 7 hari.
 */
export const sampelDetik = sqliteTable(
  'sampel_detik',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kameraId: text('kamera_id').notNull(),
    waktu: integer('waktu').notNull(),
    /** 'cctv' | 'rekaman' */
    sumber: text('sumber').notNull(),
    /** Antrean dalam persen pita (bukan meter); null bila tidak ada zona antrean/penanda. */
    antreanPersen: real('antrean_persen'),
    /** Jumlah kotak di zona (tanpa penanda: semua kotak di frame). */
    totalDiZona: real('total_di_zona').notNull(),
    perKelas: text('per_kelas', { mode: 'json' }).$type<Record<string, number>>().notNull(),
    masuk: integer('masuk').notNull(),
    keluar: integer('keluar').notNull(),
    menunggu: real('menunggu').notNull(),
    fps: real('fps').notNull(),
    adaPenanda: integer('ada_penanda', { mode: 'boolean' }).notNull(),
    /**
     * Antrean metode input-output (masuk - keluar, semua kaki bergaris masuk), rata-rata frame dalam detik itu.
     * null = tidak ada garis masuk / data lama (27 Nov 2026). Jumlah kotak, bukan akurasi.
     */
    antreanIo: real('antrean_io'),
    antreanIoPerKelas: text('antrean_io_per_kelas', { mode: 'json' }).$type<
      Record<string, number>
    >(),
    /**
     * Antrean % dari KOTAK terdeteksi (1 Des 2026; tanpa latar, persen pita, bukan meter). `antrean_persen` di atas
     * tetap = antrean % dari LATAR (pembanding). null = data lama / tanpa penanda.
     */
    antreanKotak: real('antrean_kotak'),
    /**
     * Masuk/keluar PER JENIS (A1, 14 Des 2026): objek jenis -> jumlah SELISIH dalam detik itu (jenis = kelas model,
     * kelas di luar daftar PCU masuk ke "lain"). Jumlahnya sama dengan `masuk`/`keluar`. null = data lama atau
     * tanpa penanda; `{}` = direkam tetapi tidak ada yang lewat.
     */
    masukJenis: text('masuk_jenis', { mode: 'json' }).$type<Record<string, number>>(),
    keluarJenis: text('keluar_jenis', { mode: 'json' }).$type<Record<string, number>>(),
    /** Selisih masuk lewat SISI zona (bukan garis masuk; terpisah dari `masuk`). null = data lama / tanpa garis masuk. */
    masukSisi: integer('masuk_sisi'),
  },
  (t) => [index('sampel_detik_kamera_waktu_idx').on(t.kameraId, t.waktu)],
);

/** Agregat per menit dari `sampel_detik` (`waktu` = awal menit, epoch ms). Retensi 1 tahun. */
export const sampelMenit = sqliteTable(
  'sampel_menit',
  {
    kameraId: text('kamera_id').notNull(),
    waktu: integer('waktu').notNull(),
    sumber: text('sumber').notNull(),
    antreanRata: real('antrean_rata'),
    antreanMaks: real('antrean_maks'),
    totalRata: real('total_rata').notNull(),
    masuk: integer('masuk').notNull(),
    keluar: integer('keluar').notNull(),
    menungguRata: real('menunggu_rata').notNull(),
    jumlahSampel: integer('jumlah_sampel').notNull(),
    /** Antrean input-output: rata-rata dan maksimum per detik dalam menit itu (null = tidak ada). */
    antreanIoRata: real('antrean_io_rata'),
    antreanIoMaks: real('antrean_io_maks'),
    /** Antrean % dari kotak: rata-rata dan maksimum per detik dalam menit itu (null = data lama). */
    antreanKotakRata: real('antrean_kotak_rata'),
    antreanKotakMaks: real('antrean_kotak_maks'),
    /** Jumlah per jenis dalam menit itu (JSON digabung dari `sampel_detik`); null = tidak ada baris detik berdata jenis. */
    masukJenis: text('masuk_jenis', { mode: 'json' }).$type<Record<string, number>>(),
    keluarJenis: text('keluar_jenis', { mode: 'json' }).$type<Record<string, number>>(),
    masukSisi: integer('masuk_sisi'),
  },
  (t) => [uniqueIndex('sampel_menit_kamera_waktu_uq').on(t.kameraId, t.waktu)],
);

/**
 * Simpang (kelompok kamera). id = slug (^[a-z0-9][a-z0-9_-]{0,63}$). Dibuat/diubah hanya oleh super-admin.
 */
export const simpang = sqliteTable('simpang', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  daerah: text('daerah').notNull(),
  /**
   * Zona waktu IANA untuk jam lokal analisis pola (Asia/Jakarta, Asia/Makassar, Asia/Jayapura). Isi awal migrasi 0007:
   * Denpasar = Asia/Makassar, lainnya Asia/Jakarta.
   */
  zonaWaktu: text('zona_waktu').notNull().default('Asia/Jakarta'),
  dibuatOleh: text('dibuat_oleh'),
  dibuatPada: integer('dibuat_pada', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

/**
 * Kaki simpang = satu kamera. arah U/T/S/B atau null (mis. kamera PTZ). kamera_id rujukan lunak ke daftar CCTV
 * (berkas CSV atau `cctv_tambahan`), unik: satu kamera hanya di satu simpang.
 */
export const simpangKaki = sqliteTable(
  'simpang_kaki',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    simpangId: text('simpang_id')
      .notNull()
      .references(() => simpang.id, { onDelete: 'cascade' }),
    arah: text('arah'),
    kameraId: text('kamera_id').notNull(),
    urutan: integer('urutan').notNull().default(0),
    zona: text('zona'),
  },
  (t) => [
    uniqueIndex('simpang_kaki_kamera_uq').on(t.kameraId),
    uniqueIndex('simpang_kaki_arah_uq').on(t.simpangId, t.arah),
  ],
);

/**
 * Log keputusan lampu bayangan (simulasi; `server/bayangan/log-keputusan.ts`): SATU baris tiap hijau berakhir
 * (pindah fase), bukan per frame/detik. Hanya angka dan teks alasan: tanpa video, frame, atau URL CCTV.
 * `waktu` = epoch ms jam server. Satuan kendaraan. Retensi 30 hari.
 */
export const bayanganKeputusan = sqliteTable(
  'bayangan_keputusan',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    simpangId: text('simpang_id').notNull(),
    waktu: integer('waktu').notNull(),
    /** Detik simulasi sejak instans bayangan dimulai. */
    detikSimulasi: integer('detik_simulasi').notNull(),
    /** 'max-pressure' | 'timer': mode yang benar-benar memutuskan hijau yang berakhir. */
    mode: text('mode').notNull(),
    /** 'algoritma' | 'hijau_maks' | 'merah_maks': apa yang memicu pindah. */
    jenis: text('jenis').notNull(),
    /** Arah U/T/S/B hijau yang berakhir dan hijau berikutnya (urutan fase tetap). */
    fasePrev: text('fase_prev').notNull(),
    faseDipilih: text('fase_dipilih').notNull(),
    lamaHijauS: real('lama_hijau_s').notNull(),
    /** Tekanan per arah (kendaraan): angka yang dipakai Max Pressure = antrean model. */
    tekanan: text('tekanan', { mode: 'json' }).$type<Record<string, number>>().notNull(),
    /** Masukan per arah: kendaraan masuk kumulatif (sejak instans), per menit (jendela 60 dtk), antrean model. */
    masukan: text('masukan', { mode: 'json' })
      .$type<
        Record<string, { masukTotal: number; masukPerMenit: number | null; antrean: number }>
      >()
      .notNull(),
    alasan: text('alasan').notNull(),
  },
  (t) => [index('bayangan_keputusan_simpang_waktu_idx').on(t.simpangId, t.waktu)],
);

/**
 * CCTV tambahan dari UI (super-admin). `url` RAHASIA, disimpan polos (setingkat CSV, dicatat di README) dan TIDAK
 * PERNAH di-SELECT untuk daftar atau respons: hanya lewat `server/cctv/tambahan.ts#bacaUrl`.
 */
export const cctvTambahan = sqliteTable('cctv_tambahan', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  lokasi: text('lokasi').notNull().default(''),
  url: text('url').notNull(),
  aktif: integer('aktif', { mode: 'boolean' }).notNull().default(true),
  dibuatOleh: text('dibuat_oleh'),
  dibuatPada: integer('dibuat_pada', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

/**
 * SEMUA kamera CCTV (sumber tunggal; `server/cctv/sumber-db.ts`). `url`, `referer`, `origin`, `user_agent` RAHASIA:
 * hanya keluar lewat `sumber-db.ts`, TIDAK PERNAH di respons API atau log. `kameraId` di tabel lain hanya rujukan teks
 * tanpa FK. `asal_impor`: 'csv' | 'pilihan' | 'ui'. `dijaga` = 1 bila alamat dari UI (probe dan ffmpeg berpagar SSRF).
 * `referer_otomatis` = 1 bila Referer/Origin diisi sendiri oleh server setelah 403.
 */
export const cctv = sqliteTable('cctv', {
  id: text('id').primaryKey(),
  nama: text('nama').notNull(),
  lokasi: text('lokasi').notNull().default(''),
  kelompok: text('kelompok').notNull().default(''),
  format: text('format').notNull().default(''),
  keterangan: text('keterangan').notNull().default(''),
  url: text('url').notNull().default(''),
  referer: text('referer'),
  origin: text('origin'),
  userAgent: text('user_agent'),
  refererOtomatis: integer('referer_otomatis', { mode: 'boolean' }).notNull().default(false),
  aktif: integer('aktif', { mode: 'boolean' }).notNull().default(true),
  asalImpor: text('asal_impor').notNull().default('ui'),
  dijaga: integer('dijaga', { mode: 'boolean' }).notNull().default(false),
  dibuatOleh: text('dibuat_oleh'),
  dibuatPada: integer('dibuat_pada', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
  diubahPada: integer('diubah_pada', { mode: 'timestamp_ms' })
    .$defaultFn(() => new Date())
    .notNull(),
});

/** Penanda kecil modul CCTV (mis. `impor_selesai`). */
export const cctvMeta = sqliteTable('cctv_meta', {
  kunci: text('kunci').primaryKey(),
  nilai: text('nilai').notNull(),
});
