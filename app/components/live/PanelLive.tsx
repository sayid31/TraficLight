import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import type { SumberLive } from '@server/deteksi/kontrak-live';
import { useEffect, useState } from 'react';
import { FiAlertTriangle, FiEye, FiPlay, FiRepeat, FiSquare, FiUsers } from 'react-icons/fi';
import {
  CATATAN_KOTAK,
  ID_REKAMAN_UJI,
  judulGalat,
  labelKameraAktif,
  PERINGATAN_PRIVASI,
  TEKS_TAMPILAN_RINGAN,
  TEKS_VIDEO_SAJA,
  teksFps,
  teksMenontonSimpang,
  teksPenonton,
  teksPeringatanFps,
  teksSimpangBerhenti,
  teksStatus,
} from '~/lib/live/format';
import { usePakaiLive } from '~/lib/live/pakai-live';
import {
  adaGarisMasukPenanda,
  CATATAN_WARNA,
  legendaWarna,
  pesanArahTerbalikLive,
} from '~/lib/live/penanda-live';
import { KanvasLive } from './KanvasLive';
import { KartuHitungan } from './KartuHitungan';
import { VideoLive } from './VideoLive';

/**
 * Panel live + deteksi untuk satu kamera (semua peran login). Nonton bareng: banyak penonton menonton sesi yang
 * sama; kamera lain yang sedang ditayangkan ditolak, kecuali super-admin yang boleh menggantinya untuk semua.
 */
export function PanelLive({
  kameraId,
  superAdmin = false,
}: {
  kameraId: string;
  superAdmin?: boolean;
}) {
  const {
    status,
    frame,
    deteksi,
    infoVideo,
    selisihMs,
    videoRef,
    riwayat,
    penanda,
    kedipMulai,
    statistik,
    mulai,
    henti,
  } = usePakaiLive();
  const [sumber, setSumber] = useState<SumberLive>('cctv');
  const [tampilKotak, setTampilKotak] = useState(true);
  // Zona, garis masuk/berhenti, dan area lain dari penanda versi aktif sesi (dikirim server ke semua penonton).
  const [tampilPenanda, setTampilPenanda] = useState(true);
  // Interpolasi/ekstrapolasi posisi kotak per id (hanya tampilan); matikan bila kotak terasa melenceng.
  const [halus, setHalus] = useState(true);
  // Kotak terkunci (track baru yang bertumpuk dengan kendaraan yang sudah di zona) disembunyikan bawaan.
  const [semuaKotak, setSemuaKotak] = useState(false);
  const modeMse = infoVideo?.mode === 'mse';
  const [depan, setDepan] = useState<number | null>(null);

  // Penundaan pemutaran video terhadap tepi live (detik), diperbarui 1x/detik hanya pada mode video langsung.
  useEffect(() => {
    if (!modeMse) {
      setDepan(null);
      return;
    }
    const t = setInterval(() => setDepan(statistik()?.depan ?? null), 1000);
    return () => clearInterval(t);
  }, [modeMse, statistik]);
  const latensi = frame?.latensiMs ?? deteksi?.latensiMs;

  const aktif = status.keadaan !== 'diam' && status.keadaan !== 'galat';
  const st = teksStatus(status.keadaan, status.percobaanSambung);
  const bermasalah = status.keadaan === 'galat' || status.keadaan === 'menyambung-ulang';
  const saatIni = status.sumber ?? sumber;
  const target = sumber === 'rekaman' ? ID_REKAMAN_UJI : kameraId;
  const penonton = teksPenonton(status.penonton);
  // Video saja (kamera di luar simpang): tanpa kotak, hitungan, dan FPS. Penonton simpang: sesi milik simpang.
  const tanpaDeteksi = status.tanpaDeteksi;
  const simpang = status.simpang;
  const lainAktif = status.keadaan === 'galat' ? status.galat?.kameraAktif : undefined;
  // Kamera dipindah super-admin saat menonton: sesi berjalan untuk kamera lain dari yang dibuka di halaman ini.
  const dipindah =
    aktif && status.kameraId !== null && status.kameraId !== target && status.kameraId !== kameraId
      ? status.kameraId
      : null;

  const gantiUntukSemua = () => {
    if (!lainAktif) return;
    modals.openConfirmModal({
      title: 'Ganti kamera untuk semua penonton?',
      children: (
        <Text size="sm">
          Kamera {labelKameraAktif(lainAktif)} sedang ditayangkan. Bila diganti, sesi itu dihentikan
          dan semua penontonnya ikut pindah ke kamera ini.
        </Text>
      ),
      labels: { confirm: 'Ganti kamera untuk semua', cancel: 'Batal' },
      confirmProps: { color: 'orange' },
      onConfirm: () => mulai(target, sumber, true),
    });
  };

  return (
    <Paper withBorder radius="md" p="md" data-testid="panel-live">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap">
          <Text fw={600}>{tanpaDeteksi ? 'Live video saja' : 'Live dengan deteksi'}</Text>
          <Group gap="xs" wrap="wrap">
            <Badge color={st.warna} variant="light" data-testid="status-live">
              {st.label}
            </Badge>
            {aktif && penonton && (
              <Badge
                variant="outline"
                color="blue"
                leftSection={<FiUsers size={12} />}
                data-testid="penonton-live"
              >
                {penonton}
              </Badge>
            )}
            {aktif && simpang && (
              <Badge
                variant="light"
                color="grape"
                leftSection={<FiEye size={12} />}
                data-testid="menonton-simpang"
              >
                {teksMenontonSimpang(simpang.nama)}
              </Badge>
            )}
            {aktif && simpang && infoVideo?.mode === 'jpeg' && (
              <Badge variant="outline" color="gray" data-testid="tampilan-ringan">
                {TEKS_TAMPILAN_RINGAN}
              </Badge>
            )}
            {status.keadaan === 'berjalan' && !tanpaDeteksi && (
              <Badge variant="outline" color="gray" data-testid="fps-live">
                {teksFps(status.fps)}
              </Badge>
            )}
          </Group>
        </Group>

        <Alert color="yellow" variant="light" icon={<FiAlertTriangle size={16} />}>
          {PERINGATAN_PRIVASI}
        </Alert>

        <Group gap="xs" wrap="wrap" align="center">
          <SegmentedControl
            size="xs"
            value={sumber}
            onChange={(v) => setSumber(v as SumberLive)}
            disabled={aktif}
            data={[
              { value: 'cctv', label: 'Kamera langsung' },
              { value: 'rekaman', label: 'Rekaman uji' },
            ]}
            aria-label="Sumber video"
          />
          {aktif ? (
            <Button
              size="sm"
              color="red"
              variant="light"
              leftSection={<FiSquare size={14} />}
              onClick={henti}
            >
              {simpang || status.penonton > 1 ? 'Berhenti menonton' : 'Hentikan'}
            </Button>
          ) : (
            <Button
              size="sm"
              leftSection={<FiPlay size={14} />}
              onClick={() => mulai(sumber === 'rekaman' ? ID_REKAMAN_UJI : kameraId, sumber)}
            >
              Mulai pantau
            </Button>
          )}
          {bermasalah && saatIni === 'cctv' && (
            <Button
              size="sm"
              variant="default"
              onClick={() => {
                setSumber('rekaman');
                mulai(ID_REKAMAN_UJI, 'rekaman');
              }}
            >
              Kembali ke rekaman
            </Button>
          )}
          {!tanpaDeteksi && (
            <>
              <Switch
                size="sm"
                checked={tampilKotak}
                onChange={(e) => setTampilKotak(e.currentTarget.checked)}
                label={tampilKotak ? 'Kotak tampil' : 'Kotak disembunyikan'}
              />
              <Switch
                size="sm"
                checked={tampilPenanda}
                onChange={(e) => setTampilPenanda(e.currentTarget.checked)}
                disabled={!penanda}
                label="Tampilkan penanda"
                data-testid="saklar-penanda"
              />
              <Switch
                size="sm"
                checked={halus}
                onChange={(e) => setHalus(e.currentTarget.checked)}
                disabled={!tampilKotak}
                label={halus ? 'Kotak mengikuti gerak' : 'Kotak apa adanya'}
                data-testid="saklar-halus"
              />
              <Switch
                size="sm"
                checked={semuaKotak}
                onChange={(e) => setSemuaKotak(e.currentTarget.checked)}
                disabled={!tampilKotak}
                label="Tampilkan semua kotak"
                description="Termasuk kotak terkunci (abu, putus-putus) yang tidak dihitung"
                data-testid="saklar-semua-kotak"
              />
            </>
          )}
        </Group>

        {tanpaDeteksi && aktif && (
          <Alert color="blue" variant="light" data-testid="video-saja">
            {TEKS_VIDEO_SAJA}
          </Alert>
        )}
        {status.simpangBerhenti && status.keadaan === 'diam' && (
          <Alert
            color="orange"
            variant="light"
            icon={<FiAlertTriangle size={16} />}
            title="Live simpang berhenti"
            data-testid="simpang-berhenti"
          >
            <Stack gap="xs">
              <Text size="sm">{teksSimpangBerhenti(status.simpangBerhenti.nama)}</Text>
              <Group gap="xs">
                <Button
                  size="sm"
                  variant="light"
                  leftSection={<FiPlay size={14} />}
                  onClick={() => mulai(kameraId, 'cctv')}
                >
                  Lanjut live satu kamera
                </Button>
              </Group>
            </Stack>
          </Alert>
        )}

        <div aria-live="polite" data-testid="peringatan-fps">
          {status.keadaan === 'berjalan' && !tanpaDeteksi && status.peringatanFps && (
            <Alert color="orange" title="FPS rendah" icon={<FiAlertTriangle size={16} />}>
              {teksPeringatanFps(status.fps)}
            </Alert>
          )}
        </div>

        {status.keadaan === 'galat' && (
          <Alert
            color="red"
            title={status.galat ? judulGalat(status.galat.kode) : 'Terjadi galat'}
            data-testid="galat-live"
          >
            <Stack gap="xs">
              <Text size="sm">
                {status.galat?.pesan ??
                  status.pesan ??
                  'Pantauan berhenti karena galat. Coba lagi.'}
              </Text>
              {status.galat?.kode.toUpperCase() === 'VIDEO_BUTUH_MSE' && (
                <Group gap="xs" wrap="wrap">
                  <Button
                    size="sm"
                    variant="light"
                    leftSection={<FiRepeat size={14} />}
                    onClick={() => window.location.reload()}
                    data-testid="muat-ulang-halaman"
                  >
                    Muat ulang halaman
                  </Button>
                </Group>
              )}
              {lainAktif && superAdmin && (
                <Group gap="xs" wrap="wrap">
                  <Button
                    size="sm"
                    color="orange"
                    variant="light"
                    leftSection={<FiRepeat size={14} />}
                    onClick={gantiUntukSemua}
                    data-testid="ganti-kamera-semua"
                  >
                    Ganti kamera untuk semua
                  </Button>
                </Group>
              )}
            </Stack>
          </Alert>
        )}
        {dipindah && (
          <Alert color="blue" variant="light" data-testid="kamera-dipindah">
            Super-admin mengganti kamera yang ditayangkan. Sekarang menayangkan{' '}
            {status.kameraNama ? `${status.kameraNama} (${dipindah})` : dipindah}.
          </Alert>
        )}
        {status.keadaan !== 'galat' && status.pesan && (
          <Text size="sm" c="dimmed">
            {status.pesan}
          </Text>
        )}

        {status.keadaan === 'menghubungkan' && !frame && !infoVideo && (
          <Group gap="xs">
            <Loader size="sm" />
            <Text size="sm">Menghubungkan ke server...</Text>
          </Group>
        )}

        {pesanArahTerbalikLive(penanda).length > 0 && (
          <Alert
            color="red"
            variant="light"
            icon={<FiAlertTriangle size={16} />}
            title="Arah garis penanda terbalik"
            data-testid="peringatan-arah-live"
          >
            {pesanArahTerbalikLive(penanda).map((t) => (
              <Text size="sm" key={t}>
                {t}
              </Text>
            ))}
            <Text size="xs" c="dimmed">
              Perbaiki lewat tombol "Balik arah" di editor penanda.
            </Text>
          </Alert>
        )}

        <VideoLive
          videoRef={videoRef}
          riwayat={riwayat}
          lebar={infoVideo?.lebar ?? 0}
          tinggi={infoVideo?.tinggi ?? 0}
          tampil={modeMse}
          tampilKotak={tampilKotak && !tanpaDeteksi}
          halus={halus}
          semuaKotak={semuaKotak}
          penanda={tanpaDeteksi ? null : penanda}
          tampilPenanda={tampilPenanda && !tanpaDeteksi}
          kedipMulai={kedipMulai}
        />
        {!modeMse && !tanpaDeteksi && (
          <KanvasLive
            frame={frame}
            tampilKotak={tampilKotak}
            semuaKotak={semuaKotak}
            penanda={penanda}
            tampilPenanda={tampilPenanda}
            kedipMulai={kedipMulai}
          />
        )}
        {!tanpaDeteksi && tampilKotak && (frame || deteksi) && (
          <Tooltip
            label={CATATAN_WARNA}
            multiline
            w={280}
            withArrow
            events={{ hover: true, focus: true, touch: true }}
          >
            <Group gap="md" wrap="wrap" data-testid="legenda-warna" tabIndex={0}>
              {legendaWarna(adaGarisMasukPenanda(penanda)).map((l) => (
                <Group key={l.label} gap={6} wrap="nowrap">
                  <span
                    aria-hidden="true"
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: 2,
                      border: `2px solid ${l.warna}`,
                      display: 'inline-block',
                    }}
                  />
                  <Text size="xs">{l.label}</Text>
                </Group>
              ))}
            </Group>
          </Tooltip>
        )}
        {!frame && !infoVideo && status.keadaan === 'diam' && (
          <Text size="sm" c="dimmed">
            Belum ada gambar. Pilih sumber lalu tekan "Mulai pantau". Hanya satu kamera yang bisa
            ditayangkan pada satu waktu; penonton lain bisa ikut menonton kamera yang sama.
          </Text>
        )}

        <Text size="xs" c="dimmed" data-testid="catatan-live">
          {tanpaDeteksi ? '' : `${CATATAN_KOTAK} ${CATATAN_WARNA}`}
          {!tanpaDeteksi && latensi !== undefined
            ? ` Latensi deteksi ${Math.round(latensi)} ms.`
            : ''}
          {modeMse
            ? ` Video langsung${depan !== null ? ` (tertunda ${depan.toFixed(1)} dtk dari tepi live)` : ''}.${
                !tanpaDeteksi && selisihMs !== null
                  ? ` Selisih kotak terhadap video ${selisihMs} ms.`
                  : ''
              }`
            : ''}
        </Text>

        {!tanpaDeteksi && <KartuHitungan h={frame?.hitungan ?? deteksi?.hitungan ?? null} />}
      </Stack>
    </Paper>
  );
}
