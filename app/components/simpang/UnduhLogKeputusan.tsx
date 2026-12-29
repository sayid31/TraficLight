import { Badge, Button, Group, Modal, Select, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { FiDownload } from 'react-icons/fi';
import {
  NAMA_PEMICU,
  PILIHAN_RENTANG,
  pesanGalatLog,
  type RentangLog,
  type RingkasanLog,
  teksPersen,
  urlRingkasan,
  urlUnduhCsv,
} from '~/lib/simpang/log-keputusan';

/** Isi ringkasan log keputusan (SIMULASI). */
export function IsiRingkasanLog({ r }: { r: RingkasanLog }) {
  const fase = Object.entries(r.distribusiFase);
  const pemicu = Object.entries(r.pemicu);
  return (
    <Stack gap="xs" data-testid="ringkasan-log">
      <Text size="sm">
        Jumlah keputusan: <b>{r.jumlah}</b>
      </Text>
      <Text size="sm">
        Waktu hijau: Max Pressure <b>{teksPersen(r.persenMode.maxPressure)}</b>, Timer{' '}
        <b>{teksPersen(r.persenMode.timer)}</b>
      </Text>
      <Text size="sm" fw={600}>
        Fase hijau yang dipilih
      </Text>
      {fase.length === 0 ? (
        <Text size="sm" c="dimmed">
          Belum ada keputusan pada rentang ini.
        </Text>
      ) : (
        fase.map(([a, v]) => (
          <Text key={a} size="sm">
            {a}: {v.jumlah} ({teksPersen(v.persen)})
          </Text>
        ))
      )}
      <Text size="sm" fw={600}>
        Pemicu pergantian
      </Text>
      {pemicu.map(([k, n]) => (
        <Text key={k} size="sm">
          {NAMA_PEMICU[k] ?? k}: {n}
        </Text>
      ))}
    </Stack>
  );
}

/** Aksi kecil di kartu Lampu: unduh CSV log keputusan dan ringkasan. Nonaktif tanpa id simpang. */
export function UnduhLogKeputusan({ simpangId }: { simpangId?: string }) {
  const [rentang, setRentang] = useState<RentangLog>('24j');
  const [buka, setBuka] = useState(false);
  const [muat, setMuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);
  const [hasil, setHasil] = useState<RingkasanLog | null>(null);
  // Waktu diambil saat render di klien; di SSR hanya berbeda nilai `dari`/`sampai` pada href.
  const href = simpangId ? urlUnduhCsv(simpangId, rentang, Date.now()) : undefined;

  async function bukaRingkasan() {
    if (!simpangId) return;
    setBuka(true);
    setMuat(true);
    setGalat(null);
    setHasil(null);
    try {
      const res = await fetch(urlRingkasan(simpangId, rentang, Date.now()), {
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setGalat(pesanGalatLog(res.status));
        return;
      }
      setHasil((await res.json()) as RingkasanLog);
    } catch {
      setGalat(pesanGalatLog(null));
    } finally {
      setMuat(false);
    }
  }

  return (
    <Stack gap={4} data-testid="unduh-log">
      <Select
        size="xs"
        aria-label="Rentang log keputusan"
        data={PILIHAN_RENTANG}
        value={rentang}
        onChange={(v) => v && setRentang(v as RentangLog)}
        allowDeselect={false}
        disabled={!simpangId}
      />
      <Group gap="xs" wrap="wrap">
        <Button
          component="a"
          href={href}
          download
          suppressHydrationWarning
          variant="subtle"
          size="xs"
          leftSection={<FiDownload />}
          disabled={!simpangId}
          data-disabled={!simpangId || undefined}
        >
          Unduh log keputusan (CSV)
        </Button>
        <Button variant="subtle" size="xs" onClick={bukaRingkasan} disabled={!simpangId}>
          Ringkasan
        </Button>
      </Group>
      <Modal opened={buka} onClose={() => setBuka(false)} title="Ringkasan log keputusan" size="sm">
        <Stack gap="xs">
          <Badge color="gray" variant="outline" w="fit-content">
            SIMULASI, eksperimental
          </Badge>
          {muat && (
            <Text size="sm" c="dimmed">
              Memuat...
            </Text>
          )}
          {galat && (
            <Text size="sm" c="red" role="alert">
              {galat}
            </Text>
          )}
          {hasil && <IsiRingkasanLog r={hasil} />}
        </Stack>
      </Modal>
    </Stack>
  );
}
