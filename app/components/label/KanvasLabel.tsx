/**
 * Kanvas label kotak (HANYA klien: react-konva; dimuat malas oleh EditorLabel). Lapisan: gambar frame (CSS
 * transform untuk zoom/geser), penanda kamera samar (tidak menangkap penunjuk), kotak label (Stage).
 * Penunjuk ditangani di pembungkus dengan pointer capture, diterjemahkan oleh fungsi murni `~/lib/label/kotak`.
 * Selama menyeret hanya tampilan lokal yang berubah; aksi ke induk dikirim SEKALI saat dilepas.
 * Satu jari/mouse = kotak baru/pilih/geser/ubah ukuran; dua jari = zoom + geser; Spasi atau tombol tengah = geser.
 */

import { Box, Text } from '@mantine/core';
import type { KonfigKamera } from '@server/lalin/konfig';
import type { Titik } from '@server/lalin/penanda/operasi';
import { type MutableRefObject, useEffect, useMemo, useRef, useState } from 'react';
import { Label, Layer, Rect, Stage, Tag, Text as TeksKonva } from 'react-konva';
import {
  cariSasaran,
  dariLayarP,
  geserKotak,
  geserPandang,
  jepit01,
  type KotakLabel,
  keLayarP,
  kotakBaruDariSeret,
  namaKelas,
  type Pandang,
  type Pegangan,
  type TitikN,
  TOLERANSI_MOUSE,
  TOLERANSI_SENTUH,
  titikPegangan,
  type UkuranPx,
  URUTAN_PEGANGAN,
  ubahUkuran,
  ukuranMinNorm,
  warnaKelas,
  zoomKe,
} from '~/lib/label/kotak';
import { cariUsulan, type Usulan } from '~/lib/label/pralabel';
import { daftarItem } from '~/lib/penanda/kanvas';
import { GambarItem } from '../penanda/GambarPenanda';

export interface PropsKanvasLabel {
  urlGambar: string;
  /** null = penanda tidak digambar. */
  konfig: KonfigKamera | null;
  kotak: KotakLabel[];
  terpilih: number | null;
  kelasAktif: number;
  bolehEdit: boolean;
  pandang: Pandang;
  onPandang(p: Pandang): void;
  /** true selama tombol Spasi ditahan (induk yang mendengar papan ketik). */
  spasiRef: MutableRefObject<boolean>;
  /** Ukuran gambar asli; sebelum dimuat dipakai `ukuranAwal`. */
  ukuranAwal: UkuranPx;
  onUkuranGambar(u: UkuranPx): void;
  onTambah(k: Omit<KotakLabel, 'id'>): void;
  onGanti(k: KotakLabel): void;
  onPilih(id: number | null): void;
  /** Usulan pra-label (putus-putus, belum jadi label). */
  usulan: Usulan[];
  usulanTerpilih: number | null;
  onPilihUsulan(id: number): void;
}

type Seret =
  | { jenis: 'baru'; a: TitikN; b: TitikN; moved: boolean }
  | { jenis: 'geser'; awal: KotakLabel; a: TitikN; b: TitikN; moved: boolean }
  | { jenis: 'ubah'; awal: KotakLabel; pegangan: Pegangan; a: TitikN; b: TitikN; moved: boolean };

const AMBANG_GERAK = 3;
const UKURAN_PEGANGAN = 9;

export default function KanvasLabel(props: PropsKanvasLabel) {
  const { urlGambar, konfig, kotak, terpilih, kelasAktif, bolehEdit, pandang, ukuranAwal } = props;
  const wadahRef = useRef<HTMLDivElement | null>(null);
  const [lebar, setLebar] = useState(640);
  const [asli, setAsli] = useState<UkuranPx>(ukuranAwal);
  const [gagal, setGagal] = useState(false);
  const [seret, setSeret] = useState<Seret | null>(null);
  const seretRef = useRef<Seret | null>(null);
  const ubahSeret = (s: Seret | null) => {
    seretRef.current = s;
    setSeret(s);
  };
  const penunjuk = useRef(new Map<number, [number, number]>());
  const geserRef = useRef<{ x: number; y: number; p0: Pandang } | null>(null);
  const cubitRef = useRef<{ jarak: number; cx: number; cy: number; p0: Pandang } | null>(null);
  const pandangRef = useRef(pandang);
  pandangRef.current = pandang;
  const abaikanSampaiLepas = useRef(false);

  const wadah: UkuranPx = { lebar, tinggi: Math.max(1, (lebar * asli.tinggi) / asli.lebar) };
  const wadahRefUkuran = useRef(wadah);
  wadahRefUkuran.current = wadah;
  const min = useMemo(() => ukuranMinNorm(asli), [asli]);

  useEffect(() => {
    const el = wadahRef.current;
    if (!el) return;
    setLebar(el.clientWidth || 640);
    const ro = new ResizeObserver(([e]) => {
      if (e) setLebar(Math.round(e.contentRect.width) || 640);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset hanya saat frame berganti
  useEffect(() => {
    setGagal(false);
    ubahSeret(null);
    penunjuk.current.clear();
  }, [urlGambar]);

  // Roda mouse = zoom di sekitar kursor (pendengar asli supaya bisa preventDefault).
  useEffect(() => {
    const el = wadahRef.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const faktor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      props.onPandang(
        zoomKe(
          pandangRef.current,
          faktor,
          e.clientX - r.left,
          e.clientY - r.top,
          wadahRefUkuran.current,
        ),
      );
    };
    el.addEventListener('wheel', h, { passive: false });
    return () => el.removeEventListener('wheel', h);
  });

  const posisi = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = (wadahRef.current as HTMLDivElement).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const keNorm = (p: [number, number]): TitikN => {
    const [nx, ny] = dariLayarP(pandang, p[0], p[1], wadah);
    return [jepit01(nx), jepit01(ny)];
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    const p = posisi(e);
    penunjuk.current.set(e.pointerId, p);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (penunjuk.current.size === 2) {
      // Dua jari: batalkan seretan, mulai zoom + geser.
      ubahSeret(null);
      geserRef.current = null;
      const [a, b] = [...penunjuk.current.values()] as [[number, number], [number, number]];
      cubitRef.current = {
        jarak: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])),
        cx: (a[0] + b[0]) / 2,
        cy: (a[1] + b[1]) / 2,
        p0: pandang,
      };
      abaikanSampaiLepas.current = true;
      return;
    }
    if (penunjuk.current.size > 2 || abaikanSampaiLepas.current) return;
    if (e.button === 1 || props.spasiRef.current) {
      geserRef.current = { x: p[0], y: p[1], p0: pandang };
      return;
    }
    const sasaran = cariSasaran(
      kotak,
      terpilih,
      p[0],
      p[1],
      pandang,
      wadah,
      e.pointerType === 'mouse' ? TOLERANSI_MOUSE : TOLERANSI_SENTUH,
    );
    const n = keNorm(p);
    if (!sasaran) {
      const u = cariUsulan(props.usulan, n[0], n[1]);
      if (u) {
        props.onPilihUsulan(u.id);
        return;
      }
    }
    if (sasaran) {
      const awal = kotak.find((k) => k.id === sasaran.id) as KotakLabel;
      props.onPilih(sasaran.id);
      if (!bolehEdit) return;
      if (sasaran.tipe === 'pegangan')
        ubahSeret({ jenis: 'ubah', awal, pegangan: sasaran.pegangan, a: n, b: n, moved: false });
      else ubahSeret({ jenis: 'geser', awal, a: n, b: n, moved: false });
      return;
    }
    if (!bolehEdit) {
      props.onPilih(null);
      return;
    }
    ubahSeret({ jenis: 'baru', a: n, b: n, moved: false });
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = posisi(e);
    if (!penunjuk.current.has(e.pointerId)) return;
    penunjuk.current.set(e.pointerId, p);
    const c = cubitRef.current;
    if (c && penunjuk.current.size >= 2) {
      const [a, b] = [...penunjuk.current.values()] as [[number, number], [number, number]];
      const jarak = Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1]));
      const cx = (a[0] + b[0]) / 2;
      const cy = (a[1] + b[1]) / 2;
      const zoom = zoomKe(c.p0, jarak / c.jarak, c.cx, c.cy, wadah);
      props.onPandang(geserPandang(zoom, cx - c.cx, cy - c.cy, wadah));
      return;
    }
    const g = geserRef.current;
    if (g) {
      props.onPandang(geserPandang(g.p0, p[0] - g.x, p[1] - g.y, wadah));
      return;
    }
    const s = seretRef.current;
    if (!s) return;
    const b = keNorm(p);
    const [ax, ay] = keLayarP(pandang, s.a, wadah);
    ubahSeret({
      ...s,
      b,
      moved: s.moved || Math.hypot(p[0] - ax, p[1] - ay) > AMBANG_GERAK,
    } as Seret);
  };

  const akhiri = (e: React.PointerEvent<HTMLDivElement>, kirim: boolean) => {
    penunjuk.current.delete(e.pointerId);
    if (penunjuk.current.size < 2) cubitRef.current = null;
    if (penunjuk.current.size === 0) abaikanSampaiLepas.current = false;
    geserRef.current = null;
    const s = seretRef.current;
    ubahSeret(null);
    if (!kirim || !s) return;
    if (s.jenis === 'baru') {
      const k = s.moved ? kotakBaruDariSeret(0, kelasAktif, s.a, s.b, min) : null;
      if (k) {
        const { id: _id, ...tanpaId } = k;
        props.onTambah(tanpaId);
      } else props.onPilih(null);
    } else if (s.moved) {
      if (s.jenis === 'geser') props.onGanti(geserKotak(s.awal, s.b[0] - s.a[0], s.b[1] - s.a[1]));
      else props.onGanti(ubahUkuran(s.awal, s.pegangan, s.b, min));
    }
  };

  // Kotak yang ditampilkan: kotak asli, dengan pratinjau seretan.
  const tampil: KotakLabel[] = useMemo(() => {
    if (!seret?.moved) return kotak;
    if (seret.jenis === 'geser')
      return kotak.map((k) =>
        k.id === seret.awal.id
          ? geserKotak(seret.awal, seret.b[0] - seret.a[0], seret.b[1] - seret.a[1])
          : k,
      );
    if (seret.jenis === 'ubah')
      return kotak.map((k) =>
        k.id === seret.awal.id ? ubahUkuran(seret.awal, seret.pegangan, seret.b, min) : k,
      );
    return kotak;
  }, [kotak, seret, min]);

  const L = (t: Titik): [number, number] => keLayarP(pandang, t, wadah);
  const datar = (pts: readonly Titik[]) => pts.flatMap((t) => L(t));
  const items = useMemo(() => (konfig ? daftarItem(konfig) : []), [konfig]);
  const sel = tampil.find((k) => k.id === terpilih);
  const kursor = props.spasiRef.current
    ? 'grab'
    : bolehEdit
      ? seret?.jenis === 'baru'
        ? 'crosshair'
        : 'crosshair'
      : 'default';

  return (
    <Box
      ref={wadahRef}
      role="img"
      aria-label="Kanvas label kotak kendaraan. Seret di area kosong untuk membuat kotak."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => akhiri(e, true)}
      onPointerCancel={(e) => akhiri(e, false)}
      style={{
        position: 'relative',
        width: '100%',
        height: wadah.tinggi,
        background: 'var(--mantine-color-dark-8)',
        overflow: 'hidden',
        touchAction: 'none',
        cursor: kursor,
        userSelect: 'none',
      }}
    >
      {!gagal && (
        <img
          src={urlGambar}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
            if (w > 0 && h > 0) {
              setAsli({ lebar: w, tinggi: h });
              props.onUkuranGambar({ lebar: w, tinggi: h });
            }
          }}
          onError={() => setGagal(true)}
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            width: wadah.lebar,
            height: wadah.tinggi,
            transformOrigin: '0 0',
            transform: `translate(${pandang.fx * wadah.lebar}px, ${pandang.fy * wadah.tinggi}px) scale(${pandang.skala})`,
            pointerEvents: 'none',
          }}
        />
      )}
      {gagal && (
        <Text c="dimmed" size="sm" ta="center" p="md" style={{ position: 'absolute', inset: 0 }}>
          Gambar frame gagal dimuat.
        </Text>
      )}
      <Stage
        width={wadah.lebar}
        height={wadah.tinggi}
        listening={false}
        style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
      >
        {konfig && (
          <Layer listening={false} opacity={0.35}>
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
        )}
        <Layer listening={false}>
          {tampil.map((k) => {
            const [x1, y1] = L([k.x1, k.y1]);
            const [x2, y2] = L([k.x2, k.y2]);
            const warna = warnaKelas(k.kelas);
            const pilih = k.id === terpilih;
            return (
              <Rect
                key={k.id}
                x={x1}
                y={y1}
                width={x2 - x1}
                height={y2 - y1}
                stroke={warna}
                strokeWidth={pilih ? 3 : 2}
                fill={pilih ? `${warna}33` : `${warna}14`}
              />
            );
          })}
          {tampil.map((k) => {
            const [x1, y1] = L([k.x1, k.y1]);
            return (
              <Label key={`t${k.id}`} x={x1} y={Math.max(0, y1 - 15)}>
                <Tag fill={warnaKelas(k.kelas)} opacity={0.85} />
                <TeksKonva text={namaKelas(k.kelas)} fontSize={10} padding={2} fill="#000000" />
              </Label>
            );
          })}
          {props.usulan.map((u) => {
            const [x1, y1] = L([u.x1, u.y1]);
            const [x2, y2] = L([u.x2, u.y2]);
            const pilih = u.id === props.usulanTerpilih;
            return (
              <Rect
                key={`u${u.id}`}
                x={x1}
                y={y1}
                width={x2 - x1}
                height={y2 - y1}
                stroke={warnaKelas(u.kelas)}
                strokeWidth={pilih ? 3 : 2}
                dash={[8, 5]}
                fill={pilih ? `${warnaKelas(u.kelas)}33` : undefined}
              />
            );
          })}
          {props.usulan.map((u) => {
            const [x1, y1] = L([u.x1, u.y1]);
            return (
              <Label key={`ut${u.id}`} x={x1} y={Math.max(0, y1 - 15)}>
                <Tag fill="#ffffff" opacity={0.85} stroke={warnaKelas(u.kelas)} />
                <TeksKonva
                  text={`? ${namaKelas(u.kelas)} ${Math.round(u.skor * 100)}%`}
                  fontSize={10}
                  padding={2}
                  fill="#000000"
                />
              </Label>
            );
          })}
          {seret?.jenis === 'baru' && seret.moved && (
            <Rect
              x={L(seret.a)[0]}
              y={L(seret.a)[1]}
              width={L(seret.b)[0] - L(seret.a)[0]}
              height={L(seret.b)[1] - L(seret.a)[1]}
              stroke={warnaKelas(kelasAktif)}
              strokeWidth={2}
              dash={[6, 4]}
            />
          )}
          {bolehEdit &&
            sel &&
            URUTAN_PEGANGAN.map((p) => {
              const [hx, hy] = L(titikPegangan(sel, p) as unknown as Titik);
              return (
                <Rect
                  key={p}
                  x={hx - UKURAN_PEGANGAN / 2}
                  y={hy - UKURAN_PEGANGAN / 2}
                  width={UKURAN_PEGANGAN}
                  height={UKURAN_PEGANGAN}
                  fill="#ffffff"
                  stroke={warnaKelas(sel.kelas)}
                  strokeWidth={2}
                />
              );
            })}
        </Layer>
      </Stage>
    </Box>
  );
}
