import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  Progress,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Title,
} from '@mantine/core';
import { pageTitle } from '@server/brand';
import { requireUser } from '@server/guard';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiPause, FiPlay } from 'react-icons/fi';
import { Link } from 'react-router';
import { PilihSimpangPantau } from '~/components/simpang/PilihSimpangPantau';
import {
  ambilRingkasanPantau,
  idBerikutnya,
  type KameraPantau,
  kameraBergilir,
  kameraTampil,
  type RingkasanPantau,
  teksUsia,
} from '~/lib/pantau';
import type { Route } from './+types/pantau';

export function meta() {
  return [{ title: pageTitle('Layar pantau') }];
}

/**
 * Loader hanya guard. Ringkasan diambil di klien lewat `GET /api/app/pantau`: mengimpor `@server/api/pantau`
 * dari rute menarik layanan CCTV berstatus ke module runner Vite/bundel SSR (salinan kedua, `import.meta.dir`
 * tidak ada di sana) sehingga semua halaman SSR rusak.
 */
export async function loader({ request }: Route.LoaderArgs) {
  await requireUser(request);
  return null;
}

const INTERVAL_DETIK = 15;
const JEDA_POLL_MS = 5_000;
const angka = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });

/** Ringkasan dimuat saat halaman dibuka, lalu tiap 5 detik hanya saat tab terlihat. Tidak membuka sesi live. */
function usePantau() {
  const [data, setData] = useState<RingkasanPantau | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  useEffect(() => {
    let batal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const muat = async () => {
      try {
        const d = await ambilRingkasanPantau();
        if (!batal) {
          setData(d);
          setGalat(null);
        }
      } catch (e) {
        if (!batal) setGalat(e instanceof Error ? e.message : 'Ringkasan gagal dimuat.');
      }
    };
    const putaran = async () => {
      if (batal) return;
      if (!document.hidden) await muat();
      if (!batal) timer = setTimeout(putaran, JEDA_POLL_MS);
    };
    const saatTerlihat = () => {
      if (!document.hidden) void muat();
    };
    void muat().then(() => {
      if (!batal) timer = setTimeout(putaran, JEDA_POLL_MS);
    });
    document.addEventListener('visibilitychange', saatTerlihat);
    return () => {
      batal = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', saatTerlihat);
    };
  }, []);
  return { data, galat };
}

function Angka({
  judul,
  nilai,
  catatan,
}: {
  judul: string;
  nilai: number | string | null;
  catatan: ReactNode;
}) {
  const kosong = nilai === null;
  return (
    <div>
      <Text c="dimmed" tt="uppercase" fw={600} size="sm">
        {judul}
      </Text>
      {kosong ? (
        <Text fz={{ base: 28, md: 40 }} fw={700} lh={1.2} c="dimmed">
          Belum tersedia
        </Text>
      ) : (
        <Text fz={{ base: 48, md: 80 }} fw={800} lh={1}>
          {nilai}
        </Text>
      )}
      <Text size="xs" c="dimmed">
        {catatan}
      </Text>
    </div>
  );
}

function BadgeStatus({ k }: { k: KameraPantau }) {
  if (k.jenis === 'rekaman')
    return (
      <Badge variant="light" color="grape">
        Rekaman
      </Badge>
    );
  const s =
    k.status === 'hidup'
      ? { label: 'CCTV hidup', color: 'green' }
      : k.status === 'mati'
        ? { label: 'CCTV mati', color: 'red' }
        : { label: 'Belum diperiksa', color: 'gray' };
  return (
    <Badge variant="light" color={s.color}>
      {s.label}
    </Badge>
  );
}

/**
 * Layar pantau (S6): tab "Simpang" (bawaan; pilih daerah lalu simpang -> `/app/pantau/:simpangId`, live semua
 * kaki) dan tab "Per kamera" (tampilan lama: angka terakhir per kamera bergilir, tanpa video). Tab yang tidak aktif
 * tidak dirender, jadi poll ringkasan per kamera hanya berjalan saat tabnya dibuka.
 */
export default function LayarPantau() {
  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} w="100%">
      <div>
        <Title order={3}>Layar pantau</Title>
        <Text size="sm" c="dimmed">
          Pilih simpang untuk melihat semua kakinya berbarengan, atau lihat angka per kamera.
        </Text>
      </div>
      <Tabs defaultValue="simpang" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="simpang">Simpang</Tabs.Tab>
          <Tabs.Tab value="kamera">Per kamera</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="simpang" pt="md">
          <PilihSimpangPantau />
        </Tabs.Panel>
        <Tabs.Panel value="kamera" pt="md">
          <PantauPerKamera />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}

/** Angka besar per kamera, bergantian antar-kamera yang punya data tiap 15 detik (bisa dijeda). */
function PantauPerKamera() {
  const { data, galat } = usePantau();
  if (data) return <IsiPantau data={data} galat={galat} />;
  return (
    <Stack gap="md" w="100%">
      <Title order={4}>Angka per kamera</Title>
      {galat ? (
        <Alert variant="light" color="red" icon={<FiAlertTriangle />} title="Gagal memuat">
          {galat} Dicoba lagi otomatis.
        </Alert>
      ) : (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Memuat ringkasan…
          </Text>
        </Group>
      )}
    </Stack>
  );
}

function IsiPantau({ data, galat }: { data: RingkasanPantau; galat: string | null }) {
  const giliran = kameraBergilir(data.kamera);
  const giliranRef = useRef(giliran);
  giliranRef.current = giliran;
  const [idTerpilih, setIdTerpilih] = useState<string | null>(null);
  const [jeda, setJeda] = useState(false);
  const [sisa, setSisa] = useState(INTERVAL_DETIK);
  const bisaBergilir = giliran.length > 1;

  useEffect(() => {
    if (jeda || !bisaBergilir) return;
    const t = setInterval(() => {
      setSisa((s) => {
        if (s > 1) return s - 1;
        setIdTerpilih((id) => idBerikutnya(giliranRef.current, id));
        return INTERVAL_DETIK;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [jeda, bisaBergilir]);

  const k = kameraTampil(giliran, idTerpilih);
  const urutan = k ? giliran.findIndex((x) => x.id === k.id) + 1 : 0;
  const tanpaData = data.kamera.length - giliran.length;
  const a = k?.terakhir ?? null;

  return (
    <Stack gap="md" w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div>
          <Title order={4}>Angka per kamera</Title>
          <Text size="sm" c="dimmed">
            Angka terakhir per kamera, bergantian tiap {INTERVAL_DETIK} detik. Tanpa video.
          </Text>
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Button
            size="sm"
            variant="light"
            leftSection={jeda ? <FiPlay /> : <FiPause />}
            onClick={() => setJeda((j) => !j)}
            disabled={!bisaBergilir}
          >
            {jeda ? 'Lanjutkan bergilir' : 'Jeda bergilir'}
          </Button>
          <Button component={Link} to="/app" variant="default" size="sm">
            Keluar dari layar pantau
          </Button>
        </Group>
      </Group>

      {galat && (
        <Alert variant="light" color="red" icon={<FiAlertTriangle />} title="Gagal memperbarui">
          {galat} Angka di bawah mungkin bukan yang terbaru.
        </Alert>
      )}
      {data.daftarGagal && (
        <Alert variant="light" color="yellow" icon={<FiAlertTriangle />}>
          Daftar kamera CCTV gagal dibaca; hanya klip uji yang ditampilkan.
        </Alert>
      )}

      {!k || !a ? (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <Text fw={600}>Belum ada kamera dengan data</Text>
            <Text size="sm" c="dimmed">
              Mulai pantau di halaman kamera untuk merekam angka.
            </Text>
            <Button component={Link} to="/app" variant="light" size="sm" mt="xs">
              Buka daftar kamera
            </Button>
          </Stack>
        </Paper>
      ) : (
        <Paper withBorder radius="md" p={{ base: 'md', md: 'xl' }}>
          <Stack gap="lg">
            <Group justify="space-between" align="flex-start" wrap="wrap">
              <div style={{ minWidth: 0 }}>
                <Text fz={{ base: 20, md: 32 }} fw={700} style={{ overflowWrap: 'anywhere' }}>
                  {k.nama}
                </Text>
                <Text size="sm" c="dimmed">
                  {k.lokasi} · {teksUsia(k.usiaDetik)}
                </Text>
              </div>
              <Group gap="xs" wrap="wrap">
                <BadgeStatus k={k} />
                <Badge variant="light" color={k.sesiAktif ? 'blue' : 'gray'}>
                  {k.sesiAktif ? 'Sesi aktif' : 'Tidak aktif'}
                </Badge>
                <Badge variant="outline" color={k.adaPenanda ? 'teal' : 'gray'}>
                  {k.adaPenanda ? 'Ada penanda' : 'Tanpa penanda'}
                </Badge>
                {!k.terkini && (
                  <Badge variant="filled" color="orange">
                    Tidak terkini
                  </Badge>
                )}
                <Badge variant="outline" color="gray">
                  {urutan} / {giliran.length}
                </Badge>
              </Group>
            </Group>

            {!k.terkini && (
              <Text size="sm" c="orange.7">
                Data lebih tua dari {Math.round(data.ambangTerkiniDetik / 60)} menit: ini angka
                terakhir yang terekam, bukan keadaan sekarang.
              </Text>
            )}

            <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="xl">
              <Angka
                judul="Antrean"
                nilai={
                  (a.antreanKotakPersen ?? a.antreanPersen) === null
                    ? null
                    : `${angka.format((a.antreanKotakPersen ?? a.antreanPersen) as number)}%`
                }
                catatan={
                  a.antreanKotakPersen !== null && a.antreanKotakPersen !== undefined
                    ? 'Persen pita yang terisi kotak (tanpa latar), bukan meter.'
                    : 'Persen pita antrean (dari latar), bukan meter.'
                }
              />
              {a.antreanIo !== null && a.antreanIo !== undefined ? (
                <Angka
                  judul="Antrean (masuk − keluar)"
                  nilai={angka.format(a.antreanIo)}
                  catatan={`Hitungan kotak lewat garis, bukan akurasi. Terlihat di zona: ${angka.format(a.totalDiZona)}.`}
                />
              ) : (
                <Angka
                  judul="Di zona"
                  nilai={angka.format(a.totalDiZona)}
                  catatan="Jumlah kotak terdeteksi, bukan jumlah sebenarnya."
                />
              )}
              <Angka
                judul={`Masuk / keluar (${data.jendelaArusMenit} mnt)`}
                nilai={`${a.masuk5Menit} / ${a.keluar5Menit}`}
                catatan={`Lewat garis, ${data.jendelaArusMenit} menit sampai sampel terakhir.`}
              />
              <Angka
                judul="Menunggu"
                nilai={angka.format(a.menunggu)}
                catatan="Kotak yang diam di zona, bukan akurasi."
              />
            </SimpleGrid>

            {a.resolusi === 'menit' && (
              <Text size="xs" c="dimmed">
                Data per detik sudah dibersihkan; angka di atas rata-rata per menit.
              </Text>
            )}

            <Progress
              value={jeda || !bisaBergilir ? 100 : ((INTERVAL_DETIK - sisa) / INTERVAL_DETIK) * 100}
              size="xs"
              color={jeda || !bisaBergilir ? 'gray' : 'blue'}
              aria-label="Waktu sampai kamera berikutnya"
            />
          </Stack>
        </Paper>
      )}

      {tanpaData > 0 && (
        <Text size="xs" c="dimmed">
          {tanpaData} kamera belum punya data dan tidak ikut bergilir.
        </Text>
      )}
    </Stack>
  );
}
