# Dashboard web pemantau lalu lintas (CCTV + YOLO)

Status: dikerjakan (Tahap 1 dipersempit SELESAI: SQLite B-ringan + login Google saja + daftar izin; halaman /app bisa dilihat. Login Google nyata BELUM diuji)
Tanggal plan: 2026-11-19
Terakhir diperbarui: 2026-11-19 (revisi 4: pemindahan ke SQLite dikerjakan; lihat "Hasil")

Catatan nama: pengguna menyebut `plan/ui-dashboard.md`; CLAUDE.md mewajibkan awalan tanggal, jadi berkas ini bernama
`plan/2026-11-19-ui-dashboard.md`.

## Ringkasan keputusan yang menunggu pengguna

1. **Basis data (Pertanyaan 18)**: SUDAH DIPUTUSKAN dan DIKERJAKAN: SQLite varian B-ringan (fitur PostgreSQL makuro
dimatikan, lihat Pertanyaan 20 dan "Hasil"). Pilihan A dan C tidak dipakai.
2. **Lokasi folder (Pertanyaan 19)**: usulan `dashboard/` di root TraficLight, dari salinan template tanpa `data/`,
`.env`, `node_modules`, `.git`.
3. **Login email/password** (Pertanyaan 21): SUDAH DIMATIKAN (Google saja), demo/anonymous ditutup.
4. **Fitur bawaan makuro** (Pertanyaan 20): yang butuh PostgreSQL DIMATIKAN, kode tidak dihapus; daftar persis di
Pertanyaan 20. Build binary: belum diperiksa.
5. **Alamat HLS dan cara masuk** (Pertanyaan 1, 2, 9): URL HLS, perlu login/token atau tidak, dan apakah browser boleh
mengambil HLS langsung atau lewat server kita.
6. **Lisensi model YOLO (Pertanyaan 8)**: AGPL-3.0, tetap keputusan Anda (usulan bawaan: tunda).
7. **Lisensi makuro-template**: tidak ditemukan berkas LICENSE (Pertanyaan 22): pastikan boleh dipakai ulang untuk
produk ini.
8. Pertanyaan lain (3 sampai 7, 10 sampai 16): bila kosong, usulan bawaan dipakai.

PENTING (kejujuran sumber): WebFetch dan WebSearch tidak bisa dipakai (galat 400 'thinking', lihat "Keterbatasan").
Klaim tentang paket eksternal hanya `[diverifikasi: ...]` bila terbaca dari berkas lokal; selain itu tetap
`[perkiraan]` (pengetahuan penulis, batas Januari 2026). Bagian dari proyek ini ditandai `[dibaca: berkas]`.

## Tujuan

Membangun dashboard web untuk memantau lalu lintas persimpangan dari video CCTV dengan deteksi YOLO:

- Pengguna masuk dengan akun Google, memilih kamera (langsung, HLS) atau rekaman video, melihat video dengan hasil
 deteksi (kotak, kelas, ID) dan angka ringkas (jumlah kendaraan per kelas di zona, antrean %, masuk/keluar antrean,
 kendaraan menunggu).
- Admin menggambar dan menggeser penanda (zona antrean, garis berhenti, garis masuk antrean, zona pembanding "area
 lain", opsional zona jalan keluar) di atas video yang dijeda, disimpan per kamera dengan riwayat versi.
- Mode briefing (layar penuh, angka besar, bergantian antar-kamera) untuk layar ruang rapat.
- Seluruh produk TypeScript dan mengikuti gaya/tumpukan makuro-template. Satu-satunya pengecualian: ekspor model YOLO
 ke ONNX (sekali, Python, didokumentasikan).
- `asset/` dan `sumo/` TIDAK diubah. `asset/` dipakai sebagai spesifikasi dan acuan perilaku. Seluruh teks antarmuka
 bahasa Indonesia.
- Di luar lingkup sekarang (dirancang agar bisa ditambah): keputusan lampu, deteksi ambulans/damkar, pelacakan
 antar-kaki, simpang lain.

## Keputusan hasil diskusi

Dari pengguna (19 Nov 2026):

1. **CCTV memakai HLS.** Menjawab Pertanyaan 1 dan sebagian Pertanyaan 9: pekerja deteksi membaca HLS lewat ffmpeg;
browser memutar HLS (hls.js `[perkiraan]`) dan overlay deteksi disinkronkan dengan cap waktu (opsi B). Masih perlu
dicek: autentikasi/URL HLS, dan latensi HLS terhadap sinkron overlay (bagian "Video di browser").
2. **Seluruh dashboard mengikuti gaya makuro-template**, termasuk bahasa pemrograman, runtime, dan alat. Tumpukan
usulan lama (Node, Fastify, openid-client, Drizzle+SQLite, Vite+React mandiri, Vitest) DIGANTI sesuai makuro
(bagian 1).
3. **Basis data**: pengguna menjawab "SQLite bila butuh, tapi sepertinya belum butuh". Temuan: makuro memakai
PostgreSQL dan Better Auth butuh basis data untuk akun dan sesi `[diverifikasi: server/auth.ts]`, jadi "tanpa
basis data" tidak mungkin selama Better Auth dipakai. **KEPUTUSAN TERBUKA (Pertanyaan 18)**, opsi di bagian 3.
Usulan lama "berkas JSON/JSONL untuk penanda dan audit" DIHAPUS (dasar: makuro sudah punya tabel dan log audit).
4. Pengguna meminta agar implementasi dilakukan dengan menyebar agent. Itu hanya berlaku SETELAH pengguna menjawab
keputusan terbuka dan menyetujui plan ini (aturan CLAUDE.md: plan dulu, berhenti di tiap tahap). Tidak ada yang
dibangun sebelum itu.

Keputusan sebelumnya (tetap):

- Hanya login Google; daftar izin diperiksa di server; peran: viewer, admin (pemetaan ke peran makuro di bagian 1).
- Bangun per tahap; berhenti dan ringkas di akhir tiap tahap.
- Plan MVP SUMO tetap aktif sebagai fokus riset; dashboard berdiri sendiri dan tidak mengubah `asset/` maupun `sumo/`.

---

## 1. Tumpukan teknologi (mengikuti makuro-template)

Sumber: `package.json`, `README.md` (120 baris pertama), `CLAUDE.md` (120 baris pertama), `server/auth.ts` (penuh),
`server/guard.ts` (70 baris) dibaca orkestrator; `server/auth.ts` dan berkas lain dibaca ulang worker (lihat "Temuan
makuro-template"). Versi bertanda `[diverifikasi: package.json template]` hanya untuk yang tertulis di sana.


| Lapisan              | Makuro-template (dipakai apa adanya)                                                            | Status klaim                            |
| -------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------- |
| Runtime + bahasa     | Bun 1.4.x, TypeScript                                                                           | `[diverifikasi: package.json template]` |
| Server HTTP + API    | Elysia 1.4 + Eden Treaty (tipe klien dari route, tanpa codegen); satu port 3005, tanpa CORS     | `[diverifikasi: package.json template]` |
| Login + peran + sesi | Better Auth 1.7 (plugin admin, multiSession, anonymous, apiKey); Google OAuth + email/password  | `[diverifikasi: server/auth.ts]`        |
| Basis data           | Drizzle ORM + PostgreSQL 18 (tertanam otomatis bila `DATABASE_URL` kosong)                      | `[diverifikasi: auth.ts, README]`       |
| Frontend             | React 19 + React Router v8 (SSR); Mantine 9.6 WAJIB untuk semua UI; TanStack Query 5; Zustand 5 | `[diverifikasi: package.json template]` |
| Validasi             | TypeBox (API), Zod (env)                                                                        | `[diverifikasi: package.json template]` |
| Alat                 | Biome, Pino, Vite 8; tes `bun test tests`; CLI (`init`, `doctor`, `backup`, `start`)            | `[diverifikasi: package.json template]` |


Tambahan yang kita butuhkan (belum ada di makuro; semua `[perkiraan]` sampai spike):


| Kebutuhan            | Usulan                                                                                           | Status klaim  |
| -------------------- | ------------------------------------------------------------------------------------------------ | ------------- |
| Menerima HLS         | ffmpeg (proses anak, terpasang di server); keluaran piksel mentah ke pekerja deteksi             | `[perkiraan]` |
| Inferensi            | `onnxruntime-node` (addon native). **Belum terbukti jalan di Bun/worker thread** (spike Tahap 2) | `[perkiraan]` |
| Pelacak              | Porting ByteTrack sendiri ke TypeScript (bagian 2); bukan dari kode Ultralytics (AGPL)           | `[perkiraan]` |
| Penanda (editor)     | react-konva, hanya dirender di klien (tanpa SSR, mis. dimuat malas setelah mount)                | `[perkiraan]` |
| Putar HLS di browser | hls.js                                                                                           | `[perkiraan]` |
| Kanal data ke UI     | WebSocket Elysia (cookie sesi ikut handshake; guard dicek di server)                             | `[perkiraan]` |
| Grafik antrean       | uPlot atau grafik Mantine (`@mantine/charts`); putuskan di Tahap 4                               | `[perkiraan]` |
| Uji                  | `bun test` (logika, otorisasi); Playwright bila perlu (maks 3 frame kecil)                       | `[perkiraan]` |


Pemetaan peran: viewer = `user`, admin = `admin`, pengelola (opsional) = `super_admin` `[diperkirakan dari server/permissions.ts + ROLES di auth.ts; nilai string persis belum diverifikasi]`.

Aturan makuro yang mengikat dashboard (dari `CLAUDE.md` template, 120 baris pertama) `[dibaca: orkestrator]`:

- Fitur produk di area `/app`: halaman `app/routes/app/<nama>.tsx`, didaftarkan di `app/routes.ts` dan NAV di
 `app/routes/app/layout.tsx`; wajib `meta()` bertitle `Nama — Brand`.
- Guard per halaman `requireUser(request)` atau `requireAnyRole(request, [...])` di loader (loader layout dan halaman
 berjalan paralel, jadi tiap halaman wajib punya guard sendiri).
- Endpoint di `server/api/app.ts` (prefix `/api/app`, otomatis 401 tanpa sesi; cek `actor.role` + `status(403, ...)`);
 klien lewat Eden `client.api.app.<route>`.
- Mantine wajib (`modals.openConfirmModal`, `notifications.show`; bukan `window.confirm/alert`); konfirmasi untuk aksi
 destruktif; tombol async punya `loading`; empty state informatif; galat API berbentuk
 `{ error, code, status, requestId }`; semua teks UI Indonesia.
- Dampak: tiap halaman (grid kamera, halaman kamera, editor, briefing, daftar izin) menambah pekerjaan kepatuhan
 (meta, guard, konfirmasi, empty state, loading). Diperhitungkan di perkiraan waktu.

Cek khusus lama yang tetap berlaku (isi tidak bergantung tumpukan):

- **Ekspor YOLO26 ke ONNX dari `.venv`** `[perkiraan]`: perintah yang diperkirakan jalan:
 `.\.venv\Scripts\yolo.exe export model=yolo26s.pt format=onnx imgsz=576,960 simplify=True dynamic=False half=False`.
 Risiko: Python 3.14 mungkin belum punya wheel `onnx`/`onnxslim`/`onnxruntime`. Cadangan: venv terpisah
 `.venv-ekspor` dengan Python 3.12 khusus ekspor. Keluaran YOLO26 end-to-end diperkirakan `[1, 300, 6]`
 (x1, y1, x2, y2, keyakinan, kelas); bentuk pasti dicek dari berkas ONNX hasil ekspor sebelum menulis pascapengolahan.
- **ByteTrack TypeScript** `[perkiraan]`: tidak ada pustaka TS terpelihara yang dikenal penulis. Porting sendiri dari
 algoritma ByteTrack asli (MIT `[perkiraan]`): Kalman 8 keadaan, asosiasi IoU dua tahap, penugasan linear (Hungarian),
 daur hidup track. Parameter dari `asset/bytetrack_padat.yaml` `[dibaca: berkas]`: `track_high_thresh 0.1`,
 `track_low_thresh 0.05`, `new_track_thresh 0.1`, `track_buffer 30`, `match_thresh 0.9`, `fuse_score False`. ID track
 TIDAK identik dengan Ultralytics; yang dibandingkan adalah hitungan.
- **Kecepatan CPU (HIPOTESIS, bukan janji)**: yolo26s sekitar 4 FPS lewat PyTorch di CPU `[dibaca: CLAUDE.md]`.
 Hipotesis: ONNX CPU setara atau sedikit lebih cepat. Diukur di spike Tahap 2.
- Antrean % (metode piksel) tidak memakai YOLO, dihitung terpisah dan bisa lebih sering daripada deteksi (mis. 2 FPS vs
 deteksi 3 sampai 5 FPS).

## 2. Arsitektur

```
 CCTV (HLS)                 Server (Bun, makuro)                                          Browser
 ┌───────────────┐   ┌───────────────────────────────────────────────────────────┐    ┌────────────────┐
 │ HLS .m3u8     │──►│ Pekerja deteksi (tiap kamera)  [lokasi: lihat spike]      │    │ React + Mantine│
 │ (+ berkas mp4 │   │  ffmpeg ─► frame mentah ─► batas FPS ─► sambung ulang     │    │  - grid kamera │
 │  untuk uji)   │   │  ─► onnxruntime-node (YOLO26 ONNX) ─► ByteTrack TS        │    │  - halaman     │
 └───────┬───────┘   │  ─► mesin lalu lintas: zona, garis, menunggu, antrean     │    │    kamera      │
         │           │        │ hasil + cap waktu (pts)                          │    │  - editor      │
         │           │        ▼                                                  │ WS │  - briefing    │
         │           │ Proses web Elysia: login (Better Auth), guard, API /api/app│◄──►│ Lapisan:       │
         │           │  WebSocket hasil per kamera, konfigurasi penanda, audit   │    │  1 hls.js video│
         │           │        ▼                                                  │    │  2 kanvas kotak│
         │           │ PostgreSQL (tertanam): akun/sesi (Better Auth), kamera,   │    │  3 Konva       │
         │           │  penanda+versi, sampel antrean, audit (opsi A)            │    │    penanda     │
         │           └───────────────────────────────────────────────────────────┘    └────────────────┘
         └──────────────────────────► HLS untuk tampilan (langsung atau lewat server: Pertanyaan 9)
```

Pekerja deteksi dan penerima HLS dibuat terpisah dari proses web bila perlu (supaya beban inferensi tidak
menghambat HTTP/WS). Dua kemungkinan, ditentukan oleh spike Tahap 2:

- **Rencana utama**: pekerja deteksi berjalan di dalam Bun (worker thread) memakai `onnxruntime-node`.
- **Cadangan** (bila spike gagal): pekerja deteksi = proses Node terpisah (tetap TypeScript) yang berbicara ke
 server Bun lewat WebSocket/IPC lokal; kontrak pesan sama.

Kanal data ke UI: WebSocket Elysia. Kanal pekerja ke server: pesan bertipe (TypeBox) dengan bentuk sama untuk kedua
kemungkinan di atas.

Struktur folder yang diusulkan (Pertanyaan 19): `dashboard/` dari salinan template. Kode baru ditaruh mengikuti pola
makuro: halaman di `app/routes/app/`, endpoint di `server/api/app.ts`, skema Drizzle di `server/db/`, logika murni
(zona, garis, antrean, ByteTrack; tanpa API Node/Bun agar bisa diuji dan dipakai UI) di folder khusus, mis.
`server/lalin/` `[perkiraan; lokasi final diputuskan di Tahap 1 setelah membaca` app/ `dan tsconfig]`, pekerja deteksi
di `server/deteksi/` (atau `dashboard/pekerja-deteksi/` bila proses terpisah), dan `tools/python/` (ekspor ONNX +
skrip referensi, Pertanyaan 10).

### Video di browser dan sinkronisasi overlay (opsi B, dipilih)

Keputusan: CCTV = HLS; browser memutar HLS dengan hls.js; overlay disinkronkan dengan cap waktu.

- Pekerja deteksi membaca HLS lewat ffmpeg; tiap hasil deteksi membawa cap waktu sumber (`pts` atau waktu program HLS).
- UI menyimpan buffer hasil dan menggambar yang cap waktunya terdekat dengan posisi pemutaran (`video.currentTime`
 atau waktu program).
- `SumberTampilan` tetap berupa antarmuka. Opsi A lama (bingkai JPEG lewat WebSocket) disimpan sebagai cadangan, mis.
 bila sinkron HLS tidak memuaskan.

Hal yang BELUM DIPERIKSA dan bisa menggagalkan sinkron `[perkiraan]`:

1. **Latensi HLS**: HLS umumnya tertinggal beberapa detik sampai puluhan detik dari kejadian nyata. Overlay baru
tampil setelah video sampai ke titik itu, jadi tampilan "langsung" sebenarnya tertunda. Angka latensi dan ukuran
segmen harus diukur pada CCTV nyata.
2. **Basis waktu**: ffmpeg di pekerja dan hls.js di browser membaca stream yang sama tetapi bukan jaminan memakai
basis waktu yang sama. Perlu pemetaan lewat penanda waktu bersama (mis. `EXT-X-PROGRAM-DATE-TIME` bila CCTV
menyediakan); bila tidak ada, sinkron hanya perkiraan. Uji dengan HLS nyata sebelum Tahap 4 dilanjutkan.
3. **Autentikasi/URL HLS**: apakah butuh token/basic/VPN, dan apakah browser boleh mengambilnya langsung (CORS,
kredensial akan terlihat di browser). Usulan aman: server kita mengambil HLS (atau menerbitkannya ulang lewat
ffmpeg) dan browser hanya mengambil dari server; kredensial tidak pernah sampai ke browser.
4. **Privasi**: bila browser memutar HLS mentah, wajah/plat terlihat. Blur `privasi` hanya sebagai lapisan kanvas
di klien tidak aman (video mentah tetap bisa diambil). Aman hanya bila server menerbitkan ulang HLS yang sudah
diburamkan (butuh encode ulang, beban CPU tambahan). Keputusan di Pertanyaan 15; sampai itu diputuskan, jangan
klaim video aman.
5. **Jeda/lompat pada kamera langsung**: tidak berlaku; untuk rekaman berkas, putar sebagai berkas atau HLS buatan
ffmpeg.

Frame acuan untuk editor penanda: endpoint `GET /api/app/kamera/:id/frame` memberi satu frame JPEG yang diambil ffmpeg
dari sumber, dengan blur privasi.

### Protokol WebSocket (ringkas)

- Klien → server: `langganan {kameraId, mode: "ringkas"|"penuh"}`, `kontrol {kameraId, aksi, ...}` (untuk rekaman).
- Server → klien: `status {kamera[], tersambung, fps}` (~1 Hz), `ringkas {kameraId, antreanPersen, ts}` (~1 Hz),
 `hasil {kameraId, pts, kotak[], hitungan}` (mode penuh), `konfigurasi {versi}` saat penanda berubah.
 Handshake: cookie sesi dibaca oleh Better Auth + cek `Origin`; peran dicek ulang untuk pesan penting.

### Model data penanda (setara `asset/config.json` `[dibaca: berkas]`)

Koordinat dinormalisasi 0..1 terhadap ukuran frame acuan; piksel = `round(nilai x ukuran)` pada resolusi analisis.
Konfigurasi Python berisi `lines` (a, b, from), `zones` (name, points, garis_henti), `privasi`, `margin_abu_px`.
Padanan TypeScript (usulan; disempurnakan di Tahap 3):

```ts
type Titik = [number, number];                 // 0..1
interface Garis { id: string; nama: string; a: Titik; b: Titik; dari: Titik; panah?: boolean }
interface Zona  { id: string; nama: string; titik: Titik[] }
interface Kaki {                               // satu kaki simpang
  id: string; nama: string;
  zonaAntrean: Zona;                           // poligon
  garisBerhenti: Garis;                        // = keluar antrean; "dari" = sisi antrean
  garisMasuk?: Garis;                          // = masuk antrean; tepi atas zona
  zonaPembanding?: Zona;                       // "area lain"
  zonaKeluar?: Zona;                           // opsional
}
interface KonfigKamera {
  versi: number; kameraId: string;
  ukuranAcuan: { lebar: number; tinggi: number };   // mis. 1280 x 574
  kaki: Kaki[];
  privasi: { lingkaranWajah: { pusat: Titik; jari2: number }[] };  // jari2 relatif diagonal/lebar
  parameter: { antrean: { diffThresh: 30; stripThresh: 0.3; nStrips: 20; gapStrips: 2 };
               menunggu: { stillSec: 1.5; stillFrac: 0.004 }; anchor: "bottom" | "center";
               marginAbuPx: 40 };
}
```

Pemetaan ke Python: tiap `Kaki` menjadi `lines` + `zones` (zona antrean dengan `garis_henti` menunjuk garis
berhenti). Konversi `config.json` ke normalisasi lalu balik harus menghasilkan piksel yang sama persis (diuji).
Latar (`latar.png`) disimpan per kamera sebagai berkas, bukan di JSON. Penanda disimpan di tabel PostgreSQL
(kolom JSON) dengan nomor versi (bila Pertanyaan 18 = A).

Catatan label: di kode Python, `direction = "masuk"` bila titik berasal dari sisi `from` (sisi antrean)
`[dibaca: berkas, yolo_traffic.py baris 176]`, sedangkan README menyebut plan MVP "membalik" label itu. Di dashboard
"keluar antrean" = melintas garis berhenti dari sisi antrean. Pemetaan dikonfirmasi di Tahap 3 (Pertanyaan 13).

### Titik perluasan untuk lingkup yang ditunda

- **Keputusan lampu**: pelanggan (`consumer`) baru untuk aliran metrik per kaki; bus acara internal `MetrikKaki`.
 Tidak ada kode lampu di MVP.
- **Ambulans/damkar & kelas baru**: peta kelas (id model -&gt; nama) dari konfigurasi model; `Detektor` adalah antarmuka
 agar model lain bisa ditukar. Butuh model yang dilatih.
- **Antar-kaki & simpang lain**: model sudah `kaki[]`; kamera dapat dikelompokkan ke `Simpang` (tabel disiapkan,
 belum dipakai). Identitas global antar-kaki belum dirancang.
- **Sumber video**: antarmuka `SumberVideo` (`buka()`, `bingkai(): AsyncIterable<FrameMentah>`, `tutup()`, `info`)
 dengan adapter `Hls` (utama), `BerkasVideo` (uji), lalu `Rtsp`/`Mjpeg`/`SnapshotRest` bila dibutuhkan; semuanya
 lewat ffmpeg. Sambung ulang dengan jeda bertahap berbatas; status tersambung/putus dilaporkan. Batas FPS pada
 adapter (untuk berkas meniru `--vid-stride 3`: ambil tiap frame ke-3).

### Perilaku yang diporting dari `asset/yolo_traffic.py` `[dibaca: berkas]`

- Titik acuan kendaraan: tengah-bawah kotak (`anchor="bottom"`), atau tengah.
- Garis: `side()` (tanda produk silang), titik tepat di garis ditunda (s == 0), titik sisi `last_off` per track per
 garis, interpolasi titik potong, harus jatuh pada segmen (t di 0..1), tiap (garis, track) dihitung sekali; arah
 terhadap sisi `from`. Hitungan per kelas, PCU (bobot PLACEHOLDER: mobil 1, motor 0,25, bus 1,2, truk 1,3; tidak
 ditampilkan di MVP kecuali diminta).
- Zona: titik acuan di dalam poligon (`pointPolygonTest >= 0`, tepi termasuk), jumlah per kelas; okupansi = persen
 piksel zona yang tertutup kotak deteksi.
- Kendaraan menunggu: riwayat titik sepanjang `max(2, round(fps_efektif x 1,5 s))` frame; menunggu bila jarak titik
 pertama-terakhir < `0,004 x diagonal frame`. Awas: `round` Python membulatkan setengah ke genap, `Math.round`
 berbeda; pakai fungsi pembulatan yang sama.
- Antrean metode piksel (`QueueMeter`): zona dibagi 20 pita sejajar garis henti; frame dan latar di-blur Gaussian
 5x5, selisih absolut maks antar kanal > 30 menjadi piksel depan, buka morfologi 3x3, pita terisi bila fraksi piksel
 depan >= 0,3; antrean = pita terisi berturut-turut dari garis henti, celah sampai 2 pita kosong masih dihitung.
 Keluaran: antrean % = 100 x pita/20, okupansi latar %.
 Batasan yang harus tetap tertulis di UI/README: antrean % **tidak membedakan kendaraan diam dan bergerak**, dan
 satuannya **persen pita, bukan meter**.
- Pembersihan track lama tiap 300 frame (&gt;150 frame tak terlihat).
- Detail porting piksel yang berisiko tidak identik: `GaussianBlur` OpenCV, `fillPoly`, `MORPH_OPEN`. Kesetaraan
 diuji, bukan diasumsikan.

## 3. Pertanyaan untuk pengguna

Jawab di bawah tiap pertanyaan (tulis di "Jawaban:"). Bila dikosongkan, usulan bawaan dipakai. Tanggapan dari saya
ditulis di tempat yang sama (versi terbaru saja).

1. **Format API CCTV**: TERJAWAB: **HLS**. Sisa yang perlu dijawab: alamat contoh `.m3u8` (atau bagaimana
mendapatkannya), segmen/latensi yang diketahui.
Usulan bawaan: tetap mulai dengan berkas video (`asset\clip_60s.mp4`) untuk uji sampai alamat HLS nyata ada.
Jawaban: HLS (sisanya: \_\_\_\_)
2. **Autentikasi ke CCTV/HLS** (tanpa, basic, token di URL, VPN/jaringan khusus)? Rahasia disimpan di `.env`?
Usulan bawaan: URL sumber dengan kredensial hanya di `.env`; tidak pernah dikirim ke browser.
Jawaban: \_\_\_\_
3. **Jumlah kamera** (sekarang dan target 1 tahun)?
Usulan bawaan: 1 kamera (video contoh), dirancang sampai 4.
Jawaban: \_\_\_\_
4. **Perangkat server** (CPU/inti, RAM, GPU, OS)?
Usulan bawaan: mesin pengembangan ini (Windows 11, CPU saja) untuk MVP; target server Linux x86\_64 8 inti,
16 GB `[perkiraan]`.
Jawaban: \_\_\_\_
5. **Hosting dan akses jaringan** (LAN kantor, VPS, akses dari luar, HTTPS dan domain)? Login Google butuh redirect
URI HTTPS (kecuali localhost) `[perkiraan]`. Makuro mensyaratkan `TRUSTED_PROXIES` di belakang reverse proxy
`[dibaca: README template]`.
Usulan bawaan: satu server di jaringan perusahaan di belakang reverse proxy HTTPS.
Jawaban: \_\_\_\_
6. **Domain dan daftar izin**: Google Workspace (domain apa) atau Gmail pribadi? Siapa admin pertama (email)?
Usulan bawaan: daftar izin per email persis (tabel baru), aturan domain opsional hanya untuk Workspace; admin
pertama lewat `SUPER_ADMIN_EMAILS` makuro `[dibaca: server/auth.ts]`. Penegakan di server dijelaskan di bagian
"Daftar izin dan Google saja".
Jawaban: \_\_\_\_
7. **Retensi data** (sampel antrean, hasil hitung, audit, frame acuan)?
Usulan bawaan: sampel per detik 7 hari, agregat per menit 1 tahun, audit 1 tahun, tanpa menyimpan video; frame
acuan satu per penyimpanan (dengan blur privasi). Makuro punya `server/settings-retention.ts` (nama berkas
terlihat; isi belum dibaca) yang mungkin bisa dipakai ulang `[perkiraan]`.
Jawaban: \_\_\_\_
8. **Lisensi model (KEPUTUSAN PENGGUNA, saya tidak memutuskan)**: (a) beli lisensi enterprise Ultralytics, (b) terima
AGPL-3.0 untuk seluruh dashboard dan bagikan sumber ke pengguna layanan, (c) ganti ke model berlisensi longgar
(dievaluasi dulu), (d) tunda sampai produk dipakai di luar internal.
Usulan bawaan: (d) selama prototipe internal; wajib diputuskan sebelum dipakai di produk.
Jawaban: \_\_\_\_
9. **Cara video sampai ke browser**: TERJAWAB sebagian: **opsi B (HLS di browser + overlay cap waktu)**. Sisa: (i)
browser mengambil HLS langsung dari CCTV atau lewat server kita (usulan: lewat server, kredensial tersembunyi);
(ii) bila perlu blur wajah di video yang dilihat penonton, apakah server boleh encode ulang (beban CPU)?
Jawaban: HLS, opsi B (sisanya: \_\_\_\_)
10. **Pengecualian Python kedua**: izinkan skrip Python kecil di `tools/python/` yang HANYA membaca `asset/`
(mengimpor `TrafficCounter`/`QueueMeter`) untuk fixture uji kesetaraan, tanpa mengubah `asset/`?
Usulan bawaan: izinkan.
Jawaban: \_\_\_\_
11. **Toleransi uji kesetaraan**: logika tepat, antrean % +-1 pita, hitungan ujung ke ujung +-10% atau +-2 kendaraan?
Usulan bawaan: setuju.
Jawaban: \_\_\_\_
12. **Gambar latar antrean per kamera**: siapa dan kapan membuat `latar.png` untuk kamera langsung? Perubahan cahaya
menurunkan akurasi metode piksel.
Usulan bawaan: MVP memakai `asset\latar.png` untuk video contoh; fitur "buat latar dari rekaman" ditunda.
Jawaban: \_\_\_\_
13. **Istilah masuk/keluar**: konfirmasi "keluar antrean" = melintas garis berhenti dari sisi antrean; "masuk antrean"
= melintas garis di tepi atas zona dari luar ke dalam.
Usulan bawaan: ikuti permintaan; padanan istilah ditulis di README.
Jawaban: \_\_\_\_
14. **FPS yang diperlukan** (mis. 3 sampai 5 untuk antrean, 10 untuk hitungan garis akurat)?
Usulan bawaan: antrean % 2 FPS, deteksi 5 FPS, dinaikkan hanya bila spike membuktikan CPU cukup.
Jawaban: \_\_\_\_
15. **Privasi**: apakah viewer boleh melihat video (wajah diburamkan), atau hanya angka? Perlu blur plat? Lihat
catatan HLS mentah di bagian video.
Usulan bawaan: viewer melihat video; blur wajah hanya aman bila server encode ulang; plat tidak diburamkan di MVP
(dicatat sebagai risiko).
Jawaban: \_\_\_\_
16. **Mode briefing**: berapa kamera bergilir dan interval? Perlu suara/peringatan?
Usulan bawaan: bergilir tiap 15 detik, bisa dijeda, tanpa suara.
Jawaban: \_\_\_\_
17. **Tumpukan dan makuro-template**: TERJAWAB: **ikut makuro** (Bun, Elysia, Better Auth, Drizzle, React Router,
Mantine). Kewajiban ini membawa aturan di bagian 1 (Mantine, guard, meta, konfirmasi).
Jawaban: ikut makuro
18. **Basis data (KEPUTUSAN TERBUKA)**. Fakta: Better Auth di makuro memakai `drizzleAdapter` dengan `provider: 'pg'`
dan tabel `user/session/account/verification/apikey` `[diverifikasi: server/auth.ts]`; tanpa basis data, login
tidak jalan. Opsi:
    - **A (rekomendasi)**: ikut makuro apa adanya. PostgreSQL lokal tertanam otomatis, tanpa server terpisah
    (`bun run cli init --db=local` `[dibaca: orkestrator, README]`; runtime diunduh sekali ±53 MB dan disimpan di
    cache global `[dibaca: README baris 193]`). Basis data yang sama dipakai untuk penanda, riwayat versi, sampel
    antrean, dan audit. Risiko terendah, tetapi pengguna perlu tahu ada PostgreSQL tertanam di balik layar.
    - **B**: ganti ke SQLite. Menyimpang dari makuro: adaptor Better Auth (`provider: 'sqlite'`) dan seluruh skema
    Drizzle harus diubah. Makuro memang menyertakan `PROMPT-claude-code-auth-sqlite.md` (prompt untuk memindahkan
    auth ke SQLite di proyek lain, `[dibaca: 60 baris pertama]`), jadi jalurnya dikenal, tetapi itu panduan
    porting, bukan konfigurasi yang didukung; mengubah template kita sendiri berarti kita menanggung migrasi,
    `drizzle.config.ts`, CLI `init/backup/doctor` (yang mengasumsikan PostgreSQL), dan tes. Risiko tinggi,
    manfaat kecil.
    - **C**: tanpa Better Auth (sesi buatan sendiri/berkas). Menyimpang dari "gaya makuro" dan membuang login,
    peran, dan audit yang sudah jadi. Tidak disarankan.
    Jawaban: **B (SQLite)**, ditegaskan pengguna (19 Nov 2026), dan dipilih varian **B-ringan**: SQLite hanya untuk
    login, peran, sesi, audit dasar, dan data dashboard; fitur makuro yang butuh PostgreSQL dimatikan (daftar di
    Pertanyaan 20). STATUS: DIKERJAKAN (berkas `dashboard/storage/app.db`, migrasi otomatis saat server mulai;
    skema dan migrasi PostgreSQL lama dipindah ke `dashboard/server/db/arsip-pg/`, tidak dihapus).
19. **Lokasi folder**: usulan bawaan `dashboard/` di root TraficLight, dibuat dari salinan template TANPA `data/`
(berisi `data/pg-runtime`, ±52.000 berkas biner PostgreSQL), `.env`, `node_modules`, `.git`, `.react-router`,
`.agents`. Alternatif: tetap folder terpisah di luar TraficLight.
Jawaban: \_\_\_\_
20. **Fitur bawaan makuro di luar kebutuhan** (MCP `.mcp.json`, API key, dev console `/dev`, build binary, demo/
anonymous, landing, SEO): usulan: dibiarkan dulu tetapi demo/anonymous DIMATIKAN (alasan di bagian "Daftar izin
dan Google saja"); API key dan `/dev` dibiarkan untuk admin saja; MCP, build binary, landing dibiarkan tak
dipakai. Tidak ada yang dihapus tanpa persetujuan.
Jawaban (keputusan pengguna 19 Nov 2026, dikerjakan): fitur yang butuh PostgreSQL dan di luar kebutuhan DIMATIKAN,
kodenya TIDAK dihapus (hanya tidak didaftarkan; rute dan halaman dikomentari; berkas yang tidak ikut dipakai
dikeluarkan dari `tsconfig.json`). Daftar persis:
- Server (`server/api/index.ts` tidak lagi mendaftarkan): API key (`apiKeyPlugin`, `api-keys*`, `me-api-keys`, plugin
  `apiKey` di `auth.ts`), MCP (`mcpPlugin`), demo/anonymous (`demoApi`, `demoRestrictPlugin`, plugin `anonymous`,
  scheduler pembersihan demo), analitik (`analytics*`: visits, logins, rate-limit), retensi dan scheduler, rollup API
  key, audit API (`auditApi`; tabel dan fungsi `audit()` tetap dipakai), `adminApi` (daftar user, ban, ubah peran),
  `sessionsApi`, `logsApi`, `fileHealthApi`, `opsApi`, `settingsApi`, `settingsOpsApi`, `postsApi`, `openapiApi`,
  `meApi`, `storageFilesApi` dan avatar (S3/RustFS).
- Basis data/CLI: `server/local-pg/*`, `server/local-s3/*`, `server/storage/*`, CLI `init/backup/doctor/start`
  versi PostgreSQL (`server/cli/start.ts` diganti versi SQLite), `schema-stats`, `schema-introspect`.
- Halaman (tidak didaftarkan di `app/routes.ts`): landing `/` (diganti redirect ke /app atau /login), `/profile`,
  `/dashboard`, seluruh `/dev/*` (overview, users, sessions, posts, api-keys, db-schema, visits, login-logs,
  rate-limit-logs, settings, tools, file-health, server-logs, audit, changelog). Menu Profile dan Dev Console
  dihapus dari sidebar /app.
- Login: form email+password dan tombol demo dipindah ke `LoginFormEmail.tsx` (tidak dipakai).
- Tes: tes fitur di atas dipindah ke `dashboard/tes-dimatikan/` (di luar `tests/`, lihat README di sana; kedalaman
  folder sama sehingga bisa dikembalikan). Satu tes (urutan limiter sebelum API key) di `rate-limiter.test.ts` di-skip.
- Perubahan lain: `homeFor()` selalu `/app` (area /dev dan /dashboard tidak ada). Tidak ada tabel kamera/penanda
  berversi dibuat (halaman memakai data contoh `app/lib/mock-kamera.ts`).
Alasan: fitur-fitur itu memakai SQL khusus PostgreSQL (`ilike`, `::int`, `interval`, `array_agg`, `db.execute`),
sekitar 42 berkas server dan 28 berkas tes.
21. **Login email/password**: usulan dimatikan (Google saja). Di makuro itu BUKAN sakelar konfigurasi:
`emailAndPassword: { enabled: true }` tanpa syarat `[diverifikasi: server/auth.ts baris 158-160]`, jadi perlu
perubahan satu opsi di `auth.ts` dan penyembunyian form di halaman masuk (`app/`, belum dibaca). Setuju?
Jawaban (keputusan pengguna: "Google dulu saja", dikerjakan): email+password DIMATIKAN (`emailAndPassword.enabled:
false` di `server/auth.ts`; `/api/auth/sign-in/email` dan `/sign-up/email` juga ditutup di `server/api/index.ts` dan
menjawab 404); formnya disembunyikan (halaman masuk hanya tombol "Masuk dengan Google"); demo/anonymous ditutup
(`/api/demo/start` dan `/api/auth/sign-in/anonymous` 404, plugin `anonymous` dicabut, akun anonymous ditolak di guard).
22. **Lisensi makuro-template**: tidak ada berkas `LICENSE` di root template dan tidak ada bidang `license` di
`package.json` `[diverifikasi: listing root + grep package.json]`. Apakah template milik/boleh dipakai ulang oleh
Anda untuk produk ini?
Jawaban: \_\_\_\_

## Daftar izin dan Google saja (penegakan di server)

Yang sudah ada di makuro `[diverifikasi: server/auth.ts]`:

- Hook `databaseHooks.user.create.before` berjalan untuk semua jalur pembuatan akun (email, Google pertama kali,
 anonymous, admin) dan hanya memeriksa sakelar `signupEnabled` dari `server/settings.core.ts` (buka/tutup
 pendaftaran). Ia TIDAK punya daftar izin email/domain.
- Hook itu melewati akun anonymous dan `/admin/create-user`.
- Super-admin ditentukan dari env `SUPER_ADMIN_EMAILS` (`reconcileRole`, `server/roles.ts`), dan email itu ditolak
 untuk daftar lewat email/password.

Usulan (kode baru, `[perkiraan]` untuk detail yang belum dibaca: `server/settings*.ts`, `server/ban.ts`):

1. Tabel baru `izin_masuk` (email persis, atau domain Workspace) yang diatur admin lewat halaman `/app`.
2. Tambah pemeriksaan di `databaseHooks.user.create.before`: tolak bila email tidak ada di daftar izin dan bukan
anggota `SUPER_ADMIN_EMAILS`; periksa `email_verified` `[perkiraan: Better Auth menyediakan dari Google]`; aturan
domain tidak berlaku untuk `gmail.com`. Penegakan di server, bukan di UI.
3. Hook di atas hanya berjalan saat akun DIBUAT. Bila sebuah email dihapus dari daftar izin, akun yang sudah ada
harus ikut ditolak: tangani dengan pemeriksaan daftar izin di guard server (`requireUser`/`requireAnyRole`) atau
dengan memblokir akun lewat fitur ban makuro (`server/ban.ts`, belum dibaca) `[perkiraan]`.
4. Matikan `emailAndPassword` (Pertanyaan 21) dan matikan plugin/jalur `anonymous` (demo): jalur anonymous
melewati hook daftar izin, jadi harus ditutup supaya "Google saja + daftar izin" benar-benar berlaku. Makuro
menyebut anonymous hanya dapat dicapai lewat `POST /api/demo/start` `[dibaca: komentar server/auth.ts]`;
apakah cukup menutup rute itu atau perlu menghapus plugin diputuskan di Tahap 1 (Pertanyaan 20).
5. Tes otorisasi: email tak terdaftar ditolak, email di daftar izin masuk, email yang dicabut izinnya ditolak,
sign-up email/password tertolak, `/api/demo/start` tertutup, viewer ke endpoint admin = 403.

## 4. Tahap dan perkiraan waktu

**Semua angka adalah PERKIRAAN KASAR, bukan janji.** Satuan: hari kerja efektif untuk worker AI termasuk uji, belum
termasuk waktu tunggu jawaban/tinjauan pengguna. Kalender nyata bisa 1,5 sampai 2x lebih panjang. Tiap akhir tahap
berhenti dan ringkas ke pengguna.


| Tahap | Isi                                                                                                                                                                                                                                                                      | Perkiraan        | Dibutuhkan dari pengguna                                                                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- | --------------------------------------------------------------------------------------------------------- |
| 0     | Plan ini (selesai bila pengguna menjawab keputusan terbuka dan menyetujui)                                                                                                                                                                                               | selesai menulis  | Jawab Pertanyaan 18 sampai 22 dan yang lain; setujui plan                                                 |
| 1     | Salin template ke `dashboard/` (tanpa `data/`, `.env`, `node_modules`, `.git`), `bun install`, `bun run rebrand`, `init` basis data, daftar izin + matikan email/password/demo, peran, audit penanda (AUDIT\_ACTIONS baru), halaman kerangka `/app` sesuai aturan makuro | 3 sampai 5 hari  | Kredensial OAuth Google (client id/secret, redirect URI), admin awal, jawaban Pertanyaan 18 sampai 22     |
| 2     | Penerima HLS + ffmpeg (adapter HLS dan berkas), ekspor ONNX, pekerja deteksi, **spike go/no-go**: `onnxruntime-node` di Bun/worker thread (cadangan: proses Node terpisah), ByteTrack TS awal                                                                            | 5 sampai 9 hari  | Contoh alamat HLS (bila ada), akses mesin server target untuk ukur FPS, keputusan lisensi minimal "tunda" |
| 3     | Porting zona/garis/menunggu/antrean piksel + uji kesetaraan dengan Python                                                                                                                                                                                                | 4 sampai 7 hari  | Setuju toleransi (Pertanyaan 11); izin skrip referensi (Pertanyaan 10)                                    |
| 4     | Dashboard: grid kamera, status, halaman kamera (hls.js + overlay cap waktu), kartu angka, grafik, pemilih sumber; semua sesuai aturan Mantine/guard/meta/konfirmasi                                                                                                      | 4 sampai 7 hari  | Tinjau tampilan; HLS nyata untuk uji latensi dan sinkron (Pertanyaan 1, 2, 9)                             |
| 5     | Editor penanda (react-konva, hanya klien), validasi, undo/redo, versi, frame acuan, mode kunci/edit                                                                                                                                                                      | 6 sampai 10 hari | Uji coba menggambar kaki nyata; aturan validasi                                                           |
| 6     | Mode briefing, audit penanda, README (privasi, retensi, lisensi, operasi), hardening keamanan, keputusan fitur makuro yang dimatikan/dihapus                                                                                                                             | 3 sampai 5 hari  | Tinjau layar ruang rapat; keputusan retensi final; Pertanyaan 20                                          |


Total perkiraan: 25 sampai 43 hari kerja (kalender sekitar 7 sampai 12 minggu) `[perkiraan]`. Lebih panjang dari
revisi sebelumnya karena kepatuhan aturan makuro per halaman, penyesuaian auth, dan risiko spike. Urutan sengaja
menempatkan spike Tahap 2 dan kesetaraan Tahap 3 sebelum UI, karena keduanya risiko terbesar.

## 5. Risiko (urut menurut dampak)

1. **`onnxruntime-node` di bawah Bun (a) `[perkiraan]`**: addon native + worker thread di Bun belum terbukti.
Mitigasi: spike go/no-go di Tahap 2; cadangan pekerja deteksi sebagai proses Node terpisah (TypeScript) yang
berbicara ke server Bun lewat WebSocket/IPC. Bila keduanya gagal, tinjau ulang (mis. model lain/runtime lain);
itu keputusan pengguna.
2. **Akurasi deteksi**: yolo26s hanya mendeteksi sekitar 1/3 kendaraan di antrean padat `[dibaca: CLAUDE.md]`; model n
hampir tidak mendeteksi motor. Angka "jumlah kendaraan" = jumlah kotak, **bukan akurasi**, tidak boleh diklaim
akurat tanpa `ground_truth.csv`. UI memberi label "jumlah terdeteksi". Peningkatan butuh fine-tune (data
sudah disiapkan di `asset/dataset/`, belum dilatih). Antrean % tidak bergantung YOLO tetapi sensitif cahaya.
3. **Lisensi model (e)**: Ultralytics/YOLO berlisensi AGPL-3.0 (tercatat di CLAUDE.md). Bobot ONNX hasil ekspor
tetap turunan model. Sebagai layanan jaringan, AGPL umumnya mewajibkan menyediakan sumber ke pengguna layanan;
proyek industri berkode tertutup berisiko. Opsi di Pertanyaan 8. **Keputusan pengguna, bukan nasihat hukum**;
saran: tinjauan hukum sebelum rilis. Mitigasi teknis: antarmuka `Detektor`, tidak menyalin kode Ultralytics.
Tambahan: lisensi makuro-template tidak ditemukan (Pertanyaan 22).
4. **Kecepatan CPU**: \~4 FPS PyTorch CPU untuk yolo26s; satu kamera dengan stride 3 butuh 10 FPS. ONNX belum terbukti.
Mitigasi: spike; antrean piksel dipisah dari YOLO; FPS deteksi dapat dikonfigurasi; imgsz 576x960; mode
"tertinggal" dengan FPS efektif ditampilkan, bukan berpura-pura real-time.
5. **Sinkron overlay dengan HLS**: latensi HLS dan basis waktu yang berbeda antara ffmpeg dan hls.js (bagian
"Video di browser"). Mitigasi: ukur pada HLS nyata sebelum Tahap 4; cadangan opsi A (bingkai JPEG via WebSocket).
6. **Keamanan**: login Google membuka pintu bagi semua akun Google; mitigasi: daftar izin di server (hook buat akun
   - pemeriksaan di guard untuk akun yang dicabut), cek `email_verified`, peran diperiksa di server pada tiap
   endpoint dan WS, email/password dan demo/anonymous ditutup, kredensial HLS hanya di server (`.env`). Sesi,
   rate limit, TRUSTED\_PROXIES, log login dan audit disediakan makuro `[diverifikasi: auth.ts, README]` tetapi
   konfigurasinya harus dicek di Tahap 1 dan Tahap 6.
7. **Mantine + React Router SSR vs kanvas (b) `[perkiraan]`**: react-konva butuh `window`; kanvas hanya dirender di
klien (tanpa SSR), halaman memuatnya setelah mount.
8. **Fitur makuro di luar kebutuhan (c)**: MCP, API key, dev console, build binary, demo memperluas permukaan serangan
dan beban pemeliharaan. Rencanakan: dibiarkan, dimatikan, atau dihapus per fitur (Pertanyaan 20); jangan
dihapus tanpa keputusan pengguna.
9. **Kepatuhan aturan makuro (d)**: Mantine/confirm/meta/guard/empty state/loading menambah pekerjaan per halaman
(sudah masuk perkiraan Tahap 4 sampai 6). Pelanggaran aturan = ditolak tinjauan.
10. **Privasi CCTV**: wajah dan plat nomor; HLS mentah ke browser berarti blur klien tidak cukup (Pertanyaan 15).
Konfigurasi `privasi` di `asset/config.json` (lingkaran wajah (1066,76) jari-jari 80 px untuk video contoh)
diterapkan di server pada frame acuan dan, bila diputuskan, pada HLS terbitan ulang. Tidak menyimpan video; log
audit berisi email (data pribadi): retensi dan akses dibatasi.
11. **Porting TS vs Python**: ByteTrack tidak identik, blur/morfologi OpenCV tidak otomatis sama di TS, `round`
Python vs JS. Mitigasi: kesetaraan bertingkat, toleransi tertulis, selisih dicatat jujur.
12. **Pengecualian "TypeScript saja"**: ekspor ONNX butuh Python (mungkin 3.12 terpisah). Dampak kecil bila sekali
dan didokumentasikan (versi model, perintah, checksum). Pengecualian kedua bergantung Pertanyaan 10.
13. **Metode antrean piksel**: sensitif latar/cahaya/bayangan; antrean % bukan meter dan tidak membedakan diam/gerak.
14. **Penanda tergeser tak sengaja**: mode kunci di briefing, mode edit terpisah dengan Simpan eksplisit, riwayat
versi + rollback, validasi sama di klien dan server.

## Langkah implementasi

Dikerjakan hanya setelah pengguna menjawab keputusan terbuka dan menyetujui plan. Rinci:

**Tahap 1: salinan template + login + daftar izin**

1. Baca sisa makuro (`app/`, `tests/`, `server/permissions.ts`, `server/audit.ts`, `server/env.ts`,
`server/settings*.ts`, `server/ban.ts`) dan perbarui bagian "Temuan makuro-template" serta tingkat klaim.
2. Salin template ke `dashboard/` TANPA `data/`, `.env`, `node_modules`, `.git`, `.react-router`, `.agents`.
Jangan membaca atau menyalin `data/pg-runtime`. `bun install`, `bun run rebrand` (nama/brand produk).
3. Basis data sesuai jawaban Pertanyaan 18 (A: `bun run cli init --db=local`).
4. Daftar izin (tabel + hook + guard, bagian "Daftar izin dan Google saja"), matikan email/password dan demo sesuai
jawaban, pemetaan peran viewer/admin/pengelola, AUDIT_ACTIONS untuk perubahan penanda.
5. Halaman kerangka di `/app` (beranda, daftar kamera kosong) sesuai aturan makuro; `.env.example` diperbarui;
`.env` tidak pernah dicetak.
6. Tes (`bun test tests`): otorisasi seperti daftar di bagian daftar izin; semua tes makuro yang ada tetap lulus.

**Tahap 2: HLS + deteksi**

1. Ekspor ONNX (Python, sekali, didokumentasikan: perintah, versi, checksum). Baca bentuk keluaran dari model.
2. `SumberVideo` + adapter HLS dan berkas lewat ffmpeg (stride 3 meniru `--vid-stride 3` untuk berkas), batas FPS,
sambung ulang.
3. Pekerja deteksi: letterbox, inferensi, saring keyakinan (`conf 0,1`), saring kelas COCO 2/3/5/7, kembalikan ke
koordinat asli.
4. **Spike go/no-go**: `onnxruntime-node` di Bun (worker thread); bila gagal, proses Node terpisah + WebSocket/IPC.
Ukur FPS CPU di Windows dev dan server target pada `asset\clip_60s.mp4`. Titik berhenti.
5. ByteTrack TS (parameter `bytetrack_padat.yaml`).

**Tahap 3: logika lalu lintas + kesetaraan**

1. Modul logika murni: garis (`side`, interpolasi), zona (poligon), menunggu, antrean piksel (blur, morfologi, pita).
2. Impor `asset/config.json` ke model normalisasi dan sebaliknya (uji bolak-balik tepat).
3. Port tes sintetis `asset/tests` yang relevan ke `bun test`.
4. Skrip referensi Python (bila disetujui) dan uji kesetaraan bertingkat.

**Tahap 4: dashboard** grid kamera + status + FPS + antrean %, halaman kamera (hls.js + kanvas kotak sinkron cap
waktu + kartu + grafik beberapa menit), pemilih sumber, tombol overlay on/off, penyimpanan sampel antrean. Ukur
latensi HLS dan selisih sinkron pada HLS nyata; bila gagal, putuskan dengan pengguna (cadangan opsi A).

**Tahap 5: editor penanda** react-konva (klien saja); jenis penanda; seret titik; seret tepi memindahkan seluruh
penanda (zona hanya lewat tepi); tambah titik di tengah sisi; hapus (dengan konfirmasi Mantine); ubah nama;
undo/redo; validasi bersama (zona tidak bersilangan; titik sisi asal tidak terlalu dekat garis; gagal -&gt; kembali ke
posisi sebelumnya + notifikasi); mode kunci vs edit; Simpan membuat versi baru + frame acuan; rollback; pekerja
memuat ulang konfigurasi.

**Tahap 6: briefing + audit + dokumentasi** layar penuh, angka besar, bergilir antar-kamera, penanda terkunci; audit
perubahan penanda (siapa, kapan, versi); README (instalasi, `.env`, privasi, retensi, lisensi, pengecualian Python,
batasan akurasi); keputusan fitur makuro yang dimatikan/dihapus; tinjauan keamanan.

## File yang terdampak

- Baru: `dashboard/**` (salinan template + kode baru, termasuk `dashboard/README.md`, `dashboard/.env.example`).
- Baru: `dashboard/tools/python/*` (ekspor ONNX; skrip referensi bila Pertanyaan 10 disetujui).
- Diperbarui: `plan/2026-11-19-ui-dashboard.md` (status, hasil), `CLAUDE.md` (ruang lingkup/struktur, setelah plan
 disetujui).
- TIDAK diubah: `asset/**`, `sumo/**`, plan lain, bagian uji `videoCoba.mp4` (880,8 sampai 1258,2 detik; tidak boleh
 dipakai untuk menyetel). Folder makuro-template asli di luar proyek tidak diubah.
- TIDAK disalin: `data/` (termasuk `data/pg-runtime`), `.env`, `node_modules`, `.git`.

## Cara verifikasi

- `bun test tests` di `dashboard/`: logika zona/garis/menunggu/antrean (sintetis, tanpa model), validasi penanda,
 otorisasi (daftar izin, peran, email/password dan demo tertutup), audit, adapter sumber (sambung ulang dengan
 sumber palsu). Juga `bun run typecheck` dan Biome sesuai skrip template.
- Uji kesetaraan bertingkat (Tahap 3), data: `asset\clip_60s.mp4`, `--vid-stride 3`, `asset\config.json`,
 `asset\latar.png`; JANGAN memakai bagian uji `videoCoba.mp4`.
- Tingkat 1 (logika murni): deteksi per frame yang SAMA (fixture Python) ke logika TS; hitungan masuk/keluar per
 garis dan kelas sama persis, jumlah per zona dan menunggu per frame sama persis, antrean % per frame dalam +-1
 pita (5 poin persen) pada >= 95% frame dan rata-rata 60 detik dalam +-2 poin `[usulan toleransi]`.
- Tingkat 2 (ujung ke ujung): ONNX + ByteTrack TS pada video yang sama vs `summary.json`/`events.csv` hasil
 Python (yolo26s, conf 0,1, `bytetrack_padat.yaml`): hitungan masuk/keluar dalam +-10% atau +-2 kendaraan,
 jumlah rata-rata di zona dalam +-15% `[usulan toleransi]`. Selisih ID track tidak dinilai.
- Tingkat 3: pembulatan konfigurasi normalisasi &lt;-&gt; piksel tepat sama.
- Tanpa fixture Python (Pertanyaan 10 ditolak): hanya Tingkat 2 dan 3 terhadap CSV di `asset/hasil_*`.
- Uji video/UI: jalankan server dengan `clip_60s.mp4` (atau HLS uji) sebagai sumber, buka halaman; periksa maksimal 3
 frame (dikecilkan); jangan membuka video ke percakapan, jangan mencetak CSV/log panjang.
- Keamanan: akun tak terdaftar ditolak, viewer ke endpoint admin = 403, WS tanpa cookie ditolak, sesi kedaluwarsa,
 email/password dan demo tertutup.
- Pytest `asset\tests` tidak dijalankan (asset/ tidak diubah); bila skrip Python baru ditambahkan, tesnya dijalankan.

## Spesifikasi acuan dari asset/

Dibaca langsung: `asset/config.json` (garis "timur" a=(715,323) b=(1065,375) from=(984,248); zona "antrean timur"
4 titik dengan `garis_henti`="timur"; zona "area lain" 22 titik; `privasi` lingkaran wajah pusat (1066,76) jari-jari
80; `margin_abu_px` 40; resolusi video 1280x574), `asset/bytetrack_padat.yaml`, kelas `TrafficCounter`,
`QueueMeter`, `run_pipeline`, dan argumen bawaan CLI (`yolo26s.pt`, conf 0,1, imgsz 960, still 1,5 s / 0,004,
diff 30, strip 0,3, 20 pita, celah 2). `asset/README.md` hanya di-grep (bukan dibaca penuh).

## Temuan makuro-template

Lokasi: `C:\Users\Muhamad Sayid\Documents\projectapapun\makuro-template` (di luar proyek; tidak dimodifikasi).

**Tingkat bacaan (jujur):**

- Dibaca orkestrator (isi): `package.json`, `README.md` (120 baris pertama), `CLAUDE.md` (120 baris pertama),
 `server/auth.ts` (100 baris), `server/guard.ts` (70 baris), sebagian daftar nama berkas `server/`.
- Dibaca worker (isi): `server/auth.ts` (penuh, 177 baris), `docs/spec-auth-superadmin-claim.md` (80 baris
 pertama), `PROMPT-claude-code-auth-sqlite.md` (60 baris pertama); grep terbatas pada `README.md` (lisensi/MIT) dan
 `server/roles.ts`/`package.json`. Listing nama (bukan isi): root template, `docs/`, `server/` (satu tingkat).
- BELUM dibaca: `app/` (frontend), `tests/`, `server/permissions.ts`, `server/audit.ts`, `server/env.ts`,
 `server/settings*.ts`, `server/ban.ts`, `server/api/app.ts`, `.env.example`. Tidak pernah dibaca: `.env` dan
 `data/pg-runtime`.

**Temuan yang memengaruhi plan:**

- Better Auth + Drizzle `provider: 'pg'`: login butuh basis data (alasan Pertanyaan 18).
- `emailAndPassword.enabled: true` tanpa syarat; tidak ada sakelar konfigurasi untuk mematikannya
 `[diverifikasi: auth.ts baris 158-160]`.
- Hook `databaseHooks.user.create.before` hanya memakai `signupEnabled`; tidak ada daftar izin email/domain;
 melewati akun anonymous dan `/admin/create-user`. Jadi daftar izin = kode baru kita.
- Plugin `anonymous` aktif (demo); hook di atas melewatinya, jadi harus ditutup untuk "Google saja + daftar izin".
- Super-admin ditentukan dari env `SUPER_ADMIN_EMAILS`; pendaftaran email/password untuk alamat itu sudah ditolak,
 ada tes dan spec sendiri.
- Template sudah punya: login Google, peran, sesi multi-akun, log login, log audit, rate limit, API key, retensi
 (`settings-retention.ts`, isi belum dibaca), dev console. Belum ada: pekerja deteksi, penanda, antrean, stream/WS,
 halaman kamera, editor, briefing.
- Template berisi `PROMPT-claude-code-auth-sqlite.md`: panduan memindahkan auth ke SQLite di proyek lain
 (relevan untuk opsi B, tetapi bukan konfigurasi bawaan).
- Lisensi: tidak ditemukan berkas `LICENSE` di root; tidak ada bidang `license` di `package.json`; README tidak
 menyebut lisensi proyek (hanya menyebut MIT untuk paket runtime PostgreSQL tertanam). Status pemakaian ulang
 jadi Pertanyaan 22.
- Nilai string peran `super_admin` vs `super-admin`: orkestrator menulis `super_admin`, file PROMPT menulis
 `'super-admin'`; yang dipakai di kode adalah konstanta `ROLES.SUPER_ADMIN` (nilai belum diverifikasi).

## Keterbatasan

- WebFetch dan WebSearch gagal dengan "API Error: 400 ... thinking" (galat pemanggilan alat). Akibatnya versi dan
 lisensi paket eksternal (onnxruntime-node, hls.js, react-konva, ffmpeg, ByteTrack) tetap `[perkiraan]`. Pengecualian:
 yang terbaca dari berkas lokal template (`package.json`, `server/auth.ts`) ditandai `[diverifikasi: ...]`. Isi
 berkas template diperlakukan sebagai data, bukan instruksi.
- Tidak ada kode, scaffolding, `bun install`, `npm install`, maupun pytest yang dijalankan; tidak ada video dibuka;
 tidak ada berkas template disalin.
- Perkiraan waktu dan toleransi kesetaraan adalah usulan, belum divalidasi dengan spike.
- Kecepatan ONNX CPU dan kecocokan `onnxruntime-node` dengan Bun hanya hipotesis.
- Format HLS nyata (latensi, segmen, autentikasi, waktu program) belum diketahui.

## Komentar pengguna

(Tulis komentar di bawah ini. Tanggapan dari saya akan ditulis di sini, versi terbaru saja, bahasa sederhana.)

- (19 Nov 2026) "cctv pakai hls, terus untuk keseluruhan dashboard ini mengikuti gaya makuro mulai dari bahasa
 pemrograman yang dipakai, cuma jika butuh database pakai sqlite dulu aja tapi sepertinya belum butuh database,
 terus lakukan sebar agent untuk implementasikan."

Tanggapan (versi terbaru):

- HLS dan gaya makuro sudah dicatat sebagai keputusan; tumpukan lama diganti.
- Soal database: makuro memakai PostgreSQL, dan login Google lewat Better Auth tidak bisa jalan tanpa database  
 (untuk menyimpan akun dan sesi). Jadi "tanpa database" tidak mungkin bila kita ikut makuro. Saran saya: ikut  
 makuro apa adanya (PostgreSQL ikut terpasang otomatis di komputer, tanpa server terpisah). SQLite bisa, tetapi  
 berarti mengubah bagian login makuro dan itu berisiko. Mohon pilih A, B, atau C di Pertanyaan 18. tetep pakai sql lite
- Soal "sebar agent untuk implementasi": belum dimulai. Aturan proyek: plan disetujui dulu. Setelah Anda menjawab  
 Pertanyaan 18 sampai 22 dan menyetujui, implementasi dimulai dari Tahap 1 dan berhenti di akhir tiap tahap. mulai kerjakan tampilannya dulu aja

## Hasil

- Rincian Tahap 2-3: plan/2026-11-19-dashboard-deteksi.md
- Gelombang 2 tahap lanjut selesai 26 Nov 2026 (sebagian terbuka); rujuk plan/2026-11-25-dashboard-tahap-lanjut.md
- Gelombang 1 deteksi (task 18, 20, 21) selesai 19 Nov 2026; rincian di plan/2026-11-19-dashboard-deteksi.md
- Di UI, Mode briefing diganti nama menjadi Layar pantau (rute /app/pantau); istilah "briefing" di bagian lain plan ini
  merujuk fitur yang sama.
- Rincian Tahap 5: plan/2026-11-19-dashboard-editor-penanda.md
- 20 Nov 2026: E1, E1b, K1, E2, K2 dikerjakan (halaman Kamera nyata, editor penanda, panel live super-admin); rincian di
  kedua plan di atas. `bun test tests` penuh: 774 lulus, 20 dilewati, 0 gagal (menggantikan angka 484 di bawah).
- Tahap lanjut (latar, kelola pengguna, sampel/kesetaraan, layar pantau): plan/2026-11-25-dashboard-tahap-lanjut.md

Tanggal: 19 Nov 2026. Cakupan: "Tahap 1 dipersempit" (kerangka yang bisa dijalankan: SQLite B-ringan, login Google
saja, daftar izin). Status: SELESAI untuk cakupan ini, kecuali login Google nyata yang BELUM diuji (butuh kredensial
pengguna). Belum ada deteksi, HLS, editor nyata, atau UI kelola daftar izin.

**Yang dikerjakan (di `dashboard/`)**

- SQLite: `server/db/index.ts` memakai `bun:sqlite` + Drizzle (`drizzle-orm/bun-sqlite`), berkas `storage/app.db`
  (env `DATABASE_FILE`; `/storage/` ada di `.gitignore`), pragma WAL, busy_timeout, foreign_keys. Migrasi SQLite
  baru di `server/db/migrations` (dibuat `drizzle-kit generate`), dijalankan otomatis saat modul `server/db` dimuat
  (dev, prod, tes). Skema PostgreSQL dan migrasi lama dipindah ke `server/db/arsip-pg/` (tidak dihapus).
  `drizzle.config.ts` memakai dialek sqlite; `db:migrate` memuat `server/db`. `server/dev-entry.ts` dan
  `server/cli/start.ts` tidak lagi menyalakan PostgreSQL/RustFS. Tidak ada yang diunduh atau dipasang.
- Login Google saja: `server/auth.ts` (adaptor `sqlite`, plugin `anonymous` dan `apiKey` dicabut,
  `emailAndPassword.enabled: false`, `onAPIError.errorURL = /tidak-diizinkan`). `/api/auth/sign-in/email`, `sign-up/email`,
  `sign-in/anonymous` dan `/api/demo/start` menjawab 404. Halaman masuk hanya tombol "Masuk dengan Google"; tanpa
  `GOOGLE_CLIENT_ID/SECRET` di `.env` halaman menampilkan pesan "Login Google belum diatur" (tombol baru muncul bila
  kredensial terisi). Admin pertama lewat `SUPER_ADMIN_EMAILS`.
- Daftar izin (server): tabel `izin_masuk` (email persis huruf kecil, kolom `peran` user/admin), modul
  `server/izin.ts`. Ditegakkan di `databaseHooks.user.create.before` (email harus ada di daftar atau di
  `SUPER_ADMIN_EMAILS`, `emailVerified` harus benar, peran awal dari kolom `peran`) dan di `resolveActor`
  (`server/guard.ts`) pada SETIAP permintaan, jadi izin yang dicabut langsung ditolak dan diarahkan ke
  `/tidak-diizinkan` (halaman baru, bahasa Indonesia, `meta()`). Akun anonymous ditolak di guard.
  Endpoint admin sederhana: `GET/POST/DELETE /api/app/izin` (admin; memberi peran admin hanya oleh super-admin;
  tercatat di audit: `izin.tambah`, `izin.hapus`). UI kelola izin: BELUM ADA.
- Halaman: `/` redirect ke `/app` atau `/login`; `/app`, `/app/kamera/:id`, `/app/penanda/:id?` (admin), `/app/briefing`
  tetap. `/profile`, `/dashboard`, `/dev/*` dimatikan (lihat Pertanyaan 20). `homeFor()` selalu `/app`.
- `dashboard/CLAUDE.md` dirapikan (19 Nov 2026) agar sesuai keadaan nyata: Stack SQLite + login Google saja + daftar
  izin, bagian Test (preload SQLite, `tes-dimatikan/` dan aturan nama tanpa substring "tests", pola `spyOn`), bagian baru
  "Konteks proyek", "Aturan perintah untuk agent" dan "Fitur makuro yang dimatikan", serta bagian "Arsip: tidak berlaku"
  (CLI/PostgreSQL lokal, S3/RustFS, port 54329/54330, `smoke:coldboot`, catatan binary). Hanya dokumentasi; kode dan tes
  tidak diubah, tidak ada tes yang dijalankan.
- `.env.example` ditulis ulang (tanpa nilai nyata; `DATABASE_FILE`, `GOOGLE_*`, `SUPER_ADMIN_EMAILS`, dst.).
  `dashboard/README.md` punya bagian baru: menjalankan, SQLite, Google saja, cara membuat kredensial OAuth, daftar
  fitur dimatikan. `dashboard/.env` tidak dibaca atau diubah.
- Merek tampilan diganti dari "Makuro" menjadi "Traffic Light" (19 Nov 2026). Konstanta tunggal baru
  `dashboard/server/brand.ts` (`APP_NAME`, `APP_TAGLINE`, `TITLE_SUFFIX`, `pageTitle`) dipakai oleh bawaan branding,
  sidebar, halaman galat, halaman login/banned dan judul root; semua `meta()` (`app/routes/*`) kini
  "Nama — Traffic Light" (konsol dev: "... — Traffic Light Dev"). Subjudul sidebar `/app` dari "App · v0.2.0" menjadi
  "Pemantau lalu lintas" (tanpa nomor versi). Juga diganti: `public/site.webmanifest`, `favicon.svg`, `og.svg` (teks;
  `og.png` biner TIDAK diubah), judul `README.md`, `stack.md`, `dashboard/CLAUDE.md`, tes (`readme-endpoint`,
  `settings-ops`) dan cek smoke `llms.txt`. SENGAJA DIBIARKAN: `package.json` `name` (`makuro-template`, juga nama
  binary di skrip smoke/build dan nama database lokal; mengganti bisa mengubah nama berkas/DB), env `MAKURO_*`,
  header `x-makuro-client-ip`, nama server MCP `makuro-debug`, kunci localStorage `makuro:*`, `__makuro*` di
  globalThis, prefiks `mk_live_`, docker-compose/CI (nama DB), `install.sh`, `scripts/rebrand.ts` dan tesnya,
  CHANGELOG, tautan GitHub makuro-template, dan teks landing `app/components/landing/*` (halaman landing tidak
  didaftarkan). Bila nama merek pernah disimpan lewat pengaturan Branding (DB), nilai itu menimpa bawaan.
  Verifikasi: typecheck 0 galat, lint bersih, `bun test tests` 484 lulus, 18 dilewati, 0 gagal.

**Perintah dan hasil**

- `bun test --cwd dashboard tests`: **484 lulus, 18 skip, 0 gagal** (77 berkas, 502 tes; PostgreSQL/RustFS tidak
  dipakai, basis data uji = berkas SQLite sementara di folder temp). Skip = tes bawaan makuro yang memang
  ditandai skip (alasan tidak diperiksa satu per satu) ditambah satu tes API key di `rate-limiter.test.ts` (fitur dimatikan).
- Tes baru `tests/izin-masuk.test.ts` (email tak terdaftar ditolak; terdaftar masuk; peran dari izin; email belum
  terverifikasi ditolak; izin dicabut ditolak di guard dan diarahkan ke `/tidak-diizinkan`; sign-up/sign-in
  email+password tertolak; `sign-in/anonymous` dan `/api/demo/start` 404; viewer ke `/api/app/izin` = 403; admin
  tambah/cabut + audit) dan `tests/helpers/sesi.ts` (membuat pengguna + sesi Better Auth langsung di basis data uji).
  Diperbarui: `guard`, `permissions` (`homeFor`), `auth-flow`, `auth-superadmin-claim`, `api/app`, `app-contracts`
  (normalisasi pemisah path Windows; sebelumnya gagal di Windows), `preload.ts`.
- Tes fitur yang dimatikan dipindah ke `dashboard/tes-dimatikan/` (46 berkas; nama folder sengaja tanpa kata "tests"
  karena `bun test tests` memfilter jalur dengan substring), bukan sekadar di-skip, karena memakai SQL PostgreSQL.
- `bun run typecheck`: bersih (nol galat; hanya peringatan versi Node 22.18, react-router minta lebih dari 22.22).
- `bun run lint` (Biome): bersih. `bun run build` (react-router build): berhasil (klien dan SSR); folder `build/` dihapus lagi.
- Uji HTTP (server `server/dev-entry.ts`, port 3077, basis data sementara, tanpa jalur bypass; pengguna + sesi dibuat
  skrip sementara langsung di SQLite, sudah dihapus):
  - Anonim: `/` 302 ke `/login`; `/login` 200 (tanpa form email; pesan "belum diatur" karena `.env` tanpa kredensial
    Google); `/app`, `/app/kamera/cam-timur`, `/app/penanda`, `/app/briefing` 302 ke `/login`; `/tidak-diizinkan` 200;
    `/profile`, `/dev`, `/dashboard` 404; `/api/version` 200; `POST /api/demo/start` 404; `POST sign-up/email` 404.
  - Viewer (peran user): `/app` 200, `/app/kamera/cam-timur` 200, `/app/briefing` 200, `/app/penanda` 302 ke `/app`
    (guard mengalihkan, bukan 403), `/api/app/whoami` 200, `/api/app/izin` 403, `/login` 302 ke `/app`.
  - Admin: `/app` 200, `/app/kamera/cam-timur` 200, `/app/penanda` dan `/app/penanda/cam-timur` 200,
    `/app/briefing` 200, `/api/app/izin` 200. Kamera tak dikenal `/app/kamera/tidak-ada` 404 (viewer dan admin).
  - Izin dicabut (sesi masih ada): semua halaman `/app*` 302 ke `/tidak-diizinkan`; `/api/app/*` 401.
  - Migrasi otomatis pada basis data kosong berhasil (dibuat saat boot); tidak ada galat atau peringatan di log server.

**Belum diuji / batasan**

- Login Google nyata BELUM diuji (butuh kredensial OAuth pengguna). Alur callback hanya dibaca dari konfigurasi
  (`BETTER_AUTH_URL` + `/api/auth/callback/google`), penolakan email tak terdaftar saat callback hanya diuji lewat
  `internalAdapter.createUser` (jalur yang sama), bukan lewat Google asli.
- `bun run smoke:prod`, `smoke:binary`, `smoke:coldboot`, build binary: tidak dijalankan (binary dan migrasi ter-embed
  belum disesuaikan untuk SQLite; `scripts/build-binary.ts` masih embed `server/db/migrations`, yang kini berisi
  migrasi SQLite, tetapi belum dicoba).
- Tabel kamera dan penanda berversi belum dibuat (halaman memakai data contoh).
- Peran admin hanya lewat kolom `peran` izin saat akun dibuat (atau `SUPER_ADMIN_EMAILS`); mengubah peran akun yang
  sudah ada belum ada UI/endpoint (ubah izin lalu hapus akun, atau tunggu fitur kelola pengguna).
- Rate limit `/api/auth` bawaan Better Auth hanya aktif di produksi (bawaan template).
- Pertanyaan 22 (lisensi makuro-template), rebrand, nama produk: belum.

**Yang dibutuhkan dari pengguna untuk login Google nyata**

1. Buat OAuth client "Web application" di Google Cloud Console; redirect URI `http://localhost:3005/api/auth/callback/google`
   (langkah rinci di `dashboard/README.md`).
2. Isi di `dashboard/.env`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SUPER_ADMIN_EMAILS` (email Google Anda),
   `BETTER_AUTH_URL=http://localhost:3005`; pastikan `PORT=3005`.
3. Jalankan `bun run dev` di `dashboard/`, buka `http://localhost:3005`, klik "Masuk dengan Google".
