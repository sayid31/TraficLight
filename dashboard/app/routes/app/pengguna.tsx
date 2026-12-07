import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Loader,
  Paper,
  Select,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { notifications } from '@mantine/notifications';
import { pageTitle } from '@server/brand';
import { requireAnyRole } from '@server/guard';
import { ROLES } from '@server/permissions';
import { useCallback, useEffect, useState } from 'react';
import { FiTrash2, FiUserPlus, FiUsers } from 'react-icons/fi';
import { client } from '~/lib/eden';
import type { Route } from './+types/pengguna';

export function meta() {
  return [{ title: pageTitle('Pengguna') }];
}

export async function loader({ request }: Route.LoaderArgs) {
  // Admin dan super-admin saja; user dialihkan ke /app (endpoint /api/app/izin juga menolak user).
  const actor = await requireAnyRole(request, [ROLES.ADMIN, ROLES.SUPER_ADMIN]);
  return {
    superAdmin: actor.role === ROLES.SUPER_ADMIN,
    emailSaya: actor.user.email.toLowerCase(),
  };
}

type BarisIzin = {
  email: string;
  peran: string;
  dibuatOleh: string | null;
  dibuatPada: string | Date;
  sudahMasuk: boolean;
  peranAkun: string | null;
};

const LABEL_PERAN: Record<string, string> = {
  user: 'User',
  admin: 'Admin',
  'super-admin': 'Super-admin',
};
const WARNA_PERAN: Record<string, string> = { user: 'gray', admin: 'blue', 'super-admin': 'grape' };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function pesanGalat(error: { value: unknown } | null, cadangan: string): string {
  const v = error?.value as { error?: string } | undefined;
  return v?.error ?? cadangan;
}

function formatWaktu(w: string | Date): string {
  const d = new Date(w);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Peran efektif: peran akun bila sudah masuk, selain itu peran di daftar izin. */
const peranEfektif = (b: BarisIzin) => b.peranAkun ?? b.peran;

function LencanaPeran({ b }: { b: BarisIzin }) {
  const p = peranEfektif(b);
  return (
    <Badge color={WARNA_PERAN[p] ?? 'gray'} variant="light">
      {LABEL_PERAN[p] ?? p}
    </Badge>
  );
}

function LencanaMasuk({ b }: { b: BarisIzin }) {
  return b.sudahMasuk ? (
    <Badge color="teal" variant="dot">
      Sudah pernah masuk
    </Badge>
  ) : (
    <Badge color="gray" variant="dot">
      Belum pernah masuk
    </Badge>
  );
}

/** Halaman kelola pengguna: daftar izin masuk (email + peran), tambah, dan cabut. */
export default function HalamanPengguna({ loaderData }: Route.ComponentProps) {
  const { superAdmin, emailSaya } = loaderData;
  const [daftar, setDaftar] = useState<BarisIzin[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [peran, setPeran] = useState<'user' | 'admin'>('user');
  const [galatEmail, setGalatEmail] = useState<string | null>(null);
  const [menambah, setMenambah] = useState(false);
  const [menghapus, setMenghapus] = useState<string | null>(null);

  const muat = useCallback(async () => {
    setGalat(null);
    const { data, error } = await client.api.app.izin.get();
    if (error || !data) {
      setGalat(pesanGalat(error, 'Daftar pengguna gagal dimuat. Coba lagi.'));
      return;
    }
    setDaftar(data.izin as BarisIzin[]);
  }, []);

  useEffect(() => {
    void muat();
  }, [muat]);

  /** Admin hanya boleh mencabut user biasa; super-admin semua kecuali dirinya sendiri. */
  const bolehCabut = (b: BarisIzin) =>
    b.email !== emailSaya && (superAdmin || (b.peran === 'user' && peranEfektif(b) === 'user'));

  const alasanTidakBoleh = (b: BarisIzin) =>
    b.email === emailSaya
      ? 'Tidak bisa mencabut izin akun sendiri.'
      : 'Hanya super-admin yang boleh mencabut izin admin.';

  async function tambah(e: React.FormEvent) {
    e.preventDefault();
    const em = email.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) return setGalatEmail('Format email tidak valid.');
    if (daftar?.some((b) => b.email === em))
      return setGalatEmail('Email ini sudah ada di daftar. Cabut dulu bila ingin mengubah peran.');
    setGalatEmail(null);
    setMenambah(true);
    const { error } = await client.api.app.izin.post({
      email: em,
      peran: superAdmin ? peran : 'user',
    });
    setMenambah(false);
    if (error) {
      notifications.show({
        color: 'red',
        title: 'Gagal menambah pengguna',
        message: pesanGalat(error, 'Coba lagi.'),
      });
      return;
    }
    notifications.show({
      color: 'teal',
      message: `${em} sekarang boleh masuk lewat Google.`,
    });
    setEmail('');
    setPeran('user');
    await muat();
  }

  function cabut(b: BarisIzin) {
    modals.openConfirmModal({
      title: 'Cabut izin masuk?',
      children: (
        <Text size="sm">
          {b.email} tidak bisa masuk lagi. Bila sedang masuk, sesinya langsung ditolak pada
          permintaan berikutnya. Anda bisa menambahkannya lagi nanti.
        </Text>
      ),
      labels: { confirm: 'Cabut izin', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: async () => {
        setMenghapus(b.email);
        const { error } = await client.api.app.izin.delete({ email: b.email });
        setMenghapus(null);
        if (error) {
          notifications.show({
            color: 'red',
            title: 'Gagal mencabut izin',
            message: pesanGalat(error, 'Coba lagi.'),
          });
          return;
        }
        notifications.show({ color: 'teal', message: `Izin ${b.email} dicabut.` });
        await muat();
      },
    });
  }

  const tombolCabut = (b: BarisIzin, lebarPenuh = false) => {
    const boleh = bolehCabut(b);
    const tombol = (
      <Button
        variant="light"
        color="red"
        size="xs"
        leftSection={<FiTrash2 size={14} />}
        loading={menghapus === b.email}
        disabled={!boleh}
        fullWidth={lebarPenuh}
        onClick={() => cabut(b)}
        aria-label={`Cabut izin ${b.email}`}
        mih={36}
      >
        Cabut
      </Button>
    );
    return boleh ? (
      tombol
    ) : (
      <Tooltip label={alasanTidakBoleh(b)} withArrow>
        <span style={{ display: lebarPenuh ? 'block' : 'inline-block' }}>{tombol}</span>
      </Tooltip>
    );
  };

  return (
    <Stack gap="md" p={{ base: 'sm', md: 'md' }} maw={1100} w="100%">
      <div>
        <Title order={3}>Pengguna</Title>
        <Text size="sm" c="dimmed" mt={4}>
          Hanya email di daftar ini yang bisa masuk (lewat Google). User hanya melihat video; admin
          juga mengelola user; hanya super-admin yang menambah atau mencabut admin.
        </Text>
      </div>

      <Paper withBorder radius="md" p="md">
        <form onSubmit={tambah} noValidate>
          <Stack gap="sm">
            <Text fw={600}>Tambah pengguna</Text>
            <Group align="flex-start" wrap="wrap" gap="sm">
              <TextInput
                label="Email Google"
                placeholder="nama@contoh.com"
                type="email"
                inputMode="email"
                autoComplete="off"
                value={email}
                onChange={(e) => {
                  setEmail(e.currentTarget.value);
                  setGalatEmail(null);
                }}
                error={galatEmail}
                required
                style={{ flex: '1 1 240px' }}
              />
              {superAdmin && (
                <Select
                  label="Peran"
                  data={[
                    { value: 'user', label: 'User (lihat video)' },
                    { value: 'admin', label: 'Admin (kelola user)' },
                  ]}
                  value={peran}
                  onChange={(v) => setPeran(v === 'admin' ? 'admin' : 'user')}
                  allowDeselect={false}
                  style={{ flex: '0 1 220px' }}
                />
              )}
            </Group>
            <Group>
              <Button
                type="submit"
                leftSection={<FiUserPlus size={16} />}
                loading={menambah}
                mih={40}
              >
                Tambah
              </Button>
              {!superAdmin && (
                <Text size="xs" c="dimmed">
                  Pengguna baru berperan user.
                </Text>
              )}
            </Group>
          </Stack>
        </form>
      </Paper>

      {galat && (
        <Alert color="red" title="Daftar pengguna gagal dimuat">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{galat}</Text>
            <Button size="xs" variant="light" color="red" onClick={() => void muat()}>
              Coba lagi
            </Button>
          </Stack>
        </Alert>
      )}

      {!daftar && !galat && (
        <Group gap="xs">
          <Loader size="sm" />
          <Text size="sm">Memuat pengguna...</Text>
        </Group>
      )}

      {daftar && daftar.length === 0 && (
        <Paper withBorder radius="md" p="xl">
          <Stack align="center" gap="xs" ta="center">
            <FiUsers size={28} />
            <Text fw={600}>Belum ada pengguna di daftar</Text>
            <Text size="sm" c="dimmed" maw={420}>
              Tambahkan email Google di atas supaya orang itu bisa masuk.
            </Text>
          </Stack>
        </Paper>
      )}

      {daftar && daftar.length > 0 && (
        <>
          <Paper withBorder radius="md" visibleFrom="sm">
            <Table.ScrollContainer minWidth={640}>
              <Table verticalSpacing="sm" highlightOnHover>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Email</Table.Th>
                    <Table.Th>Peran</Table.Th>
                    <Table.Th>Status</Table.Th>
                    <Table.Th>Ditambahkan</Table.Th>
                    <Table.Th aria-label="Aksi" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {daftar.map((b) => (
                    <Table.Tr key={b.email}>
                      <Table.Td style={{ wordBreak: 'break-all' }}>
                        {b.email}
                        {b.email === emailSaya && (
                          <Text span size="xs" c="dimmed">
                            {' '}
                            (Anda)
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td>
                        <LencanaPeran b={b} />
                      </Table.Td>
                      <Table.Td>
                        <LencanaMasuk b={b} />
                      </Table.Td>
                      <Table.Td>
                        <Text size="sm">{formatWaktu(b.dibuatPada)}</Text>
                        {b.dibuatOleh && (
                          <Text size="xs" c="dimmed">
                            oleh {b.dibuatOleh}
                          </Text>
                        )}
                      </Table.Td>
                      <Table.Td ta="right">{tombolCabut(b)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Paper>

          <Stack gap="sm" hiddenFrom="sm">
            {daftar.map((b) => (
              <Card key={b.email} withBorder radius="md" padding="md">
                <Stack gap="xs">
                  <Text fw={600} style={{ wordBreak: 'break-all' }}>
                    {b.email}
                    {b.email === emailSaya && (
                      <Text span size="xs" c="dimmed">
                        {' '}
                        (Anda)
                      </Text>
                    )}
                  </Text>
                  <Group gap="xs" wrap="wrap">
                    <LencanaPeran b={b} />
                    <LencanaMasuk b={b} />
                  </Group>
                  <Text size="xs" c="dimmed">
                    Ditambahkan {formatWaktu(b.dibuatPada)}
                    {b.dibuatOleh ? ` oleh ${b.dibuatOleh}` : ''}
                  </Text>
                  {tombolCabut(b, true)}
                </Stack>
              </Card>
            ))}
          </Stack>
        </>
      )}
    </Stack>
  );
}
