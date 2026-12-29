import { Tabs } from '@mantine/core';
import { pageTitle } from '@server/brand';
import { statusAcuan } from '@server/cctv/acuan';
import { requireAnyRole } from '@server/guard';
import { bacaMetaFrame } from '@server/latih/frame';
import { dirLatih, jalurKlip } from '@server/latih/jalur';
import { namaKlipSah } from '@server/latih/nama';
import { bacaMeta } from '@server/latih/rekam';
import { adaFrame } from '@server/penanda/frame';
import { KAMERA_ID_RE, riwayat, versiAktif } from '@server/penanda/layanan';
import { ROLES } from '@server/permissions';
import { useState } from 'react';
import { redirect, useSearchParams } from 'react-router';
import { EditorHitung } from '~/components/hitung/EditorHitung';
import { PemilihKlipHitung } from '~/components/hitung/PemilihKlipHitung';
import { EditorLabel } from '~/components/label/EditorLabel';
import { PemilihKlip } from '~/components/label/PemilihKlip';
import { EditorPenanda } from '~/components/penanda/EditorPenanda';
import { KAMERA_UJI } from '~/lib/penanda/kanvas';
import type { Route } from './+types/penanda';

export function meta() {
  return [{ title: pageTitle('Editor penanda') }];
}

/** Kamera yang bisa dipilih di editor. E1: hanya klip uji (gambar acuan dari `riset/asset/clip_60s.mp4`). */
const PILIHAN = [{ value: KAMERA_UJI, label: 'Klip uji (clip_60s.mp4)' }];

export async function loader({ request, params }: Route.LoaderArgs) {
  // Hanya super-admin (admin dan user dialihkan ke /app). Penegakan sebenarnya juga di setiap endpoint.
  await requireAnyRole(request, [ROLES.SUPER_ADMIN]);
  const kameraId = params.id ?? KAMERA_UJI;
  if (!KAMERA_ID_RE.test(kameraId)) {
    throw new Response('Kamera tidak ditemukan.', { status: 404, statusText: 'Not Found' });
  }
  // Tab Label/Hitung: klip menentukan kamera. Bila beda dari `:id`, alihkan ke kamera klip.
  const url = new URL(request.url);
  const tabParam = url.searchParams.get('tab');
  const tab = tabParam === 'label' ? 'label' : tabParam === 'hitung' ? 'hitung' : 'penanda';
  const klipParam = url.searchParams.get('klip');
  const klip = klipParam && namaKlipSah(klipParam) ? klipParam : null;
  if ((tab === 'label' || tab === 'hitung') && klip) {
    let kameraKlip: string | null | undefined = null;
    try {
      kameraKlip =
        tab === 'hitung'
          ? bacaMeta(jalurKlip(dirLatih(), klip).json)?.kameraId
          : bacaMetaFrame(dirLatih(), klip)?.kameraId;
    } catch {
      // meta tidak terbaca: jangan jatuhkan halaman (500); tampilkan editor apa adanya
    }
    if (kameraKlip && kameraKlip !== kameraId && KAMERA_ID_RE.test(kameraKlip)) {
      throw redirect(`/app/penanda/${encodeURIComponent(kameraKlip)}${url.search}`);
    }
  }
  const pilihan = PILIHAN.some((p) => p.value === kameraId)
    ? PILIHAN
    : [...PILIHAN, { value: kameraId, label: kameraId }];
  const frameAda = adaFrame(kameraId);
  const acuan = frameAda ? statusAcuan(kameraId) : null;
  return {
    tab,
    klip,
    klipTidakSah: (tab === 'label' || tab === 'hitung') && !!klipParam && !klip,
    frameAwal: (url.searchParams.get('frame') ?? '').slice(0, 120) || null,
    kameraId,
    pilihan,
    versi: versiAktif(kameraId),
    riwayat: riwayat(kameraId),
    adaFrame: frameAda,
    // Ukuran gambar acuan sekarang (null bila belum ada / tidak terbaca): dasar konfigurasi baru dan peringatan.
    ukuranAcuan:
      acuan?.ada && acuan.lebar && acuan.tinggi
        ? { lebar: acuan.lebar, tinggi: acuan.tinggi }
        : null,
  };
}

/** Pindah frame di tab Label hanya mengubah query `frame`: loader tidak perlu dijalankan ulang. */
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formMethod,
  defaultShouldRevalidate,
}: {
  currentUrl: URL;
  nextUrl: URL;
  formMethod?: string;
  defaultShouldRevalidate: boolean;
}) {
  // Revalidasi eksplisit (kirim form atau URL sama persis) tetap mengikuti bawaan.
  if (formMethod || currentUrl.href === nextUrl.href) return defaultShouldRevalidate;
  if (currentUrl.pathname === nextUrl.pathname) {
    const a = new URLSearchParams(currentUrl.search);
    const b = new URLSearchParams(nextUrl.search);
    a.delete('frame');
    b.delete('frame');
    if (a.toString() === b.toString()) return false;
  }
  return defaultShouldRevalidate;
}

export default function HalamanEditorPenanda({ loaderData }: Route.ComponentProps) {
  const [params, setParams] = useSearchParams();
  const [penandaKotor, setPenandaKotor] = useState(false);
  const {
    tab,
    klip,
    klipTidakSah,
    frameAwal,
    kameraId,
    pilihan,
    versi,
    riwayat: daftarRiwayat,
    adaFrame: frameAda,
    ukuranAcuan,
  } = loaderData;
  const ubahTab = (v: string | null) => {
    const p = new URLSearchParams(params);
    p.set('tab', v === 'label' || v === 'hitung' ? v : 'penanda');
    // Pindah tab = navigasi: bila penanda belum disimpan, penjaga navigasi EditorPenanda meminta konfirmasi.
    setParams(p);
  };
  const pilihKlip = (k: string) => {
    const p = new URLSearchParams(params);
    p.set('tab', 'label');
    p.set('klip', k);
    p.delete('frame');
    setParams(p);
  };
  const pilihKlipHitung = (k: string) => {
    const p = new URLSearchParams(params);
    p.set('tab', 'hitung');
    p.set('klip', k);
    p.delete('frame');
    setParams(p);
  };
  const gantiKlipHitung = () => {
    const p = new URLSearchParams(params);
    p.delete('klip');
    setParams(p);
  };
  const editorPenanda = (
    <EditorPenanda
      onKotor={setPenandaKotor}
      // Berganti kamera = editor baru (state reducer tidak boleh terbawa).
      key={`${kameraId}:${versi?.nomor ?? 0}:${ukuranAcuan?.lebar ?? 0}x${ukuranAcuan?.tinggi ?? 0}`}
      ukuranAcuan={ukuranAcuan}
      kameraId={kameraId}
      versiAwal={versi}
      riwayatAwal={daftarRiwayat}
      adaFrame={frameAda}
      pilihan={pilihan}
    />
  );
  return (
    <Tabs value={tab} onChange={ubahTab} keepMounted={false} maw={1400} w="100%">
      <Tabs.List px={{ base: 'sm', md: 'md' }} pt="xs">
        <Tabs.Tab value="penanda">Penanda{penandaKotor ? ' ●' : ''}</Tabs.Tab>
        <Tabs.Tab value="label">Label</Tabs.Tab>
        <Tabs.Tab value="hitung">Hitung manual</Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="penanda">{editorPenanda}</Tabs.Panel>
      <Tabs.Panel value="label" p={{ base: 'sm', md: 'md' }}>
        {klip ? (
          <EditorLabel
            key={klip}
            klip={klip}
            konfig={versi?.konfig ?? null}
            frameAwal={frameAwal}
          />
        ) : (
          <PemilihKlip tidakSah={klipTidakSah} onPilih={pilihKlip} />
        )}
      </Tabs.Panel>
      <Tabs.Panel value="hitung" p={{ base: 'sm', md: 'md' }}>
        {klip ? (
          <EditorHitung
            key={klip}
            klip={klip}
            konfig={versi?.konfig ?? null}
            onGantiKlip={gantiKlipHitung}
          />
        ) : (
          <PemilihKlipHitung tidakSah={klipTidakSah} onPilih={pilihKlipHitung} />
        )}
      </Tabs.Panel>
    </Tabs>
  );
}
