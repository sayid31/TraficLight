/**
 * Kontrak "tap" aliran fMP4 hulu (ffmpeg A di `aliran-mse.ts`): pemakai tambahan (mis. perekam klip Latih)
 * menumpang aliran salin yang SUDAH berjalan, tanpa sambungan baru ke sumber. Hanya tipe (tanpa impor), supaya
 * `server/deteksi` dan `server/latih` tidak saling bergantung. Tap yang melempar dilepas oleh sumber; tap tidak
 * boleh menahan alur (kerja berat/menulis dilakukan tanpa menunggu).
 */
export interface TapHulu {
  /** Init segment (ftyp+moov) aliran saat ini. Pemanggilan KEDUA = aliran sambung ulang (tap harus berhenti). */
  init(data: Uint8Array): void;
  /** Satu fragmen (moof+mdat) berikutnya, urut. */
  fragmen(data: Uint8Array): void;
  /** Aliran hulu berakhir (sesi berhenti atau sumber putus). Idempoten. */
  selesai(): void;
}

/** Hasil memasang tap ke live yang berjalan. */
export type HasilPasangTap =
  | { ok: true; lepas: () => void }
  | {
      ok: false;
      /**
       * `tidak-live`: tidak ada live simpang berjalan (pakai jalur lama); `kamera-lain`: live simpang berjalan
       * tetapi kamera ini bukan bagiannya; `belum-siap`: sesi video ada tetapi init belum diterima (sedang
       * menyambung/sambung ulang; sementara); `tanpa-video`: kamera bagian live tetapi tanpa aliran salin (JPEG).
       */
      sebab: 'tidak-live' | 'kamera-lain' | 'belum-siap' | 'tanpa-video';
    };
