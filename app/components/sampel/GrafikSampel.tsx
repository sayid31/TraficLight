/**
 * Grafik angka tersimpan (antrean % pita dan total di zona) dari GET /api/app/kamera/:id/sampel.
 * SVG ringan sendiri (tanpa pustaka grafik). Hanya angka; tanpa gambar/video.
 */
import { Alert, Group, Loader, Paper, SegmentedControl, Stack, Text, Title } from '@mantine/core';
import { useCallback, useEffect, useState } from 'react';

type Rentang = '10m' | '1h' | '24h';

interface Titik {
  t: number;
  antrean: number | null;
  antreanMaks: number | null;
  total: number;
  masuk: number;
  keluar: number;
  menunggu: number;
  /** Antrean input-output; tidak ada/null pada data lama atau kamera tanpa garis masuk. */
  antreanIo?: number | null;
  /** Antrean % dari kotak (utama sejak 1 Des 2026); `antrean` = dari latar (pembanding, data lama). */
  antreanKotak?: number | null;
}

interface Deret {
  kameraId: string;
  rentang: Rentang;
  resolusi: 'detik' | 'menit';
  sumber: Array<'cctv' | 'rekaman'>;
  adaPenanda: boolean | null;
  titik: Titik[];
}

const ID_REKAMAN = 'klip-uji';
const RENTANG_MS: Record<Rentang, number> = { '10m': 600_000, '1h': 3_600_000, '24h': 86_400_000 };
const JEDA_MS: Record<Rentang, number> = { '10m': 5_000, '1h': 30_000, '24h': 60_000 };

async function ambilDeret(id: string, rentang: Rentang): Promise<Deret> {
  const res = await fetch(`/api/app/kamera/${encodeURIComponent(id)}/sampel?rentang=${rentang}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) {
    let pesan = 'Data angka gagal dimuat.';
    try {
      pesan = ((await res.json()) as { error?: string }).error ?? pesan;
    } catch {
      /* abaikan */
    }
    throw new Error(pesan);
  }
  return (await res.json()) as Deret;
}

const jam = (ms: number, detik: boolean) =>
  new Date(ms).toLocaleTimeString('id-ID', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    ...(detik ? { second: '2-digit' } : {}),
  });

function GrafikGaris(p: {
  judul: string;
  satuan: string;
  titik: Array<{ t: number; v: number | null }>;
  dari: number;
  sampai: number;
  langkahMs: number;
  maksTetap?: number;
  warna: string;
  detik: boolean;
}) {
  const W = 600;
  const H = 140;
  const KIRI = 36;
  const BAWAH = 18;
  const ada = p.titik.filter((x) => x.v !== null) as Array<{ t: number; v: number }>;
  const maksData = ada.reduce((m, x) => Math.max(m, x.v), 0);
  const maks = p.maksTetap ?? Math.max(1, Math.ceil(maksData * 1.1));
  const x = (t: number) => KIRI + ((t - p.dari) / Math.max(1, p.sampai - p.dari)) * (W - KIRI - 4);
  const y = (v: number) => 4 + (1 - Math.min(v, maks) / maks) * (H - BAWAH - 8);
  // Garis diputus bila ada celah > 3 langkah (sesi berhenti) atau nilai kosong.
  let d = '';
  let lalu: number | null = null;
  for (const q of p.titik) {
    if (q.v === null) {
      lalu = null;
      continue;
    }
    const sambung = lalu !== null && q.t - lalu <= p.langkahMs * 3;
    d += `${sambung ? 'L' : 'M'}${x(q.t).toFixed(1)},${y(q.v).toFixed(1)} `;
    lalu = q.t;
  }
  const terakhir = ada[ada.length - 1];
  return (
    <Stack gap={4}>
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm" fw={600}>
          {p.judul}
        </Text>
        <Text size="xs" c="dimmed">
          {terakhir ? `Terakhir: ${terakhir.v}${p.satuan}` : 'Belum ada nilai'}
        </Text>
      </Group>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`${p.judul}, maksimum ${maks}${p.satuan}`}
        style={{ display: 'block', maxHeight: 220 }}
      >
        <line
          x1={KIRI}
          x2={W - 4}
          y1={y(0)}
          y2={y(0)}
          stroke="var(--mantine-color-default-border)"
        />
        <line
          x1={KIRI}
          x2={W - 4}
          y1={y(maks)}
          y2={y(maks)}
          stroke="var(--mantine-color-default-border)"
          strokeDasharray="3 3"
        />
        <text
          x={KIRI - 4}
          y={y(maks) + 4}
          fontSize="10"
          textAnchor="end"
          fill="var(--mantine-color-dimmed)"
        >
          {maks}
        </text>
        <text
          x={KIRI - 4}
          y={y(0) + 4}
          fontSize="10"
          textAnchor="end"
          fill="var(--mantine-color-dimmed)"
        >
          0
        </text>
        <text x={KIRI} y={H - 4} fontSize="10" fill="var(--mantine-color-dimmed)">
          {jam(p.dari, p.detik)}
        </text>
        <text x={W - 4} y={H - 4} fontSize="10" textAnchor="end" fill="var(--mantine-color-dimmed)">
          {jam(p.sampai, p.detik)}
        </text>
        <path
          d={d}
          fill="none"
          stroke={p.warna}
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
        />
      </svg>
    </Stack>
  );
}

export function GrafikSampel({
  kameraId,
  bolehRekaman,
  tanpaBingkai = false,
}: {
  kameraId: string;
  bolehRekaman: boolean;
  /** true bila sudah berada di dalam kartu/accordion (menghindari batas ganda). */
  tanpaBingkai?: boolean;
}) {
  const [rentang, setRentang] = useState<Rentang>('10m');
  const [pilihSumber, setPilihSumber] = useState<'kamera' | 'rekaman'>('kamera');
  const [deret, setDeret] = useState<Deret | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sekarang, setSekarang] = useState(() => Date.now());
  const id = bolehRekaman && pilihSumber === 'rekaman' ? ID_REKAMAN : kameraId;

  const muat = useCallback(async () => {
    try {
      const d = await ambilDeret(id, rentang);
      setDeret(d);
      setSekarang(Date.now());
      setGalat(null);
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Data angka gagal dimuat.');
    }
  }, [id, rentang]);

  useEffect(() => {
    setDeret(null);
    let batal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const putaran = async () => {
      if (batal) return;
      if (typeof document === 'undefined' || !document.hidden) await muat();
      if (!batal) timer = setTimeout(putaran, JEDA_MS[rentang]);
    };
    void putaran();
    return () => {
      batal = true;
      if (timer) clearTimeout(timer);
    };
  }, [muat, rentang]);

  const titik = deret?.titik ?? [];
  const detik = deret?.resolusi === 'detik';
  const langkah = detik ? 1000 : 60_000;
  const dari = sekarang - RENTANG_MS[rentang];
  const masuk = titik.reduce((n, q) => n + q.masuk, 0);
  const keluar = titik.reduce((n, q) => n + q.keluar, 0);
  const tanpaPenanda = deret?.adaPenanda === false;
  // Antrean masuk - keluar dipakai bila ada (27 Nov 2026); selain itu total di zona (angka lama).
  const adaKotak = titik.some((q) => q.antreanKotak !== null && q.antreanKotak !== undefined);
  const adaIo = titik.some((q) => q.antreanIo !== null && q.antreanIo !== undefined);

  return (
    <Paper
      withBorder={!tanpaBingkai}
      radius="md"
      p={tanpaBingkai ? 0 : { base: 'sm', md: 'md' }}
      bg={tanpaBingkai ? 'transparent' : undefined}
    >
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap" gap="xs">
          <div style={{ minWidth: 0 }}>
            <Title order={5}>Angka tersimpan</Title>
            <Text size="xs" c="dimmed">
              {detik ? 'Per detik' : 'Rata-rata per menit'}
              {deret?.sumber.includes('rekaman') ? ' · dari rekaman uji' : ''}
            </Text>
          </div>
          <Group gap="xs" wrap="wrap">
            {bolehRekaman && (
              <SegmentedControl
                size="xs"
                value={pilihSumber}
                onChange={(v) => setPilihSumber(v as 'kamera' | 'rekaman')}
                data={[
                  { value: 'kamera', label: 'Kamera ini' },
                  { value: 'rekaman', label: 'Rekaman uji' },
                ]}
              />
            )}
            <SegmentedControl
              size="xs"
              value={rentang}
              onChange={(v) => setRentang(v as Rentang)}
              data={[
                { value: '10m', label: '10 m' },
                { value: '1h', label: '1 j' },
                { value: '24h', label: '24 j' },
              ]}
            />
          </Group>
        </Group>

        {galat && (
          <Alert color="red" title="Data angka gagal dimuat">
            {galat}
          </Alert>
        )}

        {!deret && !galat && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm">Memuat angka...</Text>
          </Group>
        )}

        {deret && titik.length === 0 && (
          <Stack align="center" gap={4} ta="center" py="md">
            <Text fw={600}>Belum ada data</Text>
            <Text size="sm" c="dimmed" maw={420}>
              Belum ada data; mulai pantau untuk merekam angka.
            </Text>
          </Stack>
        )}

        {deret && titik.length > 0 && (
          <>
            <GrafikGaris
              judul={adaKotak ? 'Antrean (% pita, dari kotak)' : 'Antrean (% pita, dari latar)'}
              satuan="%"
              titik={titik.map((q) => ({
                t: q.t,
                v: adaKotak ? (q.antreanKotak ?? null) : q.antrean,
              }))}
              dari={dari}
              sampai={sekarang}
              langkahMs={langkah}
              maksTetap={100}
              warna="var(--mantine-color-orange-6)"
              detik={detik}
            />
            <GrafikGaris
              judul={
                adaIo
                  ? 'Antrean masuk − keluar (jumlah kotak)'
                  : tanpaPenanda
                    ? 'Jumlah kotak di frame'
                    : 'Total di zona (jumlah kotak)'
              }
              satuan=""
              titik={titik.map((q) => ({ t: q.t, v: adaIo ? (q.antreanIo ?? null) : q.total }))}
              dari={dari}
              sampai={sekarang}
              langkahMs={langkah}
              warna="var(--mantine-color-blue-6)"
              detik={detik}
            />
            <Text size="xs" c="dimmed">
              Dalam rentang ini: masuk {masuk}, keluar {keluar}.
            </Text>
          </>
        )}

        <Text size="xs" c="dimmed">
          Antrean % = persen pita zona antrean yang terisi
          {adaKotak ? ' kotak kendaraan (tanpa latar)' : ' (dari gambar latar; data lama)'}, bukan
          meter. Total = jumlah kotak yang terdeteksi, bukan jumlah kendaraan sebenarnya (akurasi
          belum diukur).
          {adaIo
            ? ' Antrean masuk − keluar = kotak yang masuk zona (garis masuk, sisi zona, atau muncul dekat tepi masuk) dikurangi yang melintasi garis berhenti, mulai dari nilai awal.'
            : ''}
          {tanpaPenanda
            ? ' Kamera ini belum punya penanda, jadi angka = semua kotak di frame.'
            : ''}
        </Text>
      </Stack>
    </Paper>
  );
}
