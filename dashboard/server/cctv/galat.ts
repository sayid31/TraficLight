/** Galat layanan CCTV: pesan berbahasa Indonesia, TIDAK pernah memuat alamat/URL. */
export class GalatCctv extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.name = 'GalatCctv';
  }
}
