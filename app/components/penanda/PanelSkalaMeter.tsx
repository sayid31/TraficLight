/**
 * Panel "Skala meter" per kaki (T2 plan tingkat macet): pemilik mengisi panjang zona antrean (m) dan titik tengah
 * opsional (posisi % sepanjang zona dari garis berhenti + jaraknya dalam meter). Tidak ada angka bawaan. Semua
 * perubahan lewat reducer (`aturSkala`): ikut undo/redo dan validasi `validasiKonfig`.
 */
import { Alert, Button, Group, NumberInput, Paper, Stack, Text } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { kalibrasiSah } from '@server/lalin/kalibrasi';
import type { Kaki, KonfigKamera } from '@server/lalin/konfig';
import { skalaMungkinBasi } from '@server/lalin/penanda/operasi';
import {
  BATAS_SKALA,
  bacaPanjangZona,
  panjangZonaMeter,
  pitaKeMeter,
  skalaDariPanjang,
  skalaSah,
  type TitikSkala,
} from '@server/lalin/skala';
import { useEffect, useState } from 'react';
import { FiAlertTriangle, FiPlus, FiTrash2 } from 'react-icons/fi';
import type { AksiPenanda } from '~/lib/penanda/reducer';
import { PanelMistar } from './PanelMistar';

interface Props {
  konfig: KonfigKamera;
  bolehEdit: boolean;
  dispatch(aksi: AksiPenanda): void;
  /** Kaki yang mistarnya aktif (klik kanvas menambah titik acuan), dan pengubahnya. */
  mistarKakiId?: string | null;
  onMistar?(kakiId: string | null): void;
}

const CONTOH_PITA = [0.25, 0.5, 0.75, 1] as const;

/** Teks pratinjau konversi, mis. `50% zona ≈ 18,5 m`. Kosong bila skala belum sah. */
export function barisPratinjau(skala: readonly TitikSkala[] | undefined): string[] {
  if (!skala || !skalaSah(skala)) return [];
  return CONTOH_PITA.map(
    (p) =>
      `Antrean ${Math.round(p * 100)}% pita ≈ ${pitaKeMeter(skala, p).toLocaleString('id-ID', {
        maximumFractionDigits: 1,
      })} m`,
  );
}

/** Titik di antara garis berhenti (pita 0) dan tepi zona (pita 1); titik acuan mistar ikut di sini. */
function tengahDari(skala: Kaki['skalaMeter']): TitikSkala[] {
  return skala ? skala.filter((t) => t.pita > 0 && t.pita < 1).map((t) => ({ ...t })) : [];
}

function KakiSkala({
  kaki,
  bolehEdit,
  dispatch,
  mistarKakiId,
  onMistar,
}: {
  kaki: Kaki;
  bolehEdit: boolean;
  dispatch(aksi: AksiPenanda): void;
  mistarKakiId?: string | null;
  onMistar?(kakiId: string | null): void;
}) {
  const skala = kaki.skalaMeter;
  // Titik terakhir di pita < 1 (mistar): panjang zona = perkiraan dari pemetaan, dibulatkan 1 desimal.
  const panjang = skala ? Math.round(panjangZonaMeter(skala) * 10) / 10 : null;
  const [drafPanjang, setDrafPanjang] = useState<number | string>(panjang ?? '');
  useEffect(() => setDrafPanjang(panjang ?? ''), [panjang]);
  const [posBaru, setPosBaru] = useState<number | string>('');
  const [meterBaru, setMeterBaru] = useState<number | string>('');

  const pasang = (baru: TitikSkala[] | null) =>
    dispatch({ tipe: 'aturSkala', kakiId: kaki.id, skala: baru });

  const komitPanjang = () => {
    // Jepit sendiri (Mantine menjepit saat blur, tetapi state di sini bisa basi): kolom dan state selalu sinkron.
    const baca = bacaPanjangZona(drafPanjang);
    if (!baca) {
      setDrafPanjang(panjang ?? '');
      return;
    }
    setDrafPanjang(baca.nilai);
    if (baca.dijepit)
      notifications.show({
        color: 'yellow',
        title: 'Panjang zona disesuaikan',
        message: `Panjang zona antrean harus ${BATAS_SKALA.minPanjangM}-${BATAS_SKALA.maksPanjangM} m, dipakai ${baca.nilai} m.`,
      });
    if (baca.nilai === panjang) return;
    pasang(skalaDariPanjang(baca.nilai, tengahDari(skala)));
  };

  const tambahTengah = () => {
    if (!skala || typeof posBaru !== 'number' || typeof meterBaru !== 'number') return;
    const tengah = [...tengahDari(skala), { pita: posBaru / 100, meter: meterBaru }].sort(
      (a, b) => a.pita - b.pita,
    );
    pasang(skalaDariPanjang(panjangZonaMeter(skala), tengah));
    setPosBaru('');
    setMeterBaru('');
  };

  const hapusTengah = (i: number) => {
    if (!skala) return;
    pasang(
      skalaDariPanjang(
        panjangZonaMeter(skala),
        tengahDari(skala).filter((_, n) => n !== i),
      ),
    );
  };

  const hapusSkala = () =>
    modals.openConfirmModal({
      title: 'Hapus skala meter',
      children: (
        <Text size="sm">
          Skala meter kaki "{kaki.nama}" dihapus (termasuk titik tengah). Panjang antrean dalam
          meter tidak akan tampil untuk kaki ini sampai skala diisi lagi.
        </Text>
      ),
      labels: { confirm: 'Hapus skala', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => pasang(null),
    });

  const tengah = tengahDari(skala);
  const pratinjau = barisPratinjau(skala);
  const penuh = (skala?.length ?? 0) >= BATAS_SKALA.maksTitik;
  return (
    <Paper withBorder radius="md" p="sm" data-testid="skala-kaki">
      <Stack gap="xs">
        <Text fw={600} size="sm">
          {kaki.nama}
        </Text>
        <PanelMistar
          kaki={kaki}
          bolehEdit={bolehEdit}
          aktif={mistarKakiId === kaki.id}
          onToggle={() => onMistar?.(mistarKakiId === kaki.id ? null : kaki.id)}
          dispatch={dispatch}
        />
        <Text size="xs" fw={600} mt="xs">
          Isian manual (cadangan)
        </Text>
        <NumberInput
          size="xs"
          label="Panjang zona antrean (m)"
          description="Jarak jalan dari garis berhenti sampai tepi jauh zona antrean. Isi dari ukuran nyata."
          min={BATAS_SKALA.minPanjangM}
          max={BATAS_SKALA.maksPanjangM}
          decimalScale={1}
          inputMode="decimal"
          value={drafPanjang}
          disabled={!bolehEdit}
          onChange={setDrafPanjang}
          onBlur={komitPanjang}
          onKeyDown={(e) => {
            if (e.key === 'Enter') komitPanjang();
          }}
        />
        {skala && skalaMungkinBasi(kaki) && (
          <Alert
            color="orange"
            variant="light"
            icon={<FiAlertTriangle />}
            p="xs"
            data-testid="skala-basi"
          >
            <Text size="xs">
              Zona antrean atau garis berhenti diubah setelah skala diisi. Periksa ulang angka
              meter, lalu tandai sudah diperiksa.
            </Text>
            <Button
              mt={4}
              size="compact-xs"
              variant="light"
              color="orange"
              disabled={!bolehEdit}
              onClick={() => pasang(skala)}
            >
              Skala sudah diperiksa
            </Button>
          </Alert>
        )}
        {skala && (
          <>
            <Text size="xs" c="dimmed">
              Titik tengah (opsional, memperbaiki perspektif: bagian jauh mewakili jalan lebih
              panjang). Posisi diukur dari garis berhenti.
            </Text>
            {tengah.map((t, i) => (
              <Group key={`${t.pita}-${t.meter}`} gap="xs" wrap="wrap" justify="space-between">
                <Text size="xs">
                  {Math.round(t.pita * 1000) / 10}% zona = {t.meter} m
                </Text>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="red"
                  leftSection={<FiTrash2 />}
                  disabled={!bolehEdit}
                  onClick={() => hapusTengah(i)}
                >
                  Hapus titik
                </Button>
              </Group>
            ))}
            <Group gap="xs" wrap="wrap" align="flex-end">
              <NumberInput
                size="xs"
                label="Posisi (%)"
                aria-label={`Posisi titik tengah ${kaki.nama} (persen)`}
                min={1}
                max={99}
                inputMode="decimal"
                w={92}
                value={posBaru}
                disabled={!bolehEdit || penuh}
                onChange={setPosBaru}
              />
              <NumberInput
                size="xs"
                label="Jarak (m)"
                aria-label={`Jarak titik tengah ${kaki.nama} (meter)`}
                min={0.1}
                decimalScale={1}
                inputMode="decimal"
                w={92}
                value={meterBaru}
                disabled={!bolehEdit || penuh}
                onChange={setMeterBaru}
              />
              <Button
                size="compact-sm"
                variant="light"
                leftSection={<FiPlus />}
                disabled={
                  !bolehEdit ||
                  penuh ||
                  typeof posBaru !== 'number' ||
                  typeof meterBaru !== 'number'
                }
                onClick={tambahTengah}
              >
                Tambah titik tengah
              </Button>
            </Group>
            {pratinjau.length > 0 && (
              <Stack gap={0} data-testid="skala-pratinjau">
                {pratinjau.map((b) => (
                  <Text key={b} size="xs" c="dimmed">
                    {b}
                  </Text>
                ))}
              </Stack>
            )}
            <Button
              size="compact-sm"
              variant="light"
              color="red"
              leftSection={<FiTrash2 />}
              disabled={!bolehEdit}
              onClick={hapusSkala}
            >
              Hapus skala
            </Button>
          </>
        )}
        {!skala && (
          <Text size="xs" c="dimmed">
            Skala belum diisi: panjang antrean hanya tampil dalam persen pita.
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

export const KETERANGAN_KALIBRASI_AKTIF =
  'Tidak dipakai selama kalibrasi kamera aktif: semua kaki memakai skala kamera (lihat panel Kalibrasi kamera).';

export function PanelSkalaMeter({ konfig, bolehEdit, dispatch, mistarKakiId, onMistar }: Props) {
  const kalAktif = kalibrasiSah(konfig.kalibrasi);
  return (
    <Stack gap="xs" data-testid="panel-skala-meter">
      <Text fw={700} size="sm">
        Skala meter
      </Text>
      {kalAktif && (
        <Alert
          color="blue"
          variant="light"
          icon={<FiAlertTriangle />}
          p="xs"
          data-testid="skala-tak-dipakai"
        >
          <Text size="xs">{KETERANGAN_KALIBRASI_AKTIF}</Text>
        </Alert>
      )}
      <Alert color="yellow" variant="light" icon={<FiAlertTriangle />} p="xs">
        <Text size="xs">
          Skala dihitung dari gambar acuan versi penanda ini. Bila kamera bergeser, diputar, atau
          gambar acuan diganti, angka meter menjadi salah tanpa pemberitahuan: periksa dan isi ulang
          skala. Angka diisi pemilik, tidak ada nilai bawaan, dan belum dikalibrasi.
        </Text>
      </Alert>
      {konfig.kaki.length === 0 ? (
        <Text size="xs" c="dimmed">
          Belum ada kaki. Tambah kaki dulu untuk mengisi skala meter.
        </Text>
      ) : (
        konfig.kaki.map((k) => (
          <KakiSkala
            key={k.id}
            kaki={k}
            bolehEdit={bolehEdit}
            dispatch={dispatch}
            mistarKakiId={mistarKakiId}
            onMistar={onMistar}
          />
        ))
      )}
    </Stack>
  );
}
