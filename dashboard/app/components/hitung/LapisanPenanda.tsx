/** Lapisan penanda hanya-tampil di atas video (react-konva; dimuat malas). Tidak menangkap penunjuk. */
import type { KonfigKamera } from '@server/lalin/konfig';
import type { Titik } from '@server/lalin/penanda/operasi';
import { useMemo } from 'react';
import { Layer, Stage } from 'react-konva';
import { daftarItem, keLayar } from '~/lib/penanda/kanvas';
import { GambarItem } from '../penanda/GambarPenanda';

export default function LapisanPenanda({
  konfig,
  lebar,
  tinggi,
}: {
  konfig: KonfigKamera;
  lebar: number;
  tinggi: number;
}) {
  const items = useMemo(() => daftarItem(konfig), [konfig]);
  const u = { lebar, tinggi };
  const L = (t: Titik): [number, number] => keLayar(t, u);
  const datar = (pts: readonly Titik[]) => pts.flatMap((t) => L(t));
  return (
    <Stage
      width={lebar}
      height={tinggi}
      listening={false}
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <Layer listening={false} opacity={0.6}>
        {items.map((item) => (
          <GambarItem
            key={item.kunci}
            item={item}
            acuan={konfig.ukuranAcuan}
            pilih={false}
            datar={datar}
            L={L}
            bolehEdit={false}
            titikTerpilih={null}
          />
        ))}
      </Layer>
    </Stage>
  );
}
