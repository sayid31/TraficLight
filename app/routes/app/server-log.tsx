import { Alert, Button, Group, Loader, Paper, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useDebouncedValue, useInterval } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { pageTitle } from '@server/brand';
import { requireAnyRole } from '@server/guard';
import { ROLES } from '@server/permissions';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiInbox } from 'react-icons/fi';
import { DetailLog } from '~/components/server-log/DetailLog';
import { FilterLog } from '~/components/server-log/FilterLog';
import { TabelLog } from '~/components/server-log/TabelLog';
import {
  ambilLog,
  ambilRingkas,
  type BarisLog,
  FILTER_AWAL,
  type FilterLogState,
  GalatLogApi,
  type HalamanLog,
  type RingkasLog,
  unduhLog,
} from '~/lib/server-log/api';

const JEDA_OTOMATIS_MS = 5000;
const JEDA_KETIK_MS = 350;
const LIMIT_HALAMAN = 200;

export function meta() {
  return [{ title: pageTitle('Server log') }];
}

export async function loader({ request }: { request: Request }) {
  // Hanya super-admin; penegakan sebenarnya juga di setiap endpoint /api/app/log-server.
  await requireAnyRole(request, [ROLES.SUPER_ADMIN]);
  return null;
}

const pesanDari = (e: unknown) =>
  e instanceof GalatLogApi ? e.message : 'Gagal memuat log. Coba lagi.';

function Angka({ judul, nilai, warna }: { judul: string; nilai: string; warna?: string }) {
  return (
    <Paper withBorder p="sm" radius="md">
      <Text size="xs" c="dimmed">
        {judul}
      </Text>
      <Text fw={700} size="xl" c={warna}>
        {nilai}
      </Text>
    </Paper>
  );
}

export default function HalamanServerLog() {
  const [filter, setFilter] = useState<FilterLogState>(FILTER_AWAL);
  const [tunda] = useDebouncedValue(filter, JEDA_KETIK_MS);
  const [baris, setBaris] = useState<BarisLog[]>([]);
  const [total, setTotal] = useState(0);
  const [berikutnya, setBerikutnya] = useState<number | null>(null);
  const [ringkas, setRingkas] = useState<RingkasLog | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [lebihLama, setLebihLama] = useState(false);
  const [otomatis, setOtomatis] = useState(false);
  const [mengunduh, setMengunduh] = useState(false);
  const [dipilih, setDipilih] = useState<BarisLog | null>(null);
  // Nomor permintaan terbaru: hasil permintaan lama (mis. filter sudah berubah) dibuang, yang terbaru menang.
  const nomorMuat = useRef(0);
  const sedangMuat = useRef(false);

  const muat = useCallback(async (f: FilterLogState) => {
    const nomor = ++nomorMuat.current;
    sedangMuat.current = true;
    setMemuat(true);
    try {
      const [h, r]: [HalamanLog, RingkasLog] = await Promise.all([
        ambilLog(f, { limit: LIMIT_HALAMAN }),
        ambilRingkas(),
      ]);
      if (nomor !== nomorMuat.current) return;
      setBaris(h.baris);
      setTotal(h.total);
      setBerikutnya(h.sebelumBerikutnya);
      setRingkas(r);
      setGalat(null);
    } catch (e) {
      if (nomor === nomorMuat.current) setGalat(pesanDari(e));
    } finally {
      if (nomor === nomorMuat.current) {
        sedangMuat.current = false;
        setMemuat(false);
      }
    }
  }, []);

  useEffect(() => {
    void muat(tunda);
  }, [tunda, muat]);

  // Tik otomatis tidak menumpuk permintaan; perubahan filter dan tombol Segarkan selalu memulai yang baru.
  const pewaktu = useInterval(() => {
    if (!sedangMuat.current) void muat(tunda);
  }, JEDA_OTOMATIS_MS);
  useEffect(() => {
    if (otomatis) pewaktu.start();
    else pewaktu.stop();
    return pewaktu.stop;
  }, [otomatis, pewaktu.start, pewaktu.stop]);

  async function muatLebihLama() {
    if (berikutnya === null) return;
    setLebihLama(true);
    try {
      const h = await ambilLog(tunda, { limit: LIMIT_HALAMAN, sebelum: berikutnya });
      setBaris((lama) => [...lama, ...h.baris]);
      setBerikutnya(h.sebelumBerikutnya);
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal memuat log lama', message: pesanDari(e) });
    } finally {
      setLebihLama(false);
    }
  }

  async function unduh() {
    setMengunduh(true);
    try {
      const { nama, blob } = await unduhLog(tunda);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nama;
      a.click();
      URL.revokeObjectURL(url);
      notifications.show({ color: 'green', title: 'Log diunduh', message: nama });
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal mengunduh log', message: pesanDari(e) });
    } finally {
      setMengunduh(false);
    }
  }

  const kosong = !memuat && !galat && baris.length === 0;
  const adaFilter = JSON.stringify(filter) !== JSON.stringify(FILTER_AWAL);

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }}>
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={3}>Server log</Title>
          <Text size="sm" c="dimmed">
            Catatan terbaru dari server (disimpan di memori, hilang saat server dimulai ulang).
            Alamat kamera selalu disamarkan.
          </Text>
        </div>
        {memuat && <Loader size="sm" />}
      </Group>

      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="sm">
        <Angka
          judul="Galat 1 jam terakhir"
          nilai={ringkas ? String(ringkas.satuJam.galat) : '-'}
          warna={ringkas && ringkas.satuJam.galat > 0 ? 'red' : undefined}
        />
        <Angka
          judul="Peringatan 1 jam terakhir"
          nilai={ringkas ? String(ringkas.satuJam.peringatan) : '-'}
          warna={ringkas && ringkas.satuJam.peringatan > 0 ? 'yellow.8' : undefined}
        />
        <Angka
          judul="Isi penyimpanan log"
          nilai={ringkas ? `${ringkas.buffer.isi} / ${ringkas.buffer.kapasitas}` : '-'}
        />
        <Angka judul="Cocok dengan filter" nilai={String(total)} />
      </SimpleGrid>

      <FilterLog
        nilai={filter}
        onUbah={setFilter}
        onSegarkan={() => void muat(tunda)}
        menyegarkan={memuat}
        otomatis={otomatis}
        onOtomatis={setOtomatis}
        onUnduh={() => void unduh()}
        mengunduh={mengunduh}
      />

      {galat && (
        <Alert color="red" title="Log tidak bisa dimuat">
          <Group gap="sm" wrap="wrap">
            <Text size="sm">{galat}</Text>
            <Button size="xs" variant="light" onClick={() => void muat(tunda)}>
              Coba lagi
            </Button>
          </Group>
        </Alert>
      )}

      {kosong && (
        <Paper withBorder p="xl" radius="md">
          <Stack align="center" gap="xs">
            <FiInbox size={28} />
            <Text fw={600}>{adaFilter ? 'Tidak ada log yang cocok' : 'Belum ada log'}</Text>
            <Text size="sm" c="dimmed" ta="center">
              {adaFilter
                ? 'Ubah atau atur ulang filter untuk melihat catatan lain.'
                : 'Catatan muncul di sini begitu server mencatat sesuatu. Coba Segarkan.'}
            </Text>
          </Stack>
        </Paper>
      )}

      {baris.length > 0 && <TabelLog baris={baris} onPilih={setDipilih} />}

      {berikutnya !== null && (
        <Group justify="center">
          <Button variant="default" loading={lebihLama} onClick={() => void muatLebihLama()}>
            Muat log lebih lama
          </Button>
        </Group>
      )}

      <DetailLog baris={dipilih} onTutup={() => setDipilih(null)} />
    </Stack>
  );
}
