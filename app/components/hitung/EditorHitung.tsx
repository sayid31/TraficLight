/**
 * Tab "Hitung manual" editor penanda: memuat info klip + daftar sesi, lalu memilih/membuat sesi dan membuka
 * `SesiHitung`. Hanya klien (video, Konva): dirender setelah hidrasi.
 */
import { Alert, Badge, Button, Group, Paper, Skeleton, Stack, Text } from '@mantine/core';
import type { KonfigKamera } from '@server/lalin/konfig';
import { useCallback, useEffect, useState } from 'react';
import { bacaSesi, buatSesi, daftarSesi, infoKlipGt, pesanGalatGt } from '~/lib/hitung/api';
import type { InfoKlipGt, LogGt, RingkasSesi } from '~/lib/hitung/tipe';
import { useHydrated } from '~/lib/time-format';
import { SesiHitung } from './SesiHitung';

export function EditorHitung({
  klip,
  konfig,
  onGantiKlip,
}: {
  klip: string;
  konfig: KonfigKamera | null;
  onGantiKlip(): void;
}) {
  const terhidrasi = useHydrated();
  const [info, setInfo] = useState<InfoKlipGt | null>(null);
  const [sesi, setSesi] = useState<RingkasSesi[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [aktif, setAktif] = useState<LogGt | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(async () => {
    try {
      const [i, s] = await Promise.all([infoKlipGt(klip), daftarSesi(klip)]);
      setInfo(i);
      setSesi(s);
      setGalat(null);
    } catch (e) {
      setGalat(pesanGalatGt(e));
    }
  }, [klip]);

  useEffect(() => {
    if (terhidrasi) void muat();
  }, [terhidrasi, muat]);

  const buka = async (f: () => Promise<LogGt>) => {
    setSibuk(true);
    try {
      setAktif(await f());
      setGalat(null);
    } catch (e) {
      setGalat(pesanGalatGt(e));
    } finally {
      setSibuk(false);
    }
  };

  if (!terhidrasi) return <Skeleton h={300} />;
  if (aktif && info) {
    return (
      <SesiHitung
        key={aktif.sid}
        awal={aktif}
        info={info}
        konfig={konfig}
        onKeluar={() => {
          setAktif(null);
          void muat();
        }}
      />
    );
  }
  return (
    <Stack gap="sm">
      <Group justify="space-between">
        <Text fw={600} style={{ overflowWrap: 'anywhere' }}>
          {klip}
        </Text>
        <Button size="xs" variant="default" onClick={onGantiKlip}>
          Ganti klip
        </Button>
      </Group>
      {galat && <Alert color="red">{galat}</Alert>}
      {!sesi && !galat && <Skeleton h={100} />}
      {sesi && sesi.length === 0 && (
        <Alert color="blue">Belum ada sesi untuk klip ini. Mulai sesi utama di bawah.</Alert>
      )}
      {sesi?.map((s) => (
        <Paper key={s.sid} withBorder p="sm" radius="md">
          <Group justify="space-between" wrap="wrap" gap="xs">
            <div>
              <Text size="sm" fw={600}>
                {s.sid} · {s.jenis}
              </Text>
              <Group gap="xs">
                <Text size="xs" c="dimmed">
                  {s.jumlahKejadian} kejadian
                </Text>
                {s.selesai && (
                  <Badge size="xs" color="green" variant="light">
                    selesai
                  </Badge>
                )}
              </Group>
            </div>
            <Button
              size="sm"
              variant="light"
              loading={sibuk}
              onClick={() => buka(() => bacaSesi(klip, s.sid))}
            >
              {s.selesai ? 'Buka' : 'Lanjutkan'}
            </Button>
          </Group>
        </Paper>
      ))}
      <Group gap="xs">
        <Button
          loading={sibuk}
          disabled={!info}
          onClick={() => buka(() => buatSesi(klip, 'utama'))}
        >
          Sesi utama baru
        </Button>
        <Button
          variant="light"
          loading={sibuk}
          disabled={!info}
          onClick={() => buka(() => buatSesi(klip, 'ulang'))}
        >
          Sesi ulang (ukur konsistensi)
        </Button>
      </Group>
      <Text size="xs" c="dimmed">
        Sesi ulang = hitung klip yang sama sekali lagi beberapa hari kemudian, untuk mengukur galat
        penghitung.
      </Text>
    </Stack>
  );
}
