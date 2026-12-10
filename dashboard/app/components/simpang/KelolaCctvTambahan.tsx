import {
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  PasswordInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useState } from 'react';
import {
  apiTambahan,
  badanTambah,
  formTambahKosong,
  type KameraTambahan,
  teksGalat,
  teksHasilUji,
} from '~/lib/simpang/api';

/**
 * Form + daftar CCTV tambahan (khusus super-admin). Alamat hanya hidup di state lokal komponen ini: dikirim
 * sekali saat Uji/Simpan, dikosongkan sesudah simpan, tidak dicatat ke konsol/URL/penyimpanan browser, dan
 * tidak pernah ditampilkan ulang (server pun tidak mengembalikannya).
 */
export function KelolaCctvTambahan({ onBerubah }: { onBerubah: () => void }) {
  const [daftar, setDaftar] = useState<KameraTambahan[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [form, setForm] = useState(formTambahKosong);
  const [hasilUji, setHasilUji] = useState<string | null>(null);
  const [galatForm, setGalatForm] = useState<string | null>(null);
  const [sibuk, setSibuk] = useState<string | null>(null);

  const muat = useCallback(async () => {
    try {
      setDaftar((await apiTambahan.daftar()).kamera);
      setGalat(null);
    } catch (e) {
      setGalat(teksGalat(e));
    }
  }, []);
  useEffect(() => {
    void muat();
  }, [muat]);

  const jalankan = async (kunci: string, fn: () => Promise<void>) => {
    setSibuk(kunci);
    try {
      await fn();
    } catch (e) {
      notifications.show({ color: 'red', title: 'Gagal', message: teksGalat(e) });
    } finally {
      setSibuk(null);
    }
  };

  const uji = async () => {
    setHasilUji(null);
    setGalatForm(null);
    setSibuk('uji');
    try {
      const { hasil } = await apiTambahan.ujiBaru(form.url.trim());
      setHasilUji(teksHasilUji(hasil));
    } catch (e) {
      setGalatForm(teksGalat(e));
    } finally {
      setSibuk(null);
    }
  };

  const simpan = async () => {
    setGalatForm(null);
    setSibuk('simpan');
    try {
      await apiTambahan.tambah(badanTambah(form));
      setForm(formTambahKosong());
      setHasilUji(null);
      notifications.show({ color: 'green', title: 'CCTV ditambahkan', message: 'Tersimpan.' });
      await muat();
      onBerubah();
    } catch (e) {
      setGalatForm(teksGalat(e));
    } finally {
      setSibuk(null);
    }
  };

  const ujiUlang = (k: KameraTambahan) =>
    jalankan(`uji-${k.id}`, async () => {
      const { hasil } = await apiTambahan.ujiTersimpan(k.id);
      notifications.show({
        color: hasil.hidup ? 'green' : 'red',
        title: k.nama,
        message: teksHasilUji(hasil),
      });
    });

  const ubah = (k: KameraTambahan, b: { nama?: string; lokasi?: string; aktif?: boolean }) =>
    jalankan(`ubah-${k.id}`, async () => {
      await apiTambahan.ubah(k.id, b);
      await muat();
      onBerubah();
    });

  const bukaUbahNama = (k: KameraTambahan) => {
    modals.open({
      title: 'Ubah CCTV tambahan',
      children: (
        <FormUbah
          awal={{ nama: k.nama, lokasi: k.lokasi }}
          onSimpan={(v) => {
            modals.closeAll();
            void ubah(k, v);
          }}
        />
      ),
    });
  };

  const hapus = (k: KameraTambahan) =>
    modals.openConfirmModal({
      title: 'Hapus CCTV tambahan?',
      children: (
        <Text size="sm">Kamera "{k.nama}" akan dihapus. Tindakan ini tidak bisa dibatalkan.</Text>
      ),
      labels: { confirm: 'Hapus', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        void jalankan(`hapus-${k.id}`, async () => {
          await apiTambahan.hapus(k.id);
          await muat();
          onBerubah();
        }),
    });

  return (
    <Stack gap="md">
      <Paper withBorder p="md" radius="md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (form.nama.trim() && form.url.trim() && sibuk === null) void simpan();
          }}
        >
          <Stack gap="sm">
            <Title order={5}>Tambah CCTV</Title>
            <TextInput
              label="Nama"
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.currentTarget.value })}
              maxLength={120}
            />
            <PasswordInput
              label="Alamat HLS (.m3u8)"
              description="Tidak ditampilkan lagi setelah disimpan."
              value={form.url}
              onChange={(e) => {
                setForm({ ...form, url: e.currentTarget.value });
                setHasilUji(null);
              }}
              autoComplete="new-password"
              inputMode="url"
              name="alamat-stream"
            />
            <TextInput
              label="Lokasi (opsional)"
              value={form.lokasi}
              onChange={(e) => setForm({ ...form, lokasi: e.currentTarget.value })}
              maxLength={120}
            />
            {galatForm && <Alert color="red">{galatForm}</Alert>}
            {hasilUji && (
              <Alert color="green" title="Hasil uji">
                {hasilUji}
              </Alert>
            )}
            <Group gap="xs" wrap="wrap">
              <Button
                type="button"
                variant="light"
                onClick={uji}
                loading={sibuk === 'uji'}
                disabled={!form.url.trim() || sibuk !== null}
              >
                Uji
              </Button>
              <Button
                type="submit"
                loading={sibuk === 'simpan'}
                disabled={!form.nama.trim() || !form.url.trim() || sibuk !== null}
              >
                Simpan
              </Button>
            </Group>
          </Stack>
        </form>
      </Paper>

      <Title order={5}>CCTV tambahan</Title>
      {galat && <Alert color="red">{galat}</Alert>}
      {daftar?.length === 0 && (
        <Text size="sm" c="dimmed">
          Belum ada CCTV tambahan.
        </Text>
      )}
      {daftar?.map((k) => (
        <Paper key={k.id} withBorder p="sm" radius="md">
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap" gap="xs">
              <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
                <Text fw={600} truncate>
                  {k.nama}
                </Text>
                <Text size="xs" c="dimmed" truncate>
                  {k.lokasi || '-'}
                </Text>
              </Stack>
              <Badge color={k.aktif ? 'green' : 'gray'} variant="light">
                {k.aktif ? 'Aktif' : 'Nonaktif'}
              </Badge>
            </Group>
            <Group gap="xs" wrap="wrap">
              <Switch
                label="Aktif"
                checked={k.aktif}
                disabled={sibuk !== null}
                onChange={(e) => void ubah(k, { aktif: e.currentTarget.checked })}
              />
              <Button
                size="xs"
                variant="light"
                onClick={() => void ujiUlang(k)}
                disabled={sibuk !== null}
              >
                Uji ulang
              </Button>
              <Button
                size="xs"
                variant="light"
                onClick={() => bukaUbahNama(k)}
                disabled={sibuk !== null}
              >
                Ubah
              </Button>
              <Button
                size="xs"
                variant="light"
                color="red"
                onClick={() => hapus(k)}
                disabled={sibuk !== null}
              >
                Hapus
              </Button>
            </Group>
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}

function FormUbah({
  awal,
  onSimpan,
}: {
  awal: { nama: string; lokasi: string };
  onSimpan: (v: { nama: string; lokasi: string }) => void;
}) {
  const [v, setV] = useState(awal);
  return (
    <Stack gap="sm">
      <TextInput
        label="Nama"
        value={v.nama}
        onChange={(e) => setV({ ...v, nama: e.currentTarget.value })}
      />
      <TextInput
        label="Lokasi"
        value={v.lokasi}
        onChange={(e) => setV({ ...v, lokasi: e.currentTarget.value })}
      />
      <Button
        onClick={() => onSimpan({ nama: v.nama.trim(), lokasi: v.lokasi.trim() })}
        disabled={!v.nama.trim()}
      >
        Simpan
      </Button>
    </Stack>
  );
}
