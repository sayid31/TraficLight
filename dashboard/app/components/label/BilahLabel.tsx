/** Bilah alat tab Label: status simpan, jumlah kotak, urungkan/ulangi, hapus, zoom, penanda, simpan. */
import { ActionIcon, Badge, Button, Group, Tooltip } from '@mantine/core';
import type { Dispatch } from 'react';
import {
  FiEye,
  FiEyeOff,
  FiMaximize,
  FiRotateCcw,
  FiRotateCw,
  FiSave,
  FiTrash2,
  FiZoomIn,
  FiZoomOut,
} from 'react-icons/fi';
import type { AksiLabel, KeadaanLabel } from '~/lib/label/reducer';
import type { StatusLabel } from '~/lib/latih/api';
import type { useSimpanLabel } from './useSimpanLabel';

export function BilahLabel({
  state,
  statusFrame,
  simpan,
  sembunyi,
  dispatch,
  onZoom,
  onFit,
  onSembunyi,
  teksSimpan,
  warnaSimpan,
}: {
  state: KeadaanLabel;
  statusFrame: StatusLabel;
  simpan: ReturnType<typeof useSimpanLabel>;
  sembunyi: boolean;
  dispatch: Dispatch<AksiLabel>;
  onZoom(faktor: number): void;
  onFit(): void;
  onSembunyi(): void;
  teksSimpan: string;
  warnaSimpan: string;
}) {
  const kotakDipilih = state.kotak.find((k) => k.id === state.terpilih);
  const simpanSekarang = simpan.simpanSekarang;
  return (
    <Group justify="space-between" wrap="wrap" gap="xs">
      <Group gap="xs" wrap="wrap">
        <Badge
          color={warnaSimpan}
          variant="light"
          size="lg"
          radius="sm"
          role="status"
          style={{ textTransform: 'none' }}
        >
          {teksSimpan}
        </Badge>
        <Badge variant="light" color="gray" size="lg" radius="sm" style={{ textTransform: 'none' }}>
          {state.kotak.length} kotak{kotakDipilih ? ' · 1 dipilih' : ''}
        </Badge>
        {statusFrame === 'kosong' && (
          <Badge color="blue" variant="light" size="lg">
            Tanpa kendaraan
          </Badge>
        )}
      </Group>
      <Group gap="xs" wrap="wrap" justify="flex-end">
        <Tooltip label="Urungkan (Ctrl+Z)">
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Urungkan"
            disabled={state.undo.length === 0}
            onClick={() => dispatch({ tipe: 'undo' })}
          >
            <FiRotateCcw />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Ulangi (Ctrl+Shift+Z)">
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Ulangi"
            disabled={state.redo.length === 0}
            onClick={() => dispatch({ tipe: 'redo' })}
          >
            <FiRotateCw />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Hapus kotak terpilih (Del)">
          <ActionIcon
            variant="default"
            size="lg"
            color="red"
            aria-label="Hapus kotak terpilih"
            disabled={state.terpilih === null}
            onClick={() =>
              state.terpilih !== null && dispatch({ tipe: 'hapus', id: state.terpilih })
            }
          >
            <FiTrash2 />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Perkecil (-)">
          <ActionIcon variant="default" size="lg" aria-label="Perkecil" onClick={() => onZoom(0.8)}>
            <FiZoomOut />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Pas layar (0)">
          <ActionIcon variant="default" size="lg" aria-label="Pas layar" onClick={() => onFit()}>
            <FiMaximize />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Perbesar (+)">
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Perbesar"
            onClick={() => onZoom(1.25)}
          >
            <FiZoomIn />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={sembunyi ? 'Tampilkan penanda (H)' : 'Sembunyikan penanda (H)'}>
          <ActionIcon
            variant="default"
            size="lg"
            aria-label="Alihkan penanda kamera"
            onClick={() => onSembunyi()}
          >
            {sembunyi ? <FiEyeOff /> : <FiEye />}
          </ActionIcon>
        </Tooltip>
        <Button
          size="sm"
          leftSection={<FiSave />}
          loading={simpan.menyimpan}
          disabled={!state.kotor || simpan.kosongTertahan}
          onClick={() => void simpanSekarang()}
        >
          Simpan
        </Button>
      </Group>
    </Group>
  );
}
