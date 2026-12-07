# Arsip spike 2c: onnxruntime-node di Bun

Folder ini arsip spike 2c (menjalankan model ONNX dengan `onnxruntime-node` di Bun). Hasilnya GO; kode dan folder
`hasil/` dirujuk sebagai bukti di `plan/2026-11-19-dashboard-deteksi.md`.

- **Bukan bagian aplikasi.** Punya `package.json` dan `node_modules` sendiri.
- Dikecualikan dari typecheck (`exclude` di `dashboard/tsconfig.json`) dan lint (`files.includes` `!tools/spike-onnx`
  di `dashboard/biome.json`).
- Jangan dihapus atau diubah tanpa keputusan pengguna.

## Menjalankan ulang

```powershell
bun install --cwd "<jalur>\dashboard\tools\spike-onnx"
bun "<jalur>\dashboard\tools\spike-onnx\ukur.ts"
```

Skrip lain: `paritas.ts` / `paritas.py` (paritas keluaran dengan Python), `node-proses.ts`, `worker-ort.ts`, `mesin.ts`.
Periksa argumen yang dibutuhkan di awal tiap skrip sebelum menjalankan.
