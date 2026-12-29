/**
 * Kelola kamera CCTV (khusus super-admin; tabel `cctv`, sumber tunggal). Alamat dan Referer disimpan polos (setingkat
 * CSV; dicatat di README) dan HANYA keluar lewat `sumber-db.ts` (`DaftarCctv.urlUntuk`). Semua SELECT untuk daftar/respons
 * memilih kolom eksplisit TANPA `url`, `referer`, `origin`; respons hanya boolean `adaAlamat`, `adaReferer`,
 * `refererOtomatis`. Galat hanya pesan generik berkode; log hanya id dan kategori, tanpa alamat/host.
 * Tabel lama `cctv_tambahan` hanya dibaca jalan mundur `CCTV_SUMBER=berkas` (`sumberTambahanDb`).
 */
import { eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { cctv, cctvTambahan, simpang, simpangKaki } from '../db/schema';
import { bacaUrlDb, isiRefererOtomatis } from './sumber-db';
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
const MAKS_REFERER = 300;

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
  DATA_TIDAK_VALID: [400, 'Data tidak valid. Periksa nama, daerah, id, dan situs asal (Referer).'],
  ID_SUDAH_ADA: [409, 'Id kamera sudah dipakai.'],
  BATAS_KAMERA: [409, 'Batas jumlah kamera tambahan tercapai.'],
  KAMERA_TERTAUT: [409, 'Kamera masih tertaut ke simpang. Lepaskan dulu dari simpang.'],
  KAMERA_TIDAK_ADA: [404, 'Kamera tidak ditemukan.'],
  TERLALU_SERING: [429, 'Terlalu sering. Coba lagi sebentar lagi.'],
};

export class GalatTambahan extends Error {
  readonly status: number;
  readonly code: KodeTambahan;
  constructor(code: KodeTambahan, pesan?: string) {
    const [status, bawaan] = PESAN[code];
    super(pesan ?? bawaan);
    this.name = 'GalatTambahan';
    this.status = status;
    this.code = code;
  }
}

/** Bentuk publik: TANPA alamat dan TANPA nilai Referer. */
export interface KameraTambahan {
  id: string;
  nama: string;
  lokasi: string;
  aktif: boolean;
  /** 'berkas' = hasil impor katalog lama; 'ui' = ditambahkan lewat UI. */
  asal: 'berkas' | 'ui';
  adaAlamat: boolean;
  adaReferer: boolean;
  /** Referer diisi server sendiri setelah 403 (bukan isian pemilik). */
  refererOtomatis: boolean;
  /** Simpang yang memakai kamera ini, atau null. */
  simpang: { id: string; nama: string } | null;
  dibuatPada: string;
}

/** Hasil probe untuk klien: `refererOtomatis` hanya boolean (nilai origin rahasia). */
export type HasilProbePublik = Omit<HasilProbe, 'refererOtomatis'> & { refererOtomatis?: true };

const KOLOM_PUBLIK = {
  id: cctv.id,
  nama: cctv.nama,
  lokasi: cctv.lokasi,
  aktif: cctv.aktif,
  asalImpor: cctv.asalImpor,
  adaAlamat: sql<number>`length(${cctv.url}) > 0`,
  adaReferer: sql<number>`coalesce(length(${cctv.referer}), 0) > 0`,
  refererOtomatis: cctv.refererOtomatis,
  dibuatPada: cctv.dibuatPada,
};

type BarisPublik = {
  id: string;
  nama: string;
  lokasi: string;
  aktif: boolean;
  asalImpor: string;
  adaAlamat: number | boolean;
  adaReferer: number | boolean;
  refererOtomatis: boolean;
  dibuatPada: Date;
};

function petaSimpang(): Map<string, { id: string; nama: string }> {
  const peta = new Map<string, { id: string; nama: string }>();
  const baris = db
    .select({ kameraId: simpangKaki.kameraId, id: simpang.id, nama: simpang.nama })
    .from(simpangKaki)
    .innerJoin(simpang, eq(simpang.id, simpangKaki.simpangId))
    .all();
  for (const r of baris) peta.set(r.kameraId, { id: r.id, nama: r.nama });
  return peta;
}

function keKamera(r: BarisPublik, peta: Map<string, { id: string; nama: string }>): KameraTambahan {
  return {
    id: r.id,
    nama: r.nama,
    lokasi: r.lokasi,
    aktif: r.aktif,
    asal: r.asalImpor === 'ui' ? 'ui' : 'berkas',
    adaAlamat: Boolean(r.adaAlamat),
    adaReferer: Boolean(r.adaReferer),
    refererOtomatis: r.refererOtomatis,
    simpang: peta.get(r.id) ?? null,
    dibuatPada: r.dibuatPada.toISOString(),
  };
}

/** Semua kamera (aktif atau tidak), urutan sama dengan daftar publik (berkas dulu, lalu dari UI). */
export function daftarKameraSemua(): KameraTambahan[] {
  const peta = petaSimpang();
  return db
    .select(KOLOM_PUBLIK)
    .from(cctv)
    .orderBy(sql`(${cctv.asalImpor} = 'ui')`, cctv.dibuatPada, sql`rowid`)
    .all()
    .map((r) => keKamera(r, peta));
}

function satuKamera(id: string): KameraTambahan | null {
  const r = db.select(KOLOM_PUBLIK).from(cctv).where(eq(cctv.id, id)).get();
  return r ? keKamera(r, petaSimpang()) : null;
}

const idAda = (id: string): boolean =>
  db.select({ id: cctv.id }).from(cctv).where(eq(cctv.id, id)).get() !== undefined;

/** Jalan mundur `CCTV_SUMBER=berkas`: alamat kamera dari tabel lama `cctv_tambahan` (kamera aktif saja). */
export function bacaUrl(id: string): string | null {
  const r = db
    .select({ url: cctvTambahan.url, aktif: cctvTambahan.aktif })
    .from(cctvTambahan)
    .where(eq(cctvTambahan.id, id))
    .get();
  return r?.aktif ? r.url : null;
}

/** Sumber ketiga `DaftarCctv` untuk jalan mundur berkas (kamera aktif tanpa url + pembaca url). */
export const sumberTambahanDb = {
  kamera(): Array<{ id: string; nama: string; lokasi: string }> {
    try {
      return db
        .select({
          id: cctvTambahan.id,
          nama: cctvTambahan.nama,
          lokasi: cctvTambahan.lokasi,
          aktif: cctvTambahan.aktif,
        })
        .from(cctvTambahan)
        .orderBy(cctvTambahan.dibuatPada)
        .all()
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

/** Referer isian pemilik: alamat http(s) tanpa kredensial dan tanpa karakter kontrol. Kosong/tidak ada = null. */
function refererBersih(v: unknown): { referer: string; origin: string } | null {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw new GalatTambahan('DATA_TIDAK_VALID');
  const s = v.trim();
  if (s === '') return null;
  if (s.length > MAKS_REFERER || KONTROL.test(s)) throw new GalatTambahan('DATA_TIDAK_VALID');
  try {
    const u = new URL(s);
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.username || u.password)
      throw new GalatTambahan('DATA_TIDAK_VALID');
    return { referer: s, origin: u.origin };
  } catch (e) {
    if (e instanceof GalatTambahan) throw e;
    throw new GalatTambahan('DATA_TIDAK_VALID');
  }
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

function galatSimpang(nama: string): GalatTambahan {
  return new GalatTambahan(
    'KAMERA_TERTAUT',
    `Dipakai simpang "${nama}". Lepaskan dulu di Kelola simpang.`,
  );
}

const publikProbe = (h: HasilProbe): HasilProbePublik => {
  const { refererOtomatis, ...sisa } = h;
  return refererOtomatis ? { ...sisa, refererOtomatis: true } : sisa;
};

// ---------- layanan ----------

/** Jenis perubahan untuk `saatUbah`: 'metadata' = nama/lokasi/kamera baru; 'sumber' = alamat/Referer/aktif; 'hapus'. */
export type JenisUbah = 'metadata' | 'sumber' | 'hapus';

export interface OpsiLayananTambahan {
  /** Semua id yang sudah dipakai di daftar CCTV (berkas + tambahan), untuk tolak/hindari bentrok. */
  idTerpakai: () => string[];
  resolver?: Penyelesai;
  fetchFn?: typeof fetch;
  sekarang?: () => number;
  log?: (id: string | null, pesan: string) => void;
  maksKamera?: number;
  /** Dipanggil SETELAH tulis ke DB berhasil (buang cache daftar, hentikan sesi, buang snapshot). Tanpa alamat. */
  saatUbah?: (id: string, jenis: JenisUbah) => void;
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

  private async hostSah(url: unknown): Promise<Awaited<ReturnType<typeof periksaHost>>> {
    try {
      return await periksaHost(url, this.o.resolver);
    } catch (e) {
      throw e instanceof GalatUrl
        ? new GalatTambahan(e.kode)
        : new GalatTambahan('URL_TIDAK_VALID');
    }
  }

  daftar(): KameraTambahan[] {
    return daftarKameraSemua();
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
    const ref = refererBersih(b.referer);
    const sah = await this.hostSah(b.url);
    // Referer dari uji otomatis (form belum tersimpan): server sendiri yang menurunkannya dari alamat; nilai klien diabaikan.
    const asal =
      ref ??
      (b.refererOtomatis === true ? { referer: sah.url.origin, origin: sah.url.origin } : null);
    const otomatis = ref === null && asal !== null;
    const semuaId = db.select({ id: cctv.id }).from(cctv).all();
    const terpakai = new Set([
      ...this.o.idTerpakai().map((i) => i.toLowerCase()),
      ...semuaId.map((r) => r.id.toLowerCase()),
      ...ID_CADANGAN,
    ]);
    let id: string;
    if (idMinta !== null) {
      if (terpakai.has(idMinta)) throw new GalatTambahan('ID_SUDAH_ADA');
      id = idMinta;
    } else {
      const dasar = slugDari(nama);
      id = dasar;
      for (let n = 2; terpakai.has(id); n++) id = `${dasar.slice(0, 60)}-${n}`;
    }
    const jumlahUi = db
      .select({ id: cctv.id })
      .from(cctv)
      .where(eq(cctv.asalImpor, 'ui'))
      .all().length;
    if (jumlahUi >= (this.o.maksKamera ?? KAMERA_TAMBAHAN_MAKS))
      throw new GalatTambahan('BATAS_KAMERA');
    try {
      db.insert(cctv)
        .values({
          id,
          nama,
          lokasi,
          url: sah.url.href,
          referer: asal?.referer ?? null,
          origin: asal?.origin ?? null,
          refererOtomatis: otomatis,
          aktif: true,
          asalImpor: 'ui',
          dijaga: true,
          dibuatOleh: pelaku.email ?? pelaku.id,
        })
        .run();
    } catch {
      throw new GalatTambahan('ID_SUDAH_ADA');
    }
    this.o.log?.(id, 'cctv ditambah');
    this.o.saatUbah?.(id, 'metadata');
    const k = satuKamera(id);
    if (!k) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    return k;
  }

  /**
   * Ubah nama, lokasi, aktif, alamat (`url`), Referer (`referer`) atau hapus Referer (`hapusReferer`). Alamat baru wajib
   * lolos `periksaHost` dan membuat kamera `dijaga`. Perubahan alamat/Referer/aktif menghentikan atau memulai ulang sesi.
   */
  async ubah(id: string, body: unknown): Promise<KameraTambahan> {
    const b = objek(body);
    const set: Partial<typeof cctv.$inferInsert> = {};
    if (b.nama !== undefined) set.nama = teksBersih(b.nama, 1, 120);
    if (b.lokasi !== undefined) set.lokasi = teksBersih(b.lokasi, 0, 120);
    if (b.aktif !== undefined) {
      if (typeof b.aktif !== 'boolean') throw new GalatTambahan('DATA_TIDAK_VALID');
      set.aktif = b.aktif;
    }
    const hapusRef = b.hapusReferer === true;
    if (b.hapusReferer !== undefined && typeof b.hapusReferer !== 'boolean')
      throw new GalatTambahan('DATA_TIDAK_VALID');
    const ref = refererBersih(b.referer);
    if (ref && hapusRef) throw new GalatTambahan('DATA_TIDAK_VALID');
    if (ref)
      Object.assign(set, { referer: ref.referer, origin: ref.origin, refererOtomatis: false });
    else if (hapusRef) Object.assign(set, { referer: null, origin: null, refererOtomatis: false });
    const urlBaru = b.url === undefined || b.url === null || b.url === '' ? null : b.url;
    if (Object.keys(set).length === 0 && urlBaru === null)
      throw new GalatTambahan('DATA_TIDAK_VALID');
    if (!idAda(id)) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    if (set.aktif === false) {
      const taut = petaSimpang().get(id);
      if (taut) throw galatSimpang(taut.nama);
    }
    if (urlBaru !== null) {
      set.url = (await this.hostSah(urlBaru)).url.href;
      set.dijaga = true;
    }
    set.diubahPada = new Date();
    db.update(cctv).set(set).where(eq(cctv.id, id)).run();
    this.o.log?.(id, 'cctv diubah');
    const sumber = urlBaru !== null || ref !== null || hapusRef || b.aktif !== undefined;
    this.o.saatUbah?.(id, sumber ? 'sumber' : 'metadata');
    const k = satuKamera(id);
    if (!k) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    return k;
  }

  hapus(id: string): void {
    if (!idAda(id)) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    const taut = petaSimpang().get(id);
    if (taut) throw galatSimpang(taut.nama);
    db.delete(cctv).where(eq(cctv.id, id)).run();
    this.o.log?.(id, 'cctv dihapus');
    this.o.saatUbah?.(id, 'hapus');
  }

  /** Probe alamat yang BELUM disimpan (untuk form), dengan Referer isian form bila ada. Hanya status/angka. */
  async ujiUrl(body: unknown, pelaku: { id: string }): Promise<HasilProbePublik> {
    this.jatah(pelaku.id);
    const b = objek(body);
    const ref = refererBersih(b.referer);
    const h = await this.denganSlotProbe(() =>
      probeDaftarPutar(b.url, {
        ...this.opsiProbe(),
        ...(ref ? { header: { referer: ref.referer, origin: ref.origin } } : {}),
      }),
    );
    return publikProbe(h);
  }

  /** Probe kamera tersimpan. Hanya status/angka. */
  async ujiTersimpan(id: string, pelaku: { id: string }): Promise<HasilProbePublik> {
    this.jatah(pelaku.id);
    const url = bacaUrlDb(id);
    if (url === null) throw new GalatTambahan('KAMERA_TIDAK_ADA');
    const h = await this.denganSlotProbe(() =>
      probeDaftarPutar(url, { ...this.opsiProbe(), kameraId: id }),
    );
    this.o.log?.(id, `uji cctv: ${h.hidup ? 'hidup' : (h.kode ?? 'mati')}`);
    // Referer yang ditemukan uji disimpan (hanya bila kamera belum punya Referer dan alamatnya belum berubah).
    if (h.hidup && h.refererOtomatis && isiRefererOtomatis(id, h.refererOtomatis, url)) {
      this.o.log?.(id, 'Referer terisi otomatis setelah uji');
      this.o.saatUbah?.(id, 'sumber');
    }
    return publikProbe(h);
  }
}
