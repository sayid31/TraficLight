/**
 * Klien endpoint hitung manual (`/api/app/latih/gt`). SEMUA panggilan API tab ini ada di berkas ini supaya mudah
 * disesuaikan dengan kontrak server. Bentuk respons yang diasumsikan tercatat di komentar tiap fungsi.
 */
import { dasar, GalatLatihApi, jalankan } from '~/lib/latih/api';
import type { HasilBanding, InfoKlipGt, KlipGt, LogGt, RingkasSesi } from './tipe';

export const dasarGt = `${dasar}/gt`;
const k = (klip: string) => encodeURIComponent(klip);

export const urlVideoGt = (klip: string) => `${dasarGt}/${k(klip)}/video`;
export const urlCsvGt = (klip: string, sid: string) =>
  `${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}/csv`;

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
});

/** Asumsi: `{ klip: KlipGt[] }`. */
export const daftarKlipGt = async () =>
  (await jalankan<{ klip: KlipGt[] }>(`${dasarGt}/klip`)).klip;

/** `GET /:klip/info` mengembalikan `InfoKlipGt` langsung. */
export const infoKlipGt = (klip: string) => jalankan<InfoKlipGt>(`${dasarGt}/${k(klip)}/info`);

/** Asumsi: `{ sesi: RingkasSesi[] }`. */
export const daftarSesi = async (klip: string) =>
  (await jalankan<{ sesi: RingkasSesi[] }>(`${dasarGt}/${k(klip)}/sesi`)).sesi;

/** POST sesi (201), GET sesi: `{ sesi: LogGt }`. */
const buka = (r: { sesi: LogGt }): LogGt => r.sesi;

export async function buatSesi(klip: string, jenis: 'utama' | 'ulang'): Promise<LogGt> {
  return buka(await jalankan(`${dasarGt}/${k(klip)}/sesi`, json('POST', { jenis })));
}

export async function bacaSesi(klip: string, sid: string): Promise<LogGt> {
  return buka(await jalankan(`${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}`));
}

/** PUT dengan revisi optimistis: `{ revisi, diubah }`; 409 `REVISI_BASI` bila `revisi` tidak cocok. */
export async function simpanSesi(klip: string, log: LogGt): Promise<number> {
  const r = await jalankan<{ revisi: number }>(
    `${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(log.sid)}`,
    json('PUT', log),
  );
  return r.revisi;
}

export const selesaiSesi = (klip: string, sid: string) =>
  jalankan<unknown>(
    `${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}/selesai`,
    json('POST', {}),
  );

export const hapusSesi = (klip: string, sid: string) =>
  jalankan<unknown>(`${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}`, json('DELETE'));

/** 202 `{ tugas }`; lalu `bacaBanding` untuk memantau. */
export const mulaiBanding = (klip: string, sid: string) =>
  jalankan<unknown>(
    `${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}/banding`,
    json('POST', {}),
  );

/** `HasilBanding` langsung; 404 `BANDING_TIDAK_ADA` = belum pernah dijalankan -> null. */
export async function bacaBanding(klip: string, sid: string): Promise<HasilBanding | null> {
  try {
    return await jalankan<HasilBanding>(
      `${dasarGt}/${k(klip)}/sesi/${encodeURIComponent(sid)}/banding`,
    );
  } catch (e) {
    if (e instanceof GalatLatihApi && e.status === 404 && e.code === 'BANDING_TIDAK_ADA')
      return null;
    throw e;
  }
}

export const batalkanTugasGt = () => jalankan<unknown>(`${dasarGt}/tugas/batal`, json('POST', {}));

export const pesanGalatGt = (e: unknown): string => {
  if (e instanceof GalatLatihApi) {
    if (e.code === 'REVISI_BASI')
      return 'Sesi diubah di tempat lain (revisi basi). Muat ulang halaman.';
    if (e.code === 'SERVER_SIBUK')
      return 'Server sedang sibuk (live, pra-label, latih, atau simulasi). Coba lagi nanti.';
    if (e.code === 'TUGAS_BERJALAN')
      return 'Masih ada tugas lain yang berjalan. Tunggu sampai selesai.';
    if (e.code === 'SESI_KOSONG')
      return 'Sesi belum berisi kejadian atau antrean; tidak ada yang dibandingkan.';
    if (e.code === 'PENANDA_TIDAK_ADA')
      return 'Kamera klip belum punya penanda aktif. Atur di tab Penanda.';
    if (e.code === 'LOG_TERLALU_BESAR') return 'Log sesi terlalu besar untuk disimpan.';
    if (e.code === 'BUKAN_KLIP_GT') return 'Klip ini bukan klip hitungan manual.';
    return e.message;
  }
  return e instanceof Error ? e.message : 'Permintaan gagal.';
};
