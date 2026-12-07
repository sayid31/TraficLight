/**
 * Satu sesi hitung manual: pemutar + papan pencatat + penghitung + daftar kejadian + antre otomatis dari tabel (isi awal zona) + dialog antre manual (N) +
 * simpan otomatis + hasil banding. Waktu kejadian = mediaTime frame yang sedang tampil (rvfc).
 */
import {
  ActionIcon,
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Modal,
  Paper,
  SegmentedControl,
  Slider,
  Stack,
  Switch,
  Table,
  Tabs,
  Text,
  Textarea,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import type { KonfigKamera } from '@server/lalin/konfig';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { FiPause, FiPlay, FiRotateCcw, FiRotateCw } from 'react-icons/fi';
import { hitung, menitDari, sampelMenit, waktuAntre } from '~/lib/hitung/agregasi';
import { pesanGalatGt, selesaiSesi, urlCsvGt } from '~/lib/hitung/api';
import { keadaanAwal, perJenisKosong, reducerHitung } from '~/lib/hitung/kejadian';
import {
  type AksiHitungKey,
  akhirPotongan,
  aksiCatat,
  DAFTAR_PINTASAN,
  formatWaktu,
  HURUF_MODE,
  harusJedaPotongan,
  KECEPATAN,
  kecepatanBerikut,
  mulaiPotongan,
  potonganBerikut,
  sedangMengetikEl,
  statusPapan,
  UKURAN_POTONGAN,
  WARNA_MODE,
} from '~/lib/hitung/pintasan';
import {
  type InfoKlipGt,
  type Jenis,
  LABEL_TIPE,
  type LogGt,
  type SumberWaktu,
  type TipeKejadian,
} from '~/lib/hitung/tipe';
import { DaftarKejadianHitung } from './DaftarKejadianHitung';
import { DialogAntre } from './DialogAntre';
import { DialogAwalZona } from './DialogAwalZona';
import { HasilBanding } from './HasilBanding';
import { PemutarHitung } from './PemutarHitung';
import { RingkasAntre } from './RingkasAntre';
import { TabelHitungan } from './TabelHitungan';
import { usePintasanHitung } from './usePintasanHitung';
import { useSimpanHitung } from './useSimpanHitung';

export function SesiHitung({
  awal,
  info,
  konfig,
  onKeluar,
}: {
  awal: LogGt;
  info: InfoKlipGt;
  konfig: KonfigKamera | null;
  onKeluar(): void;
}) {
  const [state, dispatch] = useReducer(reducerHitung, undefined, () =>
    reducerHitung(keadaanAwal(), {
      tipe: 'muat',
      kejadian: awal.kejadian,
      sampelAntre: awal.sampelAntre,
      catatanKlip: awal.catatanKlip,
      awalZona: awal.awalZona ?? null,
      durasi: info.durasi,
    }),
  );
  const stateRef = useRef(state);
  stateRef.current = state;
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const waktuRef = useRef(0);
  const terakhirTampil = useRef(-1);
  const [waktu, setWaktu] = useState(0);
  const [main, setMain] = useState(false);
  const mainRef = useRef(false);
  const [kecepatan, setKecepatan] = useState<number>(1);
  const [mode, setMode] = useState<TipeKejadian>('masuk');
  const [sumber, setSumber] = useState<SumberWaktu>('currentTime');
  const [dialog, setDialog] = useState<number | null>(null);
  const dialogRef = useRef<number | null>(null);
  const [dialogAwal, setDialogAwal] = useState(() => !awal.awalZona && !awal.selesai);
  const [ubahAwal, setUbahAwal] = useState(false);
  const menitBatasRef = useRef(Math.floor((state.batasTonton - 30) / 60));
  const lanjutSetelah = useRef(false);
  const [selesai, setSelesai] = useState(!!awal.selesai);
  const [tabAktif, setTabAktif] = useState<string>('hitung');
  const siapRef = useRef(false);
  const [potonganOn, setPotonganOn] = useState(false);
  const [ukuranPot, setUkuranPot] = useState<number>(5);
  const potonganRef = useRef(false);
  potonganRef.current = potonganOn;
  const ukuranPotRef = useRef(5);
  ukuranPotRef.current = ukuranPot;
  const potMulaiRef = useRef<number | null>(null);
  const [bantuan, setBantuan] = useState(false);
  const [mengetik, setMengetik] = useState(false);
  const wadahRef = useRef<HTMLDivElement | null>(null);
  const durasi = info.durasi;

  const simpan = useSimpanHitung(awal, state, (rev) =>
    dispatch({ tipe: 'tersimpan', revisi: rev }),
  );

  const bukaDialog = useCallback(
    (m: number) => {
      // Detik ke-30 di luar durasi (menit parsial): tidak ada frame untuk dihitung.
      if (waktuAntre(m) >= durasi) {
        notifications.show({
          color: 'yellow',
          title: `Menit ${m} tidak punya detik ke-30`,
          message: 'Klip berakhir sebelum detik ke-30 menit ini; antrean tidak dihitung.',
        });
        return;
      }
      const v = videoRef.current;
      lanjutSetelah.current = mainRef.current;
      v?.pause();
      if (v) v.currentTime = Math.min(waktuAntre(m), durasi - 0.001); // seek tepat ke detik ke-30
      dialogRef.current = m;
      setDialog(m);
    },
    [durasi],
  );

  const onWaktu = useCallback(
    (t: number) => {
      waktuRef.current = t;
      if (mainRef.current ? Math.abs(t - terakhirTampil.current) >= 0.1 : true) {
        terakhirTampil.current = t;
        setWaktu(t);
      }
      // Antre otomatis: menit baru yang detik ke-30-nya terlewati (ditonton/di-seek maju) diturunkan dari tabel.
      const menitT = Math.floor((t - 30) / 60);
      if (menitT > menitBatasRef.current) {
        menitBatasRef.current = menitT;
        dispatch({ tipe: 'batas', t });
      }
      // Mode potongan: jeda di ujung potongan. Dialog antre manual (N) mengisi dialogRef dan menahan jeda potongan.
      if (
        mainRef.current &&
        dialogRef.current === null &&
        potonganRef.current &&
        potMulaiRef.current !== null &&
        harusJedaPotongan(t, akhirPotongan(potMulaiRef.current, ukuranPotRef.current, durasi))
      )
        videoRef.current?.pause();
    },
    [durasi],
  );

  /** Potongan aktif saat mulai putar: yang memuat posisi video; bila sudah di ujungnya, potongan berikutnya. */
  const tetapkanPotongan = useCallback(() => {
    const v = videoRef.current;
    if (!v || !potonganRef.current) return;
    const u = ukuranPotRef.current;
    let mulai = mulaiPotongan(v.currentTime, u);
    if (harusJedaPotongan(v.currentTime, akhirPotongan(mulai, u, durasi)))
      mulai = potonganBerikut(mulai, u, durasi);
    potMulaiRef.current = mulai;
  }, [durasi]);

  const onMain = useCallback(
    (p: boolean) => {
      mainRef.current = p;
      setMain(p);
      if (p) tetapkanPotongan();
      if (!p) void simpan.simpanSekarang();
    },
    [simpan.simpanSekarang, tetapkanPotongan],
  );

  const cari = useCallback(
    (t: number) => {
      const v = videoRef.current;
      if (!v) return;
      v.currentTime = Math.min(Math.max(0, t), Math.max(0, durasi - 0.001));
    },
    [durasi],
  );

  const putar = useCallback(() => {
    const v = videoRef.current;
    if (!v || dialogRef.current !== null) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
  }, []);

  const aturKecepatan = useCallback((k: number) => {
    setKecepatan(k);
    const v = videoRef.current;
    if (v) v.playbackRate = k;
  }, []);

  const catat = useCallback(
    (jenis: Jenis, tipe?: TipeKejadian) => {
      if (dialogRef.current !== null) return;
      const v = videoRef.current;
      dispatch(
        aksiCatat({
          waktu: waktuRef.current,
          durasi,
          jenis,
          tipe: tipe ?? modeRef.current,
          kecepatan: v?.playbackRate ?? 1,
        }),
      );
    },
    [durasi],
  );
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const kecRef = useRef(kecepatan);
  kecRef.current = kecepatan;

  /** Awal potongan yang sedang dipakai (tetap di potongan terakhir yang diputar bila jeda di ujungnya). */
  const potonganSekarang = () => {
    const u = ukuranPotRef.current;
    const t = videoRef.current?.currentTime ?? waktuRef.current;
    const p = potMulaiRef.current;
    if (p !== null && t >= p - 0.05 && t <= p + u + 0.5) return p;
    return mulaiPotongan(t, u);
  };
  const putarPotongan = (mulai: number) => {
    const v = videoRef.current;
    if (!v || dialogRef.current !== null || !potonganRef.current) return;
    potMulaiRef.current = mulai;
    v.currentTime = Math.min(mulai, Math.max(0, durasi - 0.001));
    void v.play().catch(() => undefined);
  };
  const ulangiPotongan = () => putarPotongan(potonganSekarang());
  const potonganLanjut = () =>
    putarPotongan(potonganBerikut(potonganSekarang(), ukuranPotRef.current, durasi));

  usePintasanHitung((a: AksiHitungKey) => {
    switch (a.tipe) {
      case 'catat':
        return catat(a.jenis);
      case 'mode':
        return setMode(a.mode);
      case 'putar':
        return putar();
      case 'undo':
      case 'redo':
        return dispatch({ tipe: a.tipe });
      case 'lompat':
        return cari(waktuRef.current + a.detik);
      case 'frame':
        videoRef.current?.pause();
        return cari(waktuRef.current + a.arah / (info.fps || 30));
      case 'kecepatan':
        return aturKecepatan(kecepatanBerikut(kecRef.current, a.arah));
      case 'antre': {
        if (dialogRef.current !== null) return;
        return bukaDialog(menitDari(waktuRef.current));
      }
      case 'simpan':
        return void simpan.simpanSekarang();
      case 'bantuan':
        return setBantuan(true);
      case 'potonganUlang':
        return ulangiPotongan();
      case 'potonganBerikut':
        return potonganLanjut();
    }
  }, tabAktif === 'hitung');

  // Penanda papan ketik: nonaktif saat fokus di isian teks.
  useEffect(() => {
    const masuk = (e: FocusEvent) => {
      const el = e.target as HTMLElement | null;
      setMengetik(
        sedangMengetikEl({
          tag: el?.tagName ?? '',
          tipeInput: el?.tagName === 'INPUT' ? (el as HTMLInputElement).type : undefined,
          editable: !!el?.isContentEditable,
        }),
      );
    };
    const keluarFokus = () => setMengetik(false);
    document.addEventListener('focusin', masuk);
    document.addEventListener('focusout', keluarFokus);
    return () => {
      document.removeEventListener('focusin', masuk);
      document.removeEventListener('focusout', keluarFokus);
    };
  }, []);

  /** Kembalikan fokus ke wadah papan setelah klik video/slider/tombol (bukan isian teks atau tab). */
  const pulihkanFokus = () => {
    requestAnimationFrame(() => {
      const w = wadahRef.current;
      const a = document.activeElement as HTMLElement | null;
      if (!w || !a || a === w || !w.contains(a)) return;
      if (a.getAttribute('role') === 'tab') return;
      if (
        sedangMengetikEl({
          tag: a.tagName,
          tipeInput: (a as HTMLInputElement).type,
          editable: a.isContentEditable,
        })
      )
        return;
      w.focus({ preventScroll: true });
    });
  };
  const papan = statusPapan({
    tabHitung: tabAktif === 'hitung',
    dialog: dialog !== null || bantuan || dialogAwal || ubahAwal,
    mengetik,
  });

  // Peringatan sebelum menutup tab bila ada perubahan belum tersimpan.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (stateRef.current.kotor) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);

  const menitSekarang = menitDari(waktu);
  const hMenit = useMemo(
    () => hitung(state.kejadian, menitSekarang),
    [state.kejadian, menitSekarang],
  );
  const hTotal = useMemo(() => hitung(state.kejadian), [state.kejadian]);
  const sampelDialog = dialog === null ? null : sampelMenit(state.sampelAntre, dialog);

  const tutupDialog = () => {
    dialogRef.current = null;
    setDialog(null);
    if (lanjutSetelah.current) void videoRef.current?.play().catch(() => undefined);
    lanjutSetelah.current = false;
  };

  /** Simpan dulu sebelum pindah klip/sesi; bila gagal, minta konfirmasi sebelum membuang perubahan. */
  const keluar = async () => {
    videoRef.current?.pause();
    const ok = await simpan.simpanSekarang();
    if (ok) return onKeluar();
    modals.openConfirmModal({
      title: 'Perubahan belum tersimpan',
      children: (
        <Text size="sm">Simpan gagal. Keluar sekarang akan membuang perubahan terakhir.</Text>
      ),
      labels: { confirm: 'Keluar tanpa simpan', cancel: 'Tetap di sini' },
      confirmProps: { color: 'red' },
      onConfirm: onKeluar,
    });
  };

  /** Kosongkan semua hitungan sesi ini lewat konfirmasi; satu langkah undo (Ctrl+Z mengembalikan). */
  const resetHitungan = () => {
    const { kejadian, sampelAntre, awalZona } = stateRef.current;
    if (kejadian.length === 0 && sampelAntre.length === 0 && awalZona === null) return;
    videoRef.current?.pause();
    modals.openConfirmModal({
      title: 'Reset hitungan sesi ini?',
      children: (
        <Text size="sm">
          {kejadian.length} kejadian dan {sampelAntre.length} sampel antrean akan dihapus, dan isi
          awal zona dikosongkan (akan diminta lagi). Anda bisa mengembalikannya dengan Urungkan
          (Ctrl+Z) selama halaman ini belum ditutup.
        </Text>
      ),
      labels: { confirm: 'Reset semua', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        dispatch({ tipe: 'reset' });
        setDialogAwal(true); // reset mengosongkan isi awal zona: minta diisi lagi
      },
    });
  };

  const selesaikan = async () => {
    const ok = await simpan.simpanSekarang();
    if (!ok) {
      notifications.show({ color: 'red', title: 'Belum tersimpan', message: 'Simpan gagal.' });
      return;
    }
    try {
      await selesaiSesi(awal.klip, awal.sid);
      setSelesai(true);
      notifications.show({ color: 'green', title: 'Sesi selesai', message: awal.sid });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Gagal menandai selesai',
        message: pesanGalatGt(e),
      });
    }
  };

  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <div style={{ minWidth: 0 }}>
          <Text fw={600} style={{ overflowWrap: 'anywhere' }}>
            {awal.klip} · sesi {awal.jenis}
          </Text>
          <Text size="xs" c="dimmed">
            {simpan.menyimpan ? 'Menyimpan...' : state.kotor ? 'Belum tersimpan' : 'Tersimpan'} ·
            waktu dari {sumber === 'rvfc' ? 'frame video' : 'currentTime (kurang tepat)'}
          </Text>
        </div>
        <Group gap="xs">
          {selesai && (
            <Badge color="green" variant="light">
              selesai
            </Badge>
          )}
          <Button size="xs" variant="default" onClick={() => void keluar()}>
            Ganti klip/sesi
          </Button>
        </Group>
      </Group>
      {simpan.basi && (
        <Alert color="red" title="Sesi diubah di tempat lain">
          Simpan otomatis dihentikan (revisi basi). Muat ulang halaman; perubahan yang belum
          tersimpan di tab ini akan hilang.
        </Alert>
      )}
      {simpan.galat && !simpan.basi && (
        <Alert color="orange" title="Simpan gagal (akan dicoba lagi)">
          {simpan.galat}
        </Alert>
      )}
      <Tabs
        value={tabAktif}
        onChange={(v) => {
          if (v !== 'hitung') videoRef.current?.pause();
          setTabAktif(v ?? 'hitung');
        }}
        keepMounted
      >
        <Tabs.List>
          <Tabs.Tab value="hitung">Hitung</Tabs.Tab>
          <Tabs.Tab value="hasil">Hasil banding</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="hitung" pt="sm">
          <div
            ref={wadahRef}
            tabIndex={-1}
            onPointerUp={pulihkanFokus}
            style={{ outline: 'none' }}
            data-papan-hitung
          >
            <Group align="flex-start" wrap="wrap" gap="md">
              <Stack gap="xs" style={{ flex: '1 1 520px', minWidth: 0 }}>
                <Group justify="space-between" gap="xs" wrap="wrap">
                  <Badge
                    size="xl"
                    radius="sm"
                    variant="filled"
                    color={WARNA_MODE[mode]}
                    tt="none"
                    h={40}
                    aria-live="polite"
                  >
                    Mode: {LABEL_TIPE[mode]} ({HURUF_MODE[mode]})
                  </Badge>
                  <Badge
                    size="lg"
                    variant="light"
                    color={papan.aktif ? 'green' : 'red'}
                    tt="none"
                    styles={{ label: { whiteSpace: 'normal' } }}
                    h="auto"
                    mih={26}
                  >
                    {papan.teks}
                  </Badge>
                </Group>
                <Paper withBorder radius="md" style={{ overflow: 'hidden' }}>
                  <PemutarHitung
                    klip={awal.klip}
                    videoRef={videoRef}
                    lebar={info.lebar}
                    tinggi={info.tinggi}
                    konfig={konfig}
                    onWaktu={onWaktu}
                    onSumber={setSumber}
                    onMain={onMain}
                    onSiap={() => {
                      if (siapRef.current) return;
                      siapRef.current = true;
                      const k = stateRef.current.kejadian;
                      const akhir = k[k.length - 1];
                      if (akhir && waktuRef.current === 0) cari(Math.max(0, akhir.t - 1.5));
                    }}
                  />
                </Paper>
                <Group gap="xs" wrap="nowrap" align="center">
                  <ActionIcon
                    size="lg"
                    variant="default"
                    onClick={() => cari(waktu - 5)}
                    aria-label="Mundur 5 detik"
                  >
                    <FiRotateCcw />
                  </ActionIcon>
                  <Button
                    size="md"
                    onClick={putar}
                    leftSection={main ? <FiPause /> : <FiPlay />}
                    aria-label={main ? 'Jeda' : 'Putar'}
                  >
                    {main ? 'Jeda' : 'Putar'}
                  </Button>
                  <ActionIcon
                    size="lg"
                    variant="default"
                    onClick={() => cari(waktu + 5)}
                    aria-label="Maju 5 detik"
                  >
                    <FiRotateCw />
                  </ActionIcon>
                  <Text size="sm" style={{ whiteSpace: 'nowrap' }} aria-live="off">
                    {formatWaktu(waktu)} / {formatWaktu(durasi)}
                  </Text>
                  <Slider
                    style={{ flex: 1 }}
                    min={0}
                    max={Math.max(1, durasi)}
                    step={0.1}
                    value={Math.min(waktu, durasi)}
                    onChange={cari}
                    label={formatWaktu}
                    aria-label="Posisi video"
                  />
                </Group>
                <Group justify="space-between" gap="xs" wrap="wrap">
                  <SegmentedControl
                    size="xs"
                    value={String(kecepatan)}
                    onChange={(v) => aturKecepatan(Number(v))}
                    data={KECEPATAN.map((k) => ({
                      value: String(k),
                      label: `${String(k).replace('.', ',')}x`,
                    }))}
                  />
                  <Group gap="xs">
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() => dispatch({ tipe: 'undo' })}
                      disabled={state.undo.length === 0}
                    >
                      Urungkan
                    </Button>
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() => dispatch({ tipe: 'redo' })}
                      disabled={state.redo.length === 0}
                    >
                      Ulangi
                    </Button>
                    <Button size="xs" variant="light" onClick={() => bukaDialog(menitSekarang)}>
                      Antre manual menit {menitSekarang} (N)
                    </Button>
                  </Group>
                </Group>
                <Group gap="xs" wrap="wrap" align="center">
                  <Switch
                    size="sm"
                    label="Potongan"
                    checked={potonganOn}
                    onChange={(e) => {
                      setPotonganOn(e.currentTarget.checked);
                      potonganRef.current = e.currentTarget.checked;
                      if (e.currentTarget.checked && mainRef.current) tetapkanPotongan();
                    }}
                  />
                  <SegmentedControl
                    size="xs"
                    disabled={!potonganOn}
                    value={String(ukuranPot)}
                    onChange={(v) => {
                      setUkuranPot(Number(v));
                      ukuranPotRef.current = Number(v);
                      if (mainRef.current) tetapkanPotongan();
                    }}
                    data={UKURAN_POTONGAN.map((u) => ({ value: String(u), label: `${u} dtk` }))}
                  />
                  <Button
                    size="xs"
                    variant="default"
                    disabled={!potonganOn}
                    onClick={ulangiPotongan}
                  >
                    Ulangi potongan (R)
                  </Button>
                  <Button
                    size="xs"
                    variant="default"
                    disabled={!potonganOn}
                    onClick={potonganLanjut}
                  >
                    Potongan berikut (F)
                  </Button>
                  <Button size="xs" variant="default" onClick={() => cari(waktu - 0.5)}>
                    -0,5 dtk (J)
                  </Button>
                  <Button size="xs" variant="default" onClick={() => cari(waktu + 0.5)}>
                    +0,5 dtk (L)
                  </Button>
                </Group>
                <Group gap="xs" align="center">
                  <Text size="xs" c="dimmed">
                    Klik sel tabel atau tekan 1-7 untuk mencatat · A/S/D ganti mode (untuk angka) ·
                    Spasi putar · J/L 0,5 dtk · R/F potongan
                  </Text>
                  <Button size="compact-xs" variant="subtle" onClick={() => setBantuan(true)}>
                    ? Bantuan pintasan
                  </Button>
                </Group>
              </Stack>
              <Stack gap="xs" style={{ flex: '1 1 340px', minWidth: 0 }}>
                <TabelHitungan
                  menit={hMenit}
                  total={hTotal}
                  menitAktif={menitSekarang}
                  onCatat={catat}
                  nonaktif={dialog !== null || dialogAwal || ubahAwal}
                />
                {state.awalZona === null ? (
                  <Alert color="yellow" title="Isi awal zona belum diisi">
                    Antre otomatis belum dihitung.{' '}
                    <Anchor component="button" type="button" onClick={() => setUbahAwal(true)}>
                      Isi sekarang
                    </Anchor>
                  </Alert>
                ) : state.awalZona.dilewati ? (
                  <Alert color="orange" title="Isi awal zona dilewati (dianggap 0)">
                    Antre turunan bisa meleset bila zona tidak kosong pada detik 0.
                  </Alert>
                ) : null}
                <Button
                  size="sm"
                  variant="default"
                  h={44}
                  onClick={() => setUbahAwal(true)}
                  disabled={dialog !== null}
                >
                  {state.awalZona === null ? 'Isi awal zona' : 'Ubah isi awal zona'}
                </Button>
                <RingkasAntre
                  sampel={state.sampelAntre}
                  kejadian={state.kejadian}
                  awal={state.awalZona?.perJenis ?? null}
                  onKembaliTurunan={(menit) => dispatch({ tipe: 'hapusAntreManual', menit })}
                />
                <DaftarKejadianHitung
                  kejadian={state.kejadian}
                  onLompat={cari}
                  onHapus={(n) => dispatch({ tipe: 'hapus', n })}
                />
                <Textarea
                  label="Catatan klip"
                  autosize
                  minRows={1}
                  maxRows={4}
                  maxLength={500}
                  value={state.catatanKlip}
                  onChange={(e) => dispatch({ tipe: 'catatanKlip', teks: e.currentTarget.value })}
                />
                <Group gap="xs">
                  <Button size="sm" onClick={() => void selesaikan()} loading={simpan.menyimpan}>
                    Simpan dan selesai
                  </Button>
                  <Anchor size="sm" href={urlCsvGt(awal.klip, awal.sid)} download>
                    Unduh CSV
                  </Anchor>
                </Group>
                <Button
                  mt="xl"
                  size="md"
                  color="red"
                  variant="light"
                  fullWidth
                  h={48}
                  disabled={
                    state.kejadian.length === 0 &&
                    state.sampelAntre.length === 0 &&
                    state.awalZona === null
                  }
                  onClick={resetHitungan}
                >
                  Reset hitungan
                </Button>
              </Stack>
            </Group>
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="hasil" pt="sm">
          <HasilBanding klip={awal.klip} sid={awal.sid} bisa={selesai} />
        </Tabs.Panel>
      </Tabs>
      <Modal
        opened={bantuan}
        onClose={() => setBantuan(false)}
        title="Pintasan papan ketik"
        size="lg"
      >
        <Table.ScrollContainer minWidth={0}>
          <Table verticalSpacing={4}>
            <Table.Tbody>
              {DAFTAR_PINTASAN.map((d) => (
                <Table.Tr key={d.tombol}>
                  <Table.Td fw={700} style={{ whiteSpace: 'nowrap' }}>
                    {d.tombol}
                  </Table.Td>
                  <Table.Td>{d.arti}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
        <Text size="xs" c="dimmed" mt="xs">
          Mode potongan: video diputar per potongan 5 atau 10 detik dan berhenti di ujungnya.
          Antrean dihitung otomatis dari tabel: isi awal zona + masuk + masuk sisi - keluar, untuk
          tiap menit yang detik ke-30-nya sudah ditonton (semua kendaraan di zona antrean, bukan
          hanya yang berhenti). Satu kendaraan yang terlewat terbawa ke menit berikutnya, jadi untuk
          klip panjang cek dengan N tiap beberapa menit. Nilai manual (N) tidak pernah ditimpa antre
          otomatis.
        </Text>
      </Modal>
      <DialogAntre
        menit={dialog}
        t={dialog === null ? 0 : waktuAntre(dialog)}
        awal={sampelDialog}
        onSimpan={(s) => {
          dispatch({ tipe: 'antre', sampel: s });
          tutupDialog();
        }}
        onTutup={tutupDialog}
      />
      <DialogAwalZona
        buka={dialogAwal || ubahAwal}
        awal={state.awalZona?.perJenis ?? null}
        onSimpan={(perJenis) => {
          dispatch({ tipe: 'awalZona', nilai: { perJenis } });
          setDialogAwal(false);
          setUbahAwal(false);
        }}
        onLewati={() => {
          dispatch({ tipe: 'awalZona', nilai: { perJenis: perJenisKosong(), dilewati: true } });
          setDialogAwal(false);
          setUbahAwal(false);
        }}
        onBatal={
          ubahAwal && state.awalZona !== null && !dialogAwal ? () => setUbahAwal(false) : undefined
        }
      />
    </Stack>
  );
}
