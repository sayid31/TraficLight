import {
  Accordion,
  Badge,
  Button,
  Group,
  Image,
  Loader,
  Modal,
  Paper,
  Progress,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FiCamera, FiImage, FiLayers, FiSettings } from 'react-icons/fi';
import {
  ambilInfoLatar,
  ambilSnapshotCctv,
  ambilStatusAcuan,
  batalBuatLatar,
  GalatCctvApi,
  type InfoLatarKamera,
  jadikanAcuanCctv,
  type KameraCctv,
  labelAlasan,
  mulaiBuatLatar,
  type SnapshotCctv,
  type StatusAcuan,
  teksTanggalWaktu,
  teksUmur,
  teksWaktu,
} from '~/lib/cctv/api';
import { apiPenanda } from '~/lib/penanda/api';

/** Lencana tidak boleh terpotong ("HID..."): tidak menyusut dan tanpa elipsis. */
const GAYA_LENCANA = { root: { overflow: 'visible', maxWidth: 'none', flexShrink: 0 } } as const;

export function LencanaStatus({ k }: { k: KameraCctv }) {
  if (k.status === 'hidup')
    return (
      <Badge color="green" variant="light" styles={GAYA_LENCANA}>
        Hidup
      </Badge>
    );
  if (k.status === 'mati')
    return (
      <Tooltip label={labelAlasan(k.alasan) ?? 'Tidak terjangkau'}>
        <Badge color="red" variant="light" styles={GAYA_LENCANA}>
          Mati
        </Badge>
      </Tooltip>
    );
  return (
    <Badge color="gray" variant="light" styles={GAYA_LENCANA}>
      {k.memeriksa ? 'Memeriksa...' : 'Belum diperiksa'}
    </Badge>
  );
}

export function infoWaktu(k: KameraCctv): string {
  const dasar = `Diperiksa: ${teksWaktu(k.diperiksaPada)}`;
  if (k.status === 'mati' && k.periksaBerikutnya)
    return `${dasar} - periksa otomatis lagi ${teksWaktu(k.periksaBerikutnya)}`;
  return dasar;
}

const EVENT_ACUAN = 'acuan-diperbarui';

/**
 * Lencana kecil di samping tombol "Atur penanda" (super-admin): "Penanda v2", "Belum ada penanda", atau
 * "Belum ada gambar acuan". Hanya membaca (GET); memuat ulang saat gambar acuan baru disimpan.
 */
export function LencanaPenanda({ kameraId }: { kameraId: string }) {
  const [teks, setTeks] = useState<{ label: string; warna: string } | null>(null);

  const muat = useCallback(async () => {
    try {
      const acuan = await ambilStatusAcuan(kameraId);
      const r = await apiPenanda.ambilAktif(kameraId);
      const versi = r.ok ? (r.data.versi ?? null) : null;
      if (versi) setTeks({ label: `Penanda v${versi.nomor}`, warna: 'teal' });
      else if (acuan.ada) setTeks({ label: 'Belum ada penanda', warna: 'blue' });
      else setTeks({ label: 'Belum ada gambar acuan', warna: 'yellow' });
    } catch {
      setTeks({ label: 'Penanda belum bisa dimuat', warna: 'gray' });
    }
  }, [kameraId]);

  useEffect(() => {
    void muat();
    const h = () => void muat();
    window.addEventListener(EVENT_ACUAN, h);
    return () => window.removeEventListener(EVENT_ACUAN, h);
  }, [muat]);

  if (!teks) return null;
  return (
    <Badge color={teks.warna} variant="light" styles={GAYA_LENCANA} data-testid="lencana-penanda">
      {teks.label}
    </Badge>
  );
}

/** Pratinjau kecil yang bisa diklik; ukuran penuh di Modal. `src` diganti (cache-bust) bila gambar baru. */
function PratinjauGambar({ src, alt, judul }: { src: string; alt: string; judul: string }) {
  const [buka, setBuka] = useState(false);
  const [rusak, setRusak] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: setel ulang status rusak saat sumber berganti
  useEffect(() => setRusak(false), [src]);
  if (rusak)
    return (
      <Text size="xs" c="red">
        Gambar tidak bisa dimuat. Muat ulang halaman.
      </Text>
    );
  return (
    <>
      <Tooltip label="Klik untuk memperbesar">
        <UnstyledButton
          onClick={() => setBuka(true)}
          aria-label={`Perbesar ${alt}`}
          style={{ display: 'block', maxWidth: 220 }}
        >
          <Image
            src={src}
            alt={alt}
            radius="sm"
            fit="contain"
            mah={130}
            w="100%"
            onError={() => setRusak(true)}
            style={{ border: '1px solid var(--mantine-color-default-border)' }}
          />
        </UnstyledButton>
      </Tooltip>
      <Modal opened={buka} onClose={() => setBuka(false)} title={judul} size="xl" centered>
        <Image src={src} alt={alt} radius="sm" fit="contain" w="100%" mah="75vh" />
      </Modal>
    </>
  );
}

/** Gambar acuan (rute `/api/app/kamera/:id/frame`): pratinjau + keterangan; memuat ulang saat acuan diganti. */
function PanelAcuan({ kameraId }: { kameraId: string }) {
  const [acuan, setAcuan] = useState<StatusAcuan | null>(null);
  const [galat, setGalat] = useState(false);
  const muat = useCallback(async () => {
    try {
      setAcuan(await ambilStatusAcuan(kameraId));
      setGalat(false);
    } catch {
      setGalat(true);
    }
  }, [kameraId]);
  useEffect(() => {
    void muat();
    const h = () => void muat();
    window.addEventListener(EVENT_ACUAN, h);
    return () => window.removeEventListener(EVENT_ACUAN, h);
  }, [muat]);

  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="xs">
        <Text fw={600}>Gambar acuan</Text>
        {galat && (
          <Text size="sm" c="red">
            Keadaan gambar acuan belum bisa dimuat. Muat ulang halaman.
          </Text>
        )}
        {!galat && !acuan && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="sm">Memuat gambar acuan...</Text>
          </Group>
        )}
        {acuan && !acuan.ada && (
          <Text size="sm" c="dimmed">
            Belum ada gambar acuan. Ambil snapshot lalu jadikan gambar acuan.
          </Text>
        )}
        {acuan?.ada && (
          <>
            <PratinjauGambar
              src={`/api/app/kamera/${encodeURIComponent(kameraId)}/frame?v=${encodeURIComponent(acuan.ditulis ?? acuan.diambil ?? '')}`}
              alt="Gambar acuan kamera"
              judul="Gambar acuan"
            />
            <Text size="xs" c="dimmed" data-testid="acuan-status">
              {acuan.lebar}x{acuan.tinggi} piksel,{' '}
              {teksTanggalWaktu(acuan.ditulis ?? acuan.diambil)}
            </Text>
          </>
        )}
      </Stack>
    </Paper>
  );
}

const LANGKAH_PENGATURAN =
  '1. Ambil snapshot  >  2. Jadikan gambar acuan  >  3. Atur penanda  >  4. Buat gambar latar';

/** Bagian "Pengaturan kamera" (super-admin): tertutup secara bawaan agar live dan grafik tampil lebih dulu. */
export function PengaturanKamera({ kameraId }: { kameraId: string }) {
  return (
    <Accordion variant="separated" radius="md" data-testid="pengaturan-kamera">
      <Accordion.Item value="pengaturan">
        <Accordion.Control icon={<FiSettings size={16} />}>Pengaturan kamera</Accordion.Control>
        <Accordion.Panel>
          <Stack gap="md">
            <Text size="sm" c="dimmed">
              {LANGKAH_PENGATURAN}
            </Text>
            <PanelSnapshot key={kameraId} kameraId={kameraId} />
            <PanelAcuan key={`acuan-${kameraId}`} kameraId={kameraId} />
            <PanelLatar key={`latar-${kameraId}`} kameraId={kameraId} />
          </Stack>
        </Accordion.Panel>
      </Accordion.Item>
    </Accordion>
  );
}

const PROSES_JALAN = new Set(['menyambung', 'mengambil', 'menghitung']);

const LABEL_PROSES: Record<string, string> = {
  menyambung: 'Menyambung ke kamera',
  mengambil: 'Mengambil frame',
  menghitung: 'Menghitung median',
  selesai: 'Selesai',
  gagal: 'Gagal',
  dibatalkan: 'Dibatalkan',
};

function teksDurasi(detik: number): string {
  if (detik < 60) return `${detik} detik`;
  const m = Math.floor(detik / 60);
  const s = detik % 60;
  return s ? `${m} menit ${s} detik` : `${m} menit`;
}

/**
 * Gambar latar antrean (super-admin): status (ada/tidak, waktu, ukuran), tombol "Buat gambar
 * latar" dengan konfirmasi, progres n/N + perkiraan sisa waktu, dan batal.
 */
export function PanelLatar({ kameraId }: { kameraId: string }) {
  const [info, setInfo] = useState<InfoLatarKamera | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [mengirim, setMengirim] = useState(false);
  const berjalan = info?.proses ? PROSES_JALAN.has(info.proses.keadaan) : false;
  const keadaanLalu = useRef<string | null>(null);

  const muat = useCallback(async () => {
    try {
      const i = await ambilInfoLatar(kameraId);
      setInfo(i);
      setGalat(null);
      const k = i.proses?.keadaan ?? null;
      if (keadaanLalu.current && PROSES_JALAN.has(keadaanLalu.current) && k === 'selesai')
        notifications.show({
          color: 'teal',
          title: 'Gambar latar dibuat',
          message: i.proses?.pesan ?? 'Antrean % tersedia pada sesi live berikutnya.',
        });
      if (keadaanLalu.current && PROSES_JALAN.has(keadaanLalu.current) && k === 'gagal')
        notifications.show({
          color: 'red',
          title: 'Gambar latar gagal dibuat',
          message: i.proses?.pesan ?? 'Coba lagi.',
        });
      keadaanLalu.current = k;
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Keadaan gambar latar belum bisa dimuat.');
    }
  }, [kameraId]);

  useEffect(() => {
    void muat();
  }, [muat]);

  useEffect(() => {
    if (!berjalan) return;
    const t = setInterval(() => void muat(), 1000);
    return () => clearInterval(t);
  }, [berjalan, muat]);

  const mulai = async () => {
    setMengirim(true);
    try {
      await mulaiBuatLatar(kameraId);
      keadaanLalu.current = 'menyambung';
      await muat();
    } catch (e) {
      const sibuk = e instanceof GalatCctvApi && e.status === 409;
      notifications.show({
        color: sibuk ? 'yellow' : 'red',
        title: sibuk ? 'Kamera sedang dipakai' : 'Gambar latar tidak bisa dibuat',
        message: e instanceof Error ? e.message : 'Coba lagi.',
      });
    } finally {
      setMengirim(false);
    }
  };

  const konfirmasi = () => {
    const p = info?.pengaturan;
    modals.openConfirmModal({
      title: 'Buat gambar latar?',
      children: (
        <Stack gap="xs">
          <Text size="sm">
            Server mengambil {p?.frame ?? 60} frame selama sekitar{' '}
            {teksDurasi(p?.durasiDetik ?? 600)} dari aliran live (hanya di memori), lalu menyimpan
            SATU gambar median per kamera. Video tidak disimpan. Area privasi ditutup hitam.
          </Text>
          <Text size="sm">
            Selama proses, kamera lain tidak bisa ditayangkan live. Bila kamera ini sedang
            ditayangkan, frame diambil dari sesi itu tanpa sambungan kedua.
            {info?.latar.ada ? ' Gambar latar lama akan ditimpa.' : ''}
          </Text>
        </Stack>
      ),
      labels: { confirm: 'Buat gambar latar', cancel: 'Batal' },
      onConfirm: () => void mulai(),
    });
  };

  const batal = async () => {
    try {
      await batalBuatLatar(kameraId);
      await muat();
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Gagal membatalkan',
        message: e instanceof Error ? e.message : 'Coba lagi.',
      });
    }
  };

  const l = info?.latar;
  const pr = info?.proses;
  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Group gap="xs">
            <Text fw={600}>Gambar latar antrean</Text>
          </Group>
          {berjalan ? (
            <Button variant="light" color="red" onClick={() => void batal()}>
              Batalkan
            </Button>
          ) : (
            <Button
              leftSection={<FiLayers size={16} />}
              loading={mengirim}
              disabled={!info}
              onClick={konfirmasi}
            >
              Buat gambar latar
            </Button>
          )}
        </Group>
        <Text size="sm" c="dimmed">
          Antrean % pada live butuh gambar jalan kosong dari kamera ini (median banyak frame).
          Dipakai permanen. Perbarui manual bila kondisi jalan berubah (mis. marka atau jalan baru).
        </Text>
        {galat && (
          <Text size="sm" c="red">
            {galat}
          </Text>
        )}
        {l && (
          <Text size="sm" data-testid="latar-status">
            {l.ada
              ? `Ada: ${l.lebar}x${l.tinggi} piksel, ${l.jumlahFrame ?? '?'} frame, ${l.byte ? `${Math.round(l.byte / 1024)} KB` : '-'}, dibuat ${teksTanggalWaktu(l.ditulis)} (${teksUmur(l.umurMs)}).`
              : 'Belum ada gambar latar untuk kamera ini.'}
          </Text>
        )}
        {l?.ada && (
          <PratinjauGambar
            src={`/api/app/cctv/${encodeURIComponent(kameraId)}/latar/gambar?v=${encodeURIComponent(l.ditulis ?? '')}`}
            alt="Gambar latar antrean"
            judul="Gambar latar antrean"
          />
        )}
        {pr && (
          <Stack gap={4}>
            <Group gap="xs" wrap="wrap">
              {berjalan && <Loader size="xs" />}
              <Text size="sm">
                {LABEL_PROSES[pr.keadaan] ?? pr.keadaan}: {pr.n}/{pr.total} frame
                {berjalan && pr.sisaDetik !== null
                  ? `, sisa sekitar ${teksDurasi(pr.sisaDetik)}`
                  : ''}
                {pr.mode === 'menumpang-live' ? ' (dari sesi live yang sedang tayang)' : ''}
              </Text>
            </Group>
            {berjalan && (
              <Progress
                value={pr.total ? (100 * pr.n) / pr.total : 0}
                aria-label="Progres frame gambar latar"
              />
            )}
            {pr.pesan && (
              <Text size="xs" c={pr.keadaan === 'gagal' ? 'red' : 'dimmed'}>
                {pr.pesan}
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </Paper>
  );
}

/** Tombol "Ambil snapshot" + gambar untuk satu kamera (hanya dirender untuk super-admin). */
export function PanelSnapshot({ kameraId }: { kameraId: string }) {
  const [snapshot, setSnapshot] = useState<SnapshotCctv | null>(null);
  const [memuat, setMemuat] = useState(false);
  const urlBlob = useRef<string | null>(null);
  const [acuan, setAcuan] = useState<StatusAcuan | null>(null);
  const [menyimpanAcuan, setMenyimpanAcuan] = useState(false);

  useEffect(() => {
    let batal = false;
    ambilStatusAcuan(kameraId)
      .then((s) => !batal && setAcuan(s))
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [kameraId]);

  const simpanAcuan = async () => {
    setMenyimpanAcuan(true);
    try {
      const h = await jadikanAcuanCctv(kameraId);
      setAcuan(await ambilStatusAcuan(kameraId));
      window.dispatchEvent(new Event(EVENT_ACUAN));
      notifications.show({
        color: 'teal',
        title: 'Gambar acuan disimpan',
        message: `${h.lebar}x${h.tinggi} piksel. Buka Atur penanda untuk menggambar zona dan garis.`,
      });
    } catch (e) {
      const sibuk = e instanceof GalatCctvApi && e.code === 'KAMERA_SIBUK';
      notifications.show({
        color: sibuk ? 'yellow' : 'red',
        title: sibuk ? 'Kamera sibuk' : 'Gambar acuan gagal disimpan',
        message: e instanceof Error ? e.message : 'Coba lagi.',
      });
    } finally {
      setMenyimpanAcuan(false);
    }
  };

  const jadikanAcuan = () => {
    if (!acuan?.ada) return void simpanAcuan();
    modals.openConfirmModal({
      title: 'Ganti gambar acuan?',
      children: (
        <Text size="sm">
          Gambar acuan lama ({acuan.lebar}x{acuan.tinggi} piksel) akan ditimpa dan tidak bisa
          dikembalikan. Penanda yang sudah tersimpan tidak diubah; bila resolusinya berbeda,
          bentuknya bisa bergeser dan perlu diperiksa di editor.
        </Text>
      ),
      labels: { confirm: 'Ganti gambar acuan', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void simpanAcuan(),
    });
  };

  const lepasBlob = useCallback(() => {
    if (urlBlob.current) URL.revokeObjectURL(urlBlob.current);
    urlBlob.current = null;
  }, []);
  useEffect(() => lepasBlob, [lepasBlob]);

  const ambil = async () => {
    setMemuat(true);
    try {
      const s = await ambilSnapshotCctv(kameraId);
      lepasBlob();
      urlBlob.current = s.url;
      setSnapshot(s);
    } catch (e) {
      const sibuk = e instanceof GalatCctvApi && e.code === 'KAMERA_SIBUK';
      notifications.show({
        color: sibuk ? 'yellow' : 'red',
        title: sibuk ? 'Kamera sibuk' : 'Snapshot gagal',
        message: e instanceof Error ? e.message : 'Coba lagi.',
      });
    } finally {
      setMemuat(false);
    }
  };

  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="center" wrap="wrap">
          <Text fw={600}>Snapshot</Text>
          <Button leftSection={<FiCamera size={16} />} loading={memuat} onClick={ambil}>
            Ambil snapshot
          </Button>
        </Group>
        <Text size="sm" c="dimmed">
          Satu gambar diam dari kamera ini. Video tidak disimpan.
        </Text>
        {memuat && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm">Mengambil gambar dari kamera (maksimal 15 detik)...</Text>
          </Group>
        )}
        {snapshot && !memuat && (
          <Stack gap={4}>
            <Image
              src={snapshot.url}
              alt="Snapshot kamera CCTV"
              radius="sm"
              fit="contain"
              mah={520}
              w="100%"
            />
            <Text size="xs" c="dimmed">
              {snapshot.lebar}x{snapshot.tinggi} piksel - diambil {teksWaktu(snapshot.diambil)}
            </Text>
          </Stack>
        )}
        {snapshot && !memuat && (
          <Group gap="xs" wrap="wrap" align="center">
            <Button
              variant="light"
              leftSection={<FiImage size={16} />}
              loading={menyimpanAcuan}
              onClick={jadikanAcuan}
            >
              Jadikan gambar acuan
            </Button>
            <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 220 }}>
              Gambar acuan disimpan di server (satu per kamera) dan hanya terlihat super-admin.{' '}
              {acuan?.ada
                ? `Saat ini: ${acuan.lebar}x${acuan.tinggi} piksel, ${teksTanggalWaktu(acuan.ditulis ?? acuan.diambil)}.`
                : 'Belum ada gambar acuan.'}
            </Text>
          </Group>
        )}
      </Stack>
    </Paper>
  );
}
