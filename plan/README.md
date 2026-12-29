# Plan fitur

Setiap fitur baru wajib dibuatkan plan di folder ini **setelah didiskusikan dengan pengguna dan sebelum
diimplementasikan**. Aturan kerja lengkap ada di `../CLAUDE.md`.

## Aturan

1. Alur: diskusi dengan pengguna → worker menulis plan di `plan/<YYYY-MM-DD>-<nama-fitur>.md` → implementasi oleh
   worker sesuai plan → plan diperbarui setelah selesai (status dan hasil verifikasi).
2. Plan ditulis worker berdasarkan brief dari orkestrator, karena orkestrator tidak menulis file.
3. Perbaikan bug kecil atau perubahan dokumentasi tidak wajib dibuatkan plan.
4. Nama file: tanggal plan ditulis, lalu nama fitur dengan huruf kecil dan tanda hubung, mis. `2026-11-13-nama-fitur.md`.

Fitur yang sudah selesai sebelum aturan ini berlaku (setelan deteksi padat `bytetrack_padat.yaml` dan ukur panjang
antrean) tidak punya plan. Catatannya ada di `../riset/asset/README.md`.

## Template

```markdown
# <Nama fitur>

Status: rencana | dikerjakan | selesai | batal
Tanggal plan: YYYY-MM-DD
Terakhir diperbarui: YYYY-MM-DD

## Tujuan
Apa yang ingin dicapai dan kenapa.

## Keputusan hasil diskusi
- Keputusan yang disepakati dengan pengguna (termasuk alternatif yang ditolak dan alasannya).

## Langkah implementasi
1. ...

## File yang terdampak
- `riset/asset/...`: perubahan apa

## Cara verifikasi
- Tes: `.\.venv\Scripts\python.exe -m pytest riset\asset\tests -q` (tes baru apa yang ditambahkan)
- Uji video: perintah lengkap (biasanya `riset\asset\clip_60s.mp4`, `--vid-stride 3`, `--device cpu`) dan folder hasil

## Risiko dan batasan
- ...

## Hasil (diisi setelah selesai)
- Perintah yang dijalankan dan hasilnya, termasuk yang gagal atau tidak diuji.
```
