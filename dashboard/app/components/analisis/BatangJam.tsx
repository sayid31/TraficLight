import { Group, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useId } from 'react';
import {
  angka,
  batasSumbu,
  type JamMacet,
  type JamProfil,
  opasitasFrekuensi,
  persenTeks,
  rentangJam,
  skala,
} from '~/lib/simpang/pola';
import { Baris, BatangFokus, LabelJam, PolaKosong, PopoverBatang } from './GrafikDasar';

// Dua ukuran viewBox: ponsel memakai batang lebih sempit supaya teks sumbu tetap terbaca (skala ~0,9), layar lebar
// dibatasi `LEBAR_MAKS` px (tinggi grafik ±220) sehingga teks tidak membengkak.
const LEBAR_BATANG = 20;
const LEBAR_BATANG_SEMPIT = 13;
const LEBAR_MAKS = 760;
const KIRI = 38;
const ATAS = 14;
const TINGGI = 110;
const DASAR = ATAS + TINGGI;
const BARIS_MACET = 6;
const TOTAL_H = DASAR + BARIS_MACET + 22;
const WARNA_BIASA = 'var(--mantine-color-blue-6)';
const WARNA_PADAT = 'var(--mantine-color-orange-6)';
const TEPI_PADAT = 'var(--mantine-color-orange-9)';

/**
 * Grafik utama pola per jam (24 batang, SVG sendiri). Tinggi = median kend/jam antarhari, sumbu Y berlabel angka.
 * Batang oranye = jam padat (di atas 75% jam tersibuk, ditentukan `padat`). Garis merah tipis di bawah batang =
 * seberapa sering macet di jam itu (eksperimental). Jam kosong atau hanya sebagian kaki berpola garis (bukan batang
 * rendah yang menyesatkan). Klik/tap batang = rincian.
 */
export function BatangJam({
  profil,
  macet,
  padat,
  zona,
  jumlahKaki,
}: {
  profil: readonly JamProfil[];
  macet: readonly JamMacet[];
  padat: readonly boolean[];
  zona: string;
  jumlahKaki: number;
}) {
  const idPola = useId();
  const sempit = useMediaQuery('(max-width: 36em)') === true;
  const LEBAR = sempit ? LEBAR_BATANG_SEMPIT : LEBAR_BATANG;
  const TOTAL_W = KIRI + 24 * LEBAR;
  const maks = batasSumbu(
    Math.max(0, ...profil.filter((p) => p.penuh).map((p) => Math.max(p.p75 ?? 0, p.arus ?? 0))),
  );
  const tanda = [...new Set([0, maks / 2, maks])];
  const adaMacet = macet.some((m) => m.frekuensi !== null);
  return (
    <>
      <svg
        viewBox={`0 0 ${TOTAL_W} ${TOTAL_H}`}
        width="100%"
        role="img"
        aria-label={`Kendaraan masuk per jam (${zona}), median antarhari, kend/jam`}
        style={{ display: 'block', maxWidth: LEBAR_MAKS }}
      >
        <PolaKosong id={idPola} />
        <text x="0" y="8" fontSize="10" fill="var(--mantine-color-dimmed)">
          kend/jam
        </text>
        {tanda.map((t) => {
          const y = DASAR - skala(t, maks) * TINGGI;
          return (
            <g key={t}>
              <line
                x1={KIRI}
                x2={TOTAL_W}
                y1={y}
                y2={y}
                stroke="var(--mantine-color-gray-4)"
                strokeDasharray={t === 0 ? undefined : '2 3'}
              />
              <text
                x={KIRI - 4}
                y={y + 3}
                textAnchor="end"
                fontSize="10"
                fill="var(--mantine-color-dimmed)"
              >
                {angka(t)}
              </text>
            </g>
          );
        })}
        {profil.map((p) => {
          const x = KIRI + p.jam * LEBAR;
          const judul = `Jam ${rentangJam(p.jam)} (${zona})`;
          const m = macet.find((j) => j.jam === p.jam);
          const kosong = p.arus === null || !p.penuh;
          const h = kosong ? 0 : Math.max(1.5, skala(p.arus, maks) * TINGGI);
          const jamPadat = padat[p.jam] === true;
          return (
            <PopoverBatang
              key={p.jam}
              judul={judul}
              target={
                <BatangFokus
                  aria-label={
                    kosong
                      ? `${judul}: belum ada data lengkap`
                      : `${judul}: ${angka(p.arus)} kendaraan per jam${jamPadat ? ', jam padat' : ''}`
                  }
                >
                  {kosong ? (
                    <rect
                      x={x + 2}
                      y={DASAR - 14}
                      width={LEBAR - 4}
                      height={14}
                      fill={`url(#${idPola})`}
                    />
                  ) : (
                    <rect
                      x={x + 2}
                      y={DASAR - h}
                      width={LEBAR - 4}
                      height={h}
                      rx="1.5"
                      fill={jamPadat ? WARNA_PADAT : WARNA_BIASA}
                      fillOpacity={0.9}
                      stroke={jamPadat ? TEPI_PADAT : 'none'}
                      strokeWidth={jamPadat ? 2 : 0}
                    />
                  )}
                  {m && m.frekuensi !== null && (
                    <rect
                      x={x + 2}
                      y={DASAR + 3}
                      width={LEBAR - 4}
                      height={BARIS_MACET}
                      rx="1"
                      fill="var(--mantine-color-red-6)"
                      fillOpacity={opasitasFrekuensi(m.frekuensi)}
                    />
                  )}
                  <rect
                    x={x}
                    y={ATAS}
                    width={LEBAR}
                    height={TINGGI + BARIS_MACET + 4}
                    fill="transparent"
                  />
                </BatangFokus>
              }
            >
              {p.arus === null ? (
                <Text size="xs" c="dimmed">
                  Belum ada data cukup (butuh minimal 2 hari dengan 30 menit berdata di jam ini).
                </Text>
              ) : !p.penuh ? (
                <Text size="xs" c="orange">
                  Baru {p.kakiBerdata} dari {jumlahKaki} kaki yang berdata di jam ini, jadi angkanya
                  tidak ditampilkan agar tidak tampak lebih sepi dari sebenarnya.
                </Text>
              ) : (
                <>
                  <Baris k="Arus (median)" v={`${angka(p.arus)} kend/jam`} />
                  <Baris k="Rata-rata" v={`${angka(p.rata)} kend/jam`} />
                  {p.p25 !== null && p.p75 !== null && (
                    <Baris k="Biasanya antara" v={`${angka(p.p25)} - ${angka(p.p75)} kend/jam`} />
                  )}
                  <Baris k="Hari berdata" v={String(p.jumlahHari)} />
                  {jamPadat && <Text size="xs">Jam padat (di atas 75% jam tersibuk).</Text>}
                </>
              )}
              {m && m.frekuensi !== null && (
                <Baris
                  k="Macet (eksperimental)"
                  v={`${persenTeks(m.frekuensi)} dari ${m.hariValid} hari`}
                />
              )}
            </PopoverBatang>
          );
        })}
        <LabelJam x0={KIRI} lebarBatang={LEBAR} y={TOTAL_H - 4} />
      </svg>
      <Group gap="md" wrap="wrap" mt={4}>
        <Legenda warna={WARNA_BIASA} teks="Arus biasa" />
        <Legenda
          warna={WARNA_PADAT}
          tepi={TEPI_PADAT}
          teks="Jam padat: oranye bertepi tebal (di atas 75% jam tersibuk)"
        />
        {adaMacet && (
          <Legenda
            warna="var(--mantine-color-red-6)"
            teks="Garis merah: sering macet (eksperimental)"
          />
        )}
      </Group>
      <Text size="xs" c="dimmed">
        {`Jam ${zona}. Hitungan mesin, belum dikoreksi.`}
      </Text>
    </>
  );
}

function Legenda({ warna, tepi, teks }: { warna: string; tepi?: string; teks: string }) {
  return (
    <Group gap={4} wrap="nowrap">
      <span
        aria-hidden
        style={{
          width: 10,
          height: 10,
          borderRadius: 2,
          background: warna,
          boxShadow: tepi ? `inset 0 0 0 2px ${tepi}` : undefined,
          display: 'inline-block',
          flexShrink: 0,
        }}
      />
      <Text size="xs">{teks}</Text>
    </Group>
  );
}
