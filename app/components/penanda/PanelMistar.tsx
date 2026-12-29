/**
 * Alat "Mistar" dan ambang tingkat per kaki (T2b plan tingkat macet), bagian dari `PanelSkalaMeter`.
 * Mistar: klik di kanvas sepanjang jalan (titik pertama = garis berhenti 0 m otomatis), isi jarak tiap titik; pita
 * 10 m berwarna tingkat tampil di kanvas. Ambang tingkat per kaki: tiga angka (m), berlabel eksperimental.
 * Semua perubahan lewat reducer (`aturSkala`, `aturAmbang`): ikut undo/redo dan validasi.
 */
import { Alert, Badge, Button, Group, NumberInput, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import type { Kaki } from '@server/lalin/konfig';
import {
  buatPemeta,
  galatSkala,
  panjangZonaMeter,
  selisihUjung,
  skalaSah,
  type TitikSkala,
} from '@server/lalin/skala';
import {
  AMBANG_BAWAAN,
  ambangEfektif,
  BATAS_AMBANG,
  galatAmbang,
  keteranganAmbang,
  LABEL_TINGKAT,
  URUT_TINGKAT,
  WARNA_TINGKAT,
} from '@server/lalin/tingkat-meter';
import { useEffect, useState } from 'react';
import { FiAlertTriangle, FiPlus, FiRotateCcw, FiTarget, FiTrash2 } from 'react-icons/fi';
import { hapusAcuan, LANGKAH_CEPAT_M, ubahMeterAcuan } from '~/lib/penanda/mistar';
import type { AksiPenanda } from '~/lib/penanda/reducer';

interface Props {
  kaki: Kaki;
  bolehEdit: boolean;
  aktif: boolean;
  onToggle(): void;
  dispatch(aksi: AksiPenanda): void;
}

function BarisAcuan({
  kaki,
  skala,
  indeks,
  bolehEdit,
  dispatch,
}: {
  kaki: Kaki;
  skala: readonly TitikSkala[];
  indeks: number;
  bolehEdit: boolean;
  dispatch(aksi: AksiPenanda): void;
}) {
  const t = skala[indeks] as TitikSkala;
  const [draf, setDraf] = useState<number | string>(t.meter);
  useEffect(() => setDraf(t.meter), [t.meter]);
  const pasang = (meter: number) => {
    const h = ubahMeterAcuan(skala, indeks, meter);
    // Validasi dulu: bila ditolak, isian kembali ke data dan pengguna diberi tahu (reducer tidak mengubah apa pun).
    const galat = 'galat' in h ? h.galat : (galatSkala(h.skala)[0]?.pesan ?? null);
    if ('galat' in h || galat) {
      notifications.show({
        color: 'red',
        title: 'Jarak ditolak',
        message: galat ?? 'Jarak tidak sah.',
      });
      setDraf(t.meter);
      return;
    }
    dispatch({ tipe: 'aturSkala', kakiId: kaki.id, skala: h.skala });
  };
  const komit = () => {
    if (typeof draf === 'number' && draf !== t.meter) pasang(draf);
    else setDraf(t.meter);
  };
  return (
    <Group gap="xs" wrap="wrap" align="flex-end" data-testid="baris-acuan">
      <NumberInput
        size="xs"
        w={112}
        label={`Titik ${indeks} (${Math.round(t.pita * 1000) / 10}% zona)`}
        aria-label={`Jarak titik ${indeks} kaki ${kaki.nama} (meter)`}
        rightSection={<Text size="xs">m</Text>}
        min={0.1}
        decimalScale={1}
        decimalSeparator=","
        allowedDecimalSeparators={['.', ',']}
        inputMode="decimal"
        value={draf}
        disabled={!bolehEdit}
        onChange={setDraf}
        onBlur={komit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') komit();
        }}
      />
      <Button
        size="compact-sm"
        variant="light"
        leftSection={<FiPlus />}
        disabled={!bolehEdit}
        onClick={() => pasang(t.meter + LANGKAH_CEPAT_M)}
      >
        +{LANGKAH_CEPAT_M} m
      </Button>
      <Button
        size="compact-sm"
        variant="subtle"
        color="red"
        leftSection={<FiTrash2 />}
        disabled={!bolehEdit}
        onClick={() =>
          dispatch({ tipe: 'aturSkala', kakiId: kaki.id, skala: hapusAcuan(skala, indeks) })
        }
      >
        Hapus
      </Button>
    </Group>
  );
}

function IsianAmbang({
  kaki,
  bolehEdit,
  dispatch,
}: {
  kaki: Kaki;
  bolehEdit: boolean;
  dispatch(aksi: AksiPenanda): void;
}) {
  const efektif = ambangEfektif(kaki);
  const kunci = efektif.join('|');
  const [draf, setDraf] = useState<(number | string)[]>([...efektif]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: sinkron saat ambang kaki berubah (kunci)
  useEffect(() => setDraf([...efektif]), [kunci]);
  const [galat, setGalat] = useState<string | null>(null);
  const lengkap = draf.every((d) => typeof d === 'number');
  const berubah = lengkap && (draf as number[]).join('|') !== kunci;
  // Validasi sekali untuk ketiganya (bukan per isian): tombol Terapkan atau Enter.
  const komit = () => {
    if (!lengkap) {
      setGalat('Isi ketiga ambang dengan angka.');
      return;
    }
    const baru = draf as number[];
    const g = galatAmbang(baru)[0];
    if (g) {
      setGalat(g.pesan);
      notifications.show({ color: 'red', title: 'Ambang ditolak', message: g.pesan });
      return;
    }
    setGalat(null);
    if (baru.join('|') === kunci) return;
    // Sama dengan bawaan = tanpa field (konfigurasi tetap bersih).
    dispatch({
      tipe: 'aturAmbang',
      kakiId: kaki.id,
      ambang: baru.join('|') === AMBANG_BAWAAN.join('|') ? null : baru,
    });
  };
  const rentang = keteranganAmbang(efektif);
  const adaKustom = !!kaki.ambangTingkatMeter;
  const nama = ['Lancar sampai (m)', 'Padat sampai (m)', 'Macet sampai (m)'];
  return (
    <Stack gap={4} data-testid="ambang-tingkat">
      <Group gap="xs" wrap="wrap">
        <Text size="xs" fw={600}>
          Ambang tingkat macet
        </Text>
        <Badge size="xs" color="gray" variant="light">
          eksperimental
        </Badge>
      </Group>
      <Text size="xs" c="dimmed">
        Ambang awal 50 / 150 / 200 m adalah hipotesis, belum dikalibrasi. Di atas ambang ketiga =
        macet parah.
      </Text>
      <Group gap="xs" wrap="wrap" align="flex-end">
        {nama.map((n, i) => (
          <NumberInput
            key={n}
            size="xs"
            w={104}
            label={n}
            aria-label={`${n} kaki ${kaki.nama}`}
            min={BATAS_AMBANG.min}
            max={BATAS_AMBANG.maks}
            decimalScale={1}
            decimalSeparator=","
            allowedDecimalSeparators={['.', ',']}
            inputMode="decimal"
            value={draf[i] ?? ''}
            disabled={!bolehEdit}
            error={!!galat}
            onChange={(v) => {
              setGalat(null);
              setDraf((d) => d.map((x, j) => (j === i ? v : x)));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') komit();
            }}
          />
        ))}
        <Button size="compact-sm" disabled={!bolehEdit || !berubah} onClick={komit}>
          Terapkan ambang
        </Button>
        <Button
          size="compact-sm"
          variant="light"
          leftSection={<FiRotateCcw />}
          disabled={!bolehEdit || !adaKustom}
          onClick={() => dispatch({ tipe: 'aturAmbang', kakiId: kaki.id, ambang: null })}
        >
          Kembalikan bawaan
        </Button>
      </Group>
      {galat && (
        <Text size="xs" c="red" role="alert" data-testid="galat-ambang">
          {galat}
        </Text>
      )}
      <Group gap="sm" wrap="wrap" role="list" aria-label="Warna tingkat macet">
        {URUT_TINGKAT.map((k) => (
          <Group key={k} gap={4} wrap="nowrap" role="listitem">
            <span
              aria-hidden="true"
              style={{
                width: 10,
                height: 10,
                background: WARNA_TINGKAT[k].hex,
                display: 'inline-block',
              }}
            />
            <Text size="xs">
              {LABEL_TINGKAT[k]} {rentang[k]}
            </Text>
          </Group>
        ))}
      </Group>
    </Stack>
  );
}

export function PanelMistar({ kaki, bolehEdit, aktif, onToggle, dispatch }: Props) {
  const skala = kaki.skalaMeter;
  const sah = !!skala && skalaSah(skala);
  const pemeta = sah ? buatPemeta(skala) : null;
  const mode = pemeta?.mode ?? null;
  const selisih = sah ? selisihUjung(skala) : 0;
  const acuan = skala ? skala.length - 1 : 0;
  const perkiraan = !!skala && (skala[skala.length - 1] as TitikSkala).pita < 1;
  return (
    <Stack gap="xs" data-testid="panel-mistar">
      <Group gap="xs" wrap="wrap" align="center">
        <Button
          size="compact-sm"
          variant={aktif ? 'filled' : 'light'}
          leftSection={<FiTarget />}
          aria-pressed={aktif}
          disabled={!bolehEdit}
          onClick={onToggle}
        >
          {aktif ? 'Selesai memakai mistar' : 'Mistar'}
        </Button>
        {!bolehEdit && (
          <Text size="xs" c="dimmed">
            Masuk mode edit untuk memakai mistar.
          </Text>
        )}
      </Group>
      {aktif && (
        <Alert color="blue" variant="light" p="xs" data-testid="petunjuk-mistar">
          <Text size="xs">
            Klik di kanvas sepanjang jalan, dari garis berhenti (0 m, otomatis) ke arah datangnya
            kendaraan. Tiap klik menambah titik acuan; isi jaraknya (m) di bawah, atau tekan +
            {LANGKAH_CEPAT_M} m. Tiga titik atau lebih memakai pemetaan perspektif.
          </Text>
        </Alert>
      )}
      {skala && sah && (
        <>
          {skala.slice(1).map((t, i) => (
            <BarisAcuan
              key={t.pita}
              kaki={kaki}
              skala={skala}
              indeks={i + 1}
              bolehEdit={bolehEdit}
              dispatch={dispatch}
            />
          ))}
          <Text size="xs" c="dimmed" data-testid="mode-skala">
            {acuan} titik acuan. Pemetaan:{' '}
            {mode === 'proyektif' ? 'perspektif (proyektif)' : 'linear per segmen'}
            {perkiraan
              ? '. Bagian di luar titik acuan terjauh adalah perkiraan (garis putus-putus, bertanda *).'
              : '.'}
          </Text>
          {pemeta?.kualitas === 'kasar' && (
            <Alert
              color="orange"
              variant="light"
              icon={<FiAlertTriangle />}
              p="xs"
              data-testid="skala-kasar"
            >
              <Text size="xs">
                Titik acuan terlalu dekat dengan garis berhenti: tambahkan titik yang lebih jauh
                agar ujung zona akurat.
              </Text>
            </Alert>
          )}
          {selisih > 0.05 && (
            <Text size="xs" c="orange" data-testid="selisih-ujung">
              Panjang zona menurut pemetaan {Math.round(panjangZonaMeter(skala) * 10) / 10} m,
              berbeda {Math.round(selisih * 10) / 10} m dari titik di ujung zona (model tidak
              memakai titik itu secara pas).
            </Text>
          )}
        </>
      )}
      <Alert color="yellow" variant="light" icon={<FiAlertTriangle />} p="xs">
        <Text size="xs">
          Mistar mengandaikan jalan lurus dan datar. Kamera yang bergeser membuat skala salah. Garis
          jarak digambar tegak lurus sumbu zona di layar (sejajar garis berhenti): hanya perkiraan
          pada perspektif kuat.
        </Text>
      </Alert>
      <IsianAmbang kaki={kaki} bolehEdit={bolehEdit} dispatch={dispatch} />
    </Stack>
  );
}
