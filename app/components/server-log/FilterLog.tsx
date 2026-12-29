import { Button, CloseButton, Group, Select, Switch, TextInput } from '@mantine/core';
import { FiDownload, FiRefreshCw, FiSearch } from 'react-icons/fi';
import {
  DAFTAR_MODUL,
  FILTER_AWAL,
  type FilterLogState,
  LABEL_LEVEL,
  type LevelLog,
} from '~/lib/server-log/api';

const DATA_LEVEL = [
  { value: '', label: 'Semua level' },
  ...(['info', 'warn', 'error'] as LevelLog[]).map((l) => ({
    value: l,
    label: `${LABEL_LEVEL[l]}${l === 'error' ? '' : ' ke atas'}`,
  })),
];
const DATA_MODUL = [
  { value: '', label: 'Semua modul' },
  ...DAFTAR_MODUL.map((m) => ({ value: m, label: m })),
];

interface Props {
  nilai: FilterLogState;
  onUbah: (f: FilterLogState) => void;
  onSegarkan: () => void;
  menyegarkan: boolean;
  otomatis: boolean;
  onOtomatis: (v: boolean) => void;
  onUnduh: () => void;
  mengunduh: boolean;
}

/** Filter level/modul/kamera/cari, tombol Segarkan, sakelar otomatis 5 dtk, dan Unduh. */
export function FilterLog({
  nilai,
  onUbah,
  onSegarkan,
  menyegarkan,
  otomatis,
  onOtomatis,
  onUnduh,
  mengunduh,
}: Props) {
  const beda = JSON.stringify(nilai) !== JSON.stringify(FILTER_AWAL);
  return (
    <Group gap="xs" wrap="wrap" align="flex-end">
      <Select
        aria-label="Level minimum"
        size="sm"
        data={DATA_LEVEL}
        value={nilai.level}
        allowDeselect={false}
        onChange={(v) => onUbah({ ...nilai, level: (v ?? '') as FilterLogState['level'] })}
        w={{ base: '48%', sm: 170 }}
      />
      <Select
        aria-label="Modul"
        size="sm"
        data={DATA_MODUL}
        value={nilai.modul}
        allowDeselect={false}
        onChange={(v) => onUbah({ ...nilai, modul: v ?? '' })}
        w={{ base: '48%', sm: 170 }}
      />
      <TextInput
        aria-label="Id kamera"
        placeholder="Id kamera"
        size="sm"
        value={nilai.kamera}
        onChange={(e) => onUbah({ ...nilai, kamera: e.currentTarget.value })}
        w={{ base: '100%', sm: 160 }}
      />
      <TextInput
        aria-label="Cari"
        placeholder="Cari pesan atau rincian"
        size="sm"
        leftSection={<FiSearch size={14} />}
        rightSection={
          nilai.q ? (
            <CloseButton
              size="sm"
              aria-label="Bersihkan pencarian"
              onClick={() => onUbah({ ...nilai, q: '' })}
            />
          ) : null
        }
        value={nilai.q}
        onChange={(e) => onUbah({ ...nilai, q: e.currentTarget.value })}
        style={{ flex: '1 1 220px', minWidth: 0 }}
      />
      {beda && (
        <Button size="sm" variant="subtle" onClick={() => onUbah(FILTER_AWAL)}>
          Atur ulang filter
        </Button>
      )}
      <Group gap="xs" wrap="wrap">
        <Switch
          size="sm"
          label="Otomatis tiap 5 dtk"
          checked={otomatis}
          onChange={(e) => onOtomatis(e.currentTarget.checked)}
        />
        <Button
          size="sm"
          variant="default"
          leftSection={<FiRefreshCw size={14} />}
          loading={menyegarkan}
          onClick={onSegarkan}
        >
          Segarkan
        </Button>
        <Button
          size="sm"
          variant="default"
          leftSection={<FiDownload size={14} />}
          loading={mengunduh}
          onClick={onUnduh}
        >
          Unduh (NDJSON)
        </Button>
      </Group>
    </Group>
  );
}
