import { Alert, Button, Group, Paper, Select, Stack, Text, TextInput, Title } from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import type { KameraCctv } from '~/lib/cctv/api';
import {
  type Arah,
  apiSimpang,
  kameraBebas,
  labelArah,
  type Simpang,
  teksGalat,
  URUTAN_ARAH,
  urutanBaru,
} from '~/lib/simpang/api';

const PILIHAN_ARAH = [
  { value: '', label: 'Tanpa arah' },
  ...URUTAN_ARAH.map((a) => ({ value: a, label: labelArah(a) })),
];

/** Kelola simpang (super-admin): buat/ubah/hapus simpang, tambah/ubah/lepas kaki dari kamera yang ada. */
export function KelolaSimpang({
  simpang,
  kamera,
  onBerubah,
}: {
  simpang: Simpang[];
  kamera: KameraCctv[];
  onBerubah: () => void;
}) {
  const [nama, setNama] = useState('');
  const [daerah, setDaerah] = useState('');
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const jalankan = async (fn: () => Promise<unknown>, tutupModal = false) => {
    setSibuk(true);
    setGalat(null);
    try {
      await fn();
      if (tutupModal) modals.closeAll();
      onBerubah();
    } catch (e) {
      setGalat(teksGalat(e));
    } finally {
      setSibuk(false);
    }
  };

  const bukaUbah = (s: Simpang) =>
    modals.open({
      title: 'Ubah simpang',
      children: (
        <FormNamaDaerah
          awal={{ nama: s.nama, daerah: s.daerah }}
          onSimpan={async (v) => {
            // Galat ditampilkan di dalam modal (lempar ulang ke FormNamaDaerah), bukan di belakangnya.
            await apiSimpang.ubah(s.id, v);
            modals.closeAll();
            onBerubah();
          }}
        />
      ),
    });

  const hapus = (s: Simpang) =>
    modals.openConfirmModal({
      title: 'Hapus simpang?',
      children: (
        <Text size="sm">
          Simpang "{s.nama}" dan keterkaitan kameranya dihapus. Kamera tetap ada di daftar.
        </Text>
      ),
      labels: { confirm: 'Hapus', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => void jalankan(() => apiSimpang.hapus(s.id)),
    });

  return (
    <Stack gap="md">
      {galat && (
        <Alert color="red" withCloseButton onClose={() => setGalat(null)}>
          {galat}
        </Alert>
      )}
      <Paper withBorder p="md" radius="md">
        <Stack gap="sm">
          <Title order={5}>Buat simpang</Title>
          <TextInput
            label="Nama"
            value={nama}
            onChange={(e) => setNama(e.currentTarget.value)}
            maxLength={120}
          />
          <TextInput
            label="Daerah"
            value={daerah}
            onChange={(e) => setDaerah(e.currentTarget.value)}
            maxLength={120}
          />
          <Group>
            <Button
              disabled={!nama.trim() || !daerah.trim() || sibuk}
              loading={sibuk}
              onClick={() =>
                void jalankan(async () => {
                  await apiSimpang.buat({ nama: nama.trim(), daerah: daerah.trim() });
                  setNama('');
                  setDaerah('');
                  notifications.show({
                    color: 'green',
                    title: 'Simpang dibuat',
                    message: nama.trim(),
                  });
                })
              }
            >
              Buat
            </Button>
          </Group>
        </Stack>
      </Paper>

      {simpang.length === 0 && (
        <Text size="sm" c="dimmed">
          Belum ada simpang.
        </Text>
      )}
      {simpang.map((s) => (
        <KartuSimpang
          key={s.id}
          s={s}
          kamera={kamera}
          semuaSimpang={simpang}
          sibuk={sibuk}
          jalankan={jalankan}
          onUbah={() => bukaUbah(s)}
          onHapus={() => hapus(s)}
        />
      ))}
    </Stack>
  );
}

function KartuSimpang({
  s,
  kamera,
  semuaSimpang,
  sibuk,
  jalankan,
  onUbah,
  onHapus,
}: {
  s: Simpang;
  kamera: KameraCctv[];
  semuaSimpang: Simpang[];
  sibuk: boolean;
  jalankan: (fn: () => Promise<unknown>) => Promise<void>;
  onUbah: () => void;
  onHapus: () => void;
}) {
  const [kameraId, setKameraId] = useState<string | null>(null);
  const [arah, setArah] = useState<string>('');
  const namaKamera = new Map(kamera.map((k) => [k.id, k.nama]));
  // Hanya kamera yang belum menjadi kaki simpang mana pun.
  const pilihan = kameraBebas(kamera, semuaSimpang).map((k) => ({
    value: k.id,
    label: `${k.lokasi} - ${k.nama}`,
  }));
  const arahTerpakai = new Set(s.kaki.map((k) => k.arah).filter(Boolean));

  return (
    <Paper withBorder p="md" radius="md">
      <Stack gap="sm">
        <Group justify="space-between" align="flex-start" wrap="wrap">
          <div>
            <Title order={5}>{s.nama}</Title>
            <Text size="xs" c="dimmed">
              {s.daerah}
            </Text>
          </div>
          <Group gap="xs" wrap="wrap">
            <Button size="xs" variant="light" onClick={onUbah} disabled={sibuk}>
              Ubah
            </Button>
            <Button size="xs" variant="light" color="red" onClick={onHapus} disabled={sibuk}>
              Hapus
            </Button>
          </Group>
        </Group>

        {s.kaki.length === 0 && (
          <Text size="sm" c="dimmed">
            Belum ada kaki.
          </Text>
        )}
        {[...s.kaki]
          .sort((a, b) => a.urutan - b.urutan)
          .map((kk) => (
            <Group key={kk.kameraId} gap="xs" wrap="wrap" align="flex-end">
              <Text size="sm" style={{ flex: '1 1 140px', minWidth: 0 }} truncate>
                {kk.kamera.nama ?? namaKamera.get(kk.kameraId) ?? kk.kameraId}
              </Text>
              <Select
                aria-label="Arah"
                size="xs"
                data={PILIHAN_ARAH.map((p) => ({
                  ...p,
                  disabled:
                    p.value !== '' && p.value !== kk.arah && arahTerpakai.has(p.value as Arah),
                }))}
                value={kk.arah ?? ''}
                allowDeselect={false}
                disabled={sibuk}
                onChange={(v) =>
                  void jalankan(() =>
                    apiSimpang.ubahKaki(s.id, kk.kameraId, { arah: (v || null) as Arah | null }),
                  )
                }
                style={{ width: 130 }}
              />
              <Button
                size="xs"
                variant="light"
                color="red"
                disabled={sibuk}
                onClick={() => void jalankan(() => apiSimpang.hapusKaki(s.id, kk.kameraId))}
              >
                Lepas
              </Button>
            </Group>
          ))}

        <Group gap="xs" wrap="wrap" align="flex-end">
          <Select
            label="Tambah kaki"
            placeholder="Pilih kamera"
            data={pilihan}
            value={kameraId}
            onChange={setKameraId}
            searchable
            style={{ flex: '1 1 200px' }}
          />
          <Select
            label="Arah"
            data={PILIHAN_ARAH}
            value={arah}
            allowDeselect={false}
            onChange={(v) => setArah(v ?? '')}
            style={{ width: 130 }}
          />
          <Button
            disabled={!kameraId || sibuk}
            onClick={() =>
              kameraId &&
              void jalankan(async () => {
                await apiSimpang.tambahKaki(s.id, {
                  kameraId,
                  arah: (arah || null) as Arah | null,
                  urutan: urutanBaru(s.kaki),
                });
                setKameraId(null);
                setArah('');
              })
            }
          >
            Tambah
          </Button>
        </Group>
      </Stack>
    </Paper>
  );
}

function FormNamaDaerah({
  awal,
  onSimpan,
}: {
  awal: { nama: string; daerah: string };
  onSimpan: (v: { nama: string; daerah: string }) => Promise<void>;
}) {
  const [v, setV] = useState(awal);
  const [galat, setGalat] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState(false);
  return (
    <Stack gap="sm">
      <TextInput
        label="Nama"
        value={v.nama}
        onChange={(e) => setV({ ...v, nama: e.currentTarget.value })}
      />
      <TextInput
        label="Daerah"
        value={v.daerah}
        onChange={(e) => setV({ ...v, daerah: e.currentTarget.value })}
      />
      {galat && <Alert color="red">{galat}</Alert>}
      <Button
        loading={sibuk}
        disabled={!v.nama.trim() || !v.daerah.trim()}
        onClick={async () => {
          setSibuk(true);
          setGalat(null);
          try {
            await onSimpan({ nama: v.nama.trim(), daerah: v.daerah.trim() });
          } catch (e) {
            setGalat(teksGalat(e));
          } finally {
            setSibuk(false);
          }
        }}
      >
        Simpan
      </Button>
    </Stack>
  );
}
