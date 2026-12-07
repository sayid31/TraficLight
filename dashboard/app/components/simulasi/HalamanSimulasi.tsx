import { Divider, Stack, Text, Title } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ambilDaftarHasil,
  ambilDaftarSkenario,
  ambilHasil,
  ambilStatus,
  ambilTugas,
  batalkanTugas,
  buatSkenario,
  type DetailHasil,
  GalatSimulasiApi,
  hapusHasil,
  hapusSkenario,
  hitungRencana,
  type KakiPeta,
  mulaiSimulasi,
  type RingkasHasil,
  type Skenario,
  type StatusSumo as StatusSumoData,
  type StatusTugasSimulasi,
  ubahSkenario,
} from '~/lib/simulasi/api';
import {
  masalahKaki,
  pesanGalat,
  setelahPolling,
  skenarioBawaan,
  yDariGalat,
} from '~/lib/simulasi/format';
import { DiagramHasil } from './DiagramHasil';
import { FormSkenario } from './FormSkenario';
import { type PilihanJalankan, PilihJalankan } from './PilihJalankan';
import { PratinjauWebster, type StatusRencana } from './PratinjauWebster';
import { ProgresSimulasi } from './ProgresSimulasi';
import { RiwayatHasil } from './RiwayatHasil';
import { StatusSumo } from './StatusSumo';
import { TabelHasil } from './TabelHasil';

const JEDA_POLLING_MS = 2000;
const JEDA_DEBOUNCE_MS = 450;

const pesanDari = (e: unknown) => (e instanceof GalatSimulasiApi ? e.message : pesanGalat('GALAT'));

function galatNotif(e: unknown, judul: string) {
  notifications.show({ color: 'red', title: judul, message: pesanDari(e) });
}

/** Halaman Simulasi (super-admin): skenario, pratinjau Webster, jalankan, progres, hasil, riwayat. */
export function HalamanSimulasi() {
  const [status, setStatus] = useState<StatusSumoData | null>(null);
  const [galatStatus, setGalatStatus] = useState<string | null>(null);
  const [daftar, setDaftar] = useState<Skenario[]>([]);
  const [idTerpilih, setIdTerpilih] = useState<string | null>(null);
  const [nama, setNama] = useState('Skenario baru');
  const [catatan, setCatatan] = useState('');
  const [kaki, setKaki] = useState<KakiPeta>(() => skenarioBawaan('T'));
  const [kotor, setKotor] = useState(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const [rencana, setRencana] = useState<StatusRencana>({
    memuat: false,
    rencana: null,
    jenuh: false,
    pesan: null,
  });
  const [pilihan, setPilihan] = useState<PilihanJalankan>({
    algoritma: ['waktu_tetap', 'teraktuasi'],
    jumlahSeed: 3,
    ukurS: 1800,
  });
  const [memulai, setMemulai] = useState(false);
  const [tugas, setTugas] = useState<StatusTugasSimulasi | null>(null);
  const [membatalkan, setMembatalkan] = useState(false);
  const [riwayat, setRiwayat] = useState<RingkasHasil[] | null>(null);
  const [terbuka, setTerbuka] = useState<string | null>(null);
  const [detail, setDetail] = useState<DetailHasil | null>(null);
  const [menghapus, setMenghapus] = useState<string | null>(null);
  const tugasRef = useRef<StatusTugasSimulasi | null>(null);
  tugasRef.current = tugas;

  const muatRiwayat = useCallback(async () => {
    try {
      setRiwayat(await ambilDaftarHasil());
    } catch (e) {
      setRiwayat((r) => r ?? []);
      galatNotif(e, 'Riwayat tidak terbaca');
    }
  }, []);

  const bukaHasil = useCallback(async (hid: string) => {
    setTerbuka(hid);
    try {
      setDetail(await ambilHasil(hid));
    } catch (e) {
      setDetail(null);
      galatNotif(e, 'Hasil tidak terbuka');
    }
  }, []);

  // Muat awal: status, skenario, riwayat, tugas.
  useEffect(() => {
    let batal = false;
    (async () => {
      try {
        const s = await ambilStatus();
        if (batal) return;
        setStatus(s);
        if (s.tugas) setTugas(s.tugas);
      } catch (e) {
        if (!batal) setGalatStatus(pesanDari(e));
      }
      try {
        const d = await ambilDaftarSkenario();
        if (!batal) setDaftar(d);
      } catch (e) {
        if (!batal) galatNotif(e, 'Skenario tidak terbaca');
      }
      try {
        const t = await ambilTugas();
        if (!batal && t) setTugas(t);
      } catch {
        // status sudah memuat tugas; abaikan
      }
    })();
    muatRiwayat();
    return () => {
      batal = true;
    };
  }, [muatRiwayat]);

  // Polling tugas selama berjalan.
  const berjalan = tugas?.keadaan === 'berjalan';
  useEffect(() => {
    if (!berjalan) return;
    const id = setInterval(async () => {
      try {
        const t = await ambilTugas();
        const { tugas: baru, berakhir } = setelahPolling(tugasRef.current, t);
        setTugas(baru);
        if (berakhir) {
          // Tugas berakhir (termasuk /tugas null): muat ulang status dan riwayat agar Jalankan tidak mati terus.
          muatRiwayat();
          ambilStatus().then(setStatus, () => {});
          if (baru?.keadaan === 'selesai' && baru.hid) bukaHasil(baru.hid);
        }
      } catch {
        // galat sesaat: coba lagi di putaran berikut
      }
    }, JEDA_POLLING_MS);
    return () => clearInterval(id);
  }, [berjalan, muatRiwayat, bukaHasil]);

  // Pratinjau Webster dengan debounce.
  const masalah = masalahKaki(kaki);
  const kunciKaki = JSON.stringify(kaki);
  const belokSalah = masalah.length > 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: kunciKaki mewakili isi kaki
  useEffect(() => {
    if (belokSalah) {
      setRencana({ memuat: false, rencana: null, jenuh: false, pesan: masalah[0] });
      return;
    }
    const ac = new AbortController();
    setRencana((r) => ({ ...r, memuat: true, pesan: null }));
    const t = setTimeout(async () => {
      try {
        const r = await hitungRencana(JSON.parse(kunciKaki) as KakiPeta, ac.signal);
        setRencana({ memuat: false, rencana: r, jenuh: false, pesan: null });
      } catch (e) {
        if (ac.signal.aborted) return;
        const jenuh = e instanceof GalatSimulasiApi && e.code === 'LEWAT_JENUH';
        setRencana({
          memuat: false,
          rencana: null,
          jenuh,
          pesan: jenuh ? null : pesanDari(e),
          yJenuh: jenuh ? yDariGalat((e as GalatSimulasiApi).badan) : null,
        });
      }
    }, JEDA_DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ac.abort();
    };
  }, [kunciKaki, belokSalah]);

  const ubahKaki = (k: KakiPeta) => {
    setKaki(k);
    setKotor(true);
  };

  const pilihSkenario = (id: string | null) => {
    setIdTerpilih(id);
    const s = daftar.find((x) => x.id === id);
    if (s) {
      setNama(s.nama);
      setCatatan(s.catatan ?? '');
      setKaki(s.kaki);
      setKotor(false);
    }
  };

  const simpan = async (sebagaiBaru: boolean) => {
    setMenyimpan(true);
    try {
      const isi = { nama: nama.trim(), catatan, kaki };
      const s =
        idTerpilih && !sebagaiBaru ? await ubahSkenario(idTerpilih, isi) : await buatSkenario(isi);
      setDaftar(await ambilDaftarSkenario());
      setIdTerpilih(s.id);
      setKotor(false);
      notifications.show({ color: 'green', message: `Skenario "${s.nama}" tersimpan.` });
    } catch (e) {
      galatNotif(e, 'Gagal menyimpan skenario');
    } finally {
      setMenyimpan(false);
    }
  };

  const hapus = async () => {
    if (!idTerpilih) return;
    try {
      await hapusSkenario(idTerpilih);
      setDaftar(await ambilDaftarSkenario());
      setIdTerpilih(null);
      notifications.show({ color: 'green', message: 'Skenario dihapus.' });
    } catch (e) {
      galatNotif(e, 'Gagal menghapus skenario');
    }
  };

  const mulai = async () => {
    setMemulai(true);
    try {
      // Kirim isian di layar (termasuk yang belum disimpan), agar hasil sesuai dengan yang dilihat.
      const t = await mulaiSimulasi({
        kaki,
        nama: nama.trim() || undefined,
        algoritma: pilihan.algoritma,
        jumlahSeed: pilihan.jumlahSeed,
        ukurS: pilihan.ukurS,
      });
      if (t) setTugas(t);
      notifications.show({ color: 'blue', message: 'Simulasi dimulai.' });
    } catch (e) {
      galatNotif(e, 'Simulasi tidak bisa dimulai');
    } finally {
      setMemulai(false);
    }
  };

  const batalkan = async () => {
    setMembatalkan(true);
    try {
      const t = await batalkanTugas();
      if (t) setTugas(t);
      muatRiwayat();
    } catch (e) {
      galatNotif(e, 'Gagal membatalkan');
    } finally {
      setMembatalkan(false);
    }
  };

  const hapusRiwayat = async (hid: string) => {
    setMenghapus(hid);
    try {
      await hapusHasil(hid);
      if (terbuka === hid) {
        setTerbuka(null);
        setDetail(null);
      }
      await muatRiwayat();
      notifications.show({ color: 'green', message: 'Hasil dihapus.' });
    } catch (e) {
      galatNotif(e, 'Gagal menghapus hasil');
    } finally {
      setMenghapus(null);
    }
  };

  const alasanMati = !status
    ? 'Status SUMO belum terbaca.'
    : !status.siap
      ? (status.masalah ?? 'SUMO belum siap.')
      : masalah.length > 0
        ? masalah[0]
        : rencana.jenuh
          ? 'Arus melewati kapasitas (Y 1 atau lebih). Kurangi arus.'
          : rencana.memuat
            ? 'Menghitung pratinjau...'
            : null;

  return (
    <Stack gap="lg" maw={1200}>
      <div>
        <Title order={2}>Simulasi</Title>
        <Text size="sm" c="dimmed">
          Uji algoritma lampu di SUMO dengan arus yang Anda tentukan. Hanya super-admin.
        </Text>
      </div>
      <StatusSumo status={status} galat={galatStatus} />

      <Stack gap="xs">
        <Title order={4}>1. Skenario arus</Title>
        <FormSkenario
          daftar={daftar}
          idTerpilih={idTerpilih}
          nama={nama}
          catatan={catatan}
          kaki={kaki}
          kakiBelumDisimpan={kotor}
          sedangSimpan={menyimpan}
          onPilih={pilihSkenario}
          onNama={(v) => {
            setNama(v);
            setKotor(true);
          }}
          onCatatan={(v) => {
            setCatatan(v);
            setKotor(true);
          }}
          onKaki={ubahKaki}
          onSimpan={simpan}
          onHapus={hapus}
        />
      </Stack>
      <Divider />
      <PratinjauWebster s={rencana} />
      <Divider />
      <Stack gap="xs">
        <Title order={4}>2. Jalankan</Title>
        <PilihJalankan
          nilai={pilihan}
          onUbah={setPilihan}
          sedangBerjalan={berjalan}
          alasanMati={alasanMati}
          memulai={memulai}
          onMulai={mulai}
        />
      </Stack>
      <ProgresSimulasi
        tugas={tugas}
        membatalkan={membatalkan}
        onBatal={batalkan}
        onBukaHasil={bukaHasil}
      />
      <Divider />
      <Stack gap="xs">
        <Title order={4}>3. Hasil</Title>
        {detail ? (
          <>
            <DiagramHasil key={detail.hid} hasil={detail} />
            <TabelHasil hasil={detail} />
          </>
        ) : (
          <Text size="sm" c="dimmed">
            Pilih hasil dari riwayat di bawah, atau jalankan simulasi baru.
          </Text>
        )}
      </Stack>
      <Stack gap="xs">
        <Title order={4}>Riwayat hasil</Title>
        <RiwayatHasil
          daftar={riwayat}
          terbuka={terbuka}
          menghapus={menghapus}
          onBuka={bukaHasil}
          onHapus={hapusRiwayat}
        />
      </Stack>
    </Stack>
  );
}
