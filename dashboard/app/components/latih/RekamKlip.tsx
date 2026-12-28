import {
  Alert,
  Button,
  Checkbox,
  Group,
  Progress,
  SegmentedControl,
  Select,
  Stack,
  Text,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { ambilDaftarCctv, type KameraCctv } from '~/lib/cctv/api';
import {
  batalkanRekam,
  GalatLatihApi,
  mulaiRekam,
  perkiraanUkuranMb,
  pesanGalat,
  type TugasRekam,
  teksDurasi,
  teksKeadaan,
  teksUkuran,
  tugasAktif,
} from '~/lib/latih/api';

const DURASI = [
  { value: '60', label: '1 mnt' },
  { value: '120', label: '2 mnt' },
  { value: '180', label: '3 mnt' },
  { value: '300', label: '5 mnt' },
];

const pesanDari = (e: unknown) => (e instanceof GalatLatihApi ? e.message : pesanGalat('GALAT'));

interface Props {
  tugas: TugasRekam | null;
  kuotaPenuh: boolean;
  /** true bila ambil frame sedang berjalan (tugas tunggal): rekam dinonaktifkan. */
  sibukLain?: boolean;
  /** Dipanggil setelah rekam dimulai atau dibatalkan agar halaman memuat ulang tugas. */
  onUbah: (t: TugasRekam | null) => void;
}

export function RekamKlip({ tugas, kuotaPenuh, sibukLain = false, onUbah }: Props) {
  const [kamera, setKamera] = useState<KameraCctv[] | null>(null);
  const [galatDaftar, setGalatDaftar] = useState(false);
  const [kameraId, setKameraId] = useState<string | null>(null);
  const [durasi, setDurasi] = useState('60');
  const [gt, setGt] = useState(false);
  const [mulai, setMulai] = useState(false);
  const [batal, setBatal] = useState(false);

  useEffect(() => {
    let batalkan = false;
    ambilDaftarCctv()
      .then((d) => {
        if (batalkan) return;
        setKamera(d.kamera);
        setKameraId((s) => s ?? d.kamera[0]?.id ?? null);
      })
      .catch(() => {
        if (!batalkan) setGalatDaftar(true);
      });
    return () => {
      batalkan = true;
    };
  }, []);

  const aktif = tugasAktif(tugas);
  const namaKamera = (id: string) => kamera?.find((k) => k.id === id)?.nama ?? id;

  const kirim = async () => {
    if (!kameraId) return;
    setMulai(true);
    try {
      const t = await mulaiRekam({
        kameraId,
        durasiDetik: Number(durasi),
        hitunganManual: gt,
      });
      onUbah(t);
      notifications.show({
        color: 'blue',
        title: 'Rekam dimulai',
        message: `Klip ${t.nama} sedang direkam.`,
      });
    } catch (e) {
      notifications.show({ color: 'red', title: 'Tidak bisa merekam', message: pesanDari(e) });
    } finally {
      setMulai(false);
    }
  };

  const konfirmasi = () => {
    const p = perkiraanUkuranMb(Number(durasi));
    modals.openConfirmModal({
      title: 'Rekam klip CCTV?',
      children: (
        <Stack gap="xs">
          <Text size="sm">
            Server merekam {teksDurasi(Number(durasi))} dari kamera ini dan menyimpannya SEMENTARA
            di komputer server. Area privasi ditutup hitam saat merekam. Perkiraan ukuran {p.min}-
            {p.maks} MB.
          </Text>
          <Text size="sm">
            Bila kamera ini sedang live (dipantau), rekaman diambil dari aliran live yang sama tanpa
            sambungan baru dan live tetap berjalan. Bila tidak sedang live, server membuka sambungan
            sendiri ke kamera; selama itu kamera lain tidak bisa ditayangkan live.
          </Text>
        </Stack>
      ),
      labels: { confirm: 'Rekam Klip', cancel: 'Batal' },
      onConfirm: () => void kirim(),
    });
  };

  const batalkan = async () => {
    setBatal(true);
    try {
      const ok = await batalkanRekam();
      notifications.show({
        color: ok ? 'yellow' : 'gray',
        title: ok ? 'Rekam dibatalkan' : 'Tidak ada yang bisa dibatalkan',
        message: ok
          ? 'Klip yang belum selesai dibuang.'
          : 'Tugas sudah selesai atau sedang diproses.',
      });
      onUbah(null);
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal membatalkan', message: pesanDari(e) });
    } finally {
      setBatal(false);
    }
  };

  const total = tugas?.durasiDetik ?? 1;
  const persen =
    tugas && tugas.sisaDetik !== null
      ? Math.min(100, Math.max(0, ((total - tugas.sisaDetik) / total) * 100))
      : 100;

  return (
    <Stack gap="md">
      {galatDaftar ? (
        <Alert color="red" variant="light">
          Daftar kamera tidak bisa dimuat. Muat ulang halaman.
        </Alert>
      ) : null}
      {kuotaPenuh ? (
        <Alert color="orange" variant="light">
          Kuota penyimpanan klip penuh. Hapus klip lama di bagian Daftar klip sebelum merekam.
        </Alert>
      ) : null}
      <Select
        label="Kamera"
        placeholder={kamera ? 'Pilih kamera' : 'Memuat...'}
        data={(kamera ?? []).map((k) => ({
          value: k.id,
          label: `${k.nama || k.id}${k.lokasi ? ` (${k.lokasi})` : ''}`,
        }))}
        value={kameraId}
        onChange={setKameraId}
        disabled={aktif || !kamera}
        allowDeselect={false}
        searchable
      />
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          Durasi
        </Text>
        <SegmentedControl
          data={DURASI}
          value={durasi}
          onChange={setDurasi}
          disabled={aktif}
          fullWidth
          aria-label="Durasi rekam"
        />
      </Stack>
      <Checkbox
        label="Untuk hitungan manual"
        description="Klip ini dipakai menghitung kendaraan secara manual (uji akhir). Disimpan 14 hari dan tidak dipakai melatih."
        checked={gt}
        onChange={(e) => setGt(e.currentTarget.checked)}
        disabled={aktif}
      />
      <Group>
        <Button
          onClick={konfirmasi}
          loading={mulai}
          disabled={!kameraId || aktif || kuotaPenuh || sibukLain}
        >
          Rekam Klip
        </Button>
        {sibukLain ? (
          <Text size="xs" c="dimmed">
            Ambil frame sedang berjalan; rekam bisa setelah selesai.
          </Text>
        ) : null}
        {aktif ? (
          <Button color="red" variant="light" onClick={() => void batalkan()} loading={batal}>
            Batalkan
          </Button>
        ) : null}
      </Group>

      {tugas ? (
        <Alert
          variant="light"
          color={tugas.keadaan === 'gagal' ? 'red' : tugas.keadaan === 'selesai' ? 'green' : 'blue'}
          title={`${teksKeadaan[tugas.keadaan]}: ${tugas.nama}`}
          data-testid="status-rekam"
        >
          <Stack gap={6}>
            <Text size="sm">
              {namaKamera(tugas.kameraId)} - {teksDurasi(tugas.durasiDetik)}
              {tugas.hitunganManual ? ' - hitungan manual' : ''}
            </Text>
            {tugas.mode === 'menumpang' ? (
              <Text size="sm" data-testid="rekam-menumpang">
                Merekam dari live yang sedang berjalan (tanpa sambungan baru).
              </Text>
            ) : null}
            {aktif ? (
              <>
                <Progress
                  value={persen}
                  animated={tugas.keadaan !== 'memproses'}
                  aria-label="Progres rekam"
                />
                <Text size="xs" c="dimmed">
                  {tugas.sisaDetik !== null ? `Sisa ${teksDurasi(tugas.sisaDetik)} - ` : ''}
                  terekam {teksUkuran(tugas.ukuranByte)}
                </Text>
              </>
            ) : null}
            {tugas.keadaan === 'gagal' ? (
              <Text size="sm">{tugas.pesan ?? pesanGalat(tugas.kode ?? 'REKAM_GAGAL')}</Text>
            ) : null}
            {tugas.keadaan === 'selesai' ? (
              <Text size="sm">Klip tersimpan ({teksUkuran(tugas.ukuranByte)}).</Text>
            ) : null}
            {tugas.keadaan === 'selesai' && tugas.pesan ? (
              <Text size="sm" c="orange" data-testid="rekam-terpotong">
                Klip terpotong: {tugas.pesan}
              </Text>
            ) : null}
          </Stack>
        </Alert>
      ) : null}
      <Text size="xs" c="dimmed">
        Syarat pemakaian stream pemda belum dicek.
      </Text>
    </Stack>
  );
}
