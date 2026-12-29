/**
 * Koleksi live simpang (S4 plan simpang) dengan PengelolaLive ASLI + sumber/detektor PALSU (tanpa ffmpeg, ONNX,
 * GPU, CCTV): batas kamera per penyedia, satu simpang aktif, ganti oleh super-admin, kamera di luar simpang,
 * pembagian anggaran FPS, validasi alamat per kamera, semua-atau-tidak, sewa habis, provider hanya super-admin,
 * kunci bergrup vs live satu kamera / rekam (regresi SESI_SIBUK).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import {
  ambilKunci,
  kameraTerkunci,
  lepasKunci,
  PEMILIK_LIVE,
} from '../../server/deteksi/kunci-kamera';
import { liveSimpangAktif } from '../../server/deteksi/live-aktif';
import { GalatLive, PengelolaLive } from '../../server/deteksi/pengelola';
import {
  dibuat,
  type G,
  galat,
  KlienPalsu,
  KONTEKS_SA,
  KONTEKS_USER,
  lepasSemuaKunciUji,
  rakit,
  tidur,
  tunggu,
  WorkerPalsu,
} from '../helpers/koleksi-palsu';

afterEach(async () => {
  for (const k of dibuat.splice(0)) await k.henti(undefined, 'tutup-server').catch(() => false);
  lepasSemuaKunciUji();
  (globalThis as G).__koleksiLive = null;
  lepasKunci(PEMILIK_LIVE);
  lepasKunci('rekam');
});

describe('KoleksiLive', () => {
  test('DML: semua kaki berarah dimulai (PTZ tanpa arah tidak), urut `urutan`, satu kolam bersama', async () => {
    const r = rakit({ provider: 'dml' });
    const st = await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(st.aktif).toBe(true);
    expect(st.kameraMaks).toBe(4);
    expect(st.kamera.map((k) => k.kameraId)).toEqual(['cac-timur', 'cac-selatan', 'cac-barat']);
    expect(st.dilewati).toEqual([]);
    expect([...r.pengelola.keys()]).not.toContain('cac-ptz');
    expect(kameraTerkunci().sort()).toEqual(['cac-barat', 'cac-selatan', 'cac-timur']);
    await tunggu(() => [...r.pengelola.values()].every((p) => p.keadaan === 'berjalan'));
    expect(r.kolam.jumlahPegangan).toBe(3);
    expect(r.kolam.jumlahPekerja).toBe(2);
    expect(r.koleksi.aktif?.kameraIds.sort()).toEqual(['cac-barat', 'cac-selatan', 'cac-timur']);
  });

  test('CPU: batas 1 kamera, sisanya dilaporkan dilewati (BATAS_KAMERA); env DETEKSI_KAMERA_MAKS menang', async () => {
    const r = rakit({ provider: 'cpu' });
    const st = await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(st.kameraMaks).toBe(1);
    expect(st.kamera.map((k) => k.kameraId)).toEqual(['cac-timur']);
    expect(st.dilewati.map((d) => [d.kameraId, d.alasan])).toEqual([
      ['cac-selatan', 'BATAS_KAMERA'],
      ['cac-barat', 'BATAS_KAMERA'],
    ]);
    await r.koleksi.henti();
    r.konfig.kameraMaks = 2;
    const st2 = await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(st2.kamera).toHaveLength(2);
    // DML dengan simpang 5 kamera: 4 dipakai.
    const d = rakit({ provider: 'dml' });
    await r.koleksi.henti();
    const st3 = await d.koleksi.mulai('besar', KONTEKS_USER);
    expect(st3.kamera).toHaveLength(4);
    expect(st3.dilewati.map((x) => x.kameraId)).toEqual(['besar-e']);
  });

  test('kameraIds: di luar kaki berarah simpang ditolak KAMERA_BUKAN_SIMPANG; melebihi batas ditolak BATAS_KAMERA', async () => {
    const r = rakit({ provider: 'cpu' });
    expect(
      (await galat(r.koleksi.mulai('cacaban', KONTEKS_USER, { kameraIds: ['lain-u'] }))).kode,
    ).toBe('KAMERA_BUKAN_SIMPANG');
    expect(
      (await galat(r.koleksi.mulai('cacaban', KONTEKS_USER, { kameraIds: ['cac-ptz'] }))).kode,
    ).toBe('KAMERA_BUKAN_SIMPANG');
    expect(
      (
        await galat(
          r.koleksi.mulai('cacaban', KONTEKS_USER, { kameraIds: ['cac-timur', 'cac-barat'] }),
        )
      ).kode,
    ).toBe('BATAS_KAMERA');
    expect(r.pengelola.size).toBe(0);
    const st = await r.koleksi.mulai('cacaban', KONTEKS_USER, { kameraIds: ['cac-barat'] });
    expect(st.kamera.map((k) => k.kameraId)).toEqual(['cac-barat']);
    expect((await galat(r.koleksi.mulai('nggak-ada', KONTEKS_USER))).kode).toBe(
      'SIMPANG_TIDAK_ADA',
    );
    expect((await galat(r.koleksi.mulai('../x', KONTEKS_USER))).kode).toBe('SIMPANG_TIDAK_VALID');
  });

  test('simpang tanpa kaki berarah: SIMPANG_TANPA_KAMERA', async () => {
    const r = rakit();
    expect((await galat(r.koleksi.mulai('kosong', KONTEKS_USER))).kode).toBe(
      'SIMPANG_TANPA_KAMERA',
    );
  });

  test('satu simpang aktif: simpang yang sama bergabung, simpang lain ditolak SIMPANG_LAIN_AKTIF; super-admin ganti', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const awal = new Map(r.pengelola);
    const lagi = await r.koleksi.mulai('cacaban', KONTEKS_USER);
    expect(lagi.simpangId).toBe('cacaban');
    expect(r.pengelola.size).toBe(3); // tidak ada pengelola baru
    const g = await galat(r.koleksi.mulai('lain', KONTEKS_USER));
    expect(g.kode).toBe('SIMPANG_LAIN_AKTIF');
    expect(g.message).toContain('Simpang Cacaban');
    // super-admin TANPA ganti tetap ditolak
    expect((await galat(r.koleksi.mulai('lain', KONTEKS_SA))).kode).toBe('SIMPANG_LAIN_AKTIF');
    // user dengan ganti: ditolak (ganti hanya super-admin)
    expect((await galat(r.koleksi.mulai('lain', KONTEKS_USER, { ganti: true }))).kode).toBe(
      'SIMPANG_LAIN_AKTIF',
    );
    const st = await r.koleksi.mulai('lain', KONTEKS_SA, { ganti: true });
    expect(st.simpangId).toBe('lain');
    expect([...awal.values()].every((p) => p.aktif === null)).toBe(true);
    expect(kameraTerkunci().sort()).toEqual(['lain-t', 'lain-u']);
    expect(r.koleksi.pemulai).toBe('sa');
  });

  test('anggaran FPS: total dibagi rata ke kamera aktif, dibatasi DETEKSI_FPS_MAKS; peringatan di bawah 3', async () => {
    const r = rakit({ provider: 'dml' });
    expect(r.koleksi.fpsTotal()).toBe(20);
    await r.koleksi.mulai('cacaban', KONTEKS_USER); // 3 kamera
    expect(r.koleksi.fpsPerKamera()).toBeCloseTo(20 / 3, 1);
    for (const p of r.pengelola.values()) expect(p.fpsBatas()).toBeCloseTo(20 / 3, 1);
    // Sumber dibuka pada batas DETEKSI_FPS_MAKS (8); laju sebenarnya diatur pacing (anggaran bisa naik).
    await tunggu(() => r.sumber.size === 3);
    for (const [, s] of r.sumber) expect(s[0]?.fpsMaks).toBe(8);
    // dibatasi fpsMaks
    r.konfig.fpsTotal = 100;
    for (const p of r.pengelola.values()) expect(p.fpsBatas()).toBe(8);
    // CPU bawaan 4 total
    const c = rakit({ provider: 'cpu' });
    expect(c.koleksi.fpsTotal()).toBe(4);
    expect(c.koleksi.fpsPerKamera(1)).toBe(4);
    r.konfig.fpsTotal = 8;
    const st = r.koleksi.status();
    expect(st.fpsPerKamera).toBeCloseTo(8 / 3, 1);
    expect(st.peringatanAnggaran).toBe(true);
    // satu kamera berhenti: anggaran dibagi ulang ke 2 kamera yang tersisa
    await r.pengelola.get('cac-barat')?.tutupSemua();
    expect(r.koleksi.fpsPerKamera()).toBe(4);
  });

  test('validasi alamat dipanggil untuk TIAP kamera sebelum sesi; satu dilarang = semua ditolak HOST_DILARANG tanpa alamat', async () => {
    const r = rakit({ dilarang: ['cac-barat'] });
    const g = await galat(r.koleksi.mulai('cacaban', KONTEKS_USER));
    expect(g.kode).toBe('HOST_DILARANG');
    expect(g.message).toContain('cac-barat');
    expect(g.message).not.toContain('rahasia');
    expect(r.validasi).toEqual(['cac-timur', 'cac-selatan', 'cac-barat']);
    expect(r.pengelola.size).toBe(0); // tidak ada sesi/ffmpeg dibuka
    expect(r.koleksi.aktif).toBeNull();
    const ok = rakit();
    await ok.koleksi.henti();
    await r.koleksi.henti();
    await ok.koleksi.mulai('lain', KONTEKS_USER);
    expect(ok.validasi).toEqual(['lain-u', 'lain-t']);
  });

  test('live satu kamera berjalan: simpang ditolak LIVE_KAMERA_AKTIF', async () => {
    const r = rakit();
    r.satu.aktif = { kameraId: 'kam-x', nama: 'Kamera X' };
    const g = await galat(r.koleksi.mulai('cacaban', KONTEKS_USER));
    expect(g.kode).toBe('LIVE_KAMERA_AKTIF');
    // nama/id kamera hanya untuk super-admin
    expect(g.message).not.toContain('Kamera X');
    expect(g.message).not.toContain('kam-x');
    const gs = await galat(r.koleksi.mulai('cacaban', KONTEKS_SA));
    expect(gs.message).toContain('Kamera X');
  });

  test('rekam memegang satu kamera simpang: semua-atau-tidak (SESI_SIBUK), kamera yang sempat mulai dihentikan', async () => {
    const r = rakit();
    expect(ambilKunci('cac-selatan', 'rekam')).toBe(true);
    const g = await galat(r.koleksi.mulai('cacaban', KONTEKS_USER));
    expect(g.kode).toBe('SESI_SIBUK');
    expect(r.koleksi.aktif).toBeNull();
    await tunggu(() => [...r.pengelola.values()].every((p) => p.aktif === null));
    expect(kameraTerkunci()).toEqual(['cac-selatan']); // hanya kunci rekam
  });

  test('kunci bergrup: live satu kamera (PengelolaLive tanpa grup) ditolak SESI_SIBUK selagi simpang aktif, juga kamera yang sama', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const tunggal = new PengelolaLive(r.depPengelola('cac-timur'), { jedaStatusMs: 10 });
    const k = new KlienPalsu();
    for (const id of ['cac-timur', 'kam-lain']) {
      const g = await galat(tunggal.mulai(k, { kameraId: id, sumber: 'cctv' }, KONTEKS_USER));
      expect(g.kode).toBe('SESI_SIBUK');
    }
    expect(tunggal.aktif).toBeNull();
  });

  test('regresi: penjaga periksaAwal (perakitan bawaan) menolak live satu kamera dengan SIMPANG_AKTIF', async () => {
    const { buatDepBawaan } = await import('../../server/deteksi/pengelola-bawaan');
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    (globalThis as G).__koleksiLive = r.koleksi;
    expect(liveSimpangAktif()?.simpangId).toBe('cacaban');
    const dep = buatDepBawaan();
    expect(() => dep.periksaAwal?.('klip-uji', 'rekaman')).toThrow(GalatLive);
    try {
      dep.periksaAwal?.('klip-uji', 'rekaman');
    } catch (e) {
      expect((e as GalatLive).kode).toBe('SIMPANG_AKTIF');
    }
    await r.koleksi.henti();
    expect(liveSimpangAktif()).toBeNull();
    expect(() => dep.periksaAwal?.('klip-uji', 'rekaman')).not.toThrow();
  });

  test('regresi: live satu kamera tanpa simpang tetap jalan (kunci `live`, fpsMaks tetap, tanpa provider ke user)', async () => {
    const r = rakit();
    const tunggal = new PengelolaLive(
      { ...r.depPengelola('kam-a'), fabrikDetektor: () => new WorkerPalsu('dml') },
      { fpsMaks: 8, jedaStatusMs: 10 },
    );
    const user = new KlienPalsu();
    const sa = new KlienPalsu();
    await tunggal.mulai(user, { kameraId: 'kam-a', sumber: 'cctv' }, KONTEKS_USER);
    await tunggal.mulai(sa, { kameraId: 'kam-a', sumber: 'cctv' }, KONTEKS_SA);
    expect(kameraTerkunci()).toEqual(['kam-a']);
    expect(tunggal.fpsBatas()).toBe(8);
    await tunggu(() => tunggal.keadaan === 'berjalan');
    await tidur(30);
    const punyaProvider = (k: KlienPalsu) =>
      k.status().some((p) => p.t === 'status' && p.provider !== undefined);
    expect(punyaProvider(sa)).toBe(true);
    expect(punyaProvider(user)).toBe(false);
    await tunggal.tutupSemua();
    expect(kameraTerkunci()).toEqual([]);
  });

  test('status: provider hanya untuk super-admin; penonton jangkar tidak dihitung', async () => {
    const r = rakit({ provider: 'dml' });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    await tunggu(() => r.koleksi.status().kamera.every((k) => k.keadaan === 'berjalan'));
    expect(r.koleksi.status(false).provider).toBeUndefined();
    expect(r.koleksi.status(true).provider).toBe('dml');
    expect(r.koleksi.status().kamera.every((k) => k.penonton === 0)).toBe(true);
    const json = JSON.stringify(r.koleksi.status(false));
    expect(json).not.toContain('provider');
  });

  test('sewa habis tanpa penonton: sesi kamera berhenti sendiri dan koleksi kembali kosong; perpanjang menjaga', async () => {
    const r = rakit({ sewaMs: 50, batasTanpaKlienMs: 40 });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    expect(r.koleksi.perpanjang('cacaban')).toBe(false);
    for (let i = 0; i < 4; i++) {
      await tidur(30);
      expect(r.koleksi.perpanjang('lain')).toBe(true);
    }
    expect(r.koleksi.aktif).not.toBeNull();
    await tunggu(() => r.koleksi.aktif === null, 3000);
    expect(kameraTerkunci()).toEqual([]);
    expect(r.kolam.jumlahPekerja).toBe(0);
  });

  test('henti: semua kamera berhenti (termasuk penonton lain), kunci dan kolam dilepas', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const penonton = new KlienPalsu();
    await r.pengelola
      .get('cac-timur')
      ?.mulai(penonton, { kameraId: 'cac-timur', sumber: 'cctv' }, KONTEKS_USER);
    expect(await r.koleksi.henti('lain')).toBe(false);
    expect(await r.koleksi.henti('cacaban')).toBe(true);
    expect([...r.pengelola.values()].every((p) => p.aktif === null)).toBe(true);
    expect(kameraTerkunci()).toEqual([]);
    expect(r.kolam.jumlahPekerja).toBe(0);
    expect(r.koleksi.status().aktif).toBe(false);
  });

  test('mulaiUlang (model diganti): kamera yang sama dimulai lagi setelah `antara`', async () => {
    const r = rakit();
    await r.koleksi.mulai('cacaban', KONTEKS_USER, { kameraIds: ['cac-timur', 'cac-barat'] });
    const urutan: string[] = [];
    const ok = await r.koleksi.mulaiUlang(() => {
      urutan.push(`antara:${r.koleksi.aktif === null}`);
    });
    expect(ok).toBe(true);
    expect(urutan).toEqual(['antara:true']);
    expect(r.koleksi.aktif?.kameraIds.sort()).toEqual(['cac-barat', 'cac-timur']);
    expect(await rakit().koleksi.mulaiUlang()).toBe(false);
  });
  test('ganti ditolak (alamat simpang baru dilarang): simpang lama TETAP berjalan', async () => {
    const r = rakit({ dilarang: ['lain-t'] });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const lama = [...r.pengelola.values()];
    const g = await galat(r.koleksi.mulai('lain', KONTEKS_SA, { ganti: true }));
    expect(g.kode).toBe('HOST_DILARANG');
    expect(r.koleksi.aktif?.simpangId).toBe('cacaban');
    expect(lama.every((p) => p.aktif !== null)).toBe(true);
    // pilihan kamera simpang baru yang salah juga tidak menghentikan simpang lama
    const g2 = await galat(
      r.koleksi.mulai('lain', KONTEKS_SA, { ganti: true, kameraIds: ['cac-timur'] }),
    );
    expect(g2.kode).toBe('KAMERA_BUKAN_SIMPANG');
    expect(r.koleksi.aktif?.simpangId).toBe('cacaban');
  });

  test('kegagalan per kamera SAAT berjalan: kamera lain tetap jalan, kamera itu tampil gagal di status', async () => {
    const r = rakit({ privasiRusak: ['cac-selatan'] });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    await tunggu(() => r.pengelola.get('cac-selatan')?.aktif === null);
    await tunggu(() =>
      ['cac-timur', 'cac-barat'].every((id) => r.pengelola.get(id)?.keadaan === 'berjalan'),
    );
    const st = r.koleksi.status();
    expect(st.aktif).toBe(true);
    const sel = st.kamera.find((k) => k.kameraId === 'cac-selatan');
    expect(sel).toMatchObject({ keadaan: 'galat', gagal: true, berhenti: true, fps: 0 });
    expect(sel?.galat?.kode).toBe('PRIVASI_TIDAK_VALID');
    expect(st.kamera.filter((k) => !k.berhenti).map((k) => k.kameraId)).toEqual([
      'cac-timur',
      'cac-barat',
    ]);
    // anggaran dibagi ulang ke 2 kamera yang berjalan
    expect(r.koleksi.fpsPerKamera()).toBe(8);
  });

  test('sewa habis lalu diperpanjang: jangkar dipasang lagi pada sesi yang masih berjalan; penonton tetap 0', async () => {
    const r = rakit({ sewaMs: 30, batasTanpaKlienMs: 400 });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    const p = r.pengelola.get('lain-u');
    await tunggu(() => p?.jumlahPenonton === 0); // jangkar dilepas setelah sewa habis
    expect(r.koleksi.status().kamera.every((k) => k.penonton === 0)).toBe(true);
    expect(r.koleksi.perpanjang()).toBe(true);
    expect(p?.jumlahPenonton).toBe(1);
    expect(r.koleksi.status().kamera.every((k) => k.penonton === 0 && !k.berhenti)).toBe(true);
    // penonton nyata dihitung tanpa jangkar
    const k = new KlienPalsu();
    p?.tambahPenonton(k, KONTEKS_USER);
    expect(r.koleksi.status().kamera.find((x) => x.kameraId === 'lain-u')?.penonton).toBe(1);
  });

  test('sesi sudah berhenti karena sewa: perpanjang tidak menghidupkannya, status bilang berhenti/tidak aktif', async () => {
    const r = rakit({ sewaMs: 20, batasTanpaKlienMs: 30 });
    await r.koleksi.mulai('lain', KONTEKS_USER);
    await tunggu(() => [...r.pengelola.values()].every((p) => p.aktif === null));
    expect(r.koleksi.perpanjang()).toBe(false);
    expect(r.koleksi.status().aktif).toBe(false);
  });

  test('dua mulai bersamaan: simpang sama = satu grup; simpang berbeda = satu ditolak SIMPANG_LAIN_AKTIF', async () => {
    const r = rakit();
    const [a, b] = await Promise.all([
      r.koleksi.mulai('cacaban', KONTEKS_USER),
      r.koleksi.mulai('cacaban', KONTEKS_USER),
    ]);
    expect(a.simpangId).toBe('cacaban');
    expect(b.simpangId).toBe('cacaban');
    expect(r.pengelola.size).toBe(3);
    await r.koleksi.henti();
    const hasil = await Promise.allSettled([
      r.koleksi.mulai('cacaban', KONTEKS_USER),
      r.koleksi.mulai('lain', KONTEKS_USER),
    ]);
    expect(hasil.filter((h) => h.status === 'fulfilled')).toHaveLength(1);
    const tolak = hasil.find((h) => h.status === 'rejected') as PromiseRejectedResult;
    expect((tolak.reason as GalatLive).kode).toBe('SIMPANG_LAIN_AKTIF');
  });

  test('henti macet (ffmpeg/Worker tidak mau berhenti): selesai dalam batas, pembersihan paksa dipanggil', async () => {
    const r = rakit({ tutupMacet: ['cac-timur'], batasHentiMs: 50 });
    await r.koleksi.mulai('cacaban', KONTEKS_USER);
    const t0 = Date.now();
    expect(await r.koleksi.henti('cacaban')).toBe(true);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.paksa).toEqual(['cacaban']);
    expect(r.koleksi.aktif).toBeNull();
  });

  test('operasi macet (validasi tak kunjung selesai): ditolak LIVE_SIBUK, rantai tidak tersangkut', async () => {
    const r = rakit({ validasiMacet: true, batasOperasiMs: 60 });
    expect((await galat(r.koleksi.mulai('cacaban', KONTEKS_USER))).kode).toBe('LIVE_SIBUK');
    const t0 = Date.now();
    expect(await r.koleksi.henti()).toBe(false); // operasi berikutnya tetap dijalankan
    expect(Date.now() - t0).toBeLessThan(500);
  });
  test('operasi melewati batas lalu validasinya selesai belakangan: tidak membuat grup/pengelola apa pun', async () => {
    let lepas: () => void = () => {};
    const janji = new Promise<void>((r) => {
      lepas = r;
    });
    const r = rakit({ tahanValidasi: { kameraId: 'cac-timur', janji }, batasOperasiMs: 60 });
    expect((await galat(r.koleksi.mulai('cacaban', KONTEKS_USER))).kode).toBe('LIVE_SIBUK');
    // operasi berikutnya jalan dan memulai simpang lain
    await r.koleksi.mulai('lain', KONTEKS_USER);
    expect(r.koleksi.aktif?.simpangId).toBe('lain');
    lepas(); // validasi operasi lama akhirnya selesai
    await tidur(30);
    expect(r.koleksi.aktif?.simpangId).toBe('lain');
    expect([...r.pengelola.keys()].sort()).toEqual(['lain-t', 'lain-u']);
    expect(kameraTerkunci().sort()).toEqual(['lain-t', 'lain-u']);
  });
});
