/**
 * CCTV tambahan dari UI (khusus super-admin; tabel `cctv_tambahan`). Alamat disimpan polos (setingkat CSV; dicatat di
 * README) dan HANYA keluar lewat `bacaUrl` (dipakai `DaftarCctv.urlUntuk`). Semua SELECT untuk daftar/respons memilih
 * kolom eksplisit TANPA `url`. Galat hanya pesan generik berkode; log hanya id dan kategori, tanpa alamat/host.
 */
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { cctvTambahan, simpangKaki } from '../db/schema';
import {
  GalatUrl,
  type HasilProbe,
  type OpsiProbe,
  type Penyelesai,
  periksaHost,
  probeDaftarPutar,
} from './validasi-url';

export const KAMERA_TAMBAHAN_MAKS = 50;
export const LIMIT_PERMINTAAN_PER_MENIT = 5;
export const PROBE_BERSAMAAN_MAKS = 2;
/** Id cadangan: bentrok dengan rute `/cctv/tambahan` dan `/cctv/tambahan/uji`. */
export const ID_TAMBAHAN_RE = /^(?!(?:tambahan|uji)$)[a-z0-9][a-z0-9_-]{0,63}$/;
const ID_CADANGAN = ['tambahan', 'uji'];

export type KodeTambahan =
  | 'URL_TIDAK_VALID'
  | 'HOST_DILARANG'
  | 'TIDAK_HIDUP'
  | 'DATA_TIDAK_VALID'
  | 'ID_SUDAH_ADA'
  | 'BATAS_KAMERA'
  | 'KAMERA_TERTAUT'
  | 'KAMERA_TIDAK_ADA'
  | 'TERLALU_SERING';

const PESAN: Record<KodeTambahan, [number, string]> = {
  URL_TIDAK_VALID: [400, 'Alamat CCTV tidak valid.'],
  HOST_DILARANG: [400, 'Alamat CCTV ini tidak diizinkan.'],
  TIDAK_HIDUP: [422, 'Alamat CCTV tidak merespons sebagai daftar putar yang sah.'],
  DATA_TIDAK_VALID: [400, 'Data tidak valid. Periksa nama, daerah, dan id.'],
  ID_SUDAH_ADA: [409, 'Id kamera sudah dipakai.'],
  BATAS_KAMERA: [409, 'Batas jumlah kamera tambahan tercapai.'],
  KAMERA_TERTAUT: [409, 'Kamera masih tertaut ke simpang. Lepaskan dulu dari simpang.'],
  KAMERA_TIDAK_ADA: [404, 'Kamera tambahan tidak ditemukan.'],
  TERLALU_SERING: [429, 'Terlalu sering. Coba lagi sebentar lagi.'],
};

export class GalatTambahan extends Error {
  readonly status: number;
  readonly code: KodeTambahan;
  constructor(code: KodeTambahan) {
    const [status, pesan] = PESAN[code];
    super(pesan);
    this.name = 'GalatTambahan';
    this.status = status;
    this.code = code;
  }
}

/** Bentuk publik: TANPA url. */
export interface KameraTambahan {
  id: string;
  nama: string;
  lokasi: string;
  aktif: boolean;
  dibuatPada: string;
}

const KOLOM_PUBLIK = {
  id: cctvTambahan.id,
  nama: cctvTambahan.nama,
  lokasi: cctvTambahan.lokasi,
  aktif: cctvTambahan.aktif,
  dibuatPada: cctvTambahan.dibuatPada,
};

function keKamera(r: {
  id: string;
  nama: string;
  lokasi: string;
  aktif: boolean;
  dibuatPada: Date;
}): KameraTambahan {
  return {
    id: r.id,
    nama: r.nama,
    lokasi: r.lokasi,
    aktif: r.aktif,
    dibuatPada: r.dibuatPada.toISOString(),
  };
}

/** Semua kamera tambahan (aktif atau tidak), tanpa url. */
export function daftarTambahanSemua(): KameraTambahan[] {
  return db
    .select(KOLOM_PUBLIK)
    .from(cctvTambahan)
    .orderBy(cctvTambahan.dibuatPada)
    .all()
    .map(keKamera);
}

/** Satu-satunya jalan membaca alamat: kamera ada dan aktif, atau null. */
export function bacaUrl(id: string): string | null {
  const r = db
    .select({ url: cctvTambahan.url, aktif: cctvTambahan.aktif })
    .from(cctvTambahan)
    .where(eq(cctvTambahan.id, id))
    .get();
  return r?.aktif ? r.url : null;
}

/** Sumber ketiga untuk `DaftarCctv` (kamera aktif tanpa url + pembaca url). */
export const sumberTambahanDb = {
  kamera(): Array<{ id: string; nama: string; lokasi: string }> {
    try {
      return daftarTambahanSemua()
        .filter((k) => k.aktif)
        .map((k) => ({ id: k.id, nama: k.nama, lokasi: k.lokasi }));
    } catch {
      return [];
    }
  },
  url(id: string): string | null {
    try {
      return bacaUrl(id);
    } catch {
      return null;
    }
  },
};

// ---------- masukan ----------

// biome-ignore lint/suspicious/noControlCharactersInRegex: sengaja menolak karakter kontrol
const KONTROL = /[\u0000-\u001f\u007f]/;

function teksBersih(v: unknown, min: number, maks: number): string {
  if (typeof v !== 'string') throw new GalatTambahan('DATA_TIDAK_VALID');
  const s = v.trim().replace(/\s+/g, ' ');
  if (s.length < min || s.length > maks || KONTROL.test(s))
    throw new GalatTambahan('DATA_TIDAK_VALID');
  return s;
}

export function slugDari(nama: string): string {
  const s = nama
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return s === '' ? 'cctv' : s;
}

function objek(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new GalatTambahan('DATA_TIDAK_VALID');
  return body as Record<string, unknown>;
}

// ---------- layanan ----------

export interface OpsiLayananTambahan {
  /** Semua id yang sudah dipakai di daftar CCTV (berkas + tambahan), untuk tolak/hindari bentrok. */
  idTerpakai: () => string[];
  resolver?: Penyelesai;
  fetchFn?: typeof fetch;
  sekarang?: () => number;
  log?: (id: string | null, pesan: string) => void;
  maksKamera?: number;
}

export class LayananTambahan {
  private readonly o: OpsiLayananTambahan;
  private readonly jejak = new Map<string, number[]>();
  private probeAktif = 0;

  constructor(o: OpsiLayananTambahan) {
    this.o = o;
  }

  private sekarang(): number {
    return (this.o.sekarang ?? Date.now)();
  }

  /** Batas 5 permintaan per menit per pelaku untuk aksi tambah dan uji. */
  private jatah(pelaku: string): void {
    const kini = this.sekarang();
    const baru = (this.jejak.get(pelaku) ?? []).filter((t) => kini - t < 60_000);
    if (baru.length >= LIMIT_PERMINTAAN_PER_MENIT) {
      this.jejak.set(pelaku, baru);
      throw new GalatTambahan('TERLALU_SERING');
    }
    baru.push(kini);
    this.jejak.set(pelaku, baru);
  }

  /** Maksimal 2 probe bersamaan (proses, bukan per pelaku); lebih dari itu = TERLALU_SERING. */
  private async denganSlotProbe<T>(f: () => Promise<T>): Promise<T> {
    if (this.probeAktif >= PROBE_BERSAMAAN_MAKS) throw new GalatTambahan('TERLALU_SERING');
    this.probeAktif++;
    try {
      return await f();
    } finally {
      this.probeAktif--;
    }
  }

  private opsiProbe(): OpsiProbe {
    return {
      ...(this.o.fetchFn ? { fetchFn: this.o.fetchFn } : {}),
      ...(this.o.resolver ? { resolver: this.o.resolver } : {}),
    };
  }

  daftar(): KameraTambahan[] {
    return daftarTambahanSemua();
  }

  /** Validasi + simpan. Body `unknown` (tanpa skema Elysia agar galat validasi tidak memantulkan nilai). */
  async tambah(
    body: unknown,
    pelaku: { id: string; email?: string | null },
  ): Promise<KameraTambahan> {
    this.jatah(pelaku.id);
    const b = objek(body);
    const nama = teksBersih(b.nama, 1, 120);
    const lokasi = b.lokasi === undefined || b.lokasi === '' ? '' : teksBersih(b.lokasi, 0, 120);
    const idMinta = b.id === undefined || b.id === null || b.id === '' ? null : b.id;
    if (idMinta !== null && (typeof idMinta !== 'string' || !ID_TAMBAHAN_RE.test(idMinta)))
      throw new GalatTambahan('DATA_TIDAK_VALID');
    let sah: Awaited<ReturnType<typeof periksaHost>>;
    try {
      sah = await periksaHost(b.url, this.o.resolver);
    } catch (e) {
      throw e instanceof GalatUrl
        ? new GalatTambahan(e.kode)
        : new GalatTambahan('URL_TIDAK_VALID');
    }
    const terpakai = new Set([...this.o.idTerpakai().map((i) => i.toLowerCase()), ...ID_CADANGAN]);
    let id: string;
    if (idMinta !== null) {
      if (terpakai.has(idMinta)) throw new GalatTambahan('ID_SUDAH_ADA');
      id = idMinta;
    } else {
      const dasar = slugDari(nama);
      id = dasar;
      for (let n = 2; terpakai.has(id); n++) id = `${dasar.slice(0, 60)}-${n}`;
    }
    if (daftarTambahanSemua().length >= (this.o.maksKamera ?? KAMERA_TAMBAHAN_MAKS))
      throw new GalatTambahan('BATAS_KAMERA');
    try {
      db.insert(cctvTambahan)
        .values({
          id,
          nama,
          lokasi,
          url: sah.url.href,
          aktif: true,
          dibuatOleh: pelaku.email ?? pelaku.id,
        })
        .run();
    } catch {
      throw new GalatTambahan('ID_SUDAH_ADA');
    }
    this.o.log?.(id, 'cctv tambahan ditambah');
    const baris = db.select(KOLOM_PUBLIK).from(cctvTambahan).where(eq(cctvTambahan.id, id)).get();
    if (!baris) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    return keKamera(baris);
  }

  /** Ubah nama, lokasi, atau aktif (alamat tidak bisa diubah: hapus lalu tambah). */
  ubah(id: string, body: unknown): KameraTambahan {
    const b = objek(body);
    const set: { nama?: string; lokasi?: string; aktif?: boolean } = {};
    if (b.nama !== undefined) set.nama = teksBersih(b.nama, 1, 120);
    if (b.lokasi !== undefined) set.lokasi = teksBersih(b.lokasi, 0, 120);
    if (b.aktif !== undefined) {
      if (typeof b.aktif !== 'boolean') throw new GalatTambahan('DATA_TIDAK_VALID');
      set.aktif = b.aktif;
    }
    if (Object.keys(set).length === 0) throw new GalatTambahan('DATA_TIDAK_VALID');
    if (!db.select({ id: cctvTambahan.id }).from(cctvTambahan).where(eq(cctvTambahan.id, id)).get())
      throw new GalatTambahan('KAMERA_TIDAK_ADA');
    if (
      set.aktif === false &&
      db.select({ id: simpangKaki.id }).from(simpangKaki).where(eq(simpangKaki.kameraId, id)).get()
    )
      throw new GalatTambahan('KAMERA_TERTAUT');
    db.update(cctvTambahan).set(set).where(eq(cctvTambahan.id, id)).run();
    this.o.log?.(id, 'cctv tambahan diubah');
    const baris = db.select(KOLOM_PUBLIK).from(cctvTambahan).where(eq(cctvTambahan.id, id)).get();
    if (!baris) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    return keKamera(baris);
  }

  hapus(id: string): void {
    if (!db.select({ id: cctvTambahan.id }).from(cctvTambahan).where(eq(cctvTambahan.id, id)).get())
      throw new GalatTambahan('KAMERA_TIDAK_ADA');
    if (
      db.select({ id: simpangKaki.id }).from(simpangKaki).where(eq(simpangKaki.kameraId, id)).get()
    )
      throw new GalatTambahan('KAMERA_TERTAUT');
    db.delete(cctvTambahan).where(eq(cctvTambahan.id, id)).run();
    this.o.log?.(id, 'cctv tambahan dihapus');
  }

  /** Probe alamat yang BELUM disimpan (untuk form). Hanya status/angka. */
  async ujiUrl(body: unknown, pelaku: { id: string }): Promise<HasilProbe> {
    this.jatah(pelaku.id);
    const b = objek(body);
    return this.denganSlotProbe(() => probeDaftarPutar(b.url, this.opsiProbe()));
  }

  /** Probe kamera tersimpan. Hanya status/angka. */
  async ujiTersimpan(id: string, pelaku: { id: string }): Promise<HasilProbe> {
    this.jatah(pelaku.id);
    const url = bacaUrl(id);
    if (url === null) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    const h = await this.denganSlotProbe(() =>
      probeDaftarPutar(url, { ...this.opsiProbe(), kameraId: id }),
    );
    this.o.log?.(id, `uji cctv tambahan: ${h.hidup ? 'hidup' : (h.kode ?? 'mati')}`);
    return h;
  }
}
