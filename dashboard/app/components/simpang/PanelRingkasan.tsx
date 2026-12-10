import { Alert, Badge, Group, Paper, SimpleGrid, Stack, Text, Tooltip } from '@mantine/core';
import { FiInfo } from 'react-icons/fi';
import {
  type Arah,
  NAMA_ARAH,
  NAMA_TINGKAT,
  type RingkasanKakiPantau,
  type RingkasanPantau,
  type TingkatMacet,
} from '~/lib/simpang/api';
import {
  lamaMacet,
  type NilaiTampil,
  nilai,
  persen,
  teksKomposisi,
  warnaTingkat,
} from '~/lib/simpang/layar';

export const CATATAN_PCU = 'Perkiraan, bobot PCU placeholder (bukan nilai resmi).';

/** Satu angka berlabel. Nilai kosong tampil "—" dengan alasan di tooltip. */
function Angka({ judul, v, catatan }: { judul: string; v: NilaiTampil; catatan?: string }) {
  const isi = (
    <Text fw={700} fz={{ base: 20, md: 24 }} lh={1.2} c={v.kosong ? 'dimmed' : undefined}>
      {v.teks}
    </Text>
  );
  return (
    <div style={{ minWidth: 0 }}>
      <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
        {judul}
      </Text>
      {v.kosong && v.alasan ? (
        <Tooltip
          label={v.alasan}
          multiline
          w={260}
          events={{ hover: true, focus: true, touch: true }}
        >
          <span style={{ cursor: 'help', display: 'inline-block' }}>{isi}</span>
        </Tooltip>
      ) : (
        isi
      )}
      {catatan && (
        <Text size="xs" c="dimmed">
          {catatan}
        </Text>
      )}
    </div>
  );
}

export function LencanaTingkat({
  tingkat,
  alasan,
}: {
  tingkat: TingkatMacet | null;
  alasan?: string | null;
}) {
  if (!tingkat)
    return (
      <Tooltip label={alasan ?? 'Belum ada data.'} multiline w={260}>
        <Badge color="gray" variant="light">
          Tingkat —
        </Badge>
      </Tooltip>
    );
  return (
    <Badge color={warnaTingkat(tingkat)} variant="filled">
      {NAMA_TINGKAT[tingkat]}
    </Badge>
  );
}

function namaArah(a: string | null): string {
  return a && a in NAMA_ARAH ? NAMA_ARAH[a as Arah] : 'Tanpa arah';
}

function KartuKaki({ k }: { k: RingkasanKakiPantau }) {
  const komposisi = teksKomposisi(k.komposisi.data?.bagian);
  return (
    <Paper withBorder radius="md" p="sm">
      <Stack gap="xs">
        <Group justify="space-between" gap={4} wrap="wrap">
          <Text fw={600} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {namaArah(k.arah)}
            {k.nama ? ` · ${k.nama}` : ''}
          </Text>
          <Group gap={4} wrap="wrap">
            <LencanaTingkat tingkat={k.indeks.tingkat} alasan={k.indeks.alasan} />
            {k.basi && (
              <Tooltip label={k.arus.alasan ?? 'Data tidak terbaru.'} multiline w={260}>
                <Badge color="orange" variant="light">
                  Basi
                </Badge>
              </Tooltip>
            )}
            {k.arus.adaCelah && (
              <Tooltip
                label={`Rekaman sempat putus ±${Math.round(k.arus.celahDetik)} detik; arus perkiraan kasar.`}
                multiline
                w={260}
              >
                <Badge color="yellow" variant="light">
                  Ada celah
                </Badge>
              </Tooltip>
            )}
          </Group>
        </Group>
        <SimpleGrid cols={{ base: 2, md: 3 }} spacing="sm">
          <Angka
            judul="Kendaraan/jam"
            v={nilai(k.arus.kendaraanPerJam, { alasan: k.arus.alasan })}
          />
          <Angka judul="PCU/jam" v={nilai(k.arus.pcuPerJam, { alasan: k.arus.alasan })} />
          <Angka
            judul="Antrean"
            v={persen(k.antrean.persen, 'Belum ada data antrean.')}
            catatan={
              k.antrean.sumber === 'latar'
                ? 'Persen pita (latar), bukan meter'
                : 'Persen pita, bukan meter'
            }
          />
          <Angka judul="Indeks" v={nilai(k.indeks.nilai, { alasan: k.indeks.alasan })} />
          <Angka judul="Lama macet" v={lamaMacet(k.indeks.lamaMacetMenit, k.indeks.alasan)} />
          <Angka
            judul="Total jam ini"
            v={nilai(k.arus.totalJamIni, { alasan: 'Belum ada hitungan jam ini.' })}
            catatan={
              k.arus.cakupanJamIniMenit !== null
                ? `Tercakup ${Math.round(k.arus.cakupanJamIniMenit)} mnt`
                : undefined
            }
          />
        </SimpleGrid>
        <div>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Komposisi (kendaraan di zona, 5 mnt)
          </Text>
          {komposisi.length > 0 ? (
            <Group gap={4} wrap="wrap">
              {komposisi.map((x) => (
                <Badge key={x} variant="outline" color="gray">
                  {x}
                </Badge>
              ))}
            </Group>
          ) : (
            <Text size="sm" c="dimmed">
              — {k.komposisi.alasan ?? 'Belum ada data.'}
            </Text>
          )}
        </div>
      </Stack>
    </Paper>
  );
}

/** Panel ringkasan simpang dari `GET /api/app/simpang/:id/pantau` (S5). */
export function PanelRingkasan({ data }: { data: RingkasanPantau }) {
  const i = data.indeks;
  return (
    <Stack gap="sm">
      <Paper withBorder radius="md" p="sm">
        <Stack gap="xs">
          <Group justify="space-between" gap="xs" wrap="wrap">
            <Text fw={700}>Ringkasan simpang</Text>
            <Group gap={4} wrap="wrap">
              <LencanaTingkat
                tingkat={i.tingkat}
                alasan={data.kakiBerdata === 0 ? 'Belum ada kaki berdata.' : null}
              />
              {i.kakiMacetParah > 0 && (
                <Badge color="red" variant="light">
                  {i.kakiMacetParah} kaki macet parah
                </Badge>
              )}
              {data.basi && (
                <Tooltip
                  label="Semua kaki basi: angka di bawah bukan keadaan sekarang."
                  multiline
                  w={260}
                >
                  <Badge color="orange" variant="light">
                    Basi
                  </Badge>
                </Tooltip>
              )}
            </Group>
          </Group>
          <SimpleGrid cols={{ base: 2, md: 4 }} spacing="sm">
            <Angka
              judul="Kendaraan/jam"
              v={nilai(data.arus.kendaraanPerJam, {
                alasan: 'Belum ada kaki dengan arus terkini.',
              })}
            />
            <Angka
              judul="PCU/jam"
              v={nilai(data.arus.pcuPerJam, { alasan: 'Belum ada kaki dengan arus terkini.' })}
              catatan={CATATAN_PCU}
            />
            <Angka
              judul="Indeks"
              v={nilai(i.nilai, { alasan: 'Belum ada kaki berdata.' })}
              catatan="0-100, eksperimental"
            />
            <Angka judul="Lama macet" v={lamaMacet(i.lamaMacetMenit, 'Belum ada kaki berdata.')} />
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            {data.kakiBerdata} dari {data.jumlahKaki} kaki berdata. Ambang eksperimental: padat ≥
            {data.ambang.padat}, macet ≥{data.ambang.macet} selama ≥{data.ambang.menitMacet} mnt,
            macet parah ≥{data.ambang.parah} atau macet ≥{data.ambang.menitParah} mnt.
          </Text>
        </Stack>
      </Paper>
      {data.kaki.length === 0 ? (
        <Paper withBorder radius="md" p="md">
          <Text size="sm" c="dimmed" ta="center">
            Simpang ini belum punya kaki.
          </Text>
        </Paper>
      ) : (
        <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="sm">
          {data.kaki.map((k) => (
            <KartuKaki key={k.kameraId} k={k} />
          ))}
        </SimpleGrid>
      )}
      <Alert variant="light" color="gray" icon={<FiInfo />} title="Catatan (eksperimental)">
        <Stack gap={2}>
          <Text size="xs">{CATATAN_PCU} Hitungan mesin, bukan hitungan manual.</Text>
          {data.catatan.map((c) => (
            <Text key={c} size="xs">
              {c}
            </Text>
          ))}
        </Stack>
      </Alert>
    </Stack>
  );
}
