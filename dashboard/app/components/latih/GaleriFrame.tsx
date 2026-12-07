import {
  AspectRatio,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Image,
  Loader,
  Modal,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useState } from 'react';
import { FiEdit3, FiImage, FiTrash2 } from 'react-icons/fi';
import { Link } from 'react-router';
import { useDaftarCctv } from '~/lib/cctv/pakai-daftar';
import { urlEditorLabel } from '~/lib/label/tautan';
import {
  ambilGaleriKlip,
  GalatLatihApi,
  GalatRasioAcuan,
  type GaleriKlip,
  hapusFramePilih,
  type InfoFrame,
  type ItemFrame,
  jadikanAcuan,
  pesanGalat,
  teksUkuran,
  urlGambarFrame,
} from '~/lib/latih/api';

const pesanDari = (e: unknown) => (e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'));

const WARNA_STATUS = { belum: 'gray', sudah: 'green', kosong: 'blue' } as const;
const statusFrame = (f: ItemFrame): 'belum' | 'sudah' | 'kosong' =>
  f.status ?? (f.berlabel ? 'sudah' : 'belum');

interface Props {
  info: InfoFrame | null;
  /** true bila ada tugas latih yang berjalan (server menolak hapus saat itu). */
  sibuk: boolean;
  onUbah: () => void;
}

/** Bagian galeri: thumbnail frame per klip, pilih banyak, hapus, lihat penuh, jadikan gambar acuan penanda. */
export function GaleriFrame({ info, sibuk, onUbah }: Props) {
  const klipAda = (info?.klip ?? []).filter((k) => k.jumlah > 0 || k.berlabel > 0);
  const [klip, setKlip] = useState<string | null>(null);
  const [galeri, setGaleri] = useState<GaleriKlip | null>(null);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [terpilih, setTerpilih] = useState<Set<string>>(new Set());
  const [lihat, setLihat] = useState<ItemFrame | null>(null);
  const [menghapus, setMenghapus] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const ponsel = useMediaQuery('(max-width: 48em)');
  const { daftar: daftarCctv } = useDaftarCctv();
  const [kameraPilih, setKameraPilih] = useState<string | null>(null);
  const kameraTujuan = kameraPilih ?? galeri?.kameraId ?? null;
  const opsiKamera = (daftarCctv?.kamera ?? []).map((k) => ({
    value: k.id,
    label: `${k.lokasi} - ${k.nama}`,
  }));
  // kamera dari meta klip yang tidak ada di daftar tetap tampil sebagai pilihan
  if (galeri?.kameraId && !opsiKamera.some((o) => o.value === galeri.kameraId))
    opsiKamera.unshift({ value: galeri.kameraId, label: galeri.kameraId });

  const muat = useCallback(async (k: string) => {
    setMemuat(true);
    try {
      setGaleri(await ambilGaleriKlip(k));
      setGalat(null);
    } catch (e) {
      setGalat(pesanDari(e));
      setGaleri(null);
    } finally {
      setMemuat(false);
    }
  }, []);

  // Pilih klip pertama bila belum ada, atau bila klip terpilih sudah tidak punya frame.
  const pertama = klipAda[0]?.nama ?? null;
  const masihAda = klip !== null && klipAda.some((k) => k.nama === klip);
  useEffect(() => {
    if (!masihAda) {
      setKlip(pertama);
      setTerpilih(new Set());
      if (pertama === null) setGaleri(null);
    }
  }, [masihAda, pertama]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: muat ulang saat jumlah frame/label di induk berubah
  useEffect(() => {
    if (klip) void muat(klip);
  }, [klip, muat, info?.totalFrame, info?.totalBerlabel]);

  const frame = galeri?.frame ?? [];

  const alihkan = (nama: string) =>
    setTerpilih((lama) => {
      const baru = new Set(lama);
      if (baru.has(nama)) baru.delete(nama);
      else baru.add(nama);
      return baru;
    });

  const jalankanHapus = async (nama: string[]) => {
    if (!klip) return;
    setMenghapus(true);
    try {
      const r = await hapusFramePilih(klip, nama);
      notifications.show({
        color: 'green',
        title: 'Frame dihapus',
        message: `${r.dihapus} frame dihapus${r.berlabel > 0 ? `, termasuk ${r.berlabel} yang berlabel (label ikut dihapus)` : ''}.`,
      });
      setTerpilih(new Set());
      setLihat(null);
      await muat(klip);
      onUbah();
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal menghapus frame', message: pesanDari(e) });
    } finally {
      setMenghapus(false);
    }
  };

  const konfirmasiHapus = (nama: string[]) => {
    const adaBerlabel = frame.some((f) => nama.includes(f.nama) && f.berlabel);
    modals.openConfirmModal({
      title: nama.length === 1 ? 'Hapus frame?' : `Hapus ${nama.length} frame?`,
      children: (
        <Stack gap="xs">
          <Text size="sm">
            {nama.length === 1 ? 'Frame ini' : `${nama.length} frame ini`} dihapus permanen dari
            komputer server dan tidak bisa dikembalikan.
          </Text>
          {adaBerlabel ? (
            <Text size="sm" c="red">
              Ada frame yang sudah berlabel: gambar dan labelnya di dataset ikut dihapus.
            </Text>
          ) : null}
        </Stack>
      ),
      labels: { confirm: 'Hapus Frame', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void jalankanHapus(nama),
    });
  };

  const simpanAcuan = async (f: ItemFrame, paksa: boolean) => {
    if (!klip) return;
    setMenyimpan(true);
    try {
      const r = await jadikanAcuan(klip, f.nama, {
        ...(kameraTujuan ? { kameraId: kameraTujuan } : {}),
        paksa,
      });
      notifications.show({
        color: 'green',
        title: 'Gambar acuan diganti',
        message: `Kamera ${r.kameraId} kini memakai frame ini (${r.lebar}x${r.tinggi}). Buka editor penanda untuk melihatnya.`,
      });
      setLihat(null);
    } catch (e) {
      if (e instanceof GalatRasioAcuan) {
        const b = e.pembanding;
        modals.openConfirmModal({
          title: 'Ukuran frame berbeda',
          children: (
            <Stack gap="xs">
              <Text size="sm">
                Frame ini {e.frame.lebar}x{e.frame.tinggi}, sedangkan{' '}
                {b.sumber === 'penanda' ? 'penanda yang tersimpan' : 'gambar acuan lama'} memakai{' '}
                {b.lebar}x{b.tinggi}. Rasio aspeknya berbeda.
              </Text>
              <Text size="sm" c="red">
                Bila tetap disimpan, garis dan zona penanda bisa bergeser dari posisi sebenarnya.
                Periksa dan perbaiki penanda sesudahnya.
              </Text>
            </Stack>
          ),
          labels: { confirm: 'Tetap Simpan', cancel: 'Batal' },
          confirmProps: { color: 'red' },
          onConfirm: () => void simpanAcuan(f, true),
        });
      } else {
        notifications.show({
          color: 'red',
          title: 'Gagal menjadikan gambar acuan',
          message: pesanDari(e),
        });
      }
    } finally {
      setMenyimpan(false);
    }
  };

  const konfirmasiAcuan = (f: ItemFrame) =>
    modals.openConfirmModal({
      title: 'Jadikan gambar acuan?',
      children: (
        <Text size="sm">
          Gambar acuan lama kamera {kameraTujuan ?? 'ini'} akan diganti dengan frame ini. Editor
          penanda memakai gambar ini sebagai latar.
        </Text>
      ),
      labels: { confirm: 'Jadikan Gambar Acuan', cancel: 'Batal' },
      onConfirm: () => void simpanAcuan(f, false),
    });

  if (klipAda.length === 0)
    return (
      <Paper withBorder p="md" radius="md">
        <Group gap="xs">
          <FiImage aria-hidden />
          <Text size="sm" c="dimmed">
            Belum ada frame. Ambil frame dari klip di bagian 2, lalu frame tampil di sini.
          </Text>
        </Group>
      </Paper>
    );

  const alasanHapus = sibuk ? 'Ada tugas latih yang berjalan. Tunggu sampai selesai.' : null;

  return (
    <Stack gap="sm">
      <Select
        label="Klip"
        data={klipAda.map((k) => ({
          value: k.nama,
          label: `${k.nama} (${Math.max(k.jumlah, k.berlabel)} frame)`,
        }))}
        value={klip}
        onChange={(v) => {
          setKlip(v);
          setKameraPilih(null);
          setTerpilih(new Set());
        }}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
      />
      <Group justify="space-between" align="center" wrap="wrap" gap="xs">
        <Group gap={6} wrap="wrap">
          {galeri?.gt ? (
            <Badge color="grape" variant="light">
              Hitungan manual (hanya test)
            </Badge>
          ) : null}
          <Text size="xs" c="dimmed">
            {frame.length} frame
            {galeri?.kameraId ? `, kamera ${galeri.kameraId}` : ''}. Nomor frame bukan waktu video.
          </Text>
        </Group>
        <Group gap="xs" wrap="wrap">
          <Button
            variant="default"
            size="xs"
            onClick={() => setTerpilih(new Set(frame.map((f) => f.nama)))}
            disabled={frame.length === 0}
          >
            Pilih Semua
          </Button>
          <Button
            variant="default"
            size="xs"
            onClick={() => setTerpilih(new Set())}
            disabled={terpilih.size === 0}
          >
            Kosongkan Pilihan
          </Button>
          <Tooltip label={alasanHapus} disabled={!alasanHapus}>
            <Box>
              <Button
                color="red"
                size="xs"
                leftSection={<FiTrash2 aria-hidden />}
                loading={menghapus}
                disabled={terpilih.size === 0 || sibuk}
                onClick={() => konfirmasiHapus([...terpilih])}
              >
                Hapus Terpilih ({terpilih.size})
              </Button>
            </Box>
          </Tooltip>
        </Group>
      </Group>
      {galat ? (
        <Text size="sm" c="red">
          {galat}
        </Text>
      ) : null}
      {memuat && !galeri ? (
        <Group justify="center" p="md">
          <Loader size="sm" />
        </Group>
      ) : frame.length === 0 && !galat ? (
        <Text size="sm" c="dimmed">
          Klip ini tidak punya frame lagi.
        </Text>
      ) : (
        <SimpleGrid cols={{ base: 2, sm: 3, md: 4 }} spacing="xs">
          {frame.map((f) => (
            <Paper key={f.nama} withBorder p={6} radius="md">
              <Stack gap={4}>
                <AspectRatio ratio={16 / 9}>
                  <button
                    type="button"
                    onClick={() => setLihat(f)}
                    aria-label={`Lihat frame ${f.nomor}`}
                    style={{ padding: 0, border: 0, background: 'transparent', cursor: 'pointer' }}
                  >
                    <Image
                      src={urlGambarFrame(galeri?.klip ?? '', f.nama, true)}
                      alt={`Frame ${f.nomor}`}
                      loading="lazy"
                      fit="cover"
                      radius="sm"
                      fallbackSrc="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
                    />
                  </button>
                </AspectRatio>
                <Group justify="space-between" wrap="nowrap" gap={4}>
                  <Checkbox
                    size="xs"
                    checked={terpilih.has(f.nama)}
                    onChange={() => alihkan(f.nama)}
                    label={`Frame ${f.nomor}`}
                    aria-label={`Pilih frame ${f.nomor}`}
                  />
                  <Group gap={2} wrap="nowrap">
                    {galeri?.gt ? (
                      <Badge size="xs" color="grape" variant="filled">
                        GT
                      </Badge>
                    ) : null}
                    <Badge size="xs" color={WARNA_STATUS[statusFrame(f)]} variant="light">
                      {statusFrame(f)}
                    </Badge>
                  </Group>
                </Group>
              </Stack>
            </Paper>
          ))}
        </SimpleGrid>
      )}
      <Modal
        opened={lihat !== null}
        onClose={() => setLihat(null)}
        title={lihat ? `Frame ${lihat.nomor} (${teksUkuran(lihat.ukuranByte)})` : ''}
        size="xl"
        fullScreen={Boolean(ponsel)}
      >
        {lihat && galeri ? (
          <Stack gap="sm">
            <Image
              src={urlGambarFrame(galeri.klip, lihat.nama)}
              alt={`Frame ${lihat.nomor}`}
              fit="contain"
              mah="70vh"
            />
            <Group gap="xs" wrap="wrap" justify="flex-end">
              <Select
                size="sm"
                aria-label="Kamera tujuan gambar acuan"
                placeholder="Pilih kamera tujuan"
                data={opsiKamera}
                value={kameraTujuan}
                onChange={setKameraPilih}
                searchable
                allowDeselect={false}
                comboboxProps={{ withinPortal: true }}
                w={{ base: '100%', sm: 260 }}
              />
              <Tooltip label="Pilih kamera tujuan dulu." disabled={kameraTujuan !== null}>
                <Box>
                  <Button
                    loading={menyimpan}
                    disabled={kameraTujuan === null}
                    onClick={() => konfirmasiAcuan(lihat)}
                  >
                    Jadikan Gambar Acuan
                  </Button>
                </Box>
              </Tooltip>
              {galeri ? (
                <Button
                  component={Link}
                  to={urlEditorLabel(galeri.klip, galeri.kameraId, lihat.nama)}
                  variant="light"
                  leftSection={<FiEdit3 aria-hidden />}
                >
                  Label frame ini
                </Button>
              ) : null}
              <Tooltip label={alasanHapus} disabled={!alasanHapus}>
                <Box>
                  <Button
                    color="red"
                    variant="light"
                    leftSection={<FiTrash2 aria-hidden />}
                    loading={menghapus}
                    disabled={sibuk}
                    onClick={() => konfirmasiHapus([lihat.nama])}
                  >
                    Hapus Frame
                  </Button>
                </Box>
              </Tooltip>
            </Group>
          </Stack>
        ) : null}
      </Modal>
    </Stack>
  );
}
