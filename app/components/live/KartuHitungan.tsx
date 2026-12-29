import { Alert, Paper, SimpleGrid, Stack, Text } from '@mantine/core';
import type { HitunganLive, KakiLive } from '@server/deteksi/kontrak-live';
import {
  antreanUtama,
  CATATAN_ANTREAN,
  CATATAN_ANTREAN_IO,
  CATATAN_ANTREAN_KOTAK,
  CATATAN_ANTREAN_NULL,
  jumlahMasukKeluarIo,
  PERINGATAN_MASUK_MACET,
  PERINGATAN_SELISIH_BESAR,
  PETUNJUK_GARIS_MASUK,
  PETUNJUK_GARIS_MASUK_IO,
  ringkasPerKelas,
  teksAntrean,
  teksKoreksi,
  teksLatarLive,
  teksRumusAntrean,
} from '~/lib/live/format';

function Angka({
  label,
  nilai,
  testid,
  rincian,
}: {
  label: string;
  nilai: string | number;
  testid?: string;
  rincian?: string | null;
}) {
  return (
    <Paper withBorder radius="md" p="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={700} size="xl" data-testid={testid}>
        {nilai}
      </Text>
      {rincian && (
        <Text size="xs" c="dimmed" mt={2}>
          {rincian}
        </Text>
      )}
    </Paper>
  );
}

/**
 * Satu kaki: antrean masuk − keluar (eksperimen) dengan rumus jelas. "Terlihat di zona" per kaki hanya ditampilkan
 * bila ada lebih dari satu kaki (kalau satu, angkanya sama dengan kartu utama: tidak diulang).
 */
function KartuKaki({ k, banyak }: { k: KakiLive; banyak: boolean }) {
  const io = k.antreanIo;
  const koreksi = teksKoreksi(io?.koreksiTerakhir);
  const rumus = io ? teksRumusAntrean(io) : null;
  const terlihat = ringkasPerKelas(k.terlihat.perKelas);
  return (
    <Paper withBorder radius="md" p="sm" data-testid="hit-kaki">
      <Text size="xs" c="dimmed">
        {k.nama}
      </Text>
      {banyak && (
        <Text size="sm" mt={2}>
          Terlihat di zona: {k.terlihat.total}
          {terlihat ? ` (${terlihat})` : ''}
          {k.antreanKotakPersen !== undefined
            ? ` · Antrean ${teksAntrean(k.antreanKotakPersen)}`
            : ''}
          {k.antreanMeter != null
            ? ` (≈ ${k.antreanMeter.toLocaleString('id-ID', { maximumFractionDigits: 1 })} m, skala belum dikalibrasi)`
            : ''}
        </Text>
      )}
      {io ? (
        <>
          <Text size="xs" c="dimmed" mt={4}>
            Antrean menurut masuk − keluar (eksperimen)
          </Text>
          <Text fw={700} size="lg" data-testid="hit-antrean-io">
            {io.total}
          </Text>
          {rumus ? (
            <Text size="xs" data-testid="hit-rumus">
              {rumus}
            </Text>
          ) : (
            <Text size="xs" c="dimmed">
              {io.awal === null
                ? 'Menyiapkan nilai awal dari kendaraan yang terlihat di zona...'
                : (ringkasPerKelas(io.perKelas) ?? 'kosong')}
            </Text>
          )}
          {rumus && (
            <Text size="xs" c="dimmed">
              {ringkasPerKelas(io.perKelas) ?? 'kosong'}
              {io.awal ? ` · nilai awal ${io.awal.total}` : ''}
            </Text>
          )}
          {koreksi && (
            <Text size="xs" c="dimmed" mt={4} data-testid="hit-koreksi">
              {koreksi}
            </Text>
          )}
          {io.masukMacet && (
            <Alert color="orange" variant="light" mt={6} p="xs" data-testid="hit-masuk-macet">
              <Text size="xs">{PERINGATAN_MASUK_MACET}</Text>
            </Alert>
          )}
          {io.selisihBesar && (
            <Alert color="orange" variant="light" mt={6} p="xs" data-testid="hit-selisih-besar">
              <Text size="xs">{PERINGATAN_SELISIH_BESAR}</Text>
            </Alert>
          )}
        </>
      ) : (
        <Text size="xs" c="orange" mt={4} data-testid="hit-petunjuk-garis-masuk-io">
          {PETUNJUK_GARIS_MASUK_IO}
        </Text>
      )}
    </Paper>
  );
}

/** Kartu angka hitungan live. Kartu bertumpuk di layar sempit. */
export function KartuHitungan({ h }: { h: HitunganLive | null }) {
  if (!h) {
    return (
      <Text size="sm" c="dimmed">
        Belum ada hitungan. Tekan "Mulai pantau" untuk memulai.
      </Text>
    );
  }
  const latar = teksLatarLive(h.latar);
  const kaki = h.kaki ?? [];
  const io = jumlahMasukKeluarIo(h);
  const utama = antreanUtama(h);
  const dariKotak = h.antreanKotakPersen !== undefined;
  const labelZona = h.adaPenanda ? 'Terlihat di zona antrean' : 'Kotak di frame sekarang';
  const masuk = io ? io.masuk : h.masuk;
  const keluar = io ? io.keluar : h.keluar;
  const rincianMasuk = ringkasPerKelas(io ? io.masukPerKelas : h.masukPerKelas);
  const rincianKeluar = ringkasPerKelas(io ? io.keluarPerKelas : h.keluarPerKelas);
  const labelMasuk = io
    ? 'Masuk antrean (sejak nilai awal)'
    : h.adaGarisMasuk
      ? 'Masuk antrean'
      : 'Masuk (cara lama)';
  const labelKeluar = io
    ? 'Keluar antrean (sejak nilai awal)'
    : h.adaGarisMasuk
      ? 'Keluar antrean'
      : 'Keluar (cara lama)';
  return (
    <Stack gap="sm">
      <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }} spacing="sm">
        <Angka
          label={labelZona}
          nilai={h.totalDiZona}
          testid="hit-total"
          rincian={ringkasPerKelas(h.perKelasDiZona)}
        />
        <Angka label="Menunggu" nilai={h.menunggu} testid="hit-menunggu" />
        {h.adaPenanda && (
          <Angka
            label={dariKotak ? 'Antrean (% pita, dari kotak)' : 'Antrean (% pita)'}
            nilai={teksAntrean(utama)}
            testid="hit-antrean"
            rincian={
              utama === null && !dariKotak && !latar
                ? CATATAN_ANTREAN_NULL
                : dariKotak
                  ? 'tanpa gambar latar'
                  : null
            }
          />
        )}
        {h.adaPenanda && (
          <>
            <Angka
              label={labelMasuk}
              nilai={masuk}
              testid="hit-masuk"
              rincian={
                [
                  rincianMasuk,
                  io && io.masukSisi > 0 ? `${io.masukSisi} lewat sisi/tepi zona` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || null
              }
            />
            <Angka label={labelKeluar} nilai={keluar} testid="hit-keluar" rincian={rincianKeluar} />
          </>
        )}
      </SimpleGrid>
      {kaki.length > 0 && (
        <SimpleGrid cols={{ base: 1, sm: Math.min(2, kaki.length) }} spacing="sm">
          {kaki.map((k) => (
            <KartuKaki key={k.nama} k={k} banyak={kaki.length > 1} />
          ))}
        </SimpleGrid>
      )}
      {kaki.some((k) => k.antreanIo) && (
        <Text size="xs" c="dimmed">
          {CATATAN_ANTREAN_IO}
        </Text>
      )}
      {(h.kotakTersembunyi ?? 0) > 0 && (
        <Text size="xs" c="dimmed" data-testid="hit-kotak-tersembunyi">
          {h.kotakTersembunyi} kotak terkunci disembunyikan (track baru yang bertumpuk dengan
          kendaraan yang sudah di zona; tidak dihitung). Bisa juga menyembunyikan kendaraan asli
          yang sangat rapat; nyalakan "Tampilkan semua kotak" untuk melihatnya.
        </Text>
      )}
      {h.areaLain && h.areaLain.total > 0 && (
        <Text size="xs" c="dimmed" data-testid="hit-area-lain">
          Area lain (pembanding, tidak dijumlah): {h.areaLain.total}
          {ringkasPerKelas(h.areaLain.perKelas) ? ` (${ringkasPerKelas(h.areaLain.perKelas)})` : ''}
        </Text>
      )}
      {h.adaPenanda && h.adaGarisMasuk === false && (
        <Text size="xs" c="orange" data-testid="hit-petunjuk-garis-masuk">
          {PETUNJUK_GARIS_MASUK}
        </Text>
      )}
      {h.adaPenanda && (
        <Text size="xs" c="dimmed">
          {dariKotak ? CATATAN_ANTREAN_KOTAK : CATATAN_ANTREAN}
        </Text>
      )}
      {h.adaPenanda && dariKotak && (latar || h.antreanPersen !== null) && (
        <Text size="xs" c="dimmed" data-testid="hit-antrean-latar">
          Antrean % pembanding (latar): {teksAntrean(h.antreanPersen)}
          {latar ? ` · ${latar.teks}` : ''}
        </Text>
      )}
      {latar && !dariKotak && (
        <Text size="xs" c={latar.masalah ? 'orange' : 'dimmed'} data-testid="hit-latar">
          {latar.teks}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        Angka = jumlah kotak/track yang terdeteksi, bukan jumlah kendaraan sebenarnya (bukan ukuran
        akurasi). Angka utama sementara: terlihat di zona dan menunggu.
      </Text>
      {!h.adaPenanda && (
        <Text size="xs" c="dimmed">
          Kamera ini belum punya penanda (garis/zona), jadi hitungan masuk, keluar, dan zona belum
          berarti.
        </Text>
      )}
    </Stack>
  );
}
