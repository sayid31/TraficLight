/**
 * Sumber tunggal nama merek yang tampil di antarmuka (pure, tanpa impor).
 * Ganti nama aplikasi cukup di sini. Nama bisa ditimpa lewat pengaturan Branding (DB).
 * Identifier internal (cookie, prefiks, nama paket, env var) sengaja TIDAK memakai konstanta ini.
 */
export const APP_NAME = 'Traffic Light';
export const APP_TAGLINE = 'Pemantau lalu lintas';
/** Akhiran judul tab: 'Nama Halaman — Traffic Light'. */
export const TITLE_SUFFIX = ` — ${APP_NAME}`;
/** Judul tab dengan merek: `pageTitle('Kamera')` -> 'Kamera — Traffic Light'. */
export const pageTitle = (name: string): string => `${name}${TITLE_SUFFIX}`;
