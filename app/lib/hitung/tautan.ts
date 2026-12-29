/** Tautan ke tab Hitung manual (tanpa kamera: loader `/app/penanda` mengalihkan ke kamera klip). */
export const urlEditorHitung = (klip: string, kameraId?: string | null) => {
  const q = new URLSearchParams({ tab: 'hitung', klip });
  return `/app/penanda${kameraId ? `/${encodeURIComponent(kameraId)}` : ''}?${q.toString()}`;
};
