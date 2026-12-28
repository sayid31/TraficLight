import { Button, Code, CopyButton, Drawer, Group, Stack, Text } from '@mantine/core';
import { FiCheck, FiCopy } from 'react-icons/fi';
import { type BarisLog, formatWaktu, labelJenis } from '~/lib/server-log/api';
import { LencanaLevel } from './TabelLog';

interface Props {
  baris: BarisLog | null;
  onTutup: () => void;
}

function Bagian({ judul, children }: { judul: string; children: React.ReactNode }) {
  return (
    <Stack gap={2}>
      <Text size="xs" c="dimmed" fw={600}>
        {judul}
      </Text>
      {children}
    </Stack>
  );
}

/** Drawer rincian satu baris log: pesan, jenis galat, kode HTTP, rincian, dan tombol Salin. */
export function DetailLog({ baris, onTutup }: Props) {
  const jenis = baris ? labelJenis(baris) : null;
  const teksSalin = baris ? JSON.stringify(baris, null, 2) : '';
  return (
    <Drawer opened={baris !== null} onClose={onTutup} position="right" size="md" title="Detail log">
      {baris && (
        <Stack gap="md">
          <Group gap="xs" wrap="wrap">
            <LencanaLevel level={baris.level} />
            <Code>{baris.modul}</Code>
            <Text size="xs" c="dimmed">
              {formatWaktu(baris.waktu)}
            </Text>
          </Group>
          <Bagian judul="Pesan">
            <Text size="sm" style={{ wordBreak: 'break-word' }}>
              {baris.pesan || '(kosong)'}
            </Text>
          </Bagian>
          {jenis && (
            <Bagian judul="Jenis galat">
              <Text size="sm" fw={600}>
                {jenis}
              </Text>
            </Bagian>
          )}
          {baris.kodeHttp !== undefined && (
            <Bagian judul="Kode HTTP">
              <Text size="sm">{baris.kodeHttp}</Text>
            </Bagian>
          )}
          {baris.kameraId && (
            <Bagian judul="Kamera">
              <Text size="sm">{baris.kameraId}</Text>
            </Bagian>
          )}
          {baris.simpangId && (
            <Bagian judul="Simpang">
              <Text size="sm">{baris.simpangId}</Text>
            </Bagian>
          )}
          <Bagian judul="Rincian">
            {Object.keys(baris.rincian).length === 0 ? (
              <Text size="sm" c="dimmed">
                Tidak ada rincian tambahan.
              </Text>
            ) : (
              <Stack gap={4}>
                {Object.entries(baris.rincian).map(([k, v]) => (
                  <Group key={k} gap="xs" wrap="nowrap" align="flex-start">
                    <Code style={{ flexShrink: 0 }}>{k}</Code>
                    <Text size="sm" style={{ wordBreak: 'break-word', minWidth: 0 }}>
                      {String(v)}
                    </Text>
                  </Group>
                ))}
              </Stack>
            )}
          </Bagian>
          <CopyButton value={teksSalin}>
            {({ copied, copy }) => (
              <Button
                variant="default"
                leftSection={copied ? <FiCheck size={14} /> : <FiCopy size={14} />}
                onClick={copy}
              >
                {copied ? 'Tersalin' : 'Salin log (JSON)'}
              </Button>
            )}
          </CopyButton>
        </Stack>
      )}
    </Drawer>
  );
}
