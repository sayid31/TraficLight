import {
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Paper,
  PasswordInput,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { useCallback, useEffect, useState } from 'react';
import {
  apiTambahan,
  type BadanUbahKamera,
  badanTambah,
  badanUbah,
  formTambahKosong,
  type IsiFormUbah,
  type KameraTambahan,
  teksGalat,
  teksHasilUji,
} from '~/lib/simpang/api';

/**
 * Form tambah + daftar SEMUA kamera CCTV (khusus super-admin). Alamat hanya hidup di state lokal komponen ini:
 * dikirim sekali saat Uji/Simpan, dikosongkan sesudah simpan, tidak dicatat ke konsol/URL/penyimpanan browser, dan
 * tidak pernah ditampilkan ulang (server pun tidak mengembalikannya). Nilai Referer otomatis juga tidak pernah
 * dikirim server; hanya lencana "Referer otomatis aktif".
 */
export function KelolaCctvTambahan({ onBerubah }: { onBerubah: () => void }) {
  const [daftar, setDaftar] = useState<KameraTambahan[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [form, setForm] = useState(formTambahKosong);
  const [hasilUji, setHasilUji] = useState<string | null>(null);
  const [otomatis, setOtomatis] = useState(false);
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
      const { hasil } = await apiTambahan.ujiBaru(form.url.trim(), form.referer?.trim());
      setHasilUji(teksHasilUji(hasil));
      setOtomatis(hasil.hidup && hasil.refererOtomatis === true);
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
      await apiTambahan.tambah(badanTambah(form, otomatis));
      setForm(formTambahKosong());
      setHasilUji(null);
      setOtomatis(false);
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

  const ubahAktif = (k: KameraTambahan, aktif: boolean) =>
    jalankan(`ubah-${k.id}`, async () => {
      await apiTambahan.ubah(k.id, { aktif });
      await muat();
      onBerubah();
    });

  const bukaEdit = (k: KameraTambahan) => {
    modals.open({
      title: 'Edit CCTV',
      children: (
        <FormUbah
          kamera={k}
          onSimpan={async (b) => {
            await apiTambahan.ubah(k.id, b);
            modals.closeAll();
            notifications.show({ color: 'green', title: k.nama, message: 'Perubahan tersimpan.' });
            await muat();
            onBerubah();
          }}
        />
      ),
    });
  };

  const hapus = (k: KameraTambahan) =>
    modals.openConfirmModal({
      title: 'Hapus CCTV?',
      children: (
        <Text size="sm">
          Kamera "{k.nama}" akan dihapus permanen dari daftar. Tindakan ini tidak bisa dibatalkan.
          {k.simpang &&
            ` Kamera ini dipakai simpang "${k.simpang.nama}"; server akan menolak sampai dilepas dari simpang.`}
        </Text>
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
                setOtomatis(false);
              }}
              autoComplete="new-password"
              inputMode="url"
              name="alamat-stream"
            />
            <TextInput
              label="Situs asal (Referer), opsional"
              description="Isi bila kamera menolak (403). Kosongkan: server mencoba sendiri saat Uji."
              placeholder="https://situs-resmi-kamera.example"
              value={form.referer ?? ''}
              onChange={(e) => {
                setForm({ ...form, referer: e.currentTarget.value });
                setHasilUji(null);
                setOtomatis(false);
              }}
              inputMode="url"
              maxLength={300}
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

      <Title order={5}>Semua kamera</Title>
      {galat && <Alert color="red">{galat}</Alert>}
      {!daftar && !galat && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">Memuat daftar kamera...</Text>
        </Group>
      )}
      {daftar?.length === 0 && (
        <Text size="sm" c="dimmed">
          Belum ada kamera. Tambahkan lewat form di atas dengan menempel alamat HLS.
        </Text>
      )}
      {daftar?.map((k) => (
        <Paper key={k.id} withBorder p="sm" radius="md">
          <Stack gap="xs">
            <Group justify="space-between" wrap="nowrap" gap="xs" align="flex-start">
              <Stack gap={0} style={{ minWidth: 0, flex: 1 }}>
                <Tooltip label={k.nama} multiline maw={320} openDelay={300}>
                  <Text fw={600} truncate>
                    {k.nama}
                  </Text>
                </Tooltip>
                <Tooltip label={k.lokasi || '-'} multiline maw={320} openDelay={300}>
                  <Text size="xs" c="dimmed" truncate>
                    {k.lokasi || '-'}
                  </Text>
                </Tooltip>
              </Stack>
              <Badge color={k.aktif ? 'green' : 'gray'} variant="light" style={{ flexShrink: 0 }}>
                {k.aktif ? 'Aktif' : 'Nonaktif'}
              </Badge>
            </Group>
            <Group gap={4} wrap="wrap">
              {k.simpang && (
                <Badge variant="outline" size="sm">
                  Simpang: {k.simpang.nama}
                </Badge>
              )}
              {k.adaReferer && !k.refererOtomatis && (
                <Badge variant="light" color="blue" size="sm">
                  Referer tersimpan
                </Badge>
              )}
              {k.refererOtomatis && (
                <Badge variant="light" color="teal" size="sm">
                  Referer otomatis aktif
                </Badge>
              )}
            </Group>
            <Group gap="xs" wrap="wrap">
              <Switch
                label="Aktif"
                checked={k.aktif}
                disabled={sibuk !== null}
                onChange={(e) => void ubahAktif(k, e.currentTarget.checked)}
              />
              <Button
                size="xs"
                variant="light"
                onClick={() => bukaEdit(k)}
                disabled={sibuk !== null}
              >
                Edit
              </Button>
              <Button
                size="xs"
                variant="light"
                onClick={() => void ujiUlang(k)}
                loading={sibuk === `uji-${k.id}`}
                disabled={sibuk !== null || !k.adaAlamat}
              >
                Uji alamat
              </Button>
              <Button
                size="xs"
                variant="light"
                color="red"
                onClick={() => hapus(k)}
                loading={sibuk === `hapus-${k.id}`}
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

/** Form Edit: alamat dan Referer selalu kosong (server tidak mengembalikannya); hanya yang diisi/diubah dikirim. */
function FormUbah({
  kamera,
  onSimpan,
}: {
  kamera: KameraTambahan;
  onSimpan: (b: BadanUbahKamera) => Promise<void>;
}) {
  const [v, setV] = useState<IsiFormUbah>({
    nama: kamera.nama,
    lokasi: kamera.lokasi,
    aktif: kamera.aktif,
    url: '',
    referer: '',
    hapusReferer: false,
  });
  const [sibuk, setSibuk] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const badan = badanUbah(kamera, v);
  const adaPerubahan = Object.keys(badan).length > 0;

  const simpan = async () => {
    setSibuk(true);
    setGalat(null);
    try {
      await onSimpan(badan);
    } catch (e) {
      setGalat(teksGalat(e));
      setSibuk(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (v.nama.trim() && adaPerubahan && !sibuk) void simpan();
      }}
    >
      <Stack gap="sm">
        <TextInput
          label="Nama"
          value={v.nama}
          maxLength={120}
          onChange={(e) => setV({ ...v, nama: e.currentTarget.value })}
        />
        <TextInput
          label="Lokasi"
          value={v.lokasi}
          maxLength={120}
          onChange={(e) => setV({ ...v, lokasi: e.currentTarget.value })}
        />
        <PasswordInput
          label="Alamat HLS (.m3u8)"
          description={
            kamera.adaAlamat ? 'Tersimpan; isi untuk mengganti.' : 'Belum ada alamat; isi alamat.'
          }
          value={v.url}
          onChange={(e) => setV({ ...v, url: e.currentTarget.value })}
          autoComplete="new-password"
          inputMode="url"
          name="alamat-stream-ubah"
        />
        <TextInput
          label="Situs asal (Referer)"
          description={
            kamera.refererOtomatis
              ? 'Referer otomatis aktif. Isi untuk menggantinya dengan isian sendiri.'
              : kamera.adaReferer
                ? 'Tersimpan; isi untuk mengganti.'
                : 'Isi bila kamera menolak (403).'
          }
          placeholder="(tidak diubah)"
          value={v.referer}
          disabled={v.hapusReferer}
          onChange={(e) => setV({ ...v, referer: e.currentTarget.value })}
          inputMode="url"
          maxLength={300}
        />
        {kamera.adaReferer && (
          <Switch
            label="Hapus Referer"
            checked={v.hapusReferer}
            disabled={v.referer.trim() !== ''}
            onChange={(e) => setV({ ...v, hapusReferer: e.currentTarget.checked })}
          />
        )}
        <Switch
          label="Aktif"
          checked={v.aktif}
          onChange={(e) => setV({ ...v, aktif: e.currentTarget.checked })}
        />
        {galat && <Alert color="red">{galat}</Alert>}
        <Button
          type="submit"
          loading={sibuk}
          disabled={!v.nama.trim() || !adaPerubahan}
          title={adaPerubahan ? undefined : 'Belum ada perubahan'}
        >
          Simpan perubahan
        </Button>
      </Stack>
    </form>
  );
}
