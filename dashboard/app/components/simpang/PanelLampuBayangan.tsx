import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Paper,
  Popover,
  Stack,
  Text,
  Tooltip,
} from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { FiAlertTriangle, FiInfo, FiList } from 'react-icons/fi';
import { LencanaTingkat } from '~/components/simpang/LencanaTingkat';
import { UnduhLogKeputusan } from '~/components/simpang/UnduhLogKeputusan';
import { Lampu, Lencana, TATA, WARNA } from '~/components/simulasi/DiagramSimpang';
import {
  type BayanganPantau,
  batangTekanan,
  type KakiBayangan,
  NAMA_MODE,
  sisaLokal,
  TEKS_WARNA,
  teksAntrean,
  teksDatang,
  teksHitungMundur,
  teksHitungMundurPendek,
  teksParam,
  teksSumber,
} from '~/lib/simpang/bayangan';
import {
  type SumberTingkat,
  type TingkatTampil,
  tingkatKameraDariTile,
} from '~/lib/simpang/tingkat-ui';

const NAMA_ARAH: Record<string, string> = { U: 'Utara', T: 'Timur', S: 'Selatan', B: 'Barat' };
const LABEL = 'SIMULASI, bukan lampu sebenarnya';

/**
 * Detik yang lewat sejak potret `b` diterima. Waktu dasar dikunci ke objek potret (ref, diperbarui saat render
 * pertama dengan potret baru), jadi tidak ada satu frame dengan selisih lama; `kini` diperbarui tiap detik.
 */
export function useLewatDetik(b: object | undefined): number {
  const dasar = useRef<{ b: object | undefined; t: number }>({ b: undefined, t: 0 });
  if (dasar.current.b !== b) dasar.current = { b, t: Date.now() };
  const [kini, setKini] = useState(0);
  useEffect(() => {
    if (!b) return;
    const id = setInterval(() => setKini(Date.now()), 1000);
    return () => clearInterval(id);
  }, [b]);
  return Math.max(0, (kini - dasar.current.t) / 1000);
}

/** Diagram salib bergaya diagram Simulasi; hanya kaki yang ada yang digambar. */
function DiagramLampu({ b, lewat }: { b: BayanganPantau; lewat: number }) {
  const kaki = b.kaki.filter((k) => k.arah in TATA);
  const ringkas = kaki
    .map((k) => {
      const s = sisaLokal(k, lewat);
      return `${NAMA_ARAH[k.arah] ?? k.arah} ${TEKS_WARNA[k.lampu]} ${teksHitungMundur(s.min, s.maks, k.lampu === 'hijau')}`;
    })
    .join(', ');
  return (
    <svg
      viewBox="0 0 360 360"
      width="100%"
      role="img"
      aria-label={`Diagram lampu simulasi, mode ${b.mode ? NAMA_MODE[b.mode] : '-'}. ${ringkas}.`}
      style={{ display: 'block', maxWidth: 280, margin: '0 auto' }}
    >
      <rect x={130} y={130} width={100} height={100} fill="var(--mantine-color-default-hover)" />
      <text
        x={180}
        y={174}
        fontSize={11}
        fontWeight={700}
        textAnchor="middle"
        fill="var(--mantine-color-text)"
      >
        {b.mode === 'timer' ? 'Timer' : 'Max Pressure'}
      </text>
      <text x={180} y={192} fontSize={9} textAnchor="middle" fill="var(--mantine-color-dimmed)">
        SIMULASI
      </text>
      {kaki.map((k) => {
        const tt = TATA[k.arah as keyof typeof TATA];
        const s = sisaLokal(k, lewat);
        return (
          <g key={k.arah}>
            <rect
              x={tt.x}
              y={tt.y}
              width={tt.w}
              height={tt.h}
              fill="var(--mantine-color-default-hover)"
              stroke={k.lampu === 'hijau' ? WARNA.hijau : 'var(--mantine-color-dimmed)'}
              strokeWidth={2}
              strokeDasharray={k.sumber === 'tanpa-data' ? '7 5' : undefined}
            />
            <text
              x={tt.cx}
              y={tt.nama + 4}
              fontSize={13}
              fontWeight={700}
              textAnchor="middle"
              fill="var(--mantine-color-text)"
            >
              {NAMA_ARAH[k.arah] ?? k.arah}
            </text>
            <Lencana
              cx={tt.cx}
              cy={tt.lencana}
              teks={teksHitungMundurPendek(s.min, s.maks, k.lampu === 'hijau')}
            />
            <Lampu cx={tt.cx} cy={tt.lampu} warna={k.lampu} />
          </g>
        );
      })}
    </svg>
  );
}

/**
 * L3: mode (Max Pressure / Timer + alasan timer), fase hijau sekarang, "Dipilih karena ..." dari perpindahan terakhir,
 * dan batang tekanan per kaki (= antrean model, kendaraan). Hanya data dari potret bayangan.
 */
export function AlasanPilihan({ b }: { b: BayanganPantau }) {
  const batang = batangTekanan(b.kaki.filter((k) => k.arah in TATA));
  const hijau = b.faseArah ? (NAMA_ARAH[b.faseArah] ?? b.faseArah) : null;
  return (
    <Stack gap={4} data-testid="alasan-pilihan">
      <Text size="sm">
        Mode: <b>{b.mode ? NAMA_MODE[b.mode] : '-'}</b>
        {b.mode === 'timer' && b.spanduk ? ` (${b.spanduk.replace(/^Mode timer: /, '')})` : ''}
      </Text>
      <Text size="sm">
        Hijau sekarang: <b>{hijau ?? '-'}</b>
        {b.tahap && b.tahap !== 'hijau'
          ? ` (${b.tahap === 'kuning' ? 'kuning' : 'semua merah'})`
          : ''}
      </Text>
      <Text size="sm" data-testid="dipilih-karena">
        {b.pilihan
          ? `Dipilih karena ${b.pilihan.teks}`
          : 'Belum ada pergantian fase sejak simulasi dimulai.'}
      </Text>
      {batang.length > 0 && (
        <Stack gap={2} aria-label="Tekanan per kaki (kendaraan)">
          <Text size="xs" c="dimmed">
            Tekanan per kaki (antrean model, kendaraan)
          </Text>
          {batang.map((t) => (
            <Group key={t.arah} gap="xs" wrap="nowrap" data-tekanan={t.arah}>
              <Text size="xs" w={52}>
                {NAMA_ARAH[t.arah] ?? t.arah}
              </Text>
              <div
                aria-hidden
                style={{
                  flex: 1,
                  height: 8,
                  borderRadius: 4,
                  background: 'var(--mantine-color-default-hover)',
                }}
              >
                <div
                  style={{
                    width: `${t.persen}%`,
                    height: '100%',
                    borderRadius: 4,
                    background: t.hijau ? WARNA.hijau : 'var(--mantine-color-dimmed)',
                  }}
                />
              </div>
              <Text size="xs" w={52} ta="right">
                {teksAntrean(t.nilai)}
              </Text>
            </Group>
          ))}
        </Stack>
      )}
    </Stack>
  );
}

export function BarisKaki({
  k,
  lewat,
  tingkat,
}: {
  k: KakiBayangan;
  lewat: number;
  /** Tingkat macet eksperimental (T4); tanpa = tidak ditampilkan. */
  tingkat?: TingkatTampil;
}) {
  const s = sisaLokal(k, lewat);
  const sumber = teksSumber(k);
  return (
    <Paper withBorder radius="sm" p="xs">
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <span
            aria-hidden
            style={{
              width: 12,
              height: 12,
              borderRadius: 6,
              flex: '0 0 auto',
              background: WARNA[k.lampu],
            }}
          />
          <Text size="sm" fw={600} style={{ overflowWrap: 'anywhere' }}>
            {NAMA_ARAH[k.arah] ?? k.arah}
            {k.nama ? ` · ${k.nama}` : ''}
          </Text>
        </Group>
        <Text size="sm" data-lampu={k.lampu}>
          {TEKS_WARNA[k.lampu]} · {teksHitungMundur(s.min, s.maks, k.lampu === 'hijau')}
        </Text>
      </Group>
      <Group justify="space-between" gap="xs" wrap="wrap" mt={4}>
        <Text size="xs" c="dimmed">
          Datang {teksDatang(k.datangPerMenit)} · Antrean model {teksAntrean(k.antreanModel)}
        </Text>
        <Tooltip label={k.alasan ?? 'Kedatangan dari hitungan kamera live.'} multiline w={240}>
          <Badge size="sm" variant="light" color={sumber.warna}>
            {sumber.teks}
          </Badge>
        </Tooltip>
      </Group>
      {tingkat && (
        <Group gap={6} mt={4}>
          <Text size="xs" c="dimmed">
            Macet
          </Text>
          <LencanaTingkat t={tingkat} />
        </Group>
      )}
    </Paper>
  );
}

/** Panel lampu bayangan per simpang di Layar pantau. Label simulasi wajib dan tidak bisa ditutup. Detail per kaki ada di Drawer. */
export function PanelLampuBayangan({
  b,
  onDetail,
  tile,
  simpangId,
}: {
  b: BayanganPantau | undefined;
  /** Id simpang untuk unduh log keputusan; tanpa id, tombol nonaktif. */
  simpangId?: string;
  /** Keadaan tile per kamera: sumber tingkat macet eksperimental (T4, hanya lewat WS live). */
  tile?: Readonly<Record<string, SumberTingkat | undefined>>;
  /** Membuka Drawer "Detail per kaki" (di luar kartu supaya tinggi kartu tetap). */
  onDetail?: () => void;
}) {
  const lewat = useLewatDetik(b);
  return (
    <Paper withBorder radius="md" p="sm" h="100%">
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text fw={600}>Lampu</Text>
        <Group gap={4} wrap="wrap">
          {b?.aktif && (
            <Popover width={300} position="bottom-end" withArrow shadow="md">
              <Popover.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="sm"
                  aria-label="Catatan lampu simulasi"
                >
                  <FiInfo />
                </ActionIcon>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap={4}>
                  <Text size="xs">
                    Hitung mundur Max Pressure berupa rentang (hijau bisa diperpanjang sampai
                    maksimum); timer pasti. Jam simulasi dari server, diperbarui tiap poll.
                  </Text>
                  {b.catatan.map((c) => (
                    <Text key={c} size="xs">
                      {c}
                    </Text>
                  ))}
                  {b.param && <Text size="xs">Parameter: {teksParam(b.param)}</Text>}
                </Stack>
              </Popover.Dropdown>
            </Popover>
          )}
          {b?.aktif && b.mode && (
            <Badge variant="light" color={b.mode === 'timer' ? 'orange' : 'blue'}>
              {NAMA_MODE[b.mode]}
            </Badge>
          )}
          <Badge color="gray" variant="outline">
            {LABEL}
          </Badge>
        </Group>
      </Group>
      {!b ? (
        <Text size="sm" c="dimmed" mt={4}>
          Lampu simulasi belum tersedia dari server.
        </Text>
      ) : !b.aktif ? (
        <Text size="sm" c="dimmed" mt={4}>
          {b.alasan ?? 'Lampu simulasi tidak aktif.'}
        </Text>
      ) : (
        <Stack gap="xs" mt="xs">
          {b.spanduk && (
            <Alert color="orange" variant="light" icon={<FiAlertTriangle />} p="xs">
              <Text size="sm">{b.spanduk}</Text>
            </Alert>
          )}
          <DiagramLampu b={b} lewat={lewat} />
          <AlasanPilihan b={b} />
          {tile && (
            <Stack gap={2} data-testid="tingkat-kartu">
              {b.kaki.map((k) => (
                <LencanaTingkat
                  key={k.arah}
                  nama={NAMA_ARAH[k.arah] ?? k.arah}
                  t={tingkatKameraDariTile(tile[k.kameraId], Date.now())}
                />
              ))}
            </Stack>
          )}
          <Button
            variant="light"
            size="sm"
            fullWidth
            leftSection={<FiList />}
            onClick={onDetail}
            disabled={!onDetail}
          >
            Detail per kaki
          </Button>
        </Stack>
      )}
      <Stack mt="xs">
        <UnduhLogKeputusan simpangId={simpangId} />
      </Stack>
    </Paper>
  );
}
