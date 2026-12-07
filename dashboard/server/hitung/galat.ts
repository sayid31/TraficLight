/** Galat layanan hitung manual: status HTTP + kode + pesan aman (tanpa jalur berkas). */
export class GalatHitung extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly tambahan: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'GalatHitung';
  }
}
