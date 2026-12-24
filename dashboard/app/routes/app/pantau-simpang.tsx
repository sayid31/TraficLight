import {
  Alert,
  Badge,
  Box,
  Button,
  Grid,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Title,
  Tooltip,
} from '@mantine/core';
import { useLocalStorage, useMediaQuery } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { pageTitle } from '@server/brand';
import type { HitunganLive } from '@server/deteksi/kontrak-live';
import { requireUser } from '@server/guard';
import { ROLES } from '@server/permissions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FiAlertTriangle, FiArrowLeft, FiPlay, FiRepeat, FiSquare } from 'react-icons/fi';
import { Link } from 'react-router';
import { PolaSimpang } from '~/components/analisis/PolaSimpang';
import { DrawerKaki } from '~/components/simpang/DrawerKaki';
import { PanelLampuBayangan } from '~/components/simpang/PanelLampuBayangan';
import { FooterCatatan } from '~/components/simpang/PanelRingkasan';
import { TileKamera } from '~/components/simpang/TileKamera';
import { KUNCI_CAT } from '~/lib/live/cat-jalan';
import { STATUS_AWAL, type StatusKlien } from '~/lib/live/klien-live';
import { KUNCI_LABEL, KUNCI_MARKER, tulisSaklar, uraiSaklar } from '~/lib/live/label-kotak';
import { type KeadaanTile, usePakaiSimpang } from '~/lib/live/pakai-simpang';
import {
  type AlasanFallback,
  catatGagalMse,
  gagalMse,
  jadwalCobaLagiMse,
  mulaiCobaLagiMse,
  type PetaGagalMse,
  pilihKameraMse,
} from '~/lib/live/video-simpang';
import { apiSimpang, GalatApp, type RingkasanPantau } from '~/lib/simpang/api';
import {
  buatApiLiveSimpang,
  idTileDialirkan,
  JEDA_RINGKASAN_MS,
  JEDA_SEWA_MS,
  jumlahKolom,
  PenjadwalPoll,
  type StatusLiveSimpang,
  susunTileDesktop,
  susunTileSeluler,
  teksGalatDari,
} from '~/lib/simpang/layar';
import {
  berjalanOtomatis,
  teksStatusPantau,
  usePantauOtomatis,
} from '~/lib/simpang/pantau-otomatis';
import { gabungTileTingkat, type SumberTingkat } from '~/lib/simpang/tingkat-ui';
import type { Route } from './+types/pantau-simpang';

/** Jeda minimum pembaruan state tingkat macet tile MSE per kamera (ms). Jauh di bawah batas basi 10 dtk. */
const JEDA_TINGKAT_MSE_MS = 1_000;

export function meta() {
  return [{ title: pageTitle('Layar pantau simpang') }];
}

/** Semua peran yang login boleh melihat dan memulai (keputusan S4); Ganti dan penyedia hanya super-admin. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const actor = await requireUser(request);
  return { id: params.simpangId, superAdmin: actor.role === ROLES.SUPER_ADMIN };
}

const apiLive = buatApiLiveSimpang();

/**
 * Ringkasan `/pantau` tiap 3 detik dan penjaga sewa `GET /live-simpang` tiap 30 detik (hanya saat simpang INI
 * aktif), keduanya hanya selama tab terlihat. Tab tersembunyi / keluar halaman = poll berhenti, sewa dibiarkan habis.
 */
function usePantauSimpang(id: string) {
  const [data, setData] = useState<RingkasanPantau | null>(null);
  const [galat, setGalat] = useState<{ teks: string; tidakAda: boolean } | null>(null);
  const [live, setLive] = useState<StatusLiveSimpang | null>(null);
  const aktifRef = useRef(false);
  const ringkas = useRef<PenjadwalPoll | null>(null);
  const sewa = useRef<PenjadwalPoll | null>(null);

  useEffect(() => {
    let batal = false;
    const pr = new PenjadwalPoll({
      jedaMs: JEDA_RINGKASAN_MS,
      dokumen: document,
      tugas: async () => {
        try {
          const d = await apiSimpang.pantau(id);
          if (batal) return;
          setData(d);
          setGalat(null);
          const sebelumnya = aktifRef.current;
          aktifRef.current = d.live.aktif;
          if (d.live.aktif && !sebelumnya) sewa.current?.segera();
          if (!d.live.aktif) setLive(null);
        } catch (e) {
          if (batal) return;
          const tidakAda = e instanceof GalatApp && e.code === 'SIMPANG_TIDAK_ADA';
          setGalat({ teks: tidakAda ? 'Simpang tidak ditemukan.' : teksGalatDari(e), tidakAda });
        }
      },
    });
    const ps = new PenjadwalPoll({
      jedaMs: JEDA_SEWA_MS,
      dokumen: document,
      boleh: () => aktifRef.current,
      tugas: async () => {
        try {
          const st = await apiLive.status();
          if (!batal) setLive(st.aktif && st.simpangId === id ? st : null);
        } catch {
          /* status sewa gagal: ringkasan tetap tampil; dicoba lagi putaran berikutnya */
        }
      },
    });
    ringkas.current = pr;
    sewa.current = ps;
    pr.mulai();
    ps.mulai();
    return () => {
      batal = true;
      pr.henti();
      ps.henti();
      ringkas.current = null;
      sewa.current = null;
    };
  }, [id]);

  const segarkan = useCallback(() => {
    ringkas.current?.segera();
    sewa.current?.segera();
  }, []);
  /** Setelah Mulai berhasil: status dari POST dipakai langsung, sewa dijaga mulai sekarang. */
  const setelahMulai = useCallback((st: StatusLiveSimpang) => {
    aktifRef.current = st.aktif;
    setLive(st.aktif ? st : null);
    ringkas.current?.segera();
  }, []);
  return { data, galat, live, segarkan, setelahMulai };
}

export default function LayarPantauSimpang({ loaderData }: Route.ComponentProps) {
  const { id, superAdmin } = loaderData;
  const { data, galat, live, segarkan, setelahMulai } = usePantauSimpang(id);
  const pantauOto = usePantauOtomatis();
  const otomatis = berjalanOtomatis(pantauOto, id);
  const teksPantau = teksStatusPantau(pantauOto, id);
  const [sibuk, setSibuk] = useState<'mulai' | 'henti' | null>(null);
  const [kotak, setKotak] = useState(true);
  // Bawaan MATI; dibaca dari localStorage di efek (aman SSR: Mantine membaca setelah hidrasi).
  const [marker, setMarker] = useLocalStorage<boolean>({
    key: KUNCI_MARKER,
    defaultValue: false,
    serialize: tulisSaklar,
    deserialize: uraiSaklar,
  });
  // ASUMSI: bawaan MATI sampai pemilik menilai tampilannya.
  const [cat, setCat] = useLocalStorage<boolean>({
    key: KUNCI_CAT,
    defaultValue: false,
    serialize: tulisSaklar,
    deserialize: uraiSaklar,
  });
  const [labelJenis, setLabelJenis] = useLocalStorage<boolean>({
    key: KUNCI_LABEL,
    defaultValue: false,
    serialize: tulisSaklar,
    deserialize: uraiSaklar,
  });
  // Ponsel = di bawah breakpoint md Mantine (62em): satu tile terpilih, kartu Lampu, Drawer penuh lebar, pola.
  const seluler = useMediaQuery('(max-width: 61.99em)');
  const [drawer, setDrawer] = useState(false);
  const [pilihSeluler, setPilihSeluler] = useState<string | null>(null);

  const aktif = data?.live.aktif ?? false;
  const lainAktif = data?.live.simpangLainAktif ?? false;
  const kaki = data?.kaki ?? [];
  const slot = useMemo(() => susunTileDesktop(kaki), [kaki]);
  const urutSeluler = useMemo(() => susunTileSeluler(kaki), [kaki]);
  const terpilih = urutSeluler.find((k) => k.kameraId === pilihSeluler) ?? urutSeluler[0] ?? null;
  // Hanya kamera yang digambar DAN sedang bersesi; ponsel hanya kamera terpilih (hemat data).
  const idsTile = idTileDialirkan(kaki, {
    seluler: Boolean(seluler),
    terpilih: terpilih?.kameraId ?? null,
  });
  // Video langsung (MSE): semua kamera yang diumumkan server (`video: 'mse'`) dan sedang digambar. Ponsel hanya
  // menggambar tile terpilih, jadi hanya itu yang memutar; tile lain tidak dipasang (tanpa soket/dekoder).
  const modeVideo = new Map((live?.kamera ?? []).map((k) => [k.kameraId, k.video]));
  const kameraMse = pilihKameraMse(
    kaki.map((k) => ({ kameraId: k.kameraId, video: modeVideo.get(k.kameraId) })),
    { dialirkan: idsTile },
  );
  const [mseGagal, setMseGagal] = useState<PetaGagalMse>({});
  const [statusMse, setStatusMse] = useState<Record<string, StatusKlien>>({});
  const saatFallback = useCallback((kameraId: string, alasan: AlasanFallback) => {
    setMseGagal((m) => catatGagalMse(m, kameraId, alasan, Date.now()));
  }, []);
  const saatStatusMse = useCallback((kameraId: string, st: StatusKlien) => {
    setStatusMse((m) => ({ ...m, [kameraId]: st }));
  }, []);
  // Tile MSE tidak punya `frame` JPEG; tingkat macet diambil dari hitungan pesan `deteksi` (maks 1 pembaruan/dtk
  // per kamera agar halaman tidak digambar ulang tiap pesan). Dipakai hanya untuk kamera yang masih MSE (`gabungTileTingkat`).
  const [tingkatMse, setTingkatMse] = useState<Record<string, SumberTingkat>>({});
  const saatHitunganMse = useCallback((kameraId: string, hitungan: HitunganLive) => {
    const sekarang = Date.now();
    setTingkatMse((m) =>
      sekarang - (m[kameraId]?.terakhirMs ?? 0) < JEDA_TINGKAT_MSE_MS
        ? m
        : {
            ...m,
            [kameraId]: { frame: { hitungan: { kaki: hitungan.kaki } }, terakhirMs: sekarang },
          },
    );
  }, []);
  // Live berhenti atau simpang berganti: lupakan semua kegagalan (hitungan coba ulang ikut direset).
  // biome-ignore lint/correctness/useExhaustiveDependencies: `id` dan `aktif` adalah pemicu reset
  useEffect(() => {
    setMseGagal({});
    setStatusMse({});
    setTingkatMse({});
  }, [id, aktif]);
  // Alasan sementara: coba MSE lagi setelah jeda; timer dibersihkan saat peta berubah atau unmount.
  useEffect(() => {
    const timers = jadwalCobaLagiMse(mseGagal, Date.now()).map(([kid, ms]) =>
      setTimeout(() => setMseGagal((m) => mulaiCobaLagiMse(m, kid)), ms),
    );
    return () => {
      for (const t of timers) clearTimeout(t);
    };
  }, [mseGagal]);
  // Kegagalan satu kamera hanya menurunkan tile itu ke JPEG; kamera lain tidak terpengaruh.
  const pakaiMse = new Set(kameraMse.filter((k) => !gagalMse(mseGagal, k)));
  // Kamera yang memakai video langsung tidak membuka soket JPEG; jatuh ke JPEG = soket tile dibuka.
  const { tile } = usePakaiSimpang(
    id,
    idsTile.filter((k) => !pakaiMse.has(k)),
    aktif,
  );
  const ringkasPer = new Map(kaki.map((k) => [k.kameraId, k]));
  const tileTingkat = gabungTileTingkat(tile, tingkatMse, pakaiMse);
  const opsiVideoMse = {
    simpangId: id,
    onStatus: saatStatusMse,
    onFallback: saatFallback,
    onHitungan: saatHitunganMse,
  };
  /** Properti video tiap tile: MSE, atau JPEG (dengan lencana bila kamera MSE yang jatuh ke JPEG). */
  const videoTile = (kameraId: string) => {
    if (pakaiMse.has(kameraId)) {
      const kt: KeadaanTile = {
        status: statusMse[kameraId] ?? STATUS_AWAL,
        frame: null,
        terakhirMs: null,
      };
      return { t: kt, mse: opsiVideoMse, alasanJpeg: null };
    }
    return {
      t: tile[kameraId],
      mse: undefined,
      alasanJpeg: kameraMse.includes(kameraId)
        ? (gagalMse(mseGagal, kameraId)?.alasan ?? null)
        : null,
    };
  };

  const mulai = async (ganti: boolean) => {
    setSibuk('mulai');
    try {
      const st = await apiLive.mulai(id, ganti);
      setelahMulai(st);
      notifications.show({
        color: 'green',
        message: ganti ? 'Simpang diganti; live simpang ini dimulai.' : 'Live simpang dimulai.',
      });
      if (st.dilewati.length > 0)
        notifications.show({
          color: 'yellow',
          message: `${st.dilewati.length} kamera tidak ikut dipantau karena batas kamera server.`,
        });
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal memulai', message: teksGalatDari(e) });
      segarkan();
    } finally {
      setSibuk(null);
    }
  };

  const tanyaGanti = () =>
    modals.openConfirmModal({
      title: 'Ganti simpang yang dipantau?',
      children: (
        <Text size="sm">
          Live simpang lain yang sedang berjalan akan dihentikan untuk SEMUA penonton, lalu simpang
          ini dimulai.
        </Text>
      ),
      labels: { confirm: 'Ganti ke simpang ini', cancel: 'Batal' },
      confirmProps: { color: 'orange' },
      onConfirm: () => void mulai(true),
    });

  const tanyaHenti = () =>
    modals.openConfirmModal({
      title: 'Hentikan live simpang?',
      children: (
        <Text size="sm">
          Semua kamera simpang ini berhenti untuk SEMUA penonton. Angka berhenti direkam sampai live
          dimulai lagi.
        </Text>
      ),
      labels: { confirm: 'Hentikan live simpang', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setSibuk('henti');
        try {
          await apiLive.henti(id);
          notifications.show({ color: 'green', message: 'Live simpang dihentikan.' });
        } catch (e) {
          notifications.show({
            color: 'red',
            title: 'Gagal menghentikan',
            message: teksGalatDari(e),
          });
        } finally {
          setSibuk(null);
          segarkan();
        }
      },
    });

  const bagianTile =
    kaki.length === 0 ? (
      <Paper withBorder radius="md" p="xl">
        <Text size="sm" c="dimmed" ta="center">
          Simpang ini belum punya kamera. Atur kaki simpang di halaman Kamera.
        </Text>
      </Paper>
    ) : seluler ? (
      <Stack gap="xs">
        {urutSeluler.length > 1 && (
          <SegmentedControl
            fullWidth
            value={terpilih?.kameraId ?? ''}
            onChange={setPilihSeluler}
            data={urutSeluler.map((k) => ({ value: k.kameraId, label: k.arah }))}
            aria-label="Pilih kaki simpang"
          />
        )}
        {terpilih && (
          <TileKamera
            kaki={terpilih}
            {...videoTile(terpilih.kameraId)}
            ringkas={ringkasPer.get(terpilih.kameraId)}
            kotak={kotak}
            marker={marker}
            cat={cat}
            labelJenis={labelJenis}
            liveAktif={aktif}
            teksNonaktif={teksPantau}
          />
        )}
        {urutSeluler.length === 0 && (
          <Text size="sm" c="dimmed">
            Belum ada kaki berarah (U/T/S/B).
          </Text>
        )}
      </Stack>
    ) : (
      <Box
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${Math.max(1, jumlahKolom(slot))}, minmax(0, 1fr))`,
          gap: 'var(--mantine-spacing-xs)',
        }}
      >
        {slot.map((s) => (
          <div key={s.arah} style={{ gridRow: s.baris, gridColumn: s.kolom, minWidth: 0 }}>
            <TileKamera
              kaki={s.kaki}
              {...videoTile(s.kaki.kameraId)}
              ringkas={ringkasPer.get(s.kaki.kameraId)}
              kotak={kotak}
              marker={marker}
              cat={cat}
              labelJenis={labelJenis}
              liveAktif={aktif}
              teksNonaktif={teksPantau}
            />
          </div>
        ))}
        {slot.length === 0 && (
          <Text size="sm" c="dimmed">
            Belum ada kaki berarah (U/T/S/B).
          </Text>
        )}
      </Box>
    );

  if (!data)
    return (
      <Stack gap="md" p={{ base: 'sm', md: 'md' }} w="100%">
        <Group gap="xs" wrap="wrap">
          <Button
            component={Link}
            to="/app/pantau"
            variant="subtle"
            size="sm"
            leftSection={<FiArrowLeft />}
          >
            Semua simpang
          </Button>
        </Group>
        {galat ? (
          <Alert color="red" variant="light" icon={<FiAlertTriangle />} title="Gagal memuat">
            {galat.teks} {galat.tidakAda ? '' : 'Dicoba lagi otomatis.'}
          </Alert>
        ) : (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Memuat simpang…
            </Text>
          </Group>
        )}
      </Stack>
    );

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div style={{ minWidth: 0 }}>
          <Button
            component={Link}
            to="/app/pantau"
            variant="subtle"
            size="xs"
            px={0}
            leftSection={<FiArrowLeft />}
          >
            Semua simpang
          </Button>
          <Title order={3} style={{ overflowWrap: 'anywhere' }}>
            {data.nama}
          </Title>
          <Group gap={4} wrap="wrap" mt={4}>
            <Badge color={aktif ? 'green' : 'gray'} variant="light">
              {aktif
                ? 'Live berjalan'
                : lainAktif
                  ? 'Simpang lain sedang dipantau'
                  : 'Live tidak berjalan'}
            </Badge>
            {teksPantau && pantauOto?.aktif && (otomatis || !aktif) && (
              <Badge color={otomatis ? 'green' : 'orange'} variant={otomatis ? 'light' : 'filled'}>
                {teksPantau}
              </Badge>
            )}
            {aktif && data.live.fpsPerKamera !== null && (
              <Badge variant="outline" color={data.live.peringatanAnggaran ? 'orange' : 'gray'}>
                Maks {data.live.fpsPerKamera} FPS/kamera
              </Badge>
            )}
            {superAdmin && live?.provider && (
              <Badge variant="outline" color="grape">
                Penyedia: {live.provider.toUpperCase()}
              </Badge>
            )}
          </Group>
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Switch
            label="Kotak deteksi"
            checked={kotak}
            onChange={(e) => setKotak(e.currentTarget.checked)}
          />
          <Switch
            label="Marker zona dan garis"
            description="Video langsung saja. Pita 10 m berwarna tingkat macet bila skala meter diisi (eksperimental)"
            checked={marker}
            onChange={(e) => setMarker(e.currentTarget.checked)}
          />
          <Switch
            label="Gaya cat jalan"
            description="Marka seperti cat di aspal (butuh kalibrasi; eksperimental)"
            checked={cat && marker}
            disabled={!marker}
            onChange={(e) => setCat(e.currentTarget.checked)}
          />
          <Tooltip label="Nyalakan Kotak deteksi dulu" disabled={kotak}>
            <div>
              <Switch
                label="Label jenis"
                description={kotak ? 'Video langsung saja' : 'Nyalakan Kotak deteksi dulu'}
                checked={labelJenis && kotak}
                disabled={!kotak}
                onChange={(e) => setLabelJenis(e.currentTarget.checked)}
              />
            </div>
          </Tooltip>
          {aktif && !live?.bolehHenti ? (
            <Tooltip
              label="Hanya super-admin atau yang memulai yang bisa menghentikan. Live berhenti sendiri bila tak ada yang memantau."
              multiline
              w={260}
            >
              <Badge color="green" variant="outline" size="lg">
                Dipantau
              </Badge>
            </Tooltip>
          ) : aktif ? (
            <Button
              color="red"
              variant="light"
              size="sm"
              leftSection={<FiSquare />}
              loading={sibuk === 'henti'}
              disabled={sibuk !== null}
              onClick={tanyaHenti}
            >
              Hentikan live simpang
            </Button>
          ) : otomatis ? (
            <Tooltip
              label="Simpang ini dinyalakan otomatis oleh server; tidak perlu menekan Mulai."
              multiline
              w={260}
            >
              <Badge color="green" variant="outline" size="lg">
                Dipantau otomatis
              </Badge>
            </Tooltip>
          ) : lainAktif && superAdmin ? (
            <Button
              color="orange"
              size="sm"
              leftSection={<FiRepeat />}
              loading={sibuk === 'mulai'}
              disabled={sibuk !== null}
              onClick={tanyaGanti}
            >
              Ganti ke simpang ini
            </Button>
          ) : (
            <Tooltip
              label="Simpang lain sedang dipantau; hanya satu simpang sekaligus. Tunggu sampai selesai."
              disabled={!lainAktif}
              multiline
              w={260}
            >
              <span>
                <Button
                  size="sm"
                  leftSection={<FiPlay />}
                  loading={sibuk === 'mulai'}
                  disabled={sibuk !== null || lainAktif}
                  onClick={() => void mulai(false)}
                >
                  Mulai live simpang
                </Button>
              </span>
            </Tooltip>
          )}
        </Group>
      </Group>

      {galat && (
        <Alert color="red" variant="light" icon={<FiAlertTriangle />} title="Gagal memperbarui">
          {galat.teks} Angka di bawah mungkin bukan yang terbaru.
        </Alert>
      )}
      {aktif && data.live.peringatanAnggaran && (
        <Alert color="orange" variant="light" icon={<FiAlertTriangle />}>
          FPS per kamera di bawah 3: hitungan bisa meleset karena kendaraan terlewat.
        </Alert>
      )}

      {seluler ? (
        <Stack gap="sm">
          {bagianTile}
          <PanelLampuBayangan
            b={data.bayangan}
            tile={tileTingkat}
            onDetail={() => setDrawer(true)}
          />
        </Stack>
      ) : (
        <Grid gap="md" align="stretch">
          <Grid.Col span={{ base: 12, lg: 8 }}>{bagianTile}</Grid.Col>
          <Grid.Col span={{ base: 12, lg: 4 }}>
            <PanelLampuBayangan
              b={data.bayangan}
              tile={tileTingkat}
              onDetail={() => setDrawer(true)}
            />
          </Grid.Col>
        </Grid>
      )}
      <PolaSimpang simpangId={id} kaki={kaki} />
      <DrawerKaki
        opened={drawer}
        onClose={() => setDrawer(false)}
        seluler={Boolean(seluler)}
        bayangan={data.bayangan}
        kaki={kaki}
        tile={tileTingkat}
      />

      <FooterCatatan data={data} />
      <Text size="xs" c="dimmed">
        Video dapat menampakkan wajah dan plat nomor (area privasi ditutup). Jangan dibagikan atau
        direkam. Live berhenti sendiri ±2,5 menit setelah tidak ada yang membuka halaman ini.
      </Text>
    </Stack>
  );
}
