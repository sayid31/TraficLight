/** Galat layanan simulasi lampu (bagian G): status HTTP + kode + pesan aman (tanpa jalur). */
export class GalatSimulasi extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly rincian: unknown = undefined,
  ) {
    super(message);
    this.name = 'GalatSimulasi';
  }
}

/** Buang jalur berkas (Windows/POSIX) dari teks bebas dan batasi panjangnya, sebelum dikirim ke klien atau log. */
export function bersihkanPesan(teks: unknown, maks = 300): string {
  return String(teks ?? '')
    .replace(/[A-Za-z]:[\\/][^\s'"<>|]*/g, '<jalur>')
    .replace(/\\\\[^\s'"<>|]+/g, '<jalur>')
    .replace(/(?:^|(?<=[\s'"(]))\/(?:[\w.@-]+\/)+[\w.@-]*/g, '<jalur>')
    .slice(0, maks);
}

/** Kode galat Python -> status HTTP. */
export function statusKodeSimulasi(kode: string): number {
  switch (kode) {
    case 'MASUKAN_TIDAK_SAH':
      return 400;
    case 'LEWAT_JENUH':
    case 'ALGORITMA_TIDAK_DIKENAL':
      return 422;
    case 'SUMO_TIDAK_ADA':
    case 'TRACI_TIDAK_ADA':
      return 503;
    default:
      return 500;
  }
}
