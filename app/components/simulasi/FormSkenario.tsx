import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  type KakiPeta,
  type KakiSkenario,
  KODE_KAKI,
  type KodeKaki,
  type KunciBelok,
  type KunciJenis,
  type Skenario,
  type SumberKaki,
} from '~/lib/simulasi/api';
import {
  aturKakiKamera,
  bagiKomposisi,
  JENIS,
  jumlahBelok,
  kakiKameraDari,
  keBilangan,
  NAMA_KAKI,
  SUMBER,
  totalArus,
} from '~/lib/simulasi/format';

const BELOK: { kunci: KunciBelok; label: string }[] = [
  { kunci: 'kiri', label: 'Kiri %' },
  { kunci: 'lurus', label: 'Lurus %' },
  { kunci: 'kanan', label: 'Kanan %' },
];

function KartuKaki({
  kode,
  kaki,
  ubah,
}: {
  kode: KodeKaki;
  kaki: KakiSkenario;
  ubah: (k: KakiSkenario) => void;
}) {
  const belokTotal = jumlahBelok(kaki);
  return (
    <Card withBorder radius="md" p="sm">
      <Stack gap="xs">
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Text fw={600}>
            Kaki {NAMA_KAKI[kode]} ({kode})
          </Text>
          {kaki.sumber === 'hipotesis' ? (
            <Badge color="yellow" variant="light">
              hipotesis, bukan data kamera
            </Badge>
          ) : (
            <Badge color="blue" variant="light">
              {kaki.sumber}
            </Badge>
          )}
        </Group>
        <Select
          label="Sumber"
          size="xs"
          allowDeselect={false}
          data={SUMBER}
          value={kaki.sumber}
          onChange={(v) => v && ubah({ ...kaki, sumber: v as SumberKaki })}
        />
        <Text size="xs" c="dimmed">
          Arus (kend/jam) per jenis
        </Text>
        <SimpleGrid cols={2} spacing="xs">
          {JENIS.map((j) => (
            <NumberInput
              key={j.kunci}
              label={j.label}
              size="xs"
              inputMode="numeric"
              min={0}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              value={kaki.arus[j.kunci as KunciJenis]}
              onChange={(v) => ubah({ ...kaki, arus: { ...kaki.arus, [j.kunci]: keBilangan(v) } })}
            />
          ))}
        </SimpleGrid>
        <Group justify="space-between" gap="xs" wrap="wrap">
          <Text size="xs" c="dimmed">
            Total {totalArus(kaki).toLocaleString('id-ID')} kend/jam
          </Text>
          <TotalDialog kode={kode} kaki={kaki} ubah={ubah} />
        </Group>
        <Text size="xs" c="dimmed">
          Belok (jumlah harus 100%)
        </Text>
        <SimpleGrid cols={3} spacing="xs">
          {BELOK.map((b) => (
            <NumberInput
              key={b.kunci}
              label={b.label}
              size="xs"
              inputMode="numeric"
              min={0}
              max={100}
              allowDecimal={false}
              allowNegative={false}
              hideControls
              error={belokTotal !== 100}
              value={kaki.belok[b.kunci]}
              onChange={(v) =>
                ubah({ ...kaki, belok: { ...kaki.belok, [b.kunci]: keBilangan(v) } })
              }
            />
          ))}
        </SimpleGrid>
        {belokTotal !== 100 ? (
          <Text size="xs" c="red">
            Belok berjumlah {belokTotal}%, harus 100%.
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}

/** "Isi dari komposisi bawaan": ketik total kend/jam, lalu dibagi 84/12/3,6/0,5 (angka tetap bisa diubah). */
function TotalDialog({
  kaki,
  ubah,
}: {
  kode: KodeKaki;
  kaki: KakiSkenario;
  ubah: (k: KakiSkenario) => void;
}) {
  const buka = () => {
    let total = totalArus(kaki) || 500;
    modals.openConfirmModal({
      title: 'Isi dari komposisi bawaan',
      centered: true,
      labels: { confirm: 'Isi arus', cancel: 'Batal' },
      children: (
        <Stack gap="xs">
          <Text size="sm">
            Ketik total kendaraan per jam di kaki ini. Dibagi motor 84%, mobil 12%, truk 3,6%, bus
            0,5%. Angka hasilnya masih bisa diubah.
          </Text>
          <NumberInput
            label="Total kend/jam"
            inputMode="numeric"
            min={0}
            allowDecimal={false}
            allowNegative={false}
            hideControls
            defaultValue={total}
            onChange={(v) => {
              total = keBilangan(v);
            }}
          />
        </Stack>
      ),
      onConfirm: () => ubah({ ...kaki, arus: bagiKomposisi(total) }),
    });
  };
  return (
    <Button size="compact-xs" variant="light" onClick={buka}>
      Isi dari komposisi bawaan
    </Button>
  );
}

export interface FormSkenarioProps {
  daftar: Skenario[];
  idTerpilih: string | null;
  nama: string;
  catatan: string;
  kaki: KakiPeta;
  kakiBelumDisimpan: boolean;
  sedangSimpan: boolean;
  onPilih: (id: string | null) => void;
  onNama: (v: string) => void;
  onCatatan: (v: string) => void;
  onKaki: (k: KakiPeta) => void;
  onSimpan: (sebagaiBaru: boolean) => void;
  onHapus: () => void;
}

export function FormSkenario(p: FormSkenarioProps) {
  const kakiKamera = kakiKameraDari(p.kaki);
  const konfirmasiHapus = () =>
    modals.openConfirmModal({
      title: 'Hapus skenario',
      centered: true,
      children: (
        <Text size="sm">
          Skenario "{p.nama}" akan dihapus permanen. Hasil yang sudah ada tidak ikut terhapus.
        </Text>
      ),
      labels: { confirm: 'Hapus skenario', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: p.onHapus,
    });
  return (
    <Stack gap="sm">
      <Group align="flex-end" gap="sm" wrap="wrap">
        <Select
          label="Skenario tersimpan"
          placeholder={p.daftar.length ? 'Pilih skenario' : 'Belum ada skenario'}
          data={p.daftar.map((s) => ({ value: s.id, label: s.nama }))}
          value={p.idTerpilih}
          onChange={p.onPilih}
          clearable
          nothingFoundMessage="Tidak ada"
          style={{ flex: '1 1 220px' }}
        />
        <Select
          label="Kaki kamera (data nyata)"
          data={KODE_KAKI.map((k) => ({ value: k, label: `${NAMA_KAKI[k]} (${k})` }))}
          value={kakiKamera}
          allowDeselect={false}
          onChange={(v) => v && p.onKaki(aturKakiKamera(p.kaki, v as KodeKaki))}
          style={{ flex: '1 1 180px' }}
        />
      </Group>
      <Group align="flex-start" gap="sm" wrap="wrap">
        <TextInput
          label="Nama skenario"
          maxLength={60}
          value={p.nama}
          onChange={(e) => p.onNama(e.currentTarget.value)}
          error={p.nama.trim() ? undefined : 'Isi nama untuk menyimpan.'}
          style={{ flex: '1 1 220px' }}
        />
        <Textarea
          label="Catatan"
          autosize
          minRows={1}
          maxRows={4}
          maxLength={500}
          value={p.catatan}
          onChange={(e) => p.onCatatan(e.currentTarget.value)}
          style={{ flex: '2 1 260px' }}
        />
      </Group>
      <Alert color="yellow" variant="light">
        Hanya kaki kamera yang berasal dari pengamatan. Tiga kaki lain berstatus hipotesis: angkanya
        asumsi, bukan data kamera.
      </Alert>
      <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
        {KODE_KAKI.map((k) => (
          <KartuKaki
            key={k}
            kode={k}
            kaki={p.kaki[k]}
            ubah={(nk) => p.onKaki({ ...p.kaki, [k]: nk })}
          />
        ))}
      </SimpleGrid>
      <Group gap="sm" wrap="wrap">
        <Button
          loading={p.sedangSimpan}
          disabled={!p.nama.trim()}
          onClick={() => p.onSimpan(false)}
        >
          {p.idTerpilih ? 'Simpan perubahan' : 'Simpan skenario'}
        </Button>
        {p.idTerpilih ? (
          <Button
            variant="default"
            loading={p.sedangSimpan}
            disabled={!p.nama.trim()}
            onClick={() => p.onSimpan(true)}
          >
            Simpan sebagai baru
          </Button>
        ) : null}
        {p.idTerpilih ? (
          <Button variant="light" color="red" onClick={konfirmasiHapus}>
            Hapus skenario
          </Button>
        ) : null}
        {p.kakiBelumDisimpan ? (
          <Text size="xs" c="dimmed">
            Ada perubahan yang belum disimpan. Jalankan tetap memakai isian di layar.
          </Text>
        ) : null}
      </Group>
    </Stack>
  );
}
