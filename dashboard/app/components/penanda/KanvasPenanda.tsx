/**
 * Kanvas editor penanda (HANYA klien: memakai konva/react-konva; dimuat malas oleh EditorPenanda setelah mount).
 * Tiga lapis: (1) gambar acuan, (2) KanvasKotak (kosong di E1), (3) Stage react-konva untuk penanda.
 * Penunjuk (mouse/sentuh/pena) ditangani di elemen pembungkus dengan pointer capture, lalu diterjemahkan oleh
 * fungsi murni di `~/lib/penanda/kanvas` (hit-test, pratinjau seretan). Konva hanya menggambar. Selama menyeret,
 * hanya tampilan lokal yang berubah; aksi ke reducer dikirim SEKALI saat dilepas (satu seretan = satu undo).
 */

import { Box, Text } from '@mantine/core';
import type { KonfigKamera } from '@server/lalin/konfig';
import type { Rujukan, Titik } from '@server/lalin/penanda/operasi';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Layer, Line, Stage } from 'react-konva';
import {
  type AlatKalibrasi,
  type LangkahKisi,
  type P as TitikKal,
  titikKalibrasiTerdekat,
} from '~/lib/penanda/kalibrasi-editor';
import {
  type Alat,
  cariItem,
  cariSasaran,
  daftarItem,
  dariLayar,
  deskripsiKanvas,
  type JenisGambar,
  jarak,
  keLayar,
  type Sasaran,
  type Seret,
  type Titik2,
  TOLERANSI_MOUSE,
  TOLERANSI_SENTUH,
  terapkanSeret,
  titikGambarTetap,
  ukuranLayarDari,
} from '~/lib/penanda/kanvas';
import { GambarKalibrasi } from './GambarKalibrasi';
import { GambarMistar } from './GambarMistar';
import { GambarItem } from './GambarPenanda';
import { KanvasKotak } from './KanvasKotak';

/** Alat kalibrasi kamera (T2c): klik empat sudut, seret titik, penggaris, kisi. */
export interface PropsKalibrasiKanvas {
  alat: AlatKalibrasi;
  draft: readonly TitikKal[];
  kisi: LangkahKisi;
  penggaris: readonly TitikKal[];
  onKlik(titik: TitikKal): void;
  onGeser(indeks: number, ke: TitikKal): void;
}

export interface PropsKanvas {
  konfig: KonfigKamera;
  urlGambar: string | null;
  terpilih: Rujukan | null;
  titikTerpilih: number | null;
  bolehEdit: boolean;
  alat: Alat;
  /** Titik gambar yang sedang dibuat (norm), dikontrol induk. */
  gambar: Titik2[];
  onGambar(titik: Titik2[]): void;
  /** Mistar (T2b): kaki yang mistarnya aktif; klik kanvas dikirim ke `onKlikMistar` (norm), bukan memilih/menggambar. */
  mistarKakiId?: string | null;
  onKlikMistar?(titik: Titik2): void;
  kalibrasi?: PropsKalibrasiKanvas;
  onSelesaiGambar(jenis: JenisGambar, titik: Titik2[]): void;
  onPilih(rujukan: Rujukan | null, indeksTitik: number | null): void;
  onGeserTitik(rujukan: Rujukan, indeks: number, ke: Titik): void;
  onGeserPenanda(rujukan: Rujukan, dx: number, dy: number): void;
  onTambahTitik(rujukan: Rujukan, indeksSisi: number): void;
}

type SeretLokal = {
  sasaran: Extract<Sasaran, { tipe: 'titik' | 'tepi' }>;
  awal: Titik2;
  kini: Titik2;
  bergerak: boolean;
};

const AMBANG_GERAK = 3;

/** Seretan lokal -> aksi seret (null bila belum bergerak melewati ambang). */
function seretDari(s: SeretLokal | null, layar: { lebar: number; tinggi: number }): Seret | null {
  if (!s?.bergerak) return null;
  const { sasaran, awal, kini } = s;
  const dx = (kini[0] - awal[0]) / layar.lebar;
  const dy = (kini[1] - awal[1]) / layar.tinggi;
  const rujukan = sasaran.item.rujukan as Rujukan;
  if (sasaran.tipe === 'tepi') return { tipe: 'tepi', rujukan, dx, dy };
  const asal = sasaran.item.titik[sasaran.indeks] as Titik;
  return { tipe: 'titik', rujukan, indeks: sasaran.indeks, ke: [asal[0] + dx, asal[1] + dy] };
}

export default function KanvasPenanda(props: PropsKanvas) {
  const { konfig, urlGambar, terpilih, titikTerpilih, bolehEdit, alat, gambar } = props;
  const wadah = useRef<HTMLDivElement | null>(null);
  const [lebar, setLebar] = useState(640);
  const [seret, setSeret] = useState<SeretLokal | null>(null);
  const seretRef = useRef<SeretLokal | null>(null);
  const ubahSeret = (s: SeretLokal | null) => {
    seretRef.current = s;
    setSeret(s);
  };
  // Seretan titik kalibrasi (layar): hanya tampilan lokal, aksi dikirim sekali saat dilepas.
  const [seretKal, setSeretKal] = useState<{ indeks: number; awal: Titik2; kini: Titik2 } | null>(
    null,
  );
  const seretKalRef = useRef<typeof seretKal>(null);
  const ubahSeretKal = (s: typeof seretKal) => {
    seretKalRef.current = s;
    setSeretKal(s);
  };
  const [kursor, setKursor] = useState<Titik2 | null>(null);
  const [kursorCss, setKursorCss] = useState('default');
  const [gambarGagal, setGambarGagal] = useState(false);

  useEffect(() => {
    const el = wadah.current;
    if (!el) return;
    setLebar(el.clientWidth || 640);
    const ro = new ResizeObserver(([e]) => {
      if (e) setLebar(Math.round(e.contentRect.width) || 640);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Ganti gambar atau alat -> reset keadaan sementara.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset hanya saat sumber/alat berubah
  useEffect(() => {
    seretRef.current = null;
    setSeret(null);
    setKursor(null);
  }, [alat, bolehEdit]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset penanda galat saat URL berganti
  useEffect(() => {
    setGambarGagal(false);
  }, [urlGambar]);

  const layar = useMemo(
    () => ukuranLayarDari(lebar, konfig.ukuranAcuan),
    [lebar, konfig.ukuranAcuan],
  );

  const seretAktif: Seret | null = useMemo(() => seretDari(seret, layar), [seret, layar]);

  const konfigSeret = useMemo(() => terapkanSeret(konfig, seretAktif), [konfig, seretAktif]);
  const kalTitikTampil: readonly TitikKal[] | null = useMemo(() => {
    const t = konfig.kalibrasi?.titik;
    if (!t) return null;
    if (!seretKal) return t as readonly TitikKal[];
    const ke = dariLayar(seretKal.kini[0], seretKal.kini[1], layar);
    return t.map((p, i) => (i === seretKal.indeks ? ke : p)) as readonly TitikKal[];
  }, [konfig.kalibrasi, seretKal, layar]);
  const konfigTampil = useMemo(
    () =>
      konfigSeret.kalibrasi && kalTitikTampil
        ? {
            ...konfigSeret,
            kalibrasi: {
              ...konfigSeret.kalibrasi,
              titik: kalTitikTampil.map((p) => [p[0], p[1]] as [number, number]),
            },
          }
        : konfigSeret,
    [konfigSeret, kalTitikTampil],
  );
  const items = useMemo(() => daftarItem(konfigTampil), [konfigTampil]);
  const itemTerpilih = cariItem(items, terpilih);
  const menggambar = bolehEdit && alat !== 'pilih';

  const posisi = (e: { clientX: number; clientY: number }): Titik2 => {
    const r = (wadah.current as HTMLDivElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  const cari = (p: Titik2, jenisPenunjuk: string) =>
    cariSasaran(daftarItem(konfig), p, layar, {
      terpilih,
      bolehEdit,
      toleransi: jenisPenunjuk === 'mouse' ? TOLERANSI_MOUSE : TOLERANSI_SENTUH,
    });

  const tanganiGambar = (p: Titik2) => {
    const jenis = alat as JenisGambar;
    const n = dariLayar(p[0], p[1], layar);
    const tetap = titikGambarTetap(jenis);
    const dekat = (q: Titik2) => jarak(keLayar(q, layar), p) <= TOLERANSI_MOUSE;
    const jml = gambar.length;
    if (
      tetap === null &&
      jml > 0 &&
      (dekat(gambar[jml - 1] as Titik2) || (jml >= 3 && dekat(gambar[0] as Titik2)))
    ) {
      if (jml >= 3) props.onSelesaiGambar(jenis, gambar);
      return;
    }
    const baru = [...gambar, n];
    if (tetap !== null && baru.length === tetap) props.onSelesaiGambar(jenis, baru);
    else props.onGambar(baru);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const p = posisi(e);
    const kb = props.kalibrasi;
    // Penggaris boleh di mode lihat; klik 4 titik hanya di mode edit.
    if (kb && (kb.alat === 'penggaris' || (bolehEdit && kb.alat === 'klik'))) {
      kb.onKlik(dariLayar(p[0], p[1], layar));
      return;
    }
    if (bolehEdit && kb?.alat === 'geser' && konfig.kalibrasi) {
      const indeks = titikKalibrasiTerdekat(
        konfig.kalibrasi.titik as readonly TitikKal[],
        (q) => keLayar(q, layar),
        p,
        e.pointerType === 'mouse' ? TOLERANSI_MOUSE : TOLERANSI_SENTUH,
      );
      if (indeks >= 0) {
        e.currentTarget.setPointerCapture(e.pointerId);
        ubahSeretKal({ indeks, awal: p, kini: p });
        return;
      }
    }
    if (bolehEdit && props.mistarKakiId) {
      props.onKlikMistar?.(dariLayar(p[0], p[1], layar));
      return;
    }
    if (menggambar) {
      tanganiGambar(p);
      return;
    }
    const sasaran = cari(p, e.pointerType);
    if (!sasaran) {
      props.onPilih(null, null);
      return;
    }
    const rujukan = sasaran.item.rujukan as Rujukan;
    if (sasaran.tipe === 'tengahSisi') {
      props.onTambahTitik(rujukan, sasaran.indeksSisi);
      return;
    }
    props.onPilih(rujukan, sasaran.tipe === 'titik' ? sasaran.indeks : null);
    if (
      bolehEdit &&
      !sasaran.item.bacaSaja &&
      (sasaran.tipe === 'titik' || sasaran.tipe === 'tepi')
    ) {
      e.currentTarget.setPointerCapture(e.pointerId);
      ubahSeret({ sasaran, awal: p, kini: p, bergerak: false });
    }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = posisi(e);
    const sk = seretKalRef.current;
    if (sk) {
      ubahSeretKal({ ...sk, kini: p });
      return;
    }
    const s = seretRef.current;
    if (s) {
      ubahSeret({ ...s, kini: p, bergerak: s.bergerak || jarak(s.awal, p) > AMBANG_GERAK });
      return;
    }
    if (menggambar) {
      setKursor(dariLayar(p[0], p[1], layar));
      return;
    }
    if (e.pointerType !== 'mouse') return;
    const hit = cari(p, 'mouse');
    const css = !hit
      ? 'default'
      : hit.tipe === 'titik'
        ? 'grab'
        : hit.tipe === 'tengahSisi'
          ? 'cell'
          : hit.tipe === 'tepi' && bolehEdit && !hit.item.bacaSaja
            ? 'move'
            : 'pointer';
    if (css !== kursorCss) setKursorCss(css);
  };

  // Sumber kebenaran seretan = ref (diperbarui sinkron). `seret` (state) hanya untuk menggambar ulang;
  // saat dilepas, hasil akhir dihitung dari ref supaya tidak bergantung pada render yang mungkin tertunda.
  const akhiriSeret = (kirim: boolean) => {
    const sk = seretKalRef.current;
    if (sk) {
      ubahSeretKal(null);
      if (kirim && jarak(sk.awal, sk.kini) > AMBANG_GERAK)
        props.kalibrasi?.onGeser(sk.indeks, dariLayar(sk.kini[0], sk.kini[1], layar));
      return;
    }
    const s = seretRef.current;
    ubahSeret(null);
    if (!kirim || !s?.bergerak) return;
    const a = seretDari(s, layar);
    if (!a) return;
    if (a.tipe === 'titik') props.onGeserTitik(a.rujukan, a.indeks, a.ke);
    else props.onGeserPenanda(a.rujukan, a.dx, a.dy);
  };

  const L = (t: Titik) => keLayar(t, layar);
  const datar = (pts: readonly Titik[]) => pts.flatMap((t) => L(t));
  const cssKursor =
    menggambar ||
    (bolehEdit && props.mistarKakiId) ||
    props.kalibrasi?.alat === 'penggaris' ||
    (bolehEdit && props.kalibrasi?.alat === 'klik')
      ? 'crosshair'
      : seretKal || seret?.bergerak
        ? 'grabbing'
        : kursorCss;

  return (
    <Box
      ref={wadah}
      role="img"
      aria-label={`${deskripsiKanvas(konfig)} Gunakan daftar penanda di samping untuk mengubah lewat papan ketik.`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => akhiriSeret(true)}
      onPointerCancel={() => akhiriSeret(false)}
      onPointerLeave={() => setKursor(null)}
      style={{
        position: 'relative',
        width: '100%',
        aspectRatio: `${konfig.ukuranAcuan.lebar} / ${konfig.ukuranAcuan.tinggi}`,
        background: 'var(--mantine-color-dark-8)',
        overflow: 'hidden',
        touchAction: bolehEdit ? 'none' : 'pan-y',
        cursor: cssKursor,
        userSelect: 'none',
      }}
    >
      {urlGambar && !gambarGagal && (
        <img
          src={urlGambar}
          alt=""
          draggable={false}
          onError={() => setGambarGagal(true)}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          }}
        />
      )}
      {(!urlGambar || gambarGagal) && (
        <Text c="dimmed" size="sm" ta="center" p="md" style={{ position: 'absolute', inset: 0 }}>
          {gambarGagal ? 'Gambar acuan gagal dimuat.' : 'Gambar acuan belum ada.'}
        </Text>
      )}
      <KanvasKotak layar={layar} />
      <Stage
        width={layar.lebar}
        height={layar.tinggi}
        listening={false}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        <Layer listening={false}>
          {items.map((item) => (
            <GambarItem
              key={item.kunci}
              item={item}
              acuan={konfig.ukuranAcuan}
              pilih={itemTerpilih?.kunci === item.kunci}
              datar={datar}
              L={L}
              bolehEdit={bolehEdit}
              titikTerpilih={itemTerpilih?.kunci === item.kunci ? titikTerpilih : null}
            />
          ))}
          <GambarMistar
            konfig={konfigTampil}
            L={L}
            aktifKakiId={bolehEdit ? props.mistarKakiId : null}
          />
          {props.kalibrasi && (
            <GambarKalibrasi
              konfig={konfigTampil}
              titikKalibrasi={kalTitikTampil}
              draft={props.kalibrasi.draft}
              alat={props.kalibrasi.alat}
              kisi={props.kalibrasi.kisi}
              penggaris={props.kalibrasi.penggaris}
              L={L}
            />
          )}
          {menggambar && gambar.length > 0 && (
            <>
              <Line
                points={datar([...gambar, ...(kursor ? [kursor] : [])])}
                stroke="#fcc419"
                strokeWidth={2}
                dash={[6, 4]}
                lineJoin="round"
              />
              {gambar.map((t, i) => {
                const [x, y] = L(t);
                return (
                  <Circle
                    // biome-ignore lint/suspicious/noArrayIndexKey: titik gambar berurutan tanpa ID
                    key={i}
                    x={x}
                    y={y}
                    radius={i === 0 ? 8 : 5}
                    fill="#fcc419"
                    stroke="#212529"
                    strokeWidth={1.5}
                  />
                );
              })}
            </>
          )}
        </Layer>
      </Stage>
    </Box>
  );
}
