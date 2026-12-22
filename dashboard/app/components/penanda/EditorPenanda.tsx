/**
 * Editor penanda (khusus super-admin): toolbar, kanvas (react-konva, dimuat malas hanya di klien), panel
 * penanda/properti/riwayat, simpan berversi dengan penguncian optimis, pratinjau dan kembalikan versi.
 * Seluruh perubahan lewat reducer murni (`~/lib/penanda/reducer`): validasi, undo/redo, kotor.
 */
import {
  Alert,
  Badge,
  Box,
  Button,
  Grid,
  Group,
  List,
  Modal,
  Paper,
  Select,
  Skeleton,
  Stack,
  Tabs,
  Text,
  Textarea,
  Title,
  Tooltip,
  VisuallyHidden,
} from '@mantine/core';
import { useDisclosure, useMediaQuery } from '@mantine/hooks';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { garisTerbalik, pesanArahTerbalik } from '@server/lalin/konfig';
import { GalatOperasi, type Rujukan } from '@server/lalin/penanda/operasi';
import { garisDekatTepi, pesanDekatTepi } from '@server/lalin/penanda/tepi';
import { pesanTumpang, zonaTumpangTindih } from '@server/lalin/penanda/tumpang-tindih';
import { validasiKonfig } from '@server/lalin/penanda/validasi';
import {
  lazy,
  type ReactNode,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  FiAlertTriangle,
  FiCheck,
  FiEdit3,
  FiHexagon,
  FiInfo,
  FiLogIn,
  FiLogOut,
  FiMinus,
  FiMousePointer,
  FiRotateCcw,
  FiRotateCw,
  FiSave,
  FiSquare,
  FiX,
} from 'react-icons/fi';
import { Link, useBlocker, useNavigate } from 'react-router';
import {
  apiPenanda,
  type GalatKonfigApi,
  type RingkasanVersi,
  urlFrame,
  type VersiPenanda,
} from '~/lib/penanda/api';
import { petunjukKalibrasi } from '~/lib/penanda/kalibrasi-editor';
import {
  type Alat,
  akanMengganti,
  BATAS_CATATAN_SIMPAN,
  CATATAN_KLIP_UJI,
  cariItem,
  daftarItem,
  type JenisGambar,
  jenisZona,
  KAMERA_UJI,
  kakiTujuan,
  konfigKosong,
  LABEL_JENIS,
  type Titik2,
  terapkanGambar,
  WARNA_TEPI_ZONA,
} from '~/lib/penanda/kanvas';
import { klikMistar as klikMistarLib } from '~/lib/penanda/mistar';
import { usePakaiKalibrasi } from '~/lib/penanda/pakai-kalibrasi';
import { keadaanAwal, reducerPenanda } from '~/lib/penanda/reducer';
import { useHydrated, useTimeFormat } from '~/lib/time-format';
import { PanelKalibrasi } from './PanelKalibrasi';
import { PanelPenanda } from './PanelPenanda';
import { PanelRiwayat } from './PanelRiwayat';
import { PanelSkalaMeter } from './PanelSkalaMeter';

// react-konva butuh `window`: modul kanvas hanya diimpor setelah hidrasi (tidak ikut render server).
const KanvasPenanda = lazy(() => import('./KanvasPenanda'));

export interface PropsEditor {
  kameraId: string;
  versiAwal: VersiPenanda | null;
  riwayatAwal: RingkasanVersi[];
  adaFrame: boolean;
  /** Ukuran gambar acuan sekarang; dasar konfigurasi baru dan peringatan bila beda dari konfigurasi tersimpan. */
  ukuranAcuan?: { lebar: number; tinggi: number } | null;
  pilihan: { value: string; label: string }[];
  /** Dipanggil bila status "belum disimpan" berubah (dipakai halaman untuk menandai tab). */
  onKotor?: (kotor: boolean) => void;
}

const PETUNJUK_GARIS = [
  'Klik ujung pertama garis (a).',
  'Klik ujung kedua garis (b).',
  'Klik satu titik di sisi asal kendaraan (sisi antrean). Panah akan menunjuk arah lintasan.',
];

const LEGENDA = [
  { label: 'Zona antrean', warna: WARNA_TEPI_ZONA, tebal: 1.5, dash: undefined },
  { label: 'Garis berhenti', warna: '#e03131', tebal: 4, dash: undefined },
  { label: 'Garis masuk antrean', warna: '#2f9e44', tebal: 3, dash: '6 3' },
  { label: 'Area lain (pembanding)', warna: '#868e96', tebal: 2, dash: '2 3' },
  { label: 'Jalan keluar', warna: '#f08c00', tebal: 2, dash: '5 2 1 2' },
];

function Kerangka() {
  return (
    <Skeleton
      aria-busy="true"
      aria-label="Memuat kanvas"
      style={{ width: '100%', aspectRatio: '1280 / 574' }}
      radius={0}
    />
  );
}

/** Tombol dengan Tooltip yang tetap muncul walau tombol nonaktif (dibungkus span). */
function Tip({ label, children }: { label: string | null; children: ReactNode }) {
  return (
    <Tooltip label={label ?? ''} disabled={!label} withArrow multiline maw={260}>
      <Box component="span" style={{ display: 'inline-block' }}>
        {children}
      </Box>
    </Tooltip>
  );
}

const sedangMengetik = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable);
};

export function EditorPenanda({
  kameraId,
  versiAwal,
  riwayatAwal,
  adaFrame,
  ukuranAcuan,
  pilihan,
  onKotor,
}: PropsEditor) {
  const navigate = useNavigate();
  const terhidrasi = useHydrated();
  const { dateTime } = useTimeFormat();
  const layarKecil = useMediaQuery('(max-width: 47.99em)') ?? false;

  const [state, dispatch] = useReducer(reducerPenanda, undefined, () =>
    keadaanAwal(
      versiAwal?.konfig ?? konfigKosong(kameraId, ukuranAcuan ?? undefined),
      versiAwal?.nomor ?? null,
    ),
  );
  // Konfigurasi tersimpan dibuat di resolusi lain dari gambar acuan sekarang (tidak diubah otomatis).
  const ukuranBeda =
    !!ukuranAcuan &&
    !!versiAwal &&
    (versiAwal.konfig.ukuranAcuan.lebar !== ukuranAcuan.lebar ||
      versiAwal.konfig.ukuranAcuan.tinggi !== ukuranAcuan.tinggi);
  const [alat, setAlat] = useState<Alat>('pilih');
  // Kaki yang mistarnya aktif (T2b): klik kanvas menambah titik acuan skala meter kaki itu.
  const [mistarKaki, setMistarKaki] = useState<string | null>(null);
  // Kaki dihapus (atau undo/ganti versi) saat mistarnya aktif: tutup mistar.
  useEffect(() => {
    if (mistarKaki && !state.konfig.kaki.some((k) => k.id === mistarKaki)) setMistarKaki(null);
  }, [mistarKaki, state.konfig.kaki]);
  const [gambar, setGambar] = useState<Titik2[]>([]);
  const [titikTerpilih, setTitikTerpilih] = useState<number | null>(null);
  const [pratinjau, setPratinjau] = useState<VersiPenanda | null>(null);
  const [riwayat, setRiwayat] = useState<RingkasanVersi[]>(riwayatAwal);
  const [memuatRiwayat, setMemuatRiwayat] = useState(false);
  const [sibuk, setSibuk] = useState<{ nomor: number; jenis: 'pratinjau' | 'kembalikan' } | null>(
    null,
  );
  const [menyimpan, setMenyimpan] = useState(false);
  const [memuatTerbaru, setMemuatTerbaru] = useState(false);
  const [bentrok, setBentrok] = useState<string | null>(null);
  const [galatServer, setGalatServer] = useState<GalatKonfigApi[] | null>(null);
  const [catatan, setCatatan] = useState('');
  const [modalSimpan, { open: bukaModalSimpan, close: tutupModalSimpan }] = useDisclosure(false);
  const [pengumuman, setPengumuman] = useState('');

  const edit = state.mode === 'edit' && !pratinjau;
  const konfigTampil = pratinjau ? pratinjau.konfig : state.konfig;
  const urlGambar = adaFrame ? urlFrame(kameraId) : null;
  const penulisAktif = riwayat.find((v) => v.nomor === state.versiDasar) ?? null;

  const validasi = useMemo(() => validasiKonfig(state.konfig), [state.konfig]);
  const masalah = validasi.ok ? [] : validasi.galat;
  // Peringatan saja (tidak memblokir simpan); ikut mode lihat dan pratinjau.
  const tumpang = useMemo(() => zonaTumpangTindih(konfigTampil), [konfigTampil]);
  // Arah terbalik: peringatan saja (tetap boleh simpan, dengan konfirmasi).
  const terbalik = useMemo(() => garisTerbalik(konfigTampil), [konfigTampil]);
  // Garis di tepi frame (< 5%): peringatan saja, tidak memblokir simpan.
  const dekatTepi = useMemo(() => garisDekatTepi(konfigTampil), [konfigTampil]);
  const bisaSimpan = edit && state.kotor && masalah.length === 0;
  const alasanSimpan = !edit
    ? 'Masuk mode edit dulu.'
    : !state.kotor
      ? 'Belum ada perubahan untuk disimpan.'
      : masalah.length > 0
        ? 'Perbaiki masalah konfigurasi di bawah kanvas dulu.'
        : null;

  const umumkan = useCallback((teks: string) => setPengumuman(teks), []);
  // Kalibrasi kamera (T2c): alat klik 4 titik, kisi, penggaris.
  const kal = usePakaiKalibrasi(state.konfig, dispatch, umumkan);
  // Keluar dari mode edit atau menampilkan pratinjau versi: alat kalibrasi ditutup.
  const { berhenti: hentikanKal, setAlat: setAlatKal } = kal;
  // Penggaris (alat periksa) boleh dipakai di mode lihat; klik 4 titik dan seret titik hanya di mode edit.
  const alatKalibrasi = kal.alat;
  useEffect(() => {
    if (!edit && alatKalibrasi !== 'penggaris') hentikanKal();
  }, [edit, alatKalibrasi, hentikanKal]);
  // Alat kalibrasi (klik/penggaris) menggantikan alat gambar dan mistar.
  useEffect(() => {
    if (alatKalibrasi === 'klik' || alatKalibrasi === 'penggaris') {
      setAlat('pilih');
      setGambar([]);
      setMistarKaki(null);
    }
  }, [alatKalibrasi]);

  // --- galat reducer -> notifikasi ---------------------------------------------------------------------
  useEffect(() => {
    if (!state.galat) return;
    notifications.show({
      color: 'red',
      title: 'Perubahan ditolak',
      message: state.galat,
      autoClose: 6000,
    });
    umumkan(`Perubahan ditolak: ${state.galat}`);
    dispatch({ tipe: 'hapusGalat' });
  }, [state.galat, umumkan]);

  useEffect(() => {
    if (!state.terpilih) setTitikTerpilih(null);
  }, [state.terpilih]);

  // --- penjaga navigasi ---------------------------------------------------------------------------------
  useEffect(() => {
    onKotor?.(state.kotor);
  }, [state.kotor, onKotor]);
  useEffect(
    () => () => {
      onKotor?.(false);
    },
    [onKotor],
  );
  const blocker = useBlocker(state.kotor);
  const modalPenjagaBuka = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked') {
      modalPenjagaBuka.current = false;
      return;
    }
    if (modalPenjagaBuka.current) return;
    modalPenjagaBuka.current = true;
    let diputuskan = false;
    modals.openConfirmModal({
      title: 'Perubahan belum disimpan',
      children: (
        <Text size="sm">Perubahan belum disimpan akan dibuang. Tetap keluar dari halaman ini?</Text>
      ),
      labels: { confirm: 'Buang perubahan dan keluar', cancel: 'Tetap di sini' },
      confirmProps: { color: 'red' },
      onConfirm: () => {
        diputuskan = true;
        blocker.proceed?.();
      },
      onCancel: () => {
        diputuskan = true;
        blocker.reset?.();
      },
      onClose: () => {
        if (!diputuskan) blocker.reset?.();
      },
    });
  }, [blocker]);

  useEffect(() => {
    if (!state.kotor) return;
    const h = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [state.kotor]);

  // --- aksi ---------------------------------------------------------------------------------------------
  const pilih = useCallback((rujukan: Rujukan | null, indeks?: number | null) => {
    dispatch({ tipe: 'pilih', rujukan });
    setTitikTerpilih(indeks ?? null);
  }, []);

  const gantiAlat = useCallback(
    (a: Alat) => {
      setAlat(a);
      setGambar([]);
      if (a !== 'pilih') {
        setMistarKaki(null); // alat gambar dan mistar saling menggantikan
        setAlatKal((k) => (k === 'klik' || k === 'penggaris' ? 'tidak' : k));
      }
    },
    [setAlatKal],
  );

  /** Klik kanvas saat mistar aktif: tambah titik acuan skala kaki (undo seperti ubahan lain). */
  const klikMistar = (titik: Titik2) => {
    if (!mistarKaki) return;
    const h = klikMistarLib(state.konfig, mistarKaki, titik);
    if ('galat' in h) {
      notifications.show({
        color: 'yellow',
        title: 'Titik mistar tidak ditambah',
        message: h.galat,
      });
      umumkan(h.galat);
      return;
    }
    dispatch({ tipe: 'aturSkala', kakiId: mistarKaki, skala: h.skala });
    umumkan(`Titik acuan ${h.skala.length - 1} ditambah.`);
  };

  const masukEdit = () => {
    dispatch({ tipe: 'masukModeEdit' });
    umumkan('Mode edit aktif.');
  };

  const keluarEdit = () => {
    const tutup = () => {
      dispatch({ tipe: 'batalEdit' });
      gantiAlat('pilih');
      setMistarKaki(null);
      setGalatServer(null);
      setBentrok(null);
      umumkan('Mode lihat aktif.');
    };
    if (!state.kotor) return tutup();
    modals.openConfirmModal({
      title: 'Batalkan perubahan',
      children: <Text size="sm">Perubahan belum disimpan akan dibuang.</Text>,
      labels: { confirm: 'Buang perubahan', cancel: 'Lanjut mengedit' },
      confirmProps: { color: 'red' },
      onConfirm: tutup,
    });
  };

  const selesaiGambar = (jenis: JenisGambar, titik: Titik2[]) => {
    const kakiId = kakiTujuan(state.konfig, jenis, state.terpilih);
    const lanjut = () => {
      try {
        const hasil = terapkanGambar(state.konfig, jenis, titik, kakiId);
        dispatch({ tipe: 'gantiKonfig', konfig: hasil.konfig });
        dispatch({ tipe: 'pilih', rujukan: hasil.rujukan });
        setTitikTerpilih(null);
        umumkan(`${LABEL_JENIS[jenis]} digambar.`);
      } catch (e) {
        if (!(e instanceof GalatOperasi)) throw e;
        notifications.show({ color: 'red', title: 'Tidak bisa menggambar', message: e.message });
      }
      gantiAlat('pilih');
    };
    if (akanMengganti(state.konfig, jenis, kakiId)) {
      modals.openConfirmModal({
        title: `Ganti ${LABEL_JENIS[jenis].toLowerCase()}`,
        children: (
          <Text size="sm">
            {LABEL_JENIS[jenis]} pada kaki ini sudah ada dan akan diganti dengan gambar baru. Anda
            masih bisa Undo sebelum menyimpan.
          </Text>
        ),
        labels: { confirm: 'Ganti penanda', cancel: 'Batal' },
        confirmProps: { color: 'red' },
        onConfirm: lanjut,
        onCancel: () => setGambar([]),
      });
    } else lanjut();
  };

  const hapusTerpilihBilaBisa = () => {
    const r = state.terpilih;
    if (!r) return;
    if (
      titikTerpilih !== null &&
      (r.jenis === 'zonaAntrean' || r.jenis === 'zonaKeluar' || r.jenis === 'areaLain')
    ) {
      dispatch({ tipe: 'hapusTitik', rujukan: r, indeks: titikTerpilih });
      setTitikTerpilih(null);
      return;
    }
    if (r.jenis === 'garisMasuk' || r.jenis === 'areaLain' || r.jenis === 'zonaKeluar') {
      const it = cariItem(daftarItem(state.konfig), r);
      modals.openConfirmModal({
        title: 'Hapus penanda',
        children: (
          <Text size="sm">
            {LABEL_JENIS[r.jenis]} {it ? `"${it.nama}" ` : ''}akan dihapus dari konfigurasi. Anda
            masih bisa Undo sebelum menyimpan.
          </Text>
        ),
        labels: { confirm: 'Hapus penanda', cancel: 'Batal' },
        confirmProps: { color: 'red' },
        onConfirm: () => dispatch({ tipe: 'hapusPenanda', rujukan: r }),
      });
    }
  };

  // --- papan ketik --------------------------------------------------------------------------------------
  const kunciRef = useRef<(e: KeyboardEvent) => void>(() => {});
  kunciRef.current = (e: KeyboardEvent) => {
    if (document.querySelector('[role="dialog"]')) return;
    const mengetik = sedangMengetik(e.target);
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && !mengetik && edit) {
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        dispatch({ tipe: 'undo' });
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        dispatch({ tipe: 'redo' });
      }
      return;
    }
    if (mengetik || !edit) return;
    if (e.key === 'Escape') {
      if (kal.alat !== 'tidak') kal.berhenti();
      else if (mistarKaki) setMistarKaki(null);
      else if (alat !== 'pilih') gantiAlat('pilih');
      else pilih(null);
    } else if (e.key === 'Enter' && alat !== 'pilih' && jenisZona(alat) && gambar.length >= 3) {
      e.preventDefault();
      selesaiGambar(alat, gambar);
    } else if (e.key === 'Backspace' && alat !== 'pilih' && gambar.length > 0) {
      e.preventDefault();
      setGambar(gambar.slice(0, -1));
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && alat === 'pilih') {
      e.preventDefault();
      hapusTerpilihBilaBisa();
    }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => kunciRef.current(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  // --- server -------------------------------------------------------------------------------------------
  const segarkanRiwayat = useCallback(async () => {
    setMemuatRiwayat(true);
    const r = await apiPenanda.riwayat(kameraId);
    if (r.ok) setRiwayat(r.data.riwayat);
    setMemuatRiwayat(false);
  }, [kameraId]);

  const simpanDenganKonfirmasi = () => {
    const t = garisTerbalik(state.konfig);
    if (t.length === 0) {
      void simpan();
      return;
    }
    modals.openConfirmModal({
      title: 'Arah garis terbalik',
      zIndex: 400,
      children: (
        <Stack gap={4}>
          {t.map((g) => (
            <Text size="sm" key={`${g.kakiId}-${g.jenis}`}>
              {pesanArahTerbalik(g)}
            </Text>
          ))}
          <Text size="sm">Tetap simpan? Anda bisa memperbaikinya dengan tombol "Balik arah".</Text>
        </Stack>
      ),
      labels: { confirm: 'Tetap simpan', cancel: 'Kembali' },
      confirmProps: { color: 'red' },
      onConfirm: () => void simpan(),
    });
  };

  const simpan = async () => {
    setMenyimpan(true);
    setGalatServer(null);
    const teks = catatan.trim();
    const r = await apiPenanda.simpan(kameraId, {
      versiDasar: state.versiDasar,
      konfig: state.konfig,
      ...(teks ? { catatan: teks } : {}),
    });
    setMenyimpan(false);
    if (r.ok) {
      dispatch({ tipe: 'tandaiTersimpan', versi: r.data.nomor });
      tutupModalSimpan();
      setCatatan('');
      setBentrok(null);
      notifications.show({
        color: 'teal',
        title: 'Tersimpan',
        message: `Penanda disimpan sebagai versi ${r.data.nomor}.`,
      });
      umumkan(`Tersimpan sebagai versi ${r.data.nomor}.`);
      void segarkanRiwayat();
      return;
    }
    tutupModalSimpan();
    if (r.status === 409) {
      setBentrok(r.pesan);
      notifications.show({
        color: 'orange',
        title: 'Ada versi yang lebih baru',
        message: r.pesan,
        autoClose: 8000,
      });
    } else if (r.galat?.length) {
      setGalatServer(r.galat);
      notifications.show({ color: 'red', title: 'Penanda tidak lolos validasi', message: r.pesan });
    } else {
      notifications.show({
        color: 'red',
        title: 'Gagal menyimpan',
        message: r.status === 0 ? r.pesan : `${r.pesan} Coba lagi.`,
      });
    }
  };

  const muatTerbaru = () => {
    const lakukan = async () => {
      setMemuatTerbaru(true);
      const r = await apiPenanda.ambilAktif(kameraId);
      setMemuatTerbaru(false);
      if (!r.ok) {
        notifications.show({
          color: 'red',
          title: 'Gagal memuat versi terbaru',
          message: `${r.pesan} Coba lagi.`,
        });
        return;
      }
      dispatch({
        tipe: 'muatKonfig',
        konfig: r.data.versi?.konfig ?? konfigKosong(kameraId, ukuranAcuan ?? undefined),
        versi: r.data.versi?.nomor ?? null,
      });
      gantiAlat('pilih');
      setBentrok(null);
      setGalatServer(null);
      void segarkanRiwayat();
      notifications.show({
        color: 'teal',
        title: 'Dimuat ulang',
        message: 'Versi terbaru sudah dimuat.',
      });
    };
    if (!state.kotor) return void lakukan();
    modals.openConfirmModal({
      title: 'Muat versi terbaru',
      children: (
        <Text size="sm">
          Perubahan Anda yang belum disimpan akan dibuang dan diganti versi terbaru.
        </Text>
      ),
      labels: { confirm: 'Buang dan muat ulang', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void lakukan(),
    });
  };

  const lihatPratinjau = async (nomor: number) => {
    if (state.mode === 'edit') {
      notifications.show({
        color: 'yellow',
        title: 'Pratinjau tidak tersedia',
        message: 'Selesai atau batalkan mode edit dulu.',
      });
      return;
    }
    setSibuk({ nomor, jenis: 'pratinjau' });
    const r = await apiPenanda.ambilVersi(kameraId, nomor);
    setSibuk(null);
    if (!r.ok) {
      notifications.show({
        color: 'red',
        title: 'Gagal memuat versi',
        message: `${r.pesan} Coba lagi.`,
      });
      return;
    }
    setPratinjau(r.data.versi);
    pilih(null);
  };

  const kembalikan = (nomor: number) =>
    modals.openConfirmModal({
      title: `Kembalikan versi ${nomor}`,
      children: (
        <Text size="sm">
          Dibuat versi baru yang sama dengan versi {nomor}. Versi lain tidak dihapus dan tetap ada
          di riwayat.
        </Text>
      ),
      labels: { confirm: 'Kembalikan versi ini', cancel: 'Batal' },
      onConfirm: async () => {
        setSibuk({ nomor, jenis: 'kembalikan' });
        const r = await apiPenanda.rollback(kameraId, { versi: nomor });
        setSibuk(null);
        if (!r.ok) {
          notifications.show({
            color: 'red',
            title: 'Gagal mengembalikan',
            message: `${r.pesan} Coba lagi.`,
          });
          return;
        }
        dispatch({ tipe: 'muatKonfig', konfig: r.data.versi.konfig, versi: r.data.nomor });
        setPratinjau(null);
        notifications.show({
          color: 'teal',
          title: 'Dikembalikan',
          message: `Versi ${r.data.dariVersi} dikembalikan sebagai versi ${r.data.nomor}.`,
        });
        umumkan(`Versi ${r.data.dariVersi} dikembalikan sebagai versi ${r.data.nomor}.`);
        void segarkanRiwayat();
      },
    });

  // --- tampilan -----------------------------------------------------------------------------------------
  const alasanEdit = layarKecil
    ? 'Editor memerlukan layar lebih lebar. Di layar kecil penanda hanya bisa dilihat.'
    : pratinjau
      ? 'Tutup pratinjau versi dulu.'
      : null;
  const alasanKembalikan = edit
    ? 'Selesai atau batalkan mode edit dulu agar perubahan tidak hilang.'
    : null;
  const kosong = state.versiDasar === null && state.konfig.kaki.length === 0 && !edit && !pratinjau;
  const petunjuk =
    (edit && kal.alat === 'klik') || kal.alat === 'penggaris'
      ? petunjukKalibrasi(kal.alat, kal.draft.length, kal.penggaris.length)
      : edit && mistarKaki
        ? 'Mistar: klik di jalan sepanjang zona antrean untuk menambah titik acuan jarak. Esc menutup mistar.'
        : edit && alat !== 'pilih' && jenisZona(alat)
          ? `${LABEL_JENIS[alat]}: klik untuk menaruh titik zona (${gambar.length} titik).${
              alat === 'areaLain'
                ? ' Zona pembanding global, bukan milik satu kaki.'
                : alat === 'zonaKeluar'
                  ? ' Pilih kaki dulu bila ada lebih dari satu. Hanya disimpan, belum dipakai menghitung.'
                  : ''
            } Selesai: klik titik pertama, tekan Enter, atau tombol "Selesai gambar". Esc membatalkan.`
          : edit && alat !== 'pilih'
            ? `${LABEL_JENIS[alat]}: ${PETUNJUK_GARIS[Math.min(gambar.length, 2)]} Esc membatalkan.`
            : null;
  const infoVersi =
    state.versiDasar === null
      ? 'Belum ada versi tersimpan'
      : `Versi ${state.versiDasar}${penulisAktif ? ` · oleh ${penulisAktif.penulis.nama} · ${dateTime(penulisAktif.dibuatPada)}` : ''}`;

  const alatTombol: { alat: Alat; label: string; ikon: ReactNode }[] = [
    { alat: 'pilih', label: 'Pilih', ikon: <FiMousePointer /> },
    { alat: 'zonaAntrean', label: 'Zona antrean', ikon: <FiHexagon /> },
    { alat: 'garisBerhenti', label: 'Garis berhenti', ikon: <FiMinus /> },
    { alat: 'garisMasuk', label: 'Garis masuk', ikon: <FiLogIn /> },
    { alat: 'areaLain', label: 'Area lain', ikon: <FiSquare /> },
    { alat: 'zonaKeluar', label: 'Jalan keluar', ikon: <FiLogOut /> },
  ];

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} maw={1400} w="100%">
      <Group justify="space-between" align="flex-start" wrap="wrap">
        <div style={{ minWidth: 0 }}>
          <Title order={3}>Editor penanda</Title>
          <Text size="sm" c="dimmed">
            Zona antrean, garis berhenti, garis masuk antrean, dan jalan keluar per kaki, serta zona
            area lain (pembanding, global). Hanya super-admin.
          </Text>
        </div>
        <Group gap="xs" wrap="wrap" justify="flex-end">
          <Select
            aria-label="Pilih kamera"
            data={pilihan}
            value={kameraId}
            allowDeselect={false}
            onChange={(v) => v && v !== kameraId && navigate(`/app/penanda/${v}`)}
            w={{ base: '100%', sm: 280 }}
          />
          <Badge variant="light" size="lg" radius="sm" style={{ textTransform: 'none' }}>
            {infoVersi}
          </Badge>
        </Group>
      </Group>

      {kameraId === KAMERA_UJI && (
        <Alert variant="light" color="blue" icon={<FiInfo />}>
          {CATATAN_KLIP_UJI}
        </Alert>
      )}
      {!adaFrame && (
        <Alert
          variant="light"
          color="yellow"
          icon={<FiAlertTriangle />}
          title="Gambar acuan belum ada"
        >
          Kamera ini belum punya gambar acuan. Buka halaman kamera, ambil snapshot, lalu Jadikan
          gambar acuan.{' '}
          {kameraId !== KAMERA_UJI && (
            <Text
              component={Link}
              to={`/app/kamera/${encodeURIComponent(kameraId)}`}
              inherit
              td="underline"
            >
              Buka halaman kamera
            </Text>
          )}{' '}
          Penanda dari klip uji tidak berlaku untuk kamera CCTV. Tanpa gambar, penanda tetap bisa
          diedit di atas latar gelap.
        </Alert>
      )}
      {ukuranBeda && versiAwal && ukuranAcuan && (
        <Alert
          variant="light"
          color="orange"
          icon={<FiAlertTriangle />}
          title="Ukuran gambar acuan berbeda dari konfigurasi tersimpan"
        >
          Penanda tersimpan dibuat untuk gambar {versiAwal.konfig.ukuranAcuan.lebar}x
          {versiAwal.konfig.ukuranAcuan.tinggi} piksel, sedangkan gambar acuan sekarang{' '}
          {ukuranAcuan.lebar}x{ukuranAcuan.tinggi}. Koordinat ternormalisasi tetap sah, tetapi
          bentuk zona dan garis bisa bergeser. Periksa dan sesuaikan; konfigurasi tidak diubah
          otomatis.
        </Alert>
      )}
      {pratinjau && (
        <Alert
          variant="light"
          color="grape"
          title={`Pratinjau versi ${pratinjau.nomor}`}
          icon={<FiInfo />}
          withCloseButton
          closeButtonLabel="Tutup pratinjau"
          onClose={() => setPratinjau(null)}
        >
          Menampilkan versi {pratinjau.nomor} oleh {pratinjau.penulis.nama} (
          {dateTime(pratinjau.dibuatPada)}). Mode lihat saja; tidak mengubah apa pun sampai Anda
          menekan "Kembalikan".
        </Alert>
      )}
      {bentrok && (
        <Alert
          variant="light"
          color="orange"
          icon={<FiAlertTriangle />}
          title="Ada versi yang lebih baru"
        >
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              {bentrok} Perubahan Anda belum disimpan dan tidak menimpa versi orang lain.
            </Text>
            <Button size="compact-sm" color="orange" loading={memuatTerbaru} onClick={muatTerbaru}>
              Muat versi terbaru
            </Button>
          </Stack>
        </Alert>
      )}
      {galatServer && (
        <Alert
          variant="light"
          color="red"
          icon={<FiAlertTriangle />}
          title="Server menolak konfigurasi"
          withCloseButton
          onClose={() => setGalatServer(null)}
        >
          <List size="sm">
            {galatServer.map((g) => (
              <List.Item key={`${g.jalur}-${g.kode}`}>{g.pesan}</List.Item>
            ))}
          </List>
        </Alert>
      )}

      <Group gap="xs" wrap="wrap" role="toolbar" aria-label="Alat editor penanda">
        {!edit ? (
          <Tip label={alasanEdit}>
            <Button leftSection={<FiEdit3 />} disabled={!!alasanEdit} onClick={masukEdit}>
              Edit penanda
            </Button>
          </Tip>
        ) : (
          <>
            {alatTombol.map((t) => (
              <Button
                key={t.alat}
                size="sm"
                variant={alat === t.alat ? 'filled' : 'default'}
                leftSection={t.ikon}
                aria-pressed={alat === t.alat}
                aria-label={
                  t.alat === 'pilih' ? 'Alat pilih dan geser' : `Gambar ${t.label.toLowerCase()}`
                }
                onClick={() => gantiAlat(t.alat)}
              >
                {t.label}
              </Button>
            ))}
            {alat !== 'pilih' && jenisZona(alat) && gambar.length >= 3 && (
              <Button
                size="sm"
                color="teal"
                leftSection={<FiCheck />}
                onClick={() => selesaiGambar(alat, gambar)}
              >
                Selesai gambar
              </Button>
            )}
            <Tip
              label={
                state.riwayat.lalu.length === 0 ? 'Tidak ada yang bisa di-Undo.' : 'Undo (Ctrl+Z)'
              }
            >
              <Button
                variant="default"
                leftSection={<FiRotateCcw />}
                aria-label="Undo"
                disabled={state.riwayat.lalu.length === 0}
                onClick={() => dispatch({ tipe: 'undo' })}
              >
                Undo
              </Button>
            </Tip>
            <Tip
              label={
                state.riwayat.depan.length === 0 ? 'Tidak ada yang bisa di-Redo.' : 'Redo (Ctrl+Y)'
              }
            >
              <Button
                variant="default"
                leftSection={<FiRotateCw />}
                aria-label="Redo"
                disabled={state.riwayat.depan.length === 0}
                onClick={() => dispatch({ tipe: 'redo' })}
              >
                Redo
              </Button>
            </Tip>
            <Button variant="default" leftSection={<FiX />} onClick={keluarEdit}>
              {state.kotor ? 'Batal' : 'Selesai'}
            </Button>
            <Tip label={alasanSimpan}>
              <Button
                leftSection={<FiSave />}
                disabled={!bisaSimpan}
                loading={menyimpan}
                onClick={bukaModalSimpan}
              >
                Simpan
              </Button>
            </Tip>
            {state.kotor && (
              <Badge color="orange" variant="light">
                Belum disimpan
              </Badge>
            )}
          </>
        )}
      </Group>

      {edit && (
        // Tinggi tetap supaya kanvas tidak melompat saat petunjuk berganti.
        <Text size="sm" role="note" mih={42}>
          {petunjuk ??
            'Klik penanda untuk memilih, seret titik atau tepinya untuk memindahkan. Pilih alat di toolbar untuk menggambar.'}
        </Text>
      )}

      <Text size="xs" c="dimmed" data-testid="catatan-panah">
        Panah = arah kendaraan yang dihitung (garis masuk: ke dalam zona; garis berhenti: keluar
        zona).
      </Text>
      <Group gap="md" wrap="wrap" role="list" aria-label="Legenda penanda">
        {LEGENDA.map((l) => (
          <Group key={l.label} gap={6} wrap="nowrap" role="listitem">
            <svg width="30" height="10" aria-hidden="true">
              <title>{l.label}</title>
              <line
                x1="1"
                y1="5"
                x2="29"
                y2="5"
                stroke={l.warna}
                strokeWidth={l.tebal}
                strokeDasharray={l.dash}
              />
            </svg>
            <Text size="xs">{l.label}</Text>
          </Group>
        ))}
      </Group>

      <Grid gap="md">
        <Grid.Col span={{ base: 12, md: 8 }}>
          <Stack gap="sm">
            {kosong && (
              <Paper withBorder radius="md" p="md">
                <Group justify="space-between" wrap="wrap">
                  <div>
                    <Text fw={600}>Belum ada penanda untuk kamera ini</Text>
                    <Text size="sm" c="dimmed">
                      Gambar zona antrean dan garis berhenti pertama untuk memulai.
                    </Text>
                  </div>
                  <Tip label={alasanEdit}>
                    <Button
                      leftSection={<FiEdit3 />}
                      disabled={!!alasanEdit}
                      onClick={() => {
                        masukEdit();
                        gantiAlat('zonaAntrean');
                      }}
                    >
                      Mulai menggambar
                    </Button>
                  </Tip>
                </Group>
              </Paper>
            )}
            <Paper withBorder radius="md" p={0} style={{ overflow: 'hidden' }}>
              {terhidrasi ? (
                <Suspense fallback={<Kerangka />}>
                  <KanvasPenanda
                    konfig={konfigTampil}
                    urlGambar={urlGambar}
                    terpilih={state.terpilih}
                    titikTerpilih={titikTerpilih}
                    bolehEdit={edit}
                    alat={edit ? alat : 'pilih'}
                    gambar={gambar}
                    onGambar={setGambar}
                    mistarKakiId={edit ? mistarKaki : null}
                    onKlikMistar={klikMistar}
                    kalibrasi={
                      terhidrasi
                        ? {
                            alat: edit || kal.alat === 'penggaris' ? kal.alat : 'tidak',
                            draft: kal.draft,
                            kisi: kal.kisi,
                            penggaris: kal.penggaris,
                            onKlik: kal.klik,
                            onGeser: kal.geser,
                          }
                        : undefined
                    }
                    onSelesaiGambar={selesaiGambar}
                    onPilih={pilih}
                    onGeserTitik={(rujukan, indeks, ke) =>
                      dispatch({ tipe: 'geserTitik', rujukan, indeks, ke })
                    }
                    onGeserPenanda={(rujukan, dx, dy) =>
                      dispatch({ tipe: 'geserPenanda', rujukan, dx, dy })
                    }
                    onTambahTitik={(rujukan, indeksSisi) => {
                      dispatch({ tipe: 'tambahTitik', rujukan, indeksSisi });
                      setTitikTerpilih(indeksSisi + 1);
                    }}
                  />
                </Suspense>
              ) : (
                <Kerangka />
              )}
            </Paper>
            {terbalik.length > 0 && (
              <Alert
                variant="light"
                color="red"
                icon={<FiAlertTriangle />}
                title="Arah garis terbalik"
                data-testid="peringatan-arah"
              >
                <Stack gap={6}>
                  {terbalik.map((g) => (
                    <Group key={`${g.kakiId}-${g.jenis}`} gap="sm" wrap="wrap" align="center">
                      <Text size="sm">{pesanArahTerbalik(g)}</Text>
                      {edit && (
                        <Button
                          size="compact-sm"
                          variant="light"
                          color="red"
                          onClick={() =>
                            dispatch({ tipe: 'balikArah', kakiId: g.kakiId, jenis: g.jenis })
                          }
                        >
                          Balik arah
                        </Button>
                      )}
                    </Group>
                  ))}
                </Stack>
              </Alert>
            )}
            {dekatTepi.length > 0 && (
              <Alert
                variant="light"
                color="yellow"
                icon={<FiAlertTriangle />}
                title="Garis dekat tepi frame"
                data-testid="peringatan-tepi"
              >
                <List size="sm">
                  {dekatTepi.map((g) => (
                    <List.Item key={`${g.kakiId}-${g.jenis}`}>{pesanDekatTepi(g)}</List.Item>
                  ))}
                </List>
              </Alert>
            )}
            {tumpang.length > 0 && (
              <Alert
                variant="light"
                color="yellow"
                icon={<FiAlertTriangle />}
                title="Zona tumpang tindih"
              >
                <List size="sm">
                  {tumpang.map((p) => (
                    <List.Item key={`${p.a.kakiId}-${p.a.nama}-${p.b.nama}`}>
                      {pesanTumpang(p)}
                    </List.Item>
                  ))}
                </List>
              </Alert>
            )}
            {edit && masalah.length > 0 && (
              <Alert
                variant="light"
                color="yellow"
                icon={<FiAlertTriangle />}
                title="Perbaiki sebelum menyimpan"
              >
                <List size="sm">
                  {masalah.map((g) => (
                    <List.Item key={`${g.jalur}-${g.kode}`}>{g.pesan}</List.Item>
                  ))}
                </List>
              </Alert>
            )}
            {layarKecil && (
              <Text size="xs" c="dimmed">
                Editor memerlukan layar lebih lebar; di layar kecil penanda hanya bisa dilihat.
              </Text>
            )}
          </Stack>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 4 }}>
          <Paper withBorder radius="md" p="sm">
            <Tabs defaultValue="penanda" keepMounted={false}>
              <Tabs.List>
                <Tabs.Tab value="penanda">Penanda</Tabs.Tab>
                <Tabs.Tab value="riwayat">Riwayat versi</Tabs.Tab>
              </Tabs.List>
              <Tabs.Panel value="penanda" pt="sm">
                <PanelPenanda
                  konfig={konfigTampil}
                  terpilih={state.terpilih}
                  titikTerpilih={titikTerpilih}
                  bolehEdit={edit}
                  dispatch={dispatch}
                  onPilih={pilih}
                />
                <Box mt="md">
                  <PanelKalibrasi konfig={konfigTampil} bolehEdit={edit} kal={kal} />
                </Box>
                <Box mt="md">
                  <PanelSkalaMeter
                    konfig={konfigTampil}
                    bolehEdit={edit}
                    dispatch={dispatch}
                    mistarKakiId={edit ? mistarKaki : null}
                    onMistar={(id) => {
                      setMistarKaki(id);
                      if (id) {
                        gantiAlat('pilih');
                        kal.berhenti();
                      }
                    }}
                  />
                </Box>
              </Tabs.Panel>
              <Tabs.Panel value="riwayat" pt="sm">
                <PanelRiwayat
                  riwayat={riwayat}
                  memuat={memuatRiwayat}
                  aktif={state.versiDasar}
                  pratinjau={pratinjau?.nomor ?? null}
                  sibuk={sibuk}
                  alasanTolak={alasanKembalikan}
                  onPratinjau={(n) => void lihatPratinjau(n)}
                  onKembalikan={kembalikan}
                />
              </Tabs.Panel>
            </Tabs>
          </Paper>
        </Grid.Col>
      </Grid>

      <Group>
        <Button component={Link} to="/app" variant="default" size="sm">
          Kembali ke daftar kamera
        </Button>
      </Group>

      <VisuallyHidden role="status" aria-live="polite">
        {pengumuman}
      </VisuallyHidden>

      <Modal opened={modalSimpan} onClose={tutupModalSimpan} title="Simpan versi baru" centered>
        <Stack gap="sm">
          <Text size="sm">
            Penanda disimpan sebagai versi baru
            {state.versiDasar !== null ? ` setelah versi ${state.versiDasar}` : ''}. Versi lama
            tetap ada di riwayat.
          </Text>
          <Textarea
            label="Catatan (opsional)"
            description="Mis. alasan perubahan. Maksimal 200 karakter."
            value={catatan}
            maxLength={BATAS_CATATAN_SIMPAN}
            autosize
            minRows={2}
            onChange={(e) => setCatatan(e.currentTarget.value)}
          />
          <Text size="xs" c="dimmed" ta="right">
            {catatan.length}/{BATAS_CATATAN_SIMPAN}
          </Text>
          <Group justify="flex-end">
            <Button variant="default" onClick={tutupModalSimpan} disabled={menyimpan}>
              Batal
            </Button>
            <Button leftSection={<FiSave />} loading={menyimpan} onClick={simpanDenganKonfirmasi}>
              Simpan versi baru
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
