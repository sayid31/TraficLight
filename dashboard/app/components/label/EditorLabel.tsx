/**
 * Tab "Label" editor penanda (C1-C3): muat frame + label, navigasi frame (query `frame`), pintasan papan ketik,
 * dan simpan (lihat `useSimpanLabel`). Kanvas react-konva dimuat malas setelah hidrasi.
 * Pintasan: 1-7 kelas, Del hapus, Ctrl+Z / Ctrl+Shift+Z, Ctrl+S simpan, ←/→ atau A/D pindah frame,
 * E tanpa kendaraan, H sembunyikan penanda, Esc lepas pilihan, + - 0 zoom, Spasi+seret geser.
 */
import { Alert, Button, Group, Paper, Skeleton, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import type { KonfigKamera } from '@server/lalin/konfig';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useSearchParams } from 'react-router';
import {
  hitungPerKelas,
  type KotakLabel,
  PANDANG_AWAL,
  type Pandang,
  rasioBeda,
  type UkuranPx,
  zoomKe,
} from '~/lib/label/kotak';
import { keadaanAwalLabel, reducerLabel } from '~/lib/label/reducer';
import {
  ambilGaleriKlip,
  ambilLabelFrame,
  type GaleriKlip,
  type StatusLabel,
  urlGambarFrame,
} from '~/lib/latih/api';
import { daftarItem } from '~/lib/penanda/kanvas';
import { useHydrated } from '~/lib/time-format';
import { BilahLabel } from './BilahLabel';
import { DaftarFrameLabel, statusItem } from './DaftarFrameLabel';
import { PanelKelas } from './PanelKelas';
import { PanelPralabel } from './PanelPralabel';
import { usePintasanLabel } from './usePintasanLabel';
import { usePralabel } from './usePralabel';
import { useSimpanLabel } from './useSimpanLabel';

const KanvasLabel = lazy(() => import('./KanvasLabel'));

export function EditorLabel({
  klip,
  konfig,
  frameAwal,
}: {
  klip: string;
  konfig: KonfigKamera | null;
  frameAwal: string | null;
}) {
  const terhidrasi = useHydrated();
  const [params, setParams] = useSearchParams();
  const [galeri, setGaleri] = useState<GaleriKlip | null>(null);
  const [galatMuat, setGalatMuat] = useState<string | null>(null);
  const [state, dispatch] = useReducer(reducerLabel, undefined, () => keadaanAwalLabel());
  const [statusFrame, setStatusFrame] = useState<StatusLabel>('belum');
  const [muatLabel, setMuatLabel] = useState<'memuat' | 'siap' | 'galat'>('memuat');
  const [belumSaja, setBelumSaja] = useState(false);
  const [pandang, setPandang] = useState<Pandang>(PANDANG_AWAL);
  const [sembunyi, setSembunyi] = useState(false);
  const [ukuranGambar, setUkuranGambar] = useState<UkuranPx | null>(null);
  const spasiRef = useRef(false);

  const frame = params.get('frame') ?? frameAwal;
  const daftar = useMemo(() => galeri?.frame ?? [], [galeri]);

  // Muat daftar frame klip.
  useEffect(() => {
    let batal = false;
    setGaleri(null);
    setGalatMuat(null);
    ambilGaleriKlip(klip)
      .then((g) => !batal && setGaleri(g))
      .catch(
        (e: unknown) =>
          !batal && setGalatMuat(e instanceof Error ? e.message : 'Gagal memuat frame.'),
      );
    return () => {
      batal = true;
    };
  }, [klip]);

  const ubahFrame = useCallback(
    (nama: string) => {
      const p = new URLSearchParams(params);
      p.set('frame', nama);
      setParams(p, { replace: true });
    },
    [params, setParams],
  );

  // Frame belum dipilih (atau tak ada di daftar): pilih frame belum berlabel pertama, lalu frame pertama.
  useEffect(() => {
    if (!galeri || daftar.length === 0) return;
    if (frame && daftar.some((f) => f.nama === frame)) return;
    const pilih = daftar.find((f) => statusItem(f) === 'belum') ?? daftar[0];
    if (pilih) ubahFrame(pilih.nama);
  }, [galeri, daftar, frame, ubahFrame]);

  const frameAda = daftar.some((f) => f.nama === frame);
  // Muat label frame aktif.
  useEffect(() => {
    if (!frame || !frameAda) return;
    let batal = false;
    setMuatLabel('memuat');
    dispatch({ tipe: 'muat', kotak: [] });
    ambilLabelFrame(klip, frame)
      .then((r) => {
        if (batal) return;
        dispatch({ tipe: 'muat', kotak: r.kotak });
        setStatusFrame(r.status);
        setMuatLabel('siap');
      })
      .catch(() => !batal && setMuatLabel('galat'));
    return () => {
      batal = true;
    };
  }, [klip, frame, frameAda]);

  const simpan = useSimpanLabel({
    klip,
    frame,
    state,
    dispatch,
    statusFrame,
    setStatusFrame,
    onStatus: (nama, status, kotak) =>
      setGaleri((g) =>
        g
          ? {
              ...g,
              frame: g.frame.map((f) =>
                f.nama === nama ? { ...f, status, kotak, berlabel: status !== 'belum' } : f,
              ),
            }
          : g,
      ),
  });
  const { simpanSekarang } = simpan;

  const kosongRef = useRef(false);
  kosongRef.current = simpan.kosongTertahan;
  const indeks = daftar.findIndex((f) => f.nama === frame);
  const pindah = useCallback(
    async (nama: string | undefined) => {
      if (!nama || nama === frame) return;
      if (!(await simpanSekarang())) {
        if (kosongRef.current)
          notifications.show({
            id: 'label-kosong-tertahan',
            color: 'yellow',
            title: 'Pilih dulu sebelum pindah frame',
            message:
              'Semua kotak frame ini dihapus. Pilih "Tandai tanpa kendaraan" atau "Hapus label" (atau urungkan).',
          });
        return;
      }
      ubahFrame(nama);
    },
    [frame, simpanSekarang, ubahFrame],
  );
  const sebelum = indeks > 0 ? daftar[indeks - 1]?.nama : undefined;
  const berikut = indeks >= 0 ? daftar[indeks + 1]?.nama : undefined;

  const bolehEdit = muatLabel === 'siap';
  const pilihKelas = useCallback((k: number) => {
    dispatch({ tipe: 'kelasAktif', kelas: k });
    dispatch({ tipe: 'ubahKelas', kelas: k });
  }, []);
  const zoomTengah = (faktor: number) => {
    const u = { lebar: 1000, tinggi: 1000 };
    setPandang((p) => zoomKe(p, faktor, u.lebar / 2, u.tinggi / 2, u));
  };

  const pralabel = usePralabel(klip, frame, dispatch);
  usePintasanLabel(
    {
      state,
      dispatch,
      berikut,
      sebelum,
      pindah,
      simpanSekarang,
      tandaiKosong: simpan.tandaiKosong,
      pilihKelas,
      zoom: zoomTengah,
      fit: () => setPandang(PANDANG_AWAL),
      alihPenanda: () => setSembunyi((v) => !v),
      pralabel: () => void pralabel.jalankan(),
    },
    spasiRef,
  );

  // Penanda kamera: disembunyikan bila belum ada, rasio frame beda >1%, atau dimatikan (H).
  const ukuranAcuan = konfig?.ukuranAcuan ?? null;
  const tanpaPenanda = !konfig || daftarItem(konfig).length === 0;
  const rasioTakCocok = !!ukuranAcuan && !!ukuranGambar && rasioBeda(ukuranGambar, ukuranAcuan);
  const konfigTampil = !sembunyi && !tanpaPenanda && !rasioTakCocok ? konfig : null;
  const catatanPenanda = tanpaPenanda
    ? 'Penanda kamera belum ada.'
    : rasioTakCocok
      ? 'Penanda disembunyikan: rasio frame berbeda dari gambar acuan penanda.'
      : null;

  const jumlah = useMemo(() => hitungPerKelas(state.kotak), [state.kotak]);
  const teksSimpan = simpan.menyimpan
    ? 'Menyimpan…'
    : simpan.galat
      ? 'Gagal menyimpan'
      : state.kotor
        ? 'Belum disimpan'
        : 'Tersimpan';
  const warnaSimpan = simpan.menyimpan
    ? 'blue'
    : simpan.galat
      ? 'red'
      : state.kotor
        ? 'yellow'
        : 'teal';

  if (galatMuat)
    return (
      <Alert color="red" title="Gagal memuat klip">
        {galatMuat}
      </Alert>
    );
  if (!galeri) return <Skeleton h={300} />;
  if (daftar.length === 0)
    return (
      <Alert color="blue" title="Belum ada frame">
        Klip ini belum punya frame. Ambil frame dulu di halaman Latih.
      </Alert>
    );

  const _kotakDipilih = state.kotak.find((k: KotakLabel) => k.id === state.terpilih);
  return (
    <Stack gap="sm">
      <BilahLabel
        state={state}
        statusFrame={statusFrame}
        simpan={simpan}
        sembunyi={sembunyi}
        dispatch={dispatch}
        onZoom={zoomTengah}
        onFit={() => setPandang(PANDANG_AWAL)}
        onSembunyi={() => setSembunyi((v) => !v)}
        teksSimpan={teksSimpan}
        warnaSimpan={warnaSimpan}
      />

      {simpan.kosongTertahan && (
        <Alert color="yellow" title="Semua kotak dihapus">
          <Stack gap="xs">
            <Text size="sm">
              Frame ini sebelumnya berlabel. Simpan otomatis berhenti. Pilih satu.
            </Text>
            <Group gap="xs" wrap="wrap">
              <Button size="sm" onClick={simpan.tandaiKosong}>
                Tandai tanpa kendaraan
              </Button>
              <Button size="sm" color="red" variant="light" onClick={simpan.hapusLabel}>
                Hapus label
              </Button>
              <Button
                size="sm"
                variant="default"
                onClick={() => dispatch({ tipe: 'undo' })}
                disabled={state.undo.length === 0}
              >
                Urungkan
              </Button>
            </Group>
          </Stack>
        </Alert>
      )}
      {muatLabel === 'galat' && (
        <Alert color="red" title="Gagal memuat label frame">
          Muat ulang halaman, atau pilih frame lain.
        </Alert>
      )}

      <Group align="flex-start" wrap="wrap" gap="md">
        <Stack gap="xs" style={{ flex: '1 1 480px', minWidth: 0 }}>
          <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
            {terhidrasi && frame ? (
              <Suspense fallback={<Skeleton h={300} radius={0} />}>
                <KanvasLabel
                  urlGambar={urlGambarFrame(klip, frame)}
                  konfig={konfigTampil}
                  kotak={state.kotak}
                  terpilih={state.terpilih}
                  kelasAktif={state.kelasAktif}
                  bolehEdit={bolehEdit}
                  pandang={pandang}
                  onPandang={setPandang}
                  spasiRef={spasiRef}
                  ukuranAwal={ukuranAcuan ?? { lebar: 1280, tinggi: 574 }}
                  onUkuranGambar={setUkuranGambar}
                  onTambah={(k) => dispatch({ tipe: 'tambah', kotak: k })}
                  onGanti={(k) => dispatch({ tipe: 'ganti', kotak: k })}
                  onPilih={(id) => dispatch({ tipe: 'pilih', id })}
                  usulan={state.usulan}
                  usulanTerpilih={state.usulanTerpilih}
                  onPilihUsulan={(id) => dispatch({ tipe: 'pilihUsulan', id })}
                />
              </Suspense>
            ) : (
              <Skeleton h={300} radius={0} />
            )}
          </Paper>
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="xs" c="dimmed">
              Seret di area kosong = kotak baru · roda/cubit = zoom · Spasi+seret atau dua jari =
              geser · E = tanpa kendaraan
            </Text>
            <Button size="xs" variant="subtle" onClick={simpan.tandaiKosong} disabled={!bolehEdit}>
              Tandai tanpa kendaraan
            </Button>
            <Button
              size="xs"
              variant="subtle"
              color="red"
              onClick={simpan.hapusLabel}
              disabled={!bolehEdit || statusFrame === 'belum'}
            >
              Hapus label
            </Button>
          </Group>
          {catatanPenanda && (
            <Text size="xs" c="dimmed">
              {catatanPenanda}
            </Text>
          )}
        </Stack>
        <Stack gap="md" style={{ flex: '1 1 240px', minWidth: 0, maxWidth: 420 }}>
          <PanelKelas
            kelasAktif={state.kelasAktif}
            jumlah={jumlah}
            bolehEdit={bolehEdit}
            onKelas={pilihKelas}
          />
          <PanelPralabel
            conf={pralabel.conf}
            onConf={pralabel.setConf}
            memuat={pralabel.memuat}
            bolehEdit={bolehEdit}
            jumlahUsulan={state.usulan.length}
            onJalankan={() => void pralabel.jalankan()}
            onTerimaSemua={() => dispatch({ tipe: 'terimaSemuaUsulan' })}
            onBuangSemua={() => dispatch({ tipe: 'buangSemuaUsulan' })}
          />
          <DaftarFrameLabel
            frame={daftar}
            aktif={frame}
            gt={galeri.gt}
            belumSaja={belumSaja}
            onBelumSaja={setBelumSaja}
            onPilih={(n) => void pindah(n)}
            onSebelum={sebelum ? () => void pindah(sebelum) : undefined}
            onBerikut={berikut ? () => void pindah(berikut) : undefined}
          />
        </Stack>
      </Group>
    </Stack>
  );
}
