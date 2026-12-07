import { Alert, Badge } from '@mantine/core';
import { FiInfo } from 'react-icons/fi';
import { CATATAN_DATA_CONTOH, LABEL_STATUS, type StatusKamera } from '~/lib/mock-kamera';

/** Penanda jelas bahwa angka di halaman adalah data contoh (hapus setelah data nyata tersambung). */
export function BannerDataContoh() {
  return (
    <Alert variant="light" color="yellow" icon={<FiInfo />} title="Data contoh">
      {CATATAN_DATA_CONTOH}
    </Alert>
  );
}

export function StatusBadge({ status }: { status: StatusKamera }) {
  const s = LABEL_STATUS[status];
  return (
    <Badge color={s.color} variant="light">
      {s.label}
    </Badge>
  );
}
