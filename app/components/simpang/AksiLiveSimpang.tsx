/**
 * Aksi live simpang di kepala Layar pantau. Pemantauan otomatis HIDUP: hanya lencana status (plus "Lanjutkan" saat
 * dijeda, "Hentikan" saat berjalan). Tombol "Mulai live simpang" hanya jalur manual bila pemantauan otomatis mati.
 */
import { Badge, Button, Group, Text, Tooltip } from '@mantine/core';
import { FiPlay, FiRepeat, FiSquare } from 'react-icons/fi';
import {
  type RingkasanPantauOtomatis,
  tampilkanTombolLanjutkan,
  tampilkanTombolMulai,
} from '~/lib/simpang/pantau-otomatis';

export interface PropsAksiLive {
  simpangId: string;
  pantau: RingkasanPantauOtomatis | null;
  /** Simpang ini sedang live. */
  aktif: boolean;
  bolehHenti: boolean;
  lainAktif: boolean;
  superAdmin: boolean;
  sibuk: 'mulai' | 'henti' | 'lanjut' | null;
  onHenti: () => void;
  onMulai: () => void;
  onGanti: () => void;
  onLanjutkan: () => void;
}

/**
 * Jalur buntu saat pemantauan otomatis hidup tetapi simpang tidak jalan dan tidak dijeda: teks bantu untuk tombol
 * kecil "Coba nyalakan". null = tidak ada tombol (mis. simpang tanpa kamera berarah).
 */
export function bantuJalurBuntu(
  pantau: RingkasanPantauOtomatis | null,
  simpangId: string,
): string | null {
  if (!pantau) return 'Status pemantauan otomatis belum dimuat';
  const s = pantau.simpang[simpangId];
  if (s === 'kapasitas-penuh') return 'Kapasitas penuh';
  if (s === 'berjalan') return 'Gagal menyala, mencoba lagi tiap 30 detik';
  if (s === undefined) return 'Belum masuk jadwal otomatis';
  return null; // tunda (tombol Lanjutkan) dan tanpa-kamera
}

export function AksiLiveSimpang(p: PropsAksiLive) {
  const { pantau, aktif, sibuk } = p;
  if (aktif && !p.bolehHenti)
    return (
      <Tooltip
        label="Hanya super-admin atau yang memulai yang bisa menghentikan. Live berhenti sendiri bila tak ada yang memantau."
        multiline
        w={260}
      >
        <Badge color="green" variant="outline" size="lg">
          Dipantau
        </Badge>
      </Tooltip>
    );
  if (aktif)
    return (
      <Button
        color="red"
        variant="light"
        size="sm"
        leftSection={<FiSquare />}
        loading={sibuk === 'henti'}
        disabled={sibuk !== null}
        onClick={p.onHenti}
      >
        Hentikan live simpang
      </Button>
    );
  if (tampilkanTombolLanjutkan(pantau, p.simpangId))
    return (
      <Button
        size="sm"
        leftSection={<FiPlay />}
        loading={sibuk === 'lanjut'}
        disabled={sibuk !== null || (p.lainAktif && !p.superAdmin)}
        onClick={p.onLanjutkan}
      >
        Lanjutkan
      </Button>
    );
  if (p.lainAktif && p.superAdmin)
    return (
      <Button
        color="orange"
        size="sm"
        leftSection={<FiRepeat />}
        loading={sibuk === 'mulai'}
        disabled={sibuk !== null}
        onClick={p.onGanti}
      >
        Ganti ke simpang ini
      </Button>
    );
  if (!tampilkanTombolMulai(pantau)) {
    const bantu = bantuJalurBuntu(pantau, p.simpangId);
    if (!bantu) return null; // normal: lencana status di judul sudah cukup
    return (
      <Group gap="xs" wrap="nowrap">
        <Text size="xs" c="dimmed">
          {bantu}
        </Text>
        <Button
          size="compact-xs"
          variant="default"
          loading={sibuk === 'mulai'}
          disabled={sibuk !== null || p.lainAktif}
          onClick={p.onMulai}
        >
          Coba nyalakan
        </Button>
      </Group>
    );
  }
  return (
    <Tooltip
      label="Simpang lain sedang dipantau; hanya satu simpang sekaligus. Tunggu sampai selesai."
      disabled={!p.lainAktif}
      multiline
      w={260}
    >
      <span>
        <Button
          size="sm"
          leftSection={<FiPlay />}
          loading={sibuk === 'mulai'}
          disabled={sibuk !== null || p.lainAktif}
          onClick={p.onMulai}
        >
          Mulai live simpang
        </Button>
      </span>
    </Tooltip>
  );
}
