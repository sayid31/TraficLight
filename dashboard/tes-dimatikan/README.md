# Tes untuk fitur yang dimatikan

Tes di folder ini memeriksa fitur makuro yang DIMATIKAN pada pemindahan ke SQLite varian "B-ringan" (19 Nov 2026):
analitik, API key, MCP, demo/anonymous, retensi, S3/avatar, PostgreSQL tertanam (`local-pg`), CLI init/backup/doctor,
dev console, dan login email+password. Kodenya tidak dihapus, hanya tidak didaftarkan (lihat `dashboard/README.md`).

Folder ini sengaja di luar `tests/`, jadi `bun test tests` tidak menjalankannya (dan tsconfig mengecualikannya). Nama
foldernya juga sengaja tidak mengandung kata "tests", karena `bun test tests` memfilter jalur berkas dengan
pencocokan substring. Alasan dipindah, bukan hanya di-skip: berkas-berkas ini mengimpor modul PostgreSQL
(`db.execute`, `ilike`, `::int`, dan sebagainya) atau memakai email+password, sehingga gagal di SQLite. Bila sebuah
fitur dihidupkan lagi, porting kodenya ke SQLite dulu, lalu pindahkan tesnya kembali ke `tests/` (kedalaman folder
sama, impor relatif tetap benar).

`api/file-health.test.ts` (dipindah 26 Nov 2026): endpoint `/api/file-health` tidak didaftarkan. Tes ini memindai
repo nyata (termasuk `storage/` dan `tools/`), lulus bila sendiri (±1 detik) tetapi berkali-kali melewati batas 5 detik
saat suite penuh karena beban disk. Tes pemindai dengan folder sementara (`tests/file-health/`) tetap di `tests/`.
