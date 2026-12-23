/**
 * Panel "Kalibrasi kamera" (T2c plan tingkat macet), tingkat KAMERA (bukan per kaki): empat klik di kanvas membentuk
 * homografi bidang jalan yang dipakai SEMUA zona kamera ini. Tidak ada angka bawaan untuk lebar; panjang punya pilihan
 * cepat marka putus-putus (berlabel sumber, asumsi). Alat periksa: kisi 1 m atau 10 m dan penggaris. Perubahan data
 * lewat reducer (`aturKalibrasi`): ikut undo/redo dan validasi.
 */
import {
  Alert,
  Button,
  Group,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { cakrawalaDiBingkai, homografiKalibrasi, kalibrasiSah } from '@server/lalin/kalibrasi';
import type { KonfigKamera } from '@server/lalin/konfig';
import { useState } from 'react';
import { FiAlertTriangle, FiCrosshair, FiMinus, FiTrash2 } from 'react-icons/fi';
import {
  bacaMeter,
  CATATAN_ASUMSI,
  jarakPenggaris,
  kalibrasiBasi,
  type LangkahKisi,
  PERINGATAN_KALIBRASI,
  PILIHAN_PANJANG,
  petunjukKalibrasi,
  SKEMA_URUTAN,
  TEKS_URUTAN,
  teksJarak,
} from '~/lib/penanda/kalibrasi-editor';
import type { KalibrasiEditor } from '~/lib/penanda/pakai-kalibrasi';
import {
  bacaGeser,
  CATATAN_KAKI_DIPERTAHANKAN,
  CATATAN_PANJANG_BAWAAN,
  PANJANG_ZONA_BAWAAN_M,
  PANJANG_ZONA_MAKS_M,
  zonaDariKalibrasi,
} from '~/lib/penanda/zona-dari-kalibrasi';

interface Props {
  konfig: KonfigKamera;
  bolehEdit: boolean;
  kal: KalibrasiEditor;
}

const KAKI_BARU = '__baru__';

/**
 * Buat zona antrean datar + garis berhenti + garis masuk dari kalibrasi (sisi dekat = sisi titik 1-2). Mengganti
 * penanda kaki yang sudah ada hanya setelah konfirmasi; perubahan lewat reducer (undo/redo).
 */
function BuatDariKalibrasi({
  konfig,
  data,
  bolehEdit,
  kal,
}: {
  konfig: KonfigKamera;
  data: NonNullable<KonfigKamera['kalibrasi']>;
  bolehEdit: boolean;
  kal: KalibrasiEditor;
}) {
  // null = ikuti lebar kalibrasi (bawaan), jadi berubah bersama undo/redo kalibrasi.
  const [lebarIsi, setLebarIsi] = useState<string | null>(null);
  const [panjangIsi, setPanjangIsi] = useState(String(PANJANG_ZONA_BAWAAN_M));
  const [geserIsi, setGeserIsi] = useState('0');
  const [target, setTarget] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const kakiAda = konfig.kaki.length > 0;
  // Pilihan yang kakinya sudah hilang (hapus kaki, undo, ganti versi) kembali ke bawaan, bukan diam-diam kaki baru.
  const targetSah = target === KAKI_BARU || konfig.kaki.some((k) => k.id === target);
  const kakiPilih =
    target !== null && targetSah
      ? target
      : kakiAda
        ? (konfig.kaki[0] as { id: string }).id
        : KAKI_BARU;
  const kakiTarget = konfig.kaki.find((k) => k.id === kakiPilih) ?? null;

  const buat = () => {
    const hasil = zonaDariKalibrasi(data, konfig.ukuranAcuan, {
      lebarM: bacaMeter(lebarIsi ?? String(data.lebarM)) ?? Number.NaN,
      panjangM: bacaMeter(panjangIsi) ?? Number.NaN,
      geserM: bacaGeser(geserIsi) ?? Number.NaN,
    });
    if ('galat' in hasil) {
      setGalat(hasil.galat);
      return;
    }
    setGalat(null);
    const kakiId = kakiTarget ? kakiTarget.id : null;
    if (!kakiTarget) {
      kal.terapkanZona(null, hasil.hasil);
      return;
    }
    modals.openConfirmModal({
      title: 'Ganti penanda kaki dari kalibrasi',
      children: (
        <Text size="sm">
          Titik zona antrean, garis berhenti, dan garis masuk kaki "{kakiTarget.nama}" akan diganti
          dengan hasil hitungan kalibrasi. {CATATAN_KAKI_DIPERTAHANKAN} Bisa dibatalkan dengan Undo
          selama belum disimpan.
        </Text>
      ),
      labels: { confirm: 'Ganti penanda', cancel: 'Batal' },
      onConfirm: () => kal.terapkanZona(kakiId, hasil.hasil),
    });
  };

  return (
    <Paper withBorder radius="md" p="xs" data-testid="buat-dari-kalibrasi">
      <Stack gap="xs">
        <Text size="xs" fw={600}>
          Buat penanda dari kalibrasi
        </Text>
        <Text size="xs" c="dimmed">
          Zona antrean datar di aspal, mulai dari sisi dekat (sisi titik 1-2, garis berhenti) ke
          arah titik 4/3, di tengah lebar kalibrasi. Garis berhenti di sisi dekat, garis masuk di
          ujung jauh. {CATATAN_PANJANG_BAWAAN}
        </Text>
        <Group gap="xs" wrap="wrap" align="flex-end">
          <TextInput
            size="xs"
            label="Lebar zona (m)"
            description="Bawaan = lebar kalibrasi"
            inputMode="decimal"
            w={150}
            value={lebarIsi ?? String(data.lebarM)}
            disabled={!bolehEdit}
            onChange={(e) => setLebarIsi(e.currentTarget.value)}
          />
          <TextInput
            size="xs"
            label="Panjang zona (m)"
            description={`Usulan ${PANJANG_ZONA_BAWAAN_M}, maks ${PANJANG_ZONA_MAKS_M}`}
            inputMode="decimal"
            w={150}
            value={panjangIsi}
            disabled={!bolehEdit}
            onChange={(e) => setPanjangIsi(e.currentTarget.value)}
          />
          <TextInput
            size="xs"
            label="Geser dari sisi dekat (m)"
            description="0 = mulai di garis 1-2"
            inputMode="decimal"
            w={150}
            value={geserIsi}
            disabled={!bolehEdit}
            onChange={(e) => setGeserIsi(e.currentTarget.value)}
          />
        </Group>
        <Select
          size="xs"
          label="Terapkan ke"
          allowDeselect={false}
          disabled={!bolehEdit}
          value={kakiPilih}
          onChange={setTarget}
          data={[
            ...konfig.kaki.map((k) => ({ value: k.id, label: `Ganti kaki: ${k.nama}` })),
            { value: KAKI_BARU, label: 'Buat kaki baru' },
          ]}
        />
        <Group gap="xs" wrap="wrap">
          <Button size="compact-sm" disabled={!bolehEdit} onClick={buat}>
            Buat penanda dari kalibrasi
          </Button>
        </Group>
        {galat && (
          <Alert
            color="orange"
            variant="light"
            icon={<FiAlertTriangle />}
            p="xs"
            data-testid="galat-zona-kalibrasi"
          >
            <Text size="xs">{galat}</Text>
          </Alert>
        )}
        {!bolehEdit && (
          <Text size="xs" c="dimmed">
            Masuk mode edit untuk membuat penanda.
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

export function PanelKalibrasi({ konfig, bolehEdit, kal }: Props) {
  const data = konfig.kalibrasi;
  const sah = kalibrasiSah(data);
  const basi = kalibrasiBasi(konfig);
  const h = sah ? homografiKalibrasi(data, konfig.ukuranAcuan) : null;
  const cakrawala = h ? cakrawalaDiBingkai(h, konfig.ukuranAcuan) : false;
  const aktif = kal.alat !== 'tidak';
  const dua = kal.penggaris.length === 2 ? kal.penggaris : null;
  const jarak = dua
    ? jarakPenggaris(
        data,
        konfig.ukuranAcuan,
        dua[0] as readonly [number, number],
        dua[1] as readonly [number, number],
      )
    : null;
  // Bandingkan sebagai ANGKA ("8.0" sama dengan 8): hanya selisih nyata yang menampilkan tombol Terapkan.
  const lebarIsi = bacaMeter(kal.lebarTeks);
  const panjangIsi = bacaMeter(kal.panjangTeks);
  const isianTakSah = !!data && (lebarIsi === null || panjangIsi === null);
  const ukuranBerubah =
    !!data && !isianTakSah && (lebarIsi !== data.lebarM || panjangIsi !== data.panjangM);

  const konfirmasiHapus = () =>
    modals.openConfirmModal({
      title: 'Hapus kalibrasi kamera',
      children: (
        <Text size="sm">
          Kalibrasi kamera akan dihapus dari perubahan ini. Antrean kembali memakai skala per kaki
          (bila ada). Bisa dibatalkan dengan Undo selama belum disimpan.
        </Text>
      ),
      labels: { confirm: 'Hapus kalibrasi', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: kal.hapus,
    });

  return (
    <Stack gap="xs" data-testid="panel-kalibrasi">
      <Text fw={700} size="sm">
        Kalibrasi kamera
      </Text>
      <Text size="xs" c="dimmed">
        Satu skala untuk seluruh kamera ini, dipakai semua zona (tidak diisi per kaki). Bila aktif,
        panjang antrean dan pita jarak memakai kalibrasi ini dan skala meter per kaki tidak dipakai.
      </Text>
      <Alert color="yellow" variant="light" icon={<FiAlertTriangle />} p="xs">
        <Stack gap={2}>
          {PERINGATAN_KALIBRASI.map((t) => (
            <Text key={t} size="xs">
              {t}
            </Text>
          ))}
        </Stack>
      </Alert>

      <Paper withBorder radius="md" p="xs">
        <Stack gap="xs">
          <Text size="xs">{TEKS_URUTAN}</Text>
          <Text
            size="xs"
            ff="monospace"
            component="pre"
            m={0}
            aria-label="Skema urutan sudut: 4 kiri-jauh, 3 kanan-jauh, 1 kiri-dekat, 2 kanan-dekat"
          >
            {SKEMA_URUTAN.join('\n')}
          </Text>
          <Group gap="xs" wrap="wrap" align="flex-end">
            <TextInput
              size="xs"
              label="Lebar (m) sisi 1-2"
              description="Melintang jalan; isi manual"
              inputMode="decimal"
              w={150}
              value={String(kal.lebarTeks)}
              disabled={!bolehEdit}
              onChange={(e) => kal.setLebarTeks(e.currentTarget.value)}
              onBlur={(e) => kal.terapkanUkuran({ lebar: e.currentTarget.value, diam: true })}
            />
            <TextInput
              size="xs"
              label="Panjang (m) sisi 2-3"
              description="Searah jalan"
              inputMode="decimal"
              w={150}
              value={String(kal.panjangTeks)}
              disabled={!bolehEdit}
              onChange={(e) => kal.setPanjangTeks(e.currentTarget.value)}
              onBlur={(e) => kal.terapkanUkuran({ panjang: e.currentTarget.value, diam: true })}
            />
          </Group>
          <Stack gap={4}>
            <Text size="xs" fw={600}>
              Pilihan cepat panjang ({CATATAN_ASUMSI})
            </Text>
            {PILIHAN_PANJANG.map((p) => (
              <Stack key={p.id} gap={0}>
                <Button
                  size="compact-xs"
                  variant="light"
                  disabled={!bolehEdit}
                  onClick={() => kal.pilihPanjang(p.meter)}
                  styles={{ label: { whiteSpace: 'normal', textAlign: 'left' } }}
                >
                  {p.label}
                </Button>
                <Text size="xs" c="dimmed">
                  Sumber: {p.sumber}; {CATATAN_ASUMSI}.
                </Text>
              </Stack>
            ))}
            <Text size="xs" c="dimmed">
              Lebar lajur sengaja tanpa angka bawaan (tidak terverifikasi): ukur atau isi sendiri.
            </Text>
          </Stack>
          <Group gap="xs" wrap="wrap">
            <Button
              size="compact-sm"
              leftSection={<FiCrosshair />}
              disabled={!bolehEdit}
              onClick={kal.mulai}
            >
              {data ? 'Ulangi 4 titik' : 'Kalibrasi'}
            </Button>
            {data && ukuranBerubah && (
              <Button
                size="compact-sm"
                variant="light"
                disabled={!bolehEdit}
                onClick={() => kal.terapkanUkuran()}
              >
                Terapkan ukuran
              </Button>
            )}
            {aktif && (
              <Button size="compact-sm" variant="default" onClick={kal.berhenti}>
                Selesai
              </Button>
            )}
            {data && (
              <Button
                size="compact-sm"
                variant="light"
                color="red"
                leftSection={<FiTrash2 />}
                disabled={!bolehEdit}
                onClick={konfirmasiHapus}
              >
                Hapus kalibrasi
              </Button>
            )}
          </Group>
          {aktif && (
            <Text size="xs" role="status" aria-live="polite" c="blue">
              {petunjukKalibrasi(kal.alat, kal.draft.length, kal.penggaris.length)}
            </Text>
          )}
          {data && (ukuranBerubah || isianTakSah) && (
            <Alert
              color="orange"
              variant="light"
              icon={<FiAlertTriangle />}
              p="xs"
              data-testid="ukuran-belum-diterapkan"
            >
              <Text size="xs">
                {isianTakSah
                  ? 'Isian Lebar atau Panjang bukan angka lebih dari 0 (hanya angka dan koma/titik): tidak diterapkan dan tidak ikut tersimpan.'
                  : 'Lebar atau Panjang sudah diubah tetapi BELUM diterapkan, jadi tidak ikut tersimpan. Klik "Terapkan ukuran" (atau pindah kolom) sebelum Simpan.'}
              </Text>
            </Alert>
          )}
          {!bolehEdit && (
            <Text size="xs" c="dimmed">
              Masuk mode edit untuk mengisi atau mengubah kalibrasi. Kisi dan penggaris tetap bisa
              dipakai di mode lihat.
            </Text>
          )}
        </Stack>
      </Paper>

      {!data && (
        <Text size="xs" c="dimmed">
          Kalibrasi belum diisi: antrean memakai skala per kaki (bila ada) atau hanya persen pita.
        </Text>
      )}
      {data && sah && (
        <Text size="xs" data-testid="kalibrasi-aktif">
          Kalibrasi aktif: lebar {data.lebarM} m x panjang {data.panjangM} m. Skala kamera ini
          dipakai semua kaki.
        </Text>
      )}
      {basi && (
        <Alert
          color="orange"
          variant="light"
          icon={<FiAlertTriangle />}
          p="xs"
          data-testid="kalibrasi-basi"
        >
          <Text size="xs">
            Mungkin basi: ukuran gambar acuan berbeda dari saat kalibrasi. Periksa dan ulangi 4
            titik.
          </Text>
        </Alert>
      )}
      {cakrawala && (
        <Text size="xs" c="dimmed">
          Catatan: garis cakrawala terlihat di gambar; titik di atasnya tidak punya meter.
        </Text>
      )}

      {data && sah && (
        <BuatDariKalibrasi konfig={konfig} data={data} bolehEdit={bolehEdit} kal={kal} />
      )}

      <Paper withBorder radius="md" p="xs">
        <Stack gap="xs">
          <Text size="xs" fw={600}>
            Alat periksa
          </Text>
          <Text size="xs" c="dimmed">
            Hanya menampilkan hasil hitungan, tidak membuktikan skala benar. Bandingkan dengan benda
            berukuran diketahui.
          </Text>
          <SegmentedControl
            size="xs"
            fullWidth
            aria-label="Kisi di bidang jalan"
            value={String(kal.kisi)}
            disabled={!sah}
            onChange={(v) => kal.setKisi(Number(v) as LangkahKisi)}
            data={[
              { value: '0', label: 'Kisi mati' },
              { value: '1', label: 'Kisi 1 m' },
              { value: '10', label: 'Kisi 10 m' },
            ]}
          />
          <Group gap="xs" wrap="wrap">
            <Button
              size="compact-sm"
              variant={kal.alat === 'penggaris' ? 'filled' : 'light'}
              leftSection={<FiMinus />}
              disabled={!sah}
              onClick={kal.pilihPenggaris}
            >
              Penggaris
            </Button>
            {kal.alat === 'penggaris' && (
              <Text size="sm" fw={600} data-testid="hasil-penggaris">
                {dua ? teksJarak(jarak) : 'klik dua titik'}
              </Text>
            )}
          </Group>
          {!sah && (
            <Text size="xs" c="dimmed">
              Kisi dan penggaris aktif setelah kalibrasi terpasang.
            </Text>
          )}
        </Stack>
      </Paper>
    </Stack>
  );
}
