/**
 * Panel samping editor: daftar penanda per kaki (pilih), dan properti penanda terpilih (nama, titik X/Y dalam
 * piksel frame acuan). Ini jalur NON-KANVAS untuk semua operasi penting, sehingga editor bisa dipakai lewat
 * papan ketik. Semua perubahan lewat `dispatch` reducer, jadi ikut undo/redo dan validasi.
 */
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  NumberInput,
  Stack,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { arahGaris, type KonfigKamera } from '@server/lalin/konfig';
import type { Rujukan } from '@server/lalin/penanda/operasi';
import { BATAS } from '@server/lalin/penanda/validasi';
import { useEffect, useState } from 'react';
import { FiMinusCircle, FiPlus, FiPlusCircle, FiTrash2 } from 'react-icons/fi';
import {
  cariItem,
  daftarItem,
  dariAcuan,
  type ItemPenanda,
  keAcuan,
  samaRujukan,
} from '~/lib/penanda/kanvas';
import type { AksiPenanda } from '~/lib/penanda/reducer';

interface Props {
  konfig: KonfigKamera;
  terpilih: Rujukan | null;
  titikTerpilih: number | null;
  /** Mode edit dan bukan pratinjau. */
  bolehEdit: boolean;
  dispatch(aksi: AksiPenanda): void;
  onPilih(rujukan: Rujukan | null, indeksTitik?: number | null): void;
}

/** Kolom teks dengan draf lokal: perubahan dikirim saat blur/Enter (satu entri undo per perubahan). */
function KolomNama({
  nilai,
  label,
  disabled,
  onUbah,
}: {
  nilai: string;
  label: string;
  disabled: boolean;
  onUbah(nama: string): void;
}) {
  const [draf, setDraf] = useState(nilai);
  useEffect(() => setDraf(nilai), [nilai]);
  const komit = () => {
    const t = draf.trim();
    if (t !== nilai) onUbah(t);
    setDraf(nilai);
  };
  return (
    <TextInput
      size="xs"
      label={label}
      value={draf}
      maxLength={BATAS.maksNama}
      disabled={disabled}
      onChange={(e) => setDraf(e.currentTarget.value)}
      onBlur={komit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') komit();
      }}
    />
  );
}

function KolomPiksel({
  label,
  nilai,
  maks,
  disabled,
  onUbah,
}: {
  label: string;
  nilai: number;
  maks: number;
  disabled: boolean;
  onUbah(n: number): void;
}) {
  const [draf, setDraf] = useState<number | string>(nilai);
  useEffect(() => setDraf(nilai), [nilai]);
  const komit = () => {
    const n = typeof draf === 'number' ? draf : Number(draf);
    if (Number.isFinite(n) && n !== nilai) onUbah(n);
    setDraf(nilai);
  };
  return (
    <NumberInput
      size="xs"
      aria-label={label}
      value={draf}
      min={0}
      max={maks}
      decimalScale={1}
      hideControls
      disabled={disabled}
      w={78}
      onChange={setDraf}
      onBlur={komit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') komit();
      }}
    />
  );
}

function BarisItem({
  item,
  aktif,
  onPilih,
}: {
  item: ItemPenanda;
  aktif: boolean;
  onPilih(): void;
}) {
  return (
    <UnstyledButton
      onClick={onPilih}
      aria-pressed={aktif}
      disabled={!item.rujukan}
      style={{
        display: 'block',
        width: '100%',
        padding: '6px 8px',
        borderRadius: 'var(--mantine-radius-sm)',
        background: aktif ? 'var(--mantine-primary-color-light)' : undefined,
        border: aktif ? '1px solid var(--mantine-primary-color-filled)' : '1px solid transparent',
      }}
    >
      <Group gap={6} wrap="nowrap" justify="space-between">
        <Box style={{ minWidth: 0 }}>
          <Text size="sm" fw={aktif ? 600 : 400} truncate>
            {item.nama}
          </Text>
          <Text size="xs" c="dimmed">
            {item.label}
          </Text>
        </Box>
        {item.bacaSaja && (
          <Badge size="xs" variant="light" color="gray">
            baca saja
          </Badge>
        )}
      </Group>
    </UnstyledButton>
  );
}

export function PanelPenanda({
  konfig,
  terpilih,
  titikTerpilih,
  bolehEdit,
  dispatch,
  onPilih,
}: Props) {
  const items = daftarItem(konfig);
  const item = cariItem(items, terpilih);
  const lain = items.filter((i) => !i.kakiId);

  const hapusPenanda = (it: ItemPenanda) => {
    if (!it.rujukan) return;
    const rujukan = it.rujukan;
    modals.openConfirmModal({
      title: 'Hapus penanda',
      children: (
        <Text size="sm">
          {it.label} "{it.nama}" akan dihapus dari konfigurasi. Anda masih bisa Undo sebelum
          menyimpan.
        </Text>
      ),
      labels: { confirm: 'Hapus penanda', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => dispatch({ tipe: 'hapusPenanda', rujukan }),
    });
  };

  const hapusKaki = (kakiId: string, nama: string) =>
    modals.openConfirmModal({
      title: 'Hapus kaki',
      children: (
        <Text size="sm">
          Kaki "{nama}" beserta zona antrean dan garisnya akan dihapus dari konfigurasi. Anda masih
          bisa Undo sebelum menyimpan.
        </Text>
      ),
      labels: { confirm: 'Hapus kaki', cancel: 'Batal' },
      confirmProps: { color: 'red' },
      onConfirm: () => dispatch({ tipe: 'hapusKaki', kakiId }),
    });

  return (
    <Stack gap="md">
      <Group justify="space-between" wrap="wrap">
        <Text fw={600} size="sm">
          Kaki dan penanda
        </Text>
        <Button
          size="compact-sm"
          variant="light"
          leftSection={<FiPlus />}
          disabled={!bolehEdit}
          onClick={() => dispatch({ tipe: 'tambahKaki' })}
        >
          Tambah kaki
        </Button>
      </Group>

      {konfig.kaki.length === 0 && (
        <Text size="sm" c="dimmed">
          Belum ada kaki. Pilih "Zona antrean" di toolbar lalu klik di gambar, atau tekan "Tambah
          kaki".
        </Text>
      )}

      {konfig.kaki.map((k) => {
        const milik = items.filter((i) => i.kakiId === k.id);
        return (
          <Box key={k.id}>
            <Group justify="space-between" gap="xs" mb={4} wrap="nowrap">
              <Text size="sm" fw={600} truncate>
                Kaki: {k.nama}
              </Text>
              <Tooltip label="Hapus kaki" disabled={!bolehEdit}>
                <ActionIcon
                  variant="subtle"
                  color="red"
                  size="sm"
                  aria-label={`Hapus kaki ${k.nama}`}
                  disabled={!bolehEdit}
                  onClick={() => hapusKaki(k.id, k.nama)}
                >
                  <FiTrash2 />
                </ActionIcon>
              </Tooltip>
            </Group>
            <Stack gap={2}>
              {milik.map((i) => (
                <BarisItem
                  key={i.kunci}
                  item={i}
                  aktif={samaRujukan(i.rujukan, terpilih)}
                  onPilih={() => onPilih(i.rujukan, null)}
                />
              ))}
            </Stack>
          </Box>
        );
      })}

      {lain.length > 0 && (
        <Box>
          <Text size="sm" fw={600} mb={4}>
            Area lain dan penanda global
          </Text>
          <Stack gap={2}>
            {lain.map((i) => (
              <BarisItem
                key={i.kunci}
                item={i}
                aktif={samaRujukan(i.rujukan, terpilih)}
                onPilih={() => onPilih(i.rujukan, null)}
              />
            ))}
          </Stack>
        </Box>
      )}

      {item && (
        <Box>
          <Text fw={600} size="sm" mb={6}>
            Properti: {item.label}
          </Text>
          <Stack gap="xs">
            {item.kakiId && (
              <KolomNama
                label="Nama kaki"
                nilai={item.kakiNama ?? ''}
                disabled={!bolehEdit}
                onUbah={(nama) =>
                  dispatch({ tipe: 'ubahNamaKaki', kakiId: item.kakiId as string, nama })
                }
              />
            )}
            <KolomNama
              label="Nama penanda"
              nilai={item.nama}
              disabled={!bolehEdit || item.bacaSaja}
              onUbah={(nama) =>
                item.rujukan && dispatch({ tipe: 'ubahNama', rujukan: item.rujukan, nama })
              }
            />
            <Text size="xs" c="dimmed">
              Titik dalam piksel frame acuan ({konfig.ukuranAcuan.lebar} x{' '}
              {konfig.ukuranAcuan.tinggi}).
              {item.bentuk === 'garis' &&
                ' Titik 3 ("dari") menandai sisi asal kendaraan; panah di kanvas menunjuk arah lintasan.'}
            </Text>
            {item.titik.map((t, i) => {
              const [x, y] = keAcuan(t, konfig.ukuranAcuan);
              const nama =
                item.bentuk === 'garis'
                  ? ['Ujung a', 'Ujung b', 'Dari (sisi asal)'][i]
                  : `Titik ${i + 1}`;
              const ubah = (nx: number, ny: number) => {
                if (!item.rujukan) return;
                dispatch({
                  tipe: 'geserTitik',
                  rujukan: item.rujukan,
                  indeks: i,
                  ke: dariAcuan(nx, ny, konfig.ukuranAcuan),
                });
              };
              return (
                <Group
                  key={`${item.kunci}-${nama}`}
                  gap={6}
                  wrap="nowrap"
                  align="center"
                  style={{
                    padding: '2px 4px',
                    borderRadius: 'var(--mantine-radius-sm)',
                    background:
                      titikTerpilih === i ? 'var(--mantine-primary-color-light)' : undefined,
                  }}
                >
                  <UnstyledButton
                    onClick={() => item.rujukan && onPilih(item.rujukan, i)}
                    style={{ width: 92, flexShrink: 0 }}
                    aria-label={`Pilih ${nama}`}
                  >
                    <Text size="xs" truncate>
                      {nama}
                    </Text>
                  </UnstyledButton>
                  <KolomPiksel
                    label={`${item.nama}, ${nama}, X`}
                    nilai={x}
                    maks={konfig.ukuranAcuan.lebar}
                    disabled={!bolehEdit || item.bacaSaja}
                    onUbah={(n) => ubah(n, y)}
                  />
                  <KolomPiksel
                    label={`${item.nama}, ${nama}, Y`}
                    nilai={y}
                    maks={konfig.ukuranAcuan.tinggi}
                    disabled={!bolehEdit || item.bacaSaja}
                    onUbah={(n) => ubah(x, n)}
                  />
                  {item.bentuk === 'zona' && !item.bacaSaja && (
                    <>
                      <Tooltip label="Tambah titik setelah titik ini">
                        <ActionIcon
                          variant="subtle"
                          size="sm"
                          aria-label={`Tambah titik setelah ${nama}`}
                          disabled={!bolehEdit}
                          onClick={() =>
                            item.rujukan &&
                            dispatch({ tipe: 'tambahTitik', rujukan: item.rujukan, indeksSisi: i })
                          }
                        >
                          <FiPlusCircle />
                        </ActionIcon>
                      </Tooltip>
                      <Tooltip label="Hapus titik ini">
                        <ActionIcon
                          variant="subtle"
                          color="red"
                          size="sm"
                          aria-label={`Hapus ${nama}`}
                          disabled={!bolehEdit}
                          onClick={() =>
                            item.rujukan &&
                            dispatch({ tipe: 'hapusTitik', rujukan: item.rujukan, indeks: i })
                          }
                        >
                          <FiMinusCircle />
                        </ActionIcon>
                      </Tooltip>
                    </>
                  )}
                </Group>
              );
            })}
            {(item.jenis === 'garisBerhenti' || item.jenis === 'garisMasuk') &&
              item.kakiId &&
              (() => {
                const k = konfig.kaki.find((x) => x.id === item.kakiId);
                const g = item.jenis === 'garisBerhenti' ? k?.garisBerhenti : k?.garisMasuk;
                const jenis = item.jenis === 'garisBerhenti' ? 'berhenti' : 'masuk';
                if (
                  !k ||
                  !g ||
                  arahGaris(g, k.zonaAntrean.titik, jenis, konfig.ukuranAcuan) !== 'terbalik'
                )
                  return null;
                return (
                  <Stack gap={4} data-testid="arah-terbalik-panel">
                    <Text size="xs" c="red">
                      {jenis === 'berhenti'
                        ? 'Arah garis berhenti terbalik: kendaraan keluar tidak akan dihitung.'
                        : 'Arah garis masuk terbalik: kendaraan masuk antrean tidak akan dihitung.'}
                    </Text>
                    <Button
                      size="compact-sm"
                      variant="light"
                      color="red"
                      disabled={!bolehEdit}
                      onClick={() => dispatch({ tipe: 'balikArah', kakiId: k.id, jenis })}
                    >
                      Balik arah
                    </Button>
                  </Stack>
                );
              })()}
            {(item.jenis === 'garisMasuk' ||
              item.jenis === 'areaLain' ||
              item.jenis === 'zonaKeluar') && (
              <Button
                size="compact-sm"
                variant="light"
                color="red"
                leftSection={<FiTrash2 />}
                disabled={!bolehEdit}
                onClick={() => hapusPenanda(item)}
              >
                Hapus {item.label.toLowerCase()}
              </Button>
            )}
            {item.jenis === 'areaLain' && (
              <Text size="xs" c="dimmed">
                Zona pembanding global untuk kamera ini, bukan milik satu kaki.
              </Text>
            )}
            {item.jenis === 'zonaKeluar' && (
              <Text size="xs" c="dimmed">
                Jalan keluar opsional: hanya disimpan, belum dipakai menghitung dan tidak diekspor
                ke config.json Python.
              </Text>
            )}
            {(item.jenis === 'zonaAntrean' || item.jenis === 'garisBerhenti') && (
              <Text size="xs" c="dimmed">
                Zona antrean dan garis berhenti wajib ada pada kaki. Hapus seluruh kaki bila tidak
                dipakai.
              </Text>
            )}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}
