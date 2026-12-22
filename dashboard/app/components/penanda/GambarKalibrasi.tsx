/**
 * Gambar kalibrasi kamera di kanvas editor (T2c), react-konva, hanya klien: segiempat 4 titik bernomor, kisi 1 m atau
 * 10 m di bidang jalan, dan penggaris dua titik. Tidak menangani penunjuk (itu di `KanvasPenanda`).
 */

import { homografiKalibrasi, jangkauanTitikM, kisiBidang } from '@server/lalin/kalibrasi';
import type { KonfigKamera } from '@server/lalin/konfig';
import { useMemo } from 'react';
import { Circle, Label, Line, Tag, Text as TeksKonva } from 'react-konva';
import {
  type AlatKalibrasi,
  jarakPenggaris,
  type LangkahKisi,
  type P,
  teksJarak,
} from '~/lib/penanda/kalibrasi-editor';

export function GambarKalibrasi({
  konfig,
  titikKalibrasi,
  draft,
  alat,
  kisi,
  penggaris,
  L,
}: {
  konfig: KonfigKamera;
  /** Titik kalibrasi tersimpan (boleh sedang diseret), norm. */
  titikKalibrasi: readonly P[] | null;
  draft: readonly P[];
  alat: AlatKalibrasi;
  kisi: LangkahKisi;
  penggaris: readonly P[];
  L: (t: P) => [number, number];
}) {
  const ukuran = konfig.ukuranAcuan;
  const kal = konfig.kalibrasi;
  const kalTampil = useMemo(
    () =>
      kal && titikKalibrasi
        ? { ...kal, titik: titikKalibrasi.map((p) => [p[0], p[1]] as [number, number]) }
        : null,
    [kal, titikKalibrasi],
  );
  const h = useMemo(() => homografiKalibrasi(kalTampil, ukuran), [kalTampil, ukuran]);
  // Kisi melebar sampai zona antrean terjauh (dibatasi jarak andal dan jumlah garis).
  const garisKisi = useMemo(() => {
    if (!h || kisi <= 0) return [];
    const titikZona = konfig.kaki.flatMap((k) =>
      k.zonaAntrean.titik.map((p) => [p[0] * ukuran.lebar, p[1] * ukuran.tinggi] as const),
    );
    return kisiBidang(h, ukuran, kisi, jangkauanTitikM(h, titikZona));
  }, [h, kisi, ukuran, konfig.kaki]);
  const flat = (pts: readonly P[]) => pts.flatMap((t) => L(t));
  const titik = alat === 'klik' ? draft : (titikKalibrasi ?? []);
  const aktif = alat === 'klik' || alat === 'geser';

  return (
    <>
      {garisKisi.map((s, i) => (
        <Line
          // biome-ignore lint/suspicious/noArrayIndexKey: potongan kisi dihitung ulang tiap render, tanpa ID
          key={i}
          points={flat([s.a, s.b])}
          stroke={s.tebal ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.45)'}
          strokeWidth={s.tebal ? 1.5 : 1}
          listening={false}
        />
      ))}
      {titik.length >= 2 && (
        <Line
          points={flat(titik)}
          closed={titik.length === 4}
          stroke={aktif ? '#fcc419' : 'rgba(252, 196, 25, 0.55)'}
          strokeWidth={aktif ? 2 : 1.5}
          dash={alat === 'klik' ? [6, 4] : undefined}
          lineJoin="round"
          listening={false}
        />
      )}
      {titik.map((p, i) => {
        const [x, y] = L(p);
        return (
          <Label
            // biome-ignore lint/suspicious/noArrayIndexKey: empat titik berurutan tanpa ID
            key={i}
            x={x}
            y={y}
            listening={false}
          >
            <Tag
              fill="#fcc419"
              stroke="#212529"
              strokeWidth={1.5}
              cornerRadius={10}
              pointerDirection="none"
            />
            <TeksKonva
              text={String(i + 1)}
              fontStyle="bold"
              fontSize={12}
              fill="#212529"
              padding={4}
            />
          </Label>
        );
      })}
      {titik.length === 4 && alat !== 'klik' && kal && (
        <>
          <SisiTeks a={L(titik[0] as P)} b={L(titik[1] as P)} teks={`${kal.lebarM} m`} />
          <SisiTeks a={L(titik[1] as P)} b={L(titik[2] as P)} teks={`${kal.panjangM} m`} />
        </>
      )}
      {alat === 'penggaris' && penggaris.length > 0 && (
        <>
          {penggaris.length === 2 && (
            <>
              <Line points={flat(penggaris)} stroke="#74c0fc" strokeWidth={2} listening={false} />
              <SisiTeks
                a={L(penggaris[0] as P)}
                b={L(penggaris[1] as P)}
                teks={teksJarak(
                  jarakPenggaris(kalTampil, ukuran, penggaris[0] as P, penggaris[1] as P),
                )}
              />
            </>
          )}
          {penggaris.map((p, i) => {
            const [x, y] = L(p);
            return (
              <Circle
                // biome-ignore lint/suspicious/noArrayIndexKey: dua titik berurutan tanpa ID
                key={i}
                x={x}
                y={y}
                radius={5}
                fill="#74c0fc"
                stroke="#212529"
                strokeWidth={1.5}
                listening={false}
              />
            );
          })}
        </>
      )}
    </>
  );
}

function SisiTeks({ a, b, teks }: { a: [number, number]; b: [number, number]; teks: string }) {
  return (
    <Label x={(a[0] + b[0]) / 2} y={(a[1] + b[1]) / 2} listening={false}>
      <Tag fill="rgba(0, 0, 0, 0.7)" cornerRadius={3} />
      <TeksKonva text={teks} fontSize={11} fill="#ffffff" padding={3} />
    </Label>
  );
}
