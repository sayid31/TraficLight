/** Pra-label (C4): minta usulan kotak ke server untuk frame aktif. Usulan tidak pernah menulis label. */
import { notifications } from '@mantine/notifications';
import { type Dispatch, useCallback, useRef, useState } from 'react';
import { CONF_BAWAAN, jepitConf, responsBasi, usulanDariApi } from '~/lib/label/pralabel';
import type { AksiLabel } from '~/lib/label/reducer';
import { GalatLatihApi, pralabelFrame } from '~/lib/latih/api';

export function usePralabel(klip: string, frame: string | null, dispatch: Dispatch<AksiLabel>) {
  const [conf, setConfMentah] = useState(CONF_BAWAAN);
  const [memuat, setMemuat] = useState(false);
  const idUsulan = useRef(1);
  const kini = useRef({ klip, frame });
  kini.current = { klip, frame };
  const sibuk = useRef(false);

  const setConf = useCallback((n: number) => setConfMentah(jepitConf(n)), []);

  const jalankan = useCallback(async () => {
    const nama = frame;
    if (!nama || sibuk.current) return;
    sibuk.current = true;
    setMemuat(true);
    try {
      const r = await pralabelFrame(klip, nama, conf);
      if (responsBasi({ klip, frame: nama }, kini.current)) return; // klip/frame sudah berganti: usulan basi
      const usulan = usulanDariApi(r.kotak, idUsulan.current);
      idUsulan.current += r.kotak.length + 1;
      dispatch({ tipe: 'usulan', usulan });
      notifications.show({
        color: 'teal',
        message: `${usulan.length} usulan (${Math.round(r.inferMs)} ms). Periksa lalu terima atau buang.`,
      });
    } catch (e) {
      notifications.show({
        color: 'red',
        title: 'Pra-label gagal',
        message: e instanceof GalatLatihApi ? e.message : 'Pra-label gagal. Coba lagi.',
      });
    } finally {
      sibuk.current = false;
      setMemuat(false);
    }
  }, [klip, frame, conf, dispatch]);

  return { conf, setConf, memuat, jalankan };
}
