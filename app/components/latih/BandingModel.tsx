import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  Select,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { FiBarChart2 } from 'react-icons/fi';
import { teksTanggalWaktu } from '~/lib/cctv/api';
import type { InfoKlip } from '~/lib/latih/api';
import {
  ambilHasilBanding,
  type HasilBanding,
  type InfoModel,
  mulaiBanding,
  type StatusTugasModel,
  type VersiModel,
} from '~/lib/latih/model-api';
import {
  angka,
  ID_KLIP_UJI,
  namaVersi,
  perkiraanBanding,
  pesanGalatModel,
  ringkasBanding,
  TEKS_BUKAN_AKURASI,
  teksSelisih,
} from '~/lib/latih/model-format';

export const ID_MODAL_BANDING = 'banding-model';

/** Formulir mulai banding: pilih klip dan model pembanding. Berjalan sebagai tugas latar (lihat ProgresTugasModel). */
export function FormBandingModel({
  versi,
  info,
  klip,
  onMulai,
}: {
  versi: VersiModel;
  info: InfoModel;
  klip: InfoKlip[];
  onMulai: (t: StatusTugasModel) => void;
}) {
  const adaAktif = info.versi.some((v) => v.id === info.aktif);
  const pilihanPembanding = [
    ...(adaAktif && versi.id !== info.aktif
      ? [
          {
            value: 'aktif',
            label: `Model aktif (${namaVersi(
              info.versi.find((v) => v.id === info.aktif),
              info.aktif,
            )})`,
          },
        ]
      : []),
    ...info.versi
      .filter((v) => v.id !== versi.id && v.id !== info.aktif)
      .map((v) => ({ value: v.id, label: namaVersi(v, v.id) })),
  ];
  const [klipPilih, setKlipPilih] = useState<string>(ID_KLIP_UJI);
  const [pembanding, setPembanding] = useState<string | null>(pilihanPembanding[0]?.value ?? null);
  const [kirim, setKirim] = useState(false);

  const pilihanKlip = [
    { value: ID_KLIP_UJI, label: 'Klip uji (60 detik)' },
    ...klip.map((k) => ({
      value: k.nama,
      label: `${k.nama}${k.gt ? ' (hitungan manual)' : ''}`,
    })),
  ];
  const durasi =
    klipPilih === ID_KLIP_UJI ? 60 : (klip.find((k) => k.nama === klipPilih)?.durasiDetik ?? null);

  const mulai = async () => {
    setKirim(true);
    try {
      const t = await mulaiBanding(versi.id, {
        klip: klipPilih,
        pembanding: pembanding ?? 'aktif',
      });
      modals.close(ID_MODAL_BANDING);
      onMulai(t);
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Banding gagal dimulai',
        message: pesanGalatModel(e),
      });
    } finally {
      setKirim(false);
    }
  };

  return (
    <Stack gap="sm" data-testid="form-banding">
      <Text size="sm">
        Memutar ulang klip pada dua model lalu membandingkan deteksi, track, masuk/keluar, antrean,
        dan waktu infer.
      </Text>
      <Select
        label="Klip"
        data={pilihanKlip}
        value={klipPilih}
        onChange={(v) => setKlipPilih(v ?? ID_KLIP_UJI)}
        allowDeselect={false}
        comboboxProps={{ withinPortal: true }}
      />
      <Select
        label="Dibandingkan dengan"
        description={pilihanPembanding.length === 0 ? 'Belum ada versi lain.' : undefined}
        data={pilihanPembanding}
        value={pembanding}
        onChange={setPembanding}
        allowDeselect={false}
        placeholder="Pilih model pembanding"
        disabled={pilihanPembanding.length === 0}
      />
      <Alert variant="light" color="yellow">
        Perkiraan: {perkiraanBanding(durasi)}. Pada CPU, tugas ini memakai hampir seluruh tenaga
        komputer server. Live tidak bisa dinyalakan selama banding berjalan.
      </Alert>
      <Text size="xs" c="dimmed">
        {TEKS_BUKAN_AKURASI}
      </Text>
      <Group justify="flex-end" gap="xs">
        <Button variant="default" onClick={() => modals.close(ID_MODAL_BANDING)}>
          Batal
        </Button>
        <Button
          leftSection={<FiBarChart2 />}
          loading={kirim}
          disabled={!pembanding}
          onClick={() => void mulai()}
        >
          Mulai banding
        </Button>
      </Group>
    </Stack>
  );
}

export function bukaFormBanding(
  versi: VersiModel,
  info: InfoModel,
  klip: InfoKlip[],
  onMulai: (t: StatusTugasModel) => void,
) {
  modals.open({
    modalId: ID_MODAL_BANDING,
    title: `Banding: ${namaVersi(versi, versi.id)}`,
    children: <FormBandingModel versi={versi} info={info} klip={klip} onMulai={onMulai} />,
  });
}

/** Tabel hasil banding: per kelas berdampingan (deteksi, rata per frame, track unik, masuk/keluar), selisih, waktu infer. */
export function HasilBandingModel({
  modelId,
  bid,
  info,
}: {
  modelId: string;
  bid: string;
  info: InfoModel;
}) {
  const [hasil, setHasil] = useState<HasilBanding | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  useEffect(() => {
    let batal = false;
    ambilHasilBanding(modelId, bid)
      .then((h) => !batal && setHasil(h))
      .catch((e) => !batal && setGalat(pesanGalatModel(e)));
    return () => {
      batal = true;
    };
  }, [modelId, bid]);

  if (galat)
    return (
      <Alert color="red" variant="light">
        {galat}
      </Alert>
    );
  if (!hasil) return <Loader size="sm" />;

  const r = ringkasBanding(hasil);
  const judul = r.idModel.map((id) =>
    namaVersi(
      info.versi.find((v) => v.id === id),
      id,
    ),
  );
  const banding = r.idModel.length > 1;

  return (
    <Stack gap="sm" data-testid="hasil-banding">
      <Text size="sm">
        Klip {hasil.klip === ID_KLIP_UJI ? 'uji' : hasil.klip}, {teksTanggalWaktu(hasil.dibuat)} ·
        stride {hasil.stride}
        {hasil.fps ? `, ±${angka(hasil.fps, 1)} fps` : ''}.
      </Text>
      <Stack gap="xs" hiddenFrom="sm" data-testid="kartu-banding">
        {r.baris.map((b) => (
          <Paper key={b.kelas} withBorder p="sm" radius="md">
            <Stack gap={4}>
              <Text size="sm" fw={600}>
                {b.kelas}
              </Text>
              {b.sel.map((s, i) => (
                <Text key={r.idModel[i]} size="xs">
                  <b>{judul[i]}</b>:{' '}
                  {s
                    ? `${s.total} deteksi (${angka(s.rataPerFrame, 2)}/frame), ${s.trackUnik} track, masuk ${s.masuk}, keluar ${s.keluar}`
                    : '—'}
                </Text>
              ))}
              {banding ? (
                <Text size="xs" c="dimmed">
                  Selisih deteksi (kedua - pertama): {teksSelisih(b.selisihTotal)}
                </Text>
              ) : null}
            </Stack>
          </Paper>
        ))}
      </Stack>
      <Table.ScrollContainer minWidth={banding ? 640 : 420} visibleFrom="sm">
        <Table withTableBorder withColumnBorders fz="xs" data-testid="tabel-banding">
          <Table.Thead>
            <Table.Tr>
              <Table.Th rowSpan={2}>Kelas</Table.Th>
              {judul.map((j, i) => (
                <Table.Th key={r.idModel[i]} colSpan={4} ta="center">
                  {j}
                </Table.Th>
              ))}
              {banding ? <Table.Th rowSpan={2}>Selisih deteksi (kedua - pertama)</Table.Th> : null}
            </Table.Tr>
            <Table.Tr>
              {r.idModel.flatMap((id) =>
                ['Deteksi (rata/frame)', 'Track unik', 'Masuk', 'Keluar'].map((t) => (
                  <Table.Th key={`${id}-${t}`}>{t}</Table.Th>
                )),
              )}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {r.baris.map((b) => (
              <Table.Tr key={b.kelas}>
                <Table.Td fw={600}>{b.kelas}</Table.Td>
                {b.sel.flatMap((s, i) =>
                  s
                    ? [
                        <Table.Td key={`${r.idModel[i]}a`}>
                          {s.total} ({angka(s.rataPerFrame, 2)})
                        </Table.Td>,
                        <Table.Td key={`${r.idModel[i]}b`}>{s.trackUnik}</Table.Td>,
                        <Table.Td key={`${r.idModel[i]}c`}>{s.masuk}</Table.Td>,
                        <Table.Td key={`${r.idModel[i]}d`}>{s.keluar}</Table.Td>,
                      ]
                    : [
                        <Table.Td key={`${r.idModel[i]}a`} c="dimmed" colSpan={4} ta="center">
                          —
                        </Table.Td>,
                      ],
                )}
                {banding ? <Table.Td>{teksSelisih(b.selisihTotal)}</Table.Td> : null}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      <Table withTableBorder fz="xs" data-testid="tabel-infer">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Model</Table.Th>
            <Table.Th>Frame</Table.Th>
            <Table.Th>Waktu infer</Table.Th>
            <Table.Th>Rata antrean</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {judul.map((j, i) => (
            <Table.Tr key={r.idModel[i]}>
              <Table.Td>{j}</Table.Td>
              <Table.Td>{r.frame[i]}</Table.Td>
              <Table.Td>{r.infer[i]}</Table.Td>
              <Table.Td>{r.antrean[i]}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      {r.perMenit.length > 0 ? (
        <Stack gap={4}>
          <Text size="xs" fw={600}>
            Masuk / keluar per menit (semua kelas)
          </Text>
          <Table.ScrollContainer minWidth={280}>
            <Table fz="xs" withTableBorder data-testid="tabel-menit">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Menit ke-</Table.Th>
                  {judul.map((j, i) => (
                    <Table.Th key={r.idModel[i]}>{j}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {r.perMenit.map((m) => (
                  <Table.Tr key={m.menit}>
                    <Table.Td>{m.menit + 1}</Table.Td>
                    {m.sel.map((s, i) => (
                      <Table.Td key={r.idModel[i]}>
                        {s.masuk} / {s.keluar}
                      </Table.Td>
                    ))}
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </Stack>
      ) : null}
      <Group gap="xs">
        <Badge variant="light" color="gray">
          Kelas yang tidak ada di model tampil —
        </Badge>
      </Group>
      <Text size="xs" c="dimmed">
        {TEKS_BUKAN_AKURASI}
      </Text>
    </Stack>
  );
}

export function bukaHasilBanding(modelId: string, bid: string, info: InfoModel) {
  modals.open({
    title: 'Hasil banding model',
    size: 'xl',
    children: <HasilBandingModel modelId={modelId} bid={bid} info={info} />,
  });
}
