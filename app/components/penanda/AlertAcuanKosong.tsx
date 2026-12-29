import { Alert, Text } from '@mantine/core';
import { FiAlertTriangle } from 'react-icons/fi';
import { Link } from 'react-router';

/** Peringatan di editor penanda bila kamera belum punya gambar acuan; gambar acuan dibuat dari menu Latih. */
export function AlertAcuanKosong() {
  return (
    <Alert variant="light" color="yellow" icon={<FiAlertTriangle />} title="Gambar acuan belum ada">
      Kamera ini belum punya gambar acuan. Rekam klip di Latih, pilih satu frame, lalu Jadikan
      Gambar Acuan.{' '}
      <Text component={Link} to="/app/latih" inherit td="underline">
        Buka Latih
      </Text>{' '}
      Penanda dari klip uji tidak berlaku untuk kamera CCTV. Tanpa gambar, penanda tetap bisa diedit
      di atas latar gelap.
    </Alert>
  );
}
