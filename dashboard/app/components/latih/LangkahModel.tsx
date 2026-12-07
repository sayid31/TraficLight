import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Paper,
  Stack,
  Table,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useState } from 'react';
import { FiBarChart2, FiCheck, FiEdit2, FiRotateCcw, FiTrash2 } from 'react-icons/fi';
import { teksTanggalWaktu } from '~/lib/cctv/api';
import { GalatLatihApi, type InfoKlip, teksUkuran } from '~/lib/latih/api';
import {
  aktifkanModel,
  ambilInfoModel,
  hapusModel,
  type InfoModel,
  kembalikanModel,
  type StatusTugasModel,
  ubahCatatanModel,
  type VersiModel,
} from '~/lib/latih/model-api';
import {
  BATAS_CATATAN,
  bolehAktifkan,
  bolehHapus,
  namaVersi,
  pesanGalatModel,
  statusVersi,
  TEKS_BANDING_BUTUH_LAIN,
  TEKS_KONFIRMASI_LIVE,
  teksUkuranMasukan,
  tugasModelBerjalan,
} from '~/lib/latih/model-format';
import { bukaFormBanding, bukaHasilBanding } from './BandingModel';
import { ProgresTugasModel } from './ProgresTugasModel';
import { UnggahModel } from './UnggahModel';

const WARNA_STATUS = { aktif: 'green', sebelumnya: 'blue', bawaan: 'gray' } as const;

function Catatan({
  v,
  onSimpan,
}: {
  v: VersiModel;
  onSimpan: (id: string, catatan: string) => Promise<boolean>;
}) {
  const [sunting, setSunting] = useState(false);
  const [isi, setIsi] = useState(v.catatan);
  const [simpan, setSimpan] = useState(false);
  if (!sunting)
    return (
      <Group gap={4} wrap="nowrap" align="flex-start">
        <Text size="xs" c={v.catatan ? undefined : 'dimmed'} style={{ wordBreak: 'break-word' }}>
          {v.catatan || 'Tanpa catatan'}
        </Text>
        {v.bawaan ? null : (
          <ActionIcon
            size="sm"
            variant="subtle"
            aria-label={`Sunting catatan ${namaVersi(v, v.id)}`}
            onClick={() => {
              setIsi(v.catatan);
              setSunting(true);
            }}
          >
            <FiEdit2 />
          </ActionIcon>
        )}
      </Group>
    );
  return (
    <Stack gap={4}>
      <Textarea
        size="xs"
        aria-label="Catatan versi"
        value={isi}
        onChange={(e) => setIsi(e.currentTarget.value)}
        maxLength={BATAS_CATATAN}
        autosize
        minRows={1}
        maxRows={4}
      />
      <Group gap="xs">
        <Button
          size="compact-xs"
          loading={simpan}
          onClick={async () => {
            setSimpan(true);
            const ok = await onSimpan(v.id, isi);
            setSimpan(false);
            if (ok) setSunting(false);
          }}
        >
          Simpan
        </Button>
        <Button size="compact-xs" variant="default" onClick={() => setSunting(false)}>
          Batal
        </Button>
      </Group>
    </Stack>
  );
}

/** Langkah 6: model aktif, daftar versi, unggah ONNX, banding, ganti model. Hanya super-admin (halaman ini sudah dijaga). */
export function LangkahModel({ klip, sibuk }: { klip: InfoKlip[]; sibuk: boolean }) {
  const [info, setInfo] = useState<InfoModel | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [tugas, setTugas] = useState<StatusTugasModel | null>(null);
  const [kerja, setKerja] = useState<string | null>(null);

  const muat = useCallback(async () => {
    try {
      const d = await ambilInfoModel();
      setInfo(d);
      setTugas((lama) => (lama && tugasModelBerjalan(lama) ? lama : (d.tugas ?? lama)));
      setGalat(null);
    } catch (e) {
      setGalat(pesanGalatModel(e));
    }
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  if (!info)
    return galat ? (
      <Alert color="red" variant="light">
        {galat}
      </Alert>
    ) : (
      <Text size="sm" c="dimmed">
        Memuat daftar model...
      </Text>
    );

  const berjalan = tugasModelBerjalan(tugas);
  const kunci = berjalan || sibuk;
  const aktif = info.versi.find((v) => v.id === info.aktif);
  const sebelumnya = info.versi.find((v) => v.id === info.sebelumnya);

  const jalankan = async (kunciKerja: string, fn: () => Promise<void>) => {
    setKerja(kunciKerja);
    try {
      await fn();
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal', message: pesanGalatModel(e) });
    } finally {
      setKerja(null);
      void muat();
    }
  };

  const hasilGanti = (judul: string, r: { liveDimulaiUlang: boolean }): void => {
    notifications.show({
      color: 'green',
      title: judul,
      message: r.liveDimulaiUlang
        ? 'Live dimulai ulang dengan model ini.'
        : 'Live berikutnya memakai model ini.',
    });
  };

  /** Panggil aksi ganti model; bila live ternyata menyala (409 LIVE_AKTIF), minta konfirmasi mulai ulang lalu ulangi. */
  const gantiDenganUlang = async (
    kunciKerja: string,
    mulaiUlang: boolean,
    panggil: (mulaiUlang: boolean) => Promise<void>,
    uraian = '',
  ) => {
    setKerja(kunciKerja);
    try {
      await panggil(mulaiUlang);
    } catch (e) {
      if (!mulaiUlang && e instanceof GalatLatihApi && e.code === 'LIVE_AKTIF')
        modals.openConfirmModal({
          title: 'Live sedang berjalan',
          children: (
            <Stack gap="xs">
              {uraian ? <Text size="sm">{uraian}</Text> : null}
              <Text size="sm">{TEKS_KONFIRMASI_LIVE}</Text>
            </Stack>
          ),
          labels: { confirm: 'Lanjut', cancel: 'Batal' },
          onConfirm: () => void gantiDenganUlang(kunciKerja, true, panggil, uraian),
        });
      else notifications.show({ color: 'red', title: 'Gagal', message: pesanGalatModel(e) });
    } finally {
      setKerja(null);
      void muat();
    }
  };

  const konfirmasiGanti = (
    judul: string,
    uraian: string,
    aksi: (mulaiUlang: boolean, uraian: string) => Promise<void>,
  ) =>
    modals.openConfirmModal({
      title: judul,
      children: (
        <Stack gap="xs">
          <Text size="sm">{uraian}</Text>
          {info.liveAktif ? <Text size="sm">{TEKS_KONFIRMASI_LIVE}</Text> : null}
        </Stack>
      ),
      labels: { confirm: info.liveAktif ? 'Lanjut' : judul, cancel: 'Batal' },
      onConfirm: () => void aksi(info.liveAktif, uraian),
    });

  const pakai = (v: VersiModel) =>
    konfirmasiGanti(
      'Pakai model ini?',
      `Model ${namaVersi(v, v.id)} jadi model aktif. Live yang dinyalakan berikutnya memakainya.`,
      (mulaiUlang, uraian) =>
        gantiDenganUlang(
          `pakai-${v.id}`,
          mulaiUlang,
          async (mu) => hasilGanti('Model diganti', await aktifkanModel(v.id, mu)),
          uraian,
        ),
    );

  const kembali = () =>
    konfirmasiGanti(
      'Kembali ke model sebelumnya?',
      `Model aktif diganti kembali ke ${namaVersi(sebelumnya, info.sebelumnya ?? '')}.`,
      (mulaiUlang, uraian) =>
        gantiDenganUlang(
          'kembali',
          mulaiUlang,
          async (mu) => hasilGanti('Model dikembalikan', await kembalikanModel(mu)),
          uraian,
        ),
    );

  const hapus = (v: VersiModel) =>
    modals.openConfirmModal({
      title: 'Hapus versi model?',
      children: (
        <Text size="sm">
          Versi {namaVersi(v, v.id)} ({teksUkuran(v.ukuranByte)}) dan hasil bandingnya dihapus dari
          komputer server dan tidak bisa dikembalikan.
        </Text>
      ),
      labels: { confirm: 'Hapus versi', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        void jalankan(`hapus-${v.id}`, async () => {
          await hapusModel(v.id);
          notifications.show({
            color: 'green',
            title: 'Versi dihapus',
            message: namaVersi(v, v.id),
          });
        }),
    });

  const simpanCatatan = async (id: string, catatan: string) => {
    try {
      await ubahCatatanModel(id, catatan);
      void muat();
      return true;
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Catatan gagal disimpan',
        message: pesanGalatModel(e),
      });
      return false;
    }
  };

  const setelahTugas = (t: StatusTugasModel | null) => {
    setTugas(t);
    void muat();
  };

  const aksi = (v: VersiModel) => {
    const alasanAktif = info.dikunciEnv
      ? 'Model dikunci oleh pengaturan server (DETEKSI_MODEL).'
      : !v.validasi.ok
        ? 'Model belum lolos pemeriksaan.'
        : v.id === info.aktif
          ? 'Sudah menjadi model aktif.'
          : kunci
            ? 'Tunggu tugas yang sedang berjalan selesai.'
            : '';
    const adaLain =
      info.versi.some((x) => x.id !== v.id) || (info.dikunciEnv && v.id !== info.aktif);
    return (
      <Stack gap={4}>
        <Group gap="xs" wrap="wrap">
          <Tooltip
            label={adaLain ? 'Tunggu tugas yang sedang berjalan selesai.' : TEKS_BANDING_BUTUH_LAIN}
            disabled={!kunci && adaLain}
          >
            <Button
              size="compact-sm"
              variant="light"
              leftSection={<FiBarChart2 />}
              disabled={kunci || !v.validasi.ok || !adaLain}
              onClick={() => bukaFormBanding(v, info, klip, setelahTugas)}
            >
              Banding
            </Button>
          </Tooltip>
          <Tooltip label={alasanAktif} disabled={alasanAktif === ''}>
            <Button
              size="compact-sm"
              leftSection={<FiCheck />}
              loading={kerja === `pakai-${v.id}`}
              disabled={!bolehAktifkan(v, info) || kunci}
              onClick={() => pakai(v)}
            >
              Pakai model ini
            </Button>
          </Tooltip>
          <Tooltip
            label={
              v.bawaan
                ? 'Model bawaan tidak bisa dihapus.'
                : 'Model aktif dan sebelumnya tidak bisa dihapus.'
            }
            disabled={bolehHapus(v, info)}
          >
            <Button
              size="compact-sm"
              color="red"
              variant="light"
              leftSection={<FiTrash2 />}
              loading={kerja === `hapus-${v.id}`}
              disabled={!bolehHapus(v, info) || kunci}
              onClick={() => hapus(v)}
            >
              Hapus
            </Button>
          </Tooltip>
        </Group>
        {adaLain ? null : (
          <Text size="xs" c="dimmed">
            {TEKS_BANDING_BUTUH_LAIN}
          </Text>
        )}
      </Stack>
    );
  };

  const lencana = (v: VersiModel) => (
    <Group gap={4}>
      {statusVersi(v, info).map((s) => (
        <Badge key={s} color={WARNA_STATUS[s]} variant={s === 'aktif' ? 'filled' : 'light'}>
          {s === 'aktif' ? 'Aktif' : s === 'sebelumnya' ? 'Sebelumnya' : 'Bawaan'}
        </Badge>
      ))}
      {v.validasi.ok ? null : (
        <Badge color="red" variant="light">
          Belum valid
        </Badge>
      )}
    </Group>
  );

  const inferTeks = (v: VersiModel) =>
    v.validasi.inferMs === null ? '—' : `${Math.round(v.validasi.inferMs)} ms`;

  const riwayat = info.versi.flatMap((v) =>
    v.banding.filter((b) => b.selesai).map((b) => ({ v, b })),
  );

  return (
    <Stack gap="md" data-testid="langkah-model">
      {galat ? (
        <Alert color="red" variant="light">
          {galat}
        </Alert>
      ) : null}

      <Card withBorder padding="md" radius="md" data-testid="kartu-model-aktif">
        <Stack gap={6}>
          <Group justify="space-between" align="flex-start" wrap="wrap">
            <Text fw={700}>Model aktif</Text>
            {info.dikunciEnv ? (
              <Badge color="orange" variant="light" data-testid="lencana-kunci">
                Dikunci env
              </Badge>
            ) : null}
          </Group>
          {aktif ? (
            <>
              <Text size="sm" fw={600} style={{ wordBreak: 'break-all' }}>
                {namaVersi(aktif, aktif.id)}
              </Text>
              <Text size="sm">
                {aktif.nc} kelas: {aktif.kelas.join(', ')}
              </Text>
              <Text size="sm" c="dimmed">
                Ukuran masukan {teksUkuranMasukan(aktif)} · {teksUkuran(aktif.ukuranByte)} ·
                diunggah {teksTanggalWaktu(aktif.dibuat)}
              </Text>
            </>
          ) : (
            <Text size="sm" c="dimmed">
              Model aktif ({info.aktif}) tidak ada di daftar versi.
            </Text>
          )}
          {info.dikunciEnv ? (
            <Text size="xs" c="dimmed">
              Model dipaksa oleh pengaturan server (DETEKSI_MODEL), jadi tombol "Pakai model ini"
              dan "Kembali ke model sebelumnya" nonaktif. Kosongkan pengaturan itu di server untuk
              mengganti dari sini.
            </Text>
          ) : null}
          {info.liveAktif ? (
            <Text size="xs" c="dimmed">
              Live sedang berjalan; mengganti model akan memulai ulang live.
            </Text>
          ) : null}
          <Group>
            <Button
              size="compact-sm"
              variant="default"
              leftSection={<FiRotateCcw />}
              loading={kerja === 'kembali'}
              disabled={info.dikunciEnv || !sebelumnya || kunci}
              onClick={kembali}
            >
              Kembali ke model sebelumnya
            </Button>
          </Group>
        </Stack>
      </Card>

      {tugas ? (
        <ProgresTugasModel
          tugas={tugas}
          onUbah={setTugas}
          onSelesai={setelahTugas}
          onLihatHasil={(m, b) => bukaHasilBanding(m, b, info)}
          onTutup={() => setTugas(null)}
        />
      ) : null}

      <Stack gap="xs">
        <Text fw={600}>Unggah model baru</Text>
        <UnggahModel
          nonaktif={kunci || info.versi.length >= 10}
          alasan={
            info.versi.length >= 10
              ? 'Sudah ada 10 versi. Hapus versi lama dulu.'
              : kunci
                ? 'Tunggu tugas yang sedang berjalan selesai.'
                : undefined
          }
          onMulai={setelahTugas}
        />
      </Stack>

      <Stack gap="xs">
        <Text fw={600}>Versi model ({info.versi.length} dari 10)</Text>
        <Stack gap="xs" hiddenFrom="sm">
          {info.versi.map((v) => (
            <Paper key={v.id} withBorder p="sm" radius="md">
              <Stack gap={6}>
                <Text size="sm" fw={600} style={{ wordBreak: 'break-all' }}>
                  {namaVersi(v, v.id)}
                </Text>
                {lencana(v)}
                <Text size="xs">
                  {v.nc} kelas: {v.kelas.join(', ')}
                </Text>
                <Text size="xs" c="dimmed">
                  {teksUkuranMasukan(v)} · {teksUkuran(v.ukuranByte)} · infer {inferTeks(v)} ·{' '}
                  {teksTanggalWaktu(v.dibuat)}
                </Text>
                <Catatan key={v.catatan} v={v} onSimpan={simpanCatatan} />
                {aksi(v)}
              </Stack>
            </Paper>
          ))}
        </Stack>
        <Table.ScrollContainer minWidth={760} visibleFrom="sm">
          <Table withTableBorder verticalSpacing="xs" fz="sm" data-testid="tabel-versi">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Versi</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th>Kelas</Table.Th>
                <Table.Th>Masukan</Table.Th>
                <Table.Th>Ukuran</Table.Th>
                <Table.Th>Infer</Table.Th>
                <Table.Th>Catatan</Table.Th>
                <Table.Th>Aksi</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {info.versi.map((v) => (
                <Table.Tr key={v.id}>
                  <Table.Td style={{ wordBreak: 'break-all' }}>
                    {namaVersi(v, v.id)}
                    <Text size="xs" c="dimmed">
                      {teksTanggalWaktu(v.dibuat)}
                    </Text>
                  </Table.Td>
                  <Table.Td>{lencana(v)}</Table.Td>
                  <Table.Td>
                    {v.nc}: {v.kelas.join(', ')}
                  </Table.Td>
                  <Table.Td>{teksUkuranMasukan(v)}</Table.Td>
                  <Table.Td>{teksUkuran(v.ukuranByte)}</Table.Td>
                  <Table.Td>{inferTeks(v)}</Table.Td>
                  <Table.Td maw={220}>
                    <Catatan key={v.catatan} v={v} onSimpan={simpanCatatan} />
                  </Table.Td>
                  <Table.Td>{aksi(v)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      </Stack>

      {riwayat.length > 0 ? (
        <Stack gap="xs">
          <Text fw={600}>Riwayat banding</Text>
          {riwayat.map(({ v, b }) => (
            <Group key={`${v.id}-${b.bid}`} justify="space-between" gap="xs" wrap="wrap">
              <Text size="xs" style={{ wordBreak: 'break-all', flex: 1, minWidth: 180 }}>
                {namaVersi(v, v.id)} · klip {b.klip === 'klip-uji' ? 'uji' : b.klip} ·{' '}
                {teksTanggalWaktu(b.dibuat)}
              </Text>
              <Button
                size="compact-xs"
                variant="light"
                onClick={() => bukaHasilBanding(v.id, b.bid, info)}
              >
                Lihat hasil
              </Button>
            </Group>
          ))}
        </Stack>
      ) : null}
    </Stack>
  );
}
