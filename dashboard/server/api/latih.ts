/**
 * Endpoint alat latih (/api/app/latih...; hitung manual di /api/app/latih/gt/...): HANYA super-admin (anonim 401, lainnya 403). Tahap ini: daftar klip +
 * kuota, rekam klip CCTV, progres tugas, batal, hapus klip. Alamat CCTV tidak pernah masuk respons/log/galat;
 * klien hanya mengirim id kamera yang divalidasi terhadap daftar di server. Bentuk galat `{error, code}`.
 * Didaftarkan di server/api/app.ts.
 */
import { Elysia, t } from 'elysia';
import { GalatCctv } from '../cctv/galat';
import { pesanGalatAman } from '../cctv/penyamaran';
import { resolveActor } from '../guard';
import { GalatHitung } from '../hitung/galat';
import { layananHitung } from '../hitung/layanan';
import { BATAS_BYTE_LOG } from '../hitung/log';
import { NamaTidakSah } from '../latih/jalur';
import { GalatRasioAcuan, layananLatih } from '../latih/layanan';
import { GalatAlat } from '../latih/python';
import { logger } from '../logger';
import { layananModel } from '../model/nyata';
import { BATAS_BYTE } from '../model/simpan';
import { GalatModel } from '../model/validasi';
import { ROLES } from '../permissions';

type Jawab = (
  kode: number,
  isi: { error: string; code: string; rincian?: string } & Record<string, unknown>,
) => unknown;

function keGalat(e: unknown, status: Jawab) {
  if (e instanceof GalatAlat)
    return status(e.status, {
      error: e.message,
      code: e.code,
      ...(e.rincian ? { rincian: e.rincian } : {}),
    });
  if (e instanceof GalatRasioAcuan)
    return status(e.status, {
      error: e.message,
      code: e.code,
      frame: e.frame,
      pembanding: e.pembanding,
    });
  if (e instanceof GalatCctv) return status(e.status, { error: e.message, code: e.code });
  if (e instanceof GalatModel)
    return status(e.status, {
      error: e.message,
      code: e.code,
      ...(e.rincian ? { rincian: e.rincian } : {}),
    });
  if (e instanceof GalatHitung)
    return status(e.status, { error: e.message, code: e.code, ...e.tambahan });
  if (e instanceof NamaTidakSah)
    return status(400, { error: 'Nama klip tidak valid.', code: 'NAMA_TIDAK_VALID' });
  logger.error({ galat: pesanGalatAman(e) }, 'latih: galat tak terduga');
  return status(500, {
    error: 'Terjadi kesalahan pada alat latih. Coba lagi.',
    code: 'LATIH_GALAT',
  });
}

const HEADER_GAMBAR = {
  'content-type': 'image/jpeg',
  'cache-control': 'private, no-store',
  'x-content-type-options': 'nosniff',
};

/**
 * Uraikan header Range satu rentang bytes. null = tanpa Range (atau satuan lain, diabaikan: 200 penuh);
 * 'tidak-sah' = rentang ganda, salah format, atau di luar ukuran (416).
 */
export function uraiRange(
  header: string | null,
  ukuran: number,
): { awal: number; akhir: number } | 'tidak-sah' | null {
  if (header === null) return null;
  const h = header.trim();
  if (!/^bytes=/i.test(h)) return null;
  const spek = h.slice(6).trim();
  if (spek.includes(',')) return 'tidak-sah';
  const m = /^(\d*)-(\d*)$/.exec(spek);
  if (!m || (m[1] === '' && m[2] === '')) return 'tidak-sah';
  if (ukuran <= 0) return 'tidak-sah';
  if (m[1] === '') {
    const n = Number(m[2]);
    if (!Number.isSafeInteger(n) || n <= 0) return 'tidak-sah';
    return { awal: Math.max(0, ukuran - n), akhir: ukuran - 1 };
  }
  const awal = Number(m[1]);
  const akhir = m[2] === '' ? ukuran - 1 : Math.min(Number(m[2]), ukuran - 1);
  if (!Number.isSafeInteger(awal) || awal >= ukuran || akhir < awal) return 'tidak-sah';
  return { awal, akhir };
}

/** Baca badan sebagai teks dengan batas byte; berhenti dan menolak (413) begitu terlampaui, juga untuk chunked. */
async function bacaTeksBatas(request: Request, maks: number): Promise<string> {
  const lebih = () => new GalatHitung(413, 'LOG_TERLALU_BESAR', 'Log melebihi 2 MB.');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const potong: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maks) {
      await reader.cancel().catch(() => {});
      throw lebih();
    }
    potong.push(value);
  }
  const semua = new Uint8Array(total);
  let o = 0;
  for (const c of potong) {
    semua.set(c, o);
    o += c.byteLength;
  }
  return new TextDecoder().decode(semua);
}

const hanyaSuperAdmin = ({
  actor,
  status,
}: {
  actor: { role?: string | null } | null | undefined;
  status: Jawab;
}) => {
  if (actor?.role !== ROLES.SUPER_ADMIN)
    return status(403, {
      error: 'Hanya pengelola (super-admin) yang boleh melakukan ini.',
      code: 'FORBIDDEN',
    });
};

export const latihApi = new Elysia({ prefix: '/latih' })
  .derive(async ({ request }) => ({ actor: await resolveActor(request) }))
  .onBeforeHandle(({ actor, status }) => {
    if (!actor)
      return status(401, { error: 'Silakan masuk terlebih dahulu.', code: 'UNAUTHORIZED' });
  })
  .onBeforeHandle(hanyaSuperAdmin)
  /** Daftar klip + kuota + pengaturan retensi + tugas terakhir. */
  .get('/klip', ({ status }) => {
    try {
      const l = layananLatih();
      const k = l.konfig();
      return {
        klip: l.daftarKlip(),
        kuota: l.kuota(),
        pengaturan: {
          umurJam: k.umurJam,
          umurGtHari: k.umurGtHari,
          hapusSetelahFrame: k.hapusSetelahFrame,
        },
        tugas: l.status(),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Mulai rekam (proses latar belakang; progres lewat GET /tugas). 409 bila kamera/tugas lain sibuk. */
  .post(
    '/rekam',
    ({ actor, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const tugas = layananLatih().perekam.mulai(
          body.kameraId,
          body.durasiDetik,
          body.hitunganManual === true,
          { actor: a.user, headers: request.headers },
        );
        return status(202, { tugas });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        kameraId: t.String({ maxLength: 120 }),
        durasiDetik: t.Number(),
        hitunganManual: t.Optional(t.Boolean()),
      }),
    },
  )
  .get('/tugas', ({ status }) => {
    try {
      return { tugas: layananLatih().status() };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post('/tugas/batal', ({ actor, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return {
        dibatalkan: layananLatih().batal({ actor: a.user, headers: request.headers }),
      };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/klip/:nama', ({ actor, params, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const k = layananLatih().hapusKlip(params.nama, { actor: a.user, headers: request.headers });
      return { dihapus: k.nama };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Ambil frame dari klip lokal (tugas tunggal; progres di GET /tugas). Klip GT: 422 kecuali `paksa`. */
  .post(
    '/klip/:nama/frame',
    ({ actor, body, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        const tugas = layananLatih().mulaiFrame(
          params.nama,
          {
            intervalDetik: body.intervalDetik,
            buangMirip: body.buangMirip === true,
            paksa: body.paksa === true,
          },
          { actor: a.user, headers: request.headers },
        );
        return status(202, { tugas });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        intervalDetik: t.Number(),
        buangMirip: t.Optional(t.Boolean()),
        paksa: t.Optional(t.Boolean()),
      }),
    },
  )
  /** Jumlah frame per klip/grup (tanpa gambar). */
  .get('/frame', ({ status }) => {
    try {
      return layananLatih().infoFrame();
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/frame/:klip', ({ actor, params, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      return layananLatih().hapusFrame(params.klip, { actor: a.user, headers: request.headers });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Galeri: daftar frame satu klip (tanpa gambar). */
  .get('/frame/:klip', ({ params, status }) => {
    try {
      return layananLatih().galeriKlip(params.klip);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Hapus frame terpilih (dan pasangan berlabel). */
  .post(
    '/frame/:klip/hapus',
    ({ actor, body, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        return layananLatih().hapusFramePilih(params.klip, body.nama, {
          actor: a.user,
          headers: request.headers,
        });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { body: t.Object({ nama: t.Array(t.String({ maxLength: 100 }), { maxItems: 500 }) }) },
  )
  /** Gambar penuh (bukan statis: validasi nama + super-admin). */
  .get('/frame/:klip/:nama', ({ params, status }) => {
    try {
      const j = layananLatih().jalurGambarFrame(params.klip, params.nama);
      return new Response(Bun.file(j), { headers: HEADER_GAMBAR });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Thumbnail lebar ±320 (dibuat ffmpeg, di-cache di folder frame/.mini). */
  .get('/frame/:klip/:nama/mini', async ({ params, status }) => {
    try {
      const j = await layananLatih().miniFrame(params.klip, params.nama);
      return new Response(Bun.file(j), { headers: HEADER_GAMBAR });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Label satu frame (hanya baca): status, kotak, penanda GT, kamera. */
  .get('/frame/:klip/:nama/label', ({ params, set, status }) => {
    set.headers['cache-control'] = 'private, no-store';
    try {
      return layananLatih().bacaLabel(params.klip, params.nama);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Simpan label (validasi di Python). Tidak diaudit. Kotak kosong butuh `kosong: true`. */
  .put(
    '/frame/:klip/:nama/label',
    async ({ body, params, set, status }) => {
      set.headers['cache-control'] = 'private, no-store';
      try {
        return await layananLatih().simpanLabel(params.klip, params.nama, body);
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      // Rentang nilai (kelas 0-6, 0-1, <=500 kotak) diperiksa di layanan/Python supaya galat berbentuk {error, code}.
      body: t.Object({
        kotak: t.Optional(
          t.Array(
            t.Object({
              kelas: t.Number(),
              cx: t.Number(),
              cy: t.Number(),
              w: t.Number(),
              h: t.Number(),
            }),
          ),
        ),
        kosong: t.Optional(t.Boolean()),
      }),
    },
  )
  /** Hapus label: frame kembali "belum" (gambar berlabel dihapus atau dipindah balik ke frame/). Diaudit. */
  .delete('/frame/:klip/:nama/label', ({ actor, params, request, set, status }) => {
    const a = actor as NonNullable<typeof actor>;
    set.headers['cache-control'] = 'private, no-store';
    try {
      return layananLatih().hapusLabel(params.klip, params.nama, {
        actor: a.user,
        headers: request.headers,
      });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Usulan kotak (pra-label) untuk satu frame; tidak menulis label apa pun. */
  .post(
    '/frame/:klip/:nama/pralabel',
    async ({ body, params, set, status }) => {
      set.headers['cache-control'] = 'private, no-store';
      try {
        return await layananLatih().pralabel(params.klip, params.nama, body?.conf);
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { body: t.Optional(t.Object({ conf: t.Optional(t.Number()) })) },
  )
  /** Jadikan frame gambar acuan penanda. Rasio beda: 409 ACUAN_RASIO_BEDA kecuali `paksa: true`. */
  .post(
    '/frame/:klip/:nama/acuan',
    ({ actor, body, params, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        return layananLatih().jadikanAcuan(
          params.klip,
          params.nama,
          { kameraId: body.kameraId, paksa: body.paksa === true },
          { actor: a.user, headers: request.headers },
          { id: a.user.id, nama: a.user.name },
        );
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        kameraId: t.Optional(t.String({ maxLength: 120 })),
        paksa: t.Optional(t.Boolean()),
      }),
    },
  )
  /** Grup (tanggal-jam) dari frame berlabel + usulan peran + kesiapan alat. */
  .get('/grup', ({ status }) => {
    try {
      return layananLatih().daftarGrup();
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post(
    '/dataset',
    async ({ actor, body, request, status }) => {
      const a = actor as NonNullable<typeof actor>;
      try {
        return await layananLatih().buatDataset(
          {
            peranGrup: body.peranGrup,
            maksRasio: body.maksRasio ?? 0.3,
            pakaiIndonesia: body.pakaiIndonesia === true,
          },
          { actor: a.user, headers: request.headers },
        );
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        peranGrup: t.Record(t.String({ maxLength: 60 }), t.String({ maxLength: 20 })),
        maksRasio: t.Optional(t.Number()),
        pakaiIndonesia: t.Optional(t.Boolean()),
      }),
    },
  )
  .get('/dataset', ({ status }) => {
    try {
      return layananLatih().infoDataset();
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Unduh dataset.zip (stream berkas). */
  .get('/dataset/unduh', ({ actor, request, status }) => {
    const a = actor as NonNullable<typeof actor>;
    try {
      const d = layananLatih().jalurUnduhDataset({ actor: a.user, headers: request.headers });
      return new Response(Bun.file(d.jalur), {
        headers: {
          'content-type': 'application/zip',
          'content-length': String(d.ukuranByte),
          'content-disposition': 'attachment; filename="dataset.zip"',
          'cache-control': 'no-store',
        },
      });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  // ---------------------------------------------------------------- hitung manual (bagian D): /gt/...
  /** Klip GT (nama, durasi, kamera, sisa umur, jumlah sesi, codec, terkunci). */
  .get('/gt/klip', async ({ set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return { klip: await layananHitung().daftarKlipGt() };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Tugas banding hitung manual yang berjalan atau terakhir selesai. */
  .get('/gt/tugas', ({ set }) => {
    set.headers['cache-control'] = 'no-store';
    return { tugas: layananHitung().status() };
  })
  .post('/gt/tugas/batal', ({ set }) => {
    set.headers['cache-control'] = 'no-store';
    return { dibatalkan: layananHitung().batal() };
  })
  .get('/gt/:klip/info', async ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return await layananHitung().infoKlip(params.klip);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Video klip GT (bukan statis): 200 + Accept-Ranges, 206 rentang tunggal, 416 rentang ganda/di luar. */
  .get('/gt/:klip/video', ({ params, request, status }) => {
    try {
      const j = layananHitung().jalurVideo(params.klip);
      const berkas = Bun.file(j);
      const ukuran = berkas.size;
      const dasar = {
        'content-type': 'video/mp4',
        'accept-ranges': 'bytes',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      };
      const r = uraiRange(request.headers.get('range'), ukuran);
      if (r === null)
        return new Response(berkas, { headers: { ...dasar, 'content-length': String(ukuran) } });
      if (r === 'tidak-sah')
        return new Response(null, {
          status: 416,
          headers: { ...dasar, 'content-range': `bytes */${ukuran}` },
        });
      return new Response(berkas.slice(r.awal, r.akhir + 1), {
        status: 206,
        headers: {
          ...dasar,
          'content-range': `bytes ${r.awal}-${r.akhir}/${ukuran}`,
          'content-length': String(r.akhir - r.awal + 1),
        },
      });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/gt/:klip/sesi', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return { sesi: layananHitung().daftarSesi(params.klip) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .post(
    '/gt/:klip/sesi',
    async ({ body, params, set, status }) => {
      set.headers['cache-control'] = 'no-store';
      try {
        return status(201, { sesi: await layananHitung().buatSesi(params.klip, body.jenis) });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { body: t.Object({ jenis: t.Union([t.Literal('utama'), t.Literal('ulang')]) }) },
  )
  .get('/gt/:klip/sesi/:sid', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return { sesi: layananHitung().bacaSesi(params.klip, params.sid) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Simpan sesi (log JSON v1 apa adanya, maks 2 MB). 409 REVISI_BASI bila `revisi` tidak sama dengan server. */
  .put(
    '/gt/:klip/sesi/:sid',
    async ({ params, request, set, status }) => {
      set.headers['cache-control'] = 'no-store';
      try {
        const panjang = Number(request.headers.get('content-length') ?? 0);
        if (panjang > BATAS_BYTE_LOG)
          throw new GalatHitung(413, 'LOG_TERLALU_BESAR', 'Log melebihi 2 MB.');
        const teks = await bacaTeksBatas(request, BATAS_BYTE_LOG);
        let isi: unknown;
        try {
          isi = JSON.parse(teks);
        } catch {
          throw new GalatHitung(400, 'JSON_TIDAK_VALID', 'Isi bukan JSON yang sah.');
        }
        return layananHitung().simpanSesi(params.klip, params.sid, isi);
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { parse: 'none' },
  )
  .post('/gt/:klip/sesi/:sid/selesai', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return { sesi: layananHitung().selesaiSesi(params.klip, params.sid) };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .delete('/gt/:klip/sesi/:sid', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      layananHitung().hapusSesi(params.klip, params.sid);
      return { dihapus: params.sid };
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/gt/:klip/sesi/:sid/csv', ({ params, status }) => {
    try {
      const c = layananHitung().csv(params.klip, params.sid);
      return new Response(c.isi, {
        headers: {
          'content-type': 'text/csv; charset=utf-8',
          'content-disposition': `attachment; filename="${c.nama}"`,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Mulai banding sesi vs mesin (202, tugas latar). 409 SERVER_SIBUK bila live/pra-label/latih/banding/simulasi. */
  .post('/gt/:klip/sesi/:sid/banding', async ({ actor, params, request, set, status }) => {
    const a = actor as NonNullable<typeof actor>;
    set.headers['cache-control'] = 'no-store';
    try {
      const tugas = await layananHitung().mulaiBanding(params.klip, params.sid, {
        actor: a.user,
        headers: request.headers,
      });
      return status(202, { tugas });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .get('/gt/:klip/sesi/:sid/banding', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return layananHitung().bacaBanding(params.klip, params.sid);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  // ---------------------------------------------------------------- model hasil latih (bagian H)
  /** Daftar versi model + aktif + tugas. */
  .get('/model', ({ set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return layananModel().daftar();
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  /** Unggah ONNX (multipart `berkas`, `catatan?`); validasi berjalan sebagai tugas latar (202). */
  .post(
    '/model',
    async ({ actor, request, set, status }) => {
      const a = actor as NonNullable<typeof actor>;
      set.headers['cache-control'] = 'no-store';
      // Multipart tidak di-stream (Bun menyangga formData di memori); batas dijaga lewat content-length WAJIB
      // (prod: Bun.serve maxRequestBodySize; dev: batas di http-bridge).
      const teksPanjang = request.headers.get('content-length');
      if (!teksPanjang)
        return status(411, {
          error: 'Header Content-Length wajib untuk unggah model.',
          code: 'PANJANG_DIBUTUHKAN',
        });
      const panjang = Number(teksPanjang);
      if (!Number.isFinite(panjang) || panjang > BATAS_BYTE + 1024 * 1024)
        return status(413, {
          error: 'Berkas model melebihi 120 MB.',
          code: 'BERKAS_TERLALU_BESAR',
        });
      let form: FormData;
      try {
        form = await request.formData();
      } catch {
        return status(415, {
          error: 'Kirim berkas lewat formulir multipart (kolom "berkas").',
          code: 'JENIS_BERKAS',
        });
      }
      const berkas = form.get('berkas');
      if (!berkas || typeof berkas === 'string')
        return status(415, { error: 'Kolom "berkas" (.onnx) wajib diisi.', code: 'JENIS_BERKAS' });
      const catatan = form.get('catatan');
      try {
        const tugas = await layananModel().unggah(
          berkas as File,
          typeof catatan === 'string' ? catatan : undefined,
          { actor: a.user, headers: request.headers },
        );
        return status(202, { tugas });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { parse: 'none' },
  )
  .get('/model/tugas', ({ set }) => {
    set.headers['cache-control'] = 'no-store';
    return { tugas: layananModel().statusTugas() };
  })
  .post('/model/tugas/batal', ({ set }) => {
    set.headers['cache-control'] = 'no-store';
    return { dibatalkan: layananModel().batalTugas() };
  })
  .post(
    '/model/kembalikan',
    async ({ actor, body, request, set, status }) => {
      const a = actor as NonNullable<typeof actor>;
      set.headers['cache-control'] = 'no-store';
      try {
        return await layananModel().kembalikan(body?.mulaiUlangLive === true, {
          actor: a.user,
          headers: request.headers,
        });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { body: t.Optional(t.Object({ mulaiUlangLive: t.Optional(t.Boolean()) })) },
  )
  .post(
    '/model/:id/aktifkan',
    async ({ actor, body, params, request, set, status }) => {
      const a = actor as NonNullable<typeof actor>;
      set.headers['cache-control'] = 'no-store';
      try {
        return await layananModel().aktifkan(
          params.id,
          body.konfirmasi,
          body.mulaiUlangLive === true,
          { actor: a.user, headers: request.headers },
        );
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        konfirmasi: t.String({ maxLength: 60 }),
        mulaiUlangLive: t.Optional(t.Boolean()),
      }),
    },
  )
  .post(
    '/model/:id/banding',
    async ({ actor, body, params, request, set, status }) => {
      const a = actor as NonNullable<typeof actor>;
      set.headers['cache-control'] = 'no-store';
      try {
        const tugas = await layananModel().banding(params.id, body.klip, body.pembanding, {
          actor: a.user,
          headers: request.headers,
        });
        return status(202, { tugas });
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    {
      body: t.Object({
        klip: t.String({ maxLength: 120 }),
        pembanding: t.Optional(t.String({ maxLength: 60 })),
      }),
    },
  )
  .get('/model/:id/banding/:bid', ({ params, set, status }) => {
    set.headers['cache-control'] = 'no-store';
    try {
      return layananModel().bacaBanding(params.id, params.bid);
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  })
  .patch(
    '/model/:id',
    ({ body, params, set, status }) => {
      set.headers['cache-control'] = 'no-store';
      try {
        return layananModel().ubahCatatan(params.id, body.catatan);
      } catch (e) {
        return keGalat(e, status as Jawab);
      }
    },
    { body: t.Object({ catatan: t.String({ maxLength: 2000 }) }) },
  )
  .delete('/model/:id', ({ actor, params, request, set, status }) => {
    const a = actor as NonNullable<typeof actor>;
    set.headers['cache-control'] = 'no-store';
    try {
      return layananModel().hapus(params.id, { actor: a.user, headers: request.headers });
    } catch (e) {
      return keGalat(e, status as Jawab);
    }
  });
