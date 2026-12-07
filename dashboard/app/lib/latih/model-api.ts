/**
 * Klien endpoint model deteksi (/api/app/latih/model...). Hanya id versi, nama berkas asli, dan angka; tidak ada
 * jalur berkas server. Galat ditampilkan dari KODE (lihat `pesanGalatModel` di model-format.ts).
 */
import { dasar, jalankan } from './api';

export interface HasilBandingRingkas {
  bid: string;
  klip: string;
  pembanding: string | null;
  dibuat: string;
  selesai: boolean;
}

export interface VersiModel {
  id: string;
  namaAsli: string;
  kelas: string[];
  nc: number;
  tinggi: number;
  lebar: number;
  kepala: string;
  ukuranByte: number;
  sha256: string;
  dibuat: string;
  oleh: string | null;
  catatan: string;
  bawaan: boolean;
  validasi: { ok: boolean; inferMs: number | null };
  banding: HasilBandingRingkas[];
}

export interface StatusTugasModel {
  jenis: 'validasi' | 'banding';
  keadaan: 'berjalan' | 'selesai' | 'gagal' | 'batal';
  progres: number;
  pesan?: string;
  kode?: string;
  modelId?: string;
  bid?: string;
}

export interface InfoModel {
  aktif: string;
  sebelumnya: string | null;
  dikunciEnv: boolean;
  liveAktif: boolean;
  versi: VersiModel[];
  tugas: StatusTugasModel | null;
}

export interface KelasBanding {
  total: number;
  rataPerFrame: number;
}

export interface MasukKeluarMenit {
  menit: number;
  kelas: string;
  masuk: number;
  keluar: number;
}

export interface ModelBanding {
  id: string;
  frame: number;
  deteksiPerKelas: Record<string, KelasBanding>;
  trackUnikPerKelas: Record<string, number>;
  masukKeluarPerMenit: MasukKeluarMenit[];
  rataAntrean: number | null;
  inferMsMedian: number;
  inferMsP95: number;
  durasiDetik: number;
}

export interface HasilBanding {
  bid: string;
  klip: string;
  dibuat: string;
  pembanding?: string | null;
  stride: number;
  fps: number;
  versiPenanda: number | string | null;
  catatan: string;
  model: ModelBanding[];
}

const url = `${dasar}/model`;
const json = (body: unknown): RequestInit => ({
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
const idUrl = (id: string) => encodeURIComponent(id);

export const ambilInfoModel = () => jalankan<InfoModel>(url);

export const ambilTugasModel = async () =>
  (await jalankan<{ tugas: StatusTugasModel | null }>(`${url}/tugas`)).tugas;

export const batalkanTugasModel = () =>
  jalankan<{ dibatalkan: boolean }>(`${url}/tugas/batal`, { method: 'POST' });

export async function unggahModel(berkas: File, catatan: string): Promise<StatusTugasModel> {
  const f = new FormData();
  f.append('berkas', berkas);
  if (catatan.trim()) f.append('catatan', catatan.trim());
  return (await jalankan<{ tugas: StatusTugasModel }>(url, { method: 'POST', body: f })).tugas;
}

export async function mulaiBanding(
  id: string,
  o: { klip: string; pembanding?: string },
): Promise<StatusTugasModel> {
  return (
    await jalankan<{ tugas: StatusTugasModel }>(`${url}/${idUrl(id)}/banding`, {
      method: 'POST',
      ...json(o),
    })
  ).tugas;
}

export const ambilHasilBanding = (id: string, bid: string) =>
  jalankan<HasilBanding>(`${url}/${idUrl(id)}/banding/${idUrl(bid)}`);

export interface HasilAktifkan {
  aktif: string;
  sebelumnya: string | null;
  liveDimulaiUlang: boolean;
}

export const aktifkanModel = (id: string, mulaiUlangLive: boolean) =>
  jalankan<HasilAktifkan>(`${url}/${idUrl(id)}/aktifkan`, {
    method: 'POST',
    ...json({ konfirmasi: id, mulaiUlangLive }),
  });

export const kembalikanModel = (mulaiUlangLive: boolean) =>
  jalankan<HasilAktifkan>(`${url}/kembalikan`, { method: 'POST', ...json({ mulaiUlangLive }) });

export const ubahCatatanModel = (id: string, catatan: string) =>
  jalankan<unknown>(`${url}/${idUrl(id)}`, { method: 'PATCH', ...json({ catatan }) });

export const hapusModel = (id: string) =>
  jalankan<unknown>(`${url}/${idUrl(id)}`, { method: 'DELETE' });
