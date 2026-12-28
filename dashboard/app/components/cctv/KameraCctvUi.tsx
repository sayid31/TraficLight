import { Badge, Tooltip } from '@mantine/core';
import { useCallback, useEffect, useState } from 'react';
import { ambilStatusAcuan, type KameraCctv, labelAlasan, teksWaktu } from '~/lib/cctv/api';
import { apiPenanda } from '~/lib/penanda/api';

/** Lencana tidak boleh terpotong ("HID..."): tidak menyusut dan tanpa elipsis. */
const GAYA_LENCANA = { root: { overflow: 'visible', maxWidth: 'none', flexShrink: 0 } } as const;

export function LencanaStatus({ k }: { k: KameraCctv }) {
  if (k.status === 'hidup')
    return (
      <Badge color="green" variant="light" styles={GAYA_LENCANA}>
        Hidup
      </Badge>
    );
  if (k.status === 'mati')
    return (
      <Tooltip label={labelAlasan(k.alasan) ?? 'Tidak terjangkau'}>
        <Badge color="red" variant="light" styles={GAYA_LENCANA}>
          Mati
        </Badge>
      </Tooltip>
    );
  return (
    <Badge color="gray" variant="light" styles={GAYA_LENCANA}>
      {k.memeriksa ? 'Memeriksa...' : 'Belum diperiksa'}
    </Badge>
  );
}

export function infoWaktu(k: KameraCctv): string {
  const dasar = `Diperiksa: ${teksWaktu(k.diperiksaPada)}`;
  if (k.status === 'mati' && k.periksaBerikutnya)
    return `${dasar} - periksa otomatis lagi ${teksWaktu(k.periksaBerikutnya)}`;
  return dasar;
}

/**
 * Lencana kecil di samping tombol "Atur penanda" (super-admin): "Penanda v2", "Belum ada penanda", atau
 * "Belum ada gambar acuan". Hanya membaca (GET). Gambar acuan kini dibuat dari menu Latih ("Jadikan gambar
 * acuan"), jadi lencana dimuat saat halaman dibuka.
 */
export function LencanaPenanda({ kameraId }: { kameraId: string }) {
  const [teks, setTeks] = useState<{ label: string; warna: string } | null>(null);

  const muat = useCallback(async () => {
    try {
      const acuan = await ambilStatusAcuan(kameraId);
      const r = await apiPenanda.ambilAktif(kameraId);
      const versi = r.ok ? (r.data.versi ?? null) : null;
      if (versi) setTeks({ label: `Penanda v${versi.nomor}`, warna: 'teal' });
      else if (acuan.ada) setTeks({ label: 'Belum ada penanda', warna: 'blue' });
      else setTeks({ label: 'Belum ada gambar acuan (buat di Latih)', warna: 'yellow' });
    } catch {
      setTeks({ label: 'Penanda belum bisa dimuat', warna: 'gray' });
    }
  }, [kameraId]);

  useEffect(() => {
    void muat();
  }, [muat]);

  if (!teks) return null;
  return (
    <Badge
      color={teks.warna}
      variant="light"
      styles={{
        root: { ...GAYA_LENCANA.root, whiteSpace: 'normal', height: 'auto', minHeight: 20 },
      }}
      data-testid="lencana-penanda"
    >
      {teks.label}
    </Badge>
  );
}
