/** Hasil banding GT vs mesin (dashboard): tabel menit x jenis, ringkasan, kejadian tidak cocok. Indikatif. */
import {
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { bacaBanding, mulaiBanding, pesanGalatGt } from '~/lib/hitung/api';
import { hitungKategori, menitBanding, ringkasBanding } from '~/lib/hitung/banding';
import { formatWaktu } from '~/lib/hitung/pintasan';
import {
  type HasilBanding as Hasil,
  JENIS,
  LABEL_TIPE,
  type SelAntre,
  type SelBanding,
} from '~/lib/hitung/tipe';

const JEDA_POLLING_MS = 2000;
const STRIDE_LIVE = 5;

const fmt = (n: number | null, d = 2) => (n === null ? '-' : n.toFixed(d).replace('.', ','));

export function HasilBanding({ klip, sid, bisa }: { klip: string; sid: string; bisa: boolean }) {
  const [hasil, setHasil] = useState<Hasil | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [mulai, setMulai] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hidup = useRef(true);
  const gagal = useRef(0);

  /** Muat sekali; ulang tiap 2 dtk selama berjalan. Galat muat diulang 3 kali baru ditampilkan. */
  const putar = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    try {
      const h = await bacaBanding(klip, sid);
      if (!hidup.current) return;
      gagal.current = 0;
      setHasil(h);
      setGalat(null);
      if (h?.keadaan === 'berjalan')
        timer.current = setTimeout(() => void putar(), JEDA_POLLING_MS);
    } catch (e) {
      if (!hidup.current) return;
      gagal.current += 1;
      if (gagal.current >= 3) setGalat(pesanGalatGt(e));
      else timer.current = setTimeout(() => void putar(), JEDA_POLLING_MS);
    }
  }, [klip, sid]);

  useEffect(() => {
    hidup.current = true;
    void putar();
    return () => {
      hidup.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [putar]);

  const jalankan = async () => {
    setMulai(true);
    try {
      await mulaiBanding(klip, sid);
      setGalat(null);
      gagal.current = 0;
      await putar();
    } catch (e) {
      setGalat(pesanGalatGt(e));
    } finally {
      setMulai(false);
    }
  };

  const tabel = hasil?.tabel ?? [];
  const r = ringkasBanding(tabel);
  const kat = hasil ? hitungKategori(hasil) : null;
  const menit = menitBanding(tabel);
  const sel = (m: number, j: string) => {
    const s = tabel.filter((x) => x.menit === m && x.jenis === j);
    return {
      gt: s.reduce((a, x) => a + x.gt, 0),
      mesin: s.reduce((a, x) => a + x.mesin, 0),
    };
  };
  const warna = (d: number) => (d === 0 ? undefined : d > 0 ? 'orange' : 'red');

  return (
    <Stack gap="sm">
      <Group gap="sm">
        <Button
          onClick={jalankan}
          loading={mulai || hasil?.keadaan === 'berjalan'}
          disabled={!bisa}
        >
          {hasil ? 'Jalankan banding ulang' : 'Jalankan banding dengan dashboard'}
        </Button>
        {!bisa && (
          <Text size="xs" c="dimmed">
            Selesaikan sesi lebih dulu.
          </Text>
        )}
      </Group>
      {galat && <Alert color="red">{galat}</Alert>}
      {hasil?.keadaan === 'berjalan' && (
        <Progress value={Math.round((hasil.progres ?? 0) * 100)} animated />
      )}
      {hasil?.keadaan === 'gagal' && (
        <Alert color="red" title="Banding gagal">
          {hasil.pesan ?? hasil.kode ?? 'Coba lagi.'}
        </Alert>
      )}
      {hasil?.keadaan === 'selesai' && (
        <>
          {(hasil.peringatan ?? []).map((w) => (
            <Alert key={w} color="orange">
              {w}
            </Alert>
          ))}
          {hasil.catatan && <Alert color="gray">{hasil.catatan}</Alert>}
          <Alert color="yellow" title="Indikatif">
            Pemutaran ulang memakai stride tetap{hasil.stride ? ` ${hasil.stride}` : ''} sedangkan
            live berjalan ±{STRIDE_LIVE} fps, jadi angka bisa berbeda dari live. Toleransi
            pencocokan ±2 dtk dan jeda reaksi klik bias hasil per kejadian. Tidak ada klaim
            penyebab.
          </Alert>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <Ringkas judul="Total GT" nilai={String(r.totalGt)} />
            <Ringkas judul="Total mesin" nilai={String(r.totalMesin)} />
            <Ringkas judul="Rasio mesin/GT" nilai={fmt(r.rasio)} />
            <Ringkas judul="MAE per sel" nilai={fmt(r.mae)} />
          </SimpleGrid>
          {kat && (
            <Group gap="xs">
              <Badge color="green" variant="light">
                cocok {kat.cocok}
              </Badge>
              <Badge color="red" variant="light">
                hilang {kat.hilang}
              </Badge>
              <Badge color="orange" variant="light">
                lebih {kat.lebih}
              </Badge>
              <Badge color="grape" variant="light">
                salah jenis {kat.salah_jenis}
              </Badge>
              {hasil.medianSelisih != null && (
                <Badge color="gray" variant="light">
                  median selisih waktu {fmt(hasil.medianSelisih, 1)} dtk
                </Badge>
              )}
            </Group>
          )}
          <Box visibleFrom="sm" style={{ overflowX: 'auto' }}>
            <TabelMenit menit={menit} sel={sel} warna={warna} />
          </Box>
          <Stack gap="xs" hiddenFrom="sm">
            {menit.map((m) => (
              <Paper key={m} withBorder p="xs" radius="md">
                <Text size="sm" fw={600}>
                  Menit {m}
                </Text>
                {JENIS.map((j) => {
                  const s = sel(m, j);
                  if (s.gt === 0 && s.mesin === 0) return null;
                  return (
                    <Text key={j} size="sm">
                      {j}: GT {s.gt}, mesin {s.mesin},{' '}
                      <Text span c={warna(s.mesin - s.gt)}>
                        selisih {s.mesin - s.gt}
                      </Text>
                    </Text>
                  );
                })}
              </Paper>
            ))}
          </Stack>
          <TabelAntre antre={hasil.antre ?? []} />
          <DaftarTidakCocok hasil={hasil} />
        </>
      )}
    </Stack>
  );
}

function Ringkas({ judul, nilai }: { judul: string; nilai: string }) {
  return (
    <Paper withBorder p="xs" radius="md">
      <Text size="xs" c="dimmed">
        {judul}
      </Text>
      <Text fw={700} size="lg">
        {nilai}
      </Text>
    </Paper>
  );
}

function TabelMenit({
  menit,
  sel,
  warna,
}: {
  menit: number[];
  sel: (m: number, j: string) => { gt: number; mesin: number };
  warna: (d: number) => string | undefined;
}) {
  return (
    <Table withTableBorder verticalSpacing={2} horizontalSpacing="xs" fz="sm">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Menit</Table.Th>
          {JENIS.map((j) => (
            <Table.Th key={j} ta="right">
              {j}
              <Text span size="xs" c="dimmed" display="block">
                GT / mesin / selisih
              </Text>
            </Table.Th>
          ))}
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {menit.map((m) => (
          <Table.Tr key={m}>
            <Table.Td>{m}</Table.Td>
            {JENIS.map((j) => {
              const s = sel(m, j);
              const d = s.mesin - s.gt;
              return (
                <Table.Td key={j} ta="right">
                  {s.gt} / {s.mesin} /{' '}
                  <Text span c={warna(d)} fw={d === 0 ? 400 : 700}>
                    {d > 0 ? `+${d}` : d}
                  </Text>
                </Table.Td>
              );
            })}
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function TabelAntre({ antre }: { antre: SelAntre[] }) {
  const baris = antre.filter((a) => a.gt > 0 || a.mesin > 0);
  const menit = [...new Set(baris.map((a) => a.menit))].sort((x, y) => x - y);
  if (menit.length === 0) return <Text size="sm">Tidak ada antrean yang bisa dibandingkan.</Text>;
  return (
    <Paper withBorder p="xs" radius="md">
      <Text size="xs" c="dimmed" mb={4}>
        Antrean detik ke-30 (GT / mesin)
      </Text>
      <Box style={{ overflowX: 'auto' }}>
        <Table withTableBorder verticalSpacing={2} horizontalSpacing="xs" fz="sm">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Menit</Table.Th>
              {JENIS.map((j) => (
                <Table.Th key={j} ta="right">
                  {j}
                </Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {menit.map((m) => (
              <Table.Tr key={m}>
                <Table.Td>{m}</Table.Td>
                {JENIS.map((j) => {
                  const a = baris.find((x) => x.menit === m && x.jenis === j);
                  return (
                    <Table.Td key={j} ta="right">
                      {a ? `${a.gt} / ${a.mesin}` : '-'}
                    </Table.Td>
                  );
                })}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Box>
    </Paper>
  );
}

function DaftarTidakCocok({ hasil }: { hasil: Hasil }) {
  const salah = hasil.kejadian.filter((k) => k.kategori !== 'cocok');
  if (salah.length === 0) return <Text size="sm">Semua kejadian cocok.</Text>;
  return (
    <Paper withBorder p="xs" radius="md">
      <Text size="xs" c="dimmed" mb={4}>
        Kejadian tidak cocok ({salah.length}; ditampilkan maks 200)
      </Text>
      <Stack gap={2}>
        {salah.slice(0, 200).map((k, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: daftar statis hasil server
          <Text key={i} size="sm">
            {formatWaktu(k.t)} · {k.jenis} · {LABEL_TIPE[k.tipe]} ·{' '}
            {k.kategori === 'hilang'
              ? 'tidak terhitung mesin'
              : k.kategori === 'lebih'
                ? 'mesin menghitung lebih'
                : 'salah jenis'}
            {k.kategori === 'salah_jenis' && k.jenisMesin ? ` (mesin: ${k.jenisMesin})` : ''}
            {k.alasan ? ` (${k.alasan})` : ''}
          </Text>
        ))}
      </Stack>
    </Paper>
  );
}

export type { SelBanding };
