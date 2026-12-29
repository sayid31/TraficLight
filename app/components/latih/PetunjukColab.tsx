import { Alert, List, Text } from '@mantine/core';

/** Petunjuk singkat melatih di Colab (ringkasan `latih/PANDUAN.md`; ikuti panduan itu untuk rincian). */
export function PetunjukColab() {
  return (
    <Alert color="blue" variant="light" title="Melatih di Google Colab">
      <List type="ordered" size="sm" spacing={4}>
        <List.Item>
          Unduh <b>dataset.zip</b> dari panel di atas (setelah dataset dibuat).
        </List.Item>
        <List.Item>
          Unggah zip itu ke Google Drive, di folder <code>latih</code> (buat bila belum ada).
        </List.Item>
        <List.Item>
          Unggah notebook <code>latih\colab_finetune.ipynb</code> ke Colab (File &gt; Upload
          notebook). Pilih Runtime &gt; Change runtime type &gt; <b>T4 GPU</b>; tanpa GPU, jangan
          lanjut.
        </List.Item>
        <List.Item>Jalankan sel dari atas ke bawah dan izinkan akses Drive.</List.Item>
        <List.Item>
          Setelah selesai, unduh <code>best.pt</code> (dan berkas hasil lain) dari folder hasil di
          Drive ke komputer ini.
        </List.Item>
      </List>
      <Text size="xs" mt="xs">
        <b>Privasi:</b> foto CCTV keluar dari komputer ini ke Google Drive dan Colab. Tutup wajah
        dan plat dulu, dan hapus dari Drive setelah selesai bila perlu. <b>Lisensi:</b> Ultralytics
        AGPL-3.0, jadi model hasil latih (<code>best.pt</code>) juga AGPL-3.0. Lisensi foto CCTV
        mengikuti syarat pemda (belum dicek).
      </Text>
      <Text size="xs" c="dimmed" mt="xs">
        Rincian dan catatan ada di <code>latih\PANDUAN.md</code>. Alur Colab ini belum diuji sampai
        akhir.
      </Text>
    </Alert>
  );
}
