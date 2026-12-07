import { Button, FileInput, Stack, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState } from 'react';
import { FiUpload } from 'react-icons/fi';
import { teksUkuran } from '~/lib/latih/api';
import { type StatusTugasModel, unggahModel } from '~/lib/latih/model-api';
import {
  BATAS_BERKAS_BYTE,
  BATAS_CATATAN,
  periksaBerkasModel,
  pesanGalatModel,
} from '~/lib/latih/model-format';

/** Unggah model ONNX (dari notebook Colab). Pemeriksaan penuh dilakukan server sebagai tugas latar. */
export function UnggahModel({
  nonaktif,
  alasan,
  onMulai,
}: {
  nonaktif: boolean;
  alasan?: string;
  onMulai: (t: StatusTugasModel) => void;
}) {
  const [berkas, setBerkas] = useState<File | null>(null);
  const [catatan, setCatatan] = useState('');
  const [kirim, setKirim] = useState(false);
  const galatBerkas = berkas ? periksaBerkasModel(berkas) : null;

  const unggah = async () => {
    if (!berkas || galatBerkas) return;
    setKirim(true);
    try {
      const t = await unggahModel(berkas, catatan);
      setBerkas(null);
      setCatatan('');
      onMulai(t);
    } catch (e) {
      notifications.show({ color: 'red', title: 'Unggah gagal', message: pesanGalatModel(e) });
    } finally {
      setKirim(false);
    }
  };

  return (
    <Stack gap="xs" data-testid="unggah-model">
      <FileInput
        label="Berkas model (.onnx)"
        description={`Unggah berkas .onnx dari notebook Colab (nama berakhiran -nms.onnx; kepala mentah [1, 4+kelas, N]). Ekspor e2e/NMS-di-dalam-model ([1,300,6]) ditolak. Maksimal ${teksUkuran(BATAS_BERKAS_BYTE)}.`}
        placeholder="Pilih berkas .onnx"
        accept=".onnx"
        value={berkas}
        onChange={setBerkas}
        clearable
        disabled={nonaktif || kirim}
        error={galatBerkas}
        leftSection={<FiUpload />}
      />
      <Textarea
        label="Catatan (opsional)"
        placeholder="mis. hasil latih 4 Des, 7 kelas"
        value={catatan}
        onChange={(e) => setCatatan(e.currentTarget.value)}
        maxLength={BATAS_CATATAN}
        autosize
        minRows={1}
        maxRows={3}
        disabled={nonaktif || kirim}
      />
      <Text size="xs" c="dimmed">
        Banding butuh minimal dua model.
      </Text>
      {alasan ? (
        <Text size="xs" c="dimmed">
          {alasan}
        </Text>
      ) : null}
      <Button
        w={{ base: '100%', sm: 'fit-content' }}
        leftSection={<FiUpload />}
        loading={kirim}
        disabled={nonaktif || !berkas || galatBerkas !== null}
        onClick={() => void unggah()}
      >
        Unggah dan periksa
      </Button>
    </Stack>
  );
}
