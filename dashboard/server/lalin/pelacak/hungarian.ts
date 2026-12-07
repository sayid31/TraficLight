/**
 * Penugasan linear (masalah assignment) dengan jalur tambah terpendek berpotensial (gaya Jonker-Volgenant /
 * Hungarian). Murni TypeScript, deterministik, mendukung matriks persegi panjang.
 */

/** Pasangan [indeksBaris, indeksKolom]. */
export type Pasangan = [number, number];

/**
 * Cari penugasan biaya total minimum. Setiap baris dan kolom dipakai paling banyak sekali; sebanyak
 * min(baris, kolom) pasangan dikembalikan. Hasil diurutkan menurut baris.
 */
export function penugasanOptimal(biaya: readonly (readonly number[])[]): Pasangan[] {
  const nBaris = biaya.length;
  if (nBaris === 0) return [];
  const nKolom = biaya[0]?.length ?? 0;
  if (nKolom === 0) return [];

  // Algoritma butuh baris <= kolom; bila tidak, transpose lalu balikkan hasilnya.
  const transpose = nBaris > nKolom;
  const n = transpose ? nKolom : nBaris;
  const m = transpose ? nBaris : nKolom;
  const c = (i: number, j: number): number => (transpose ? biaya[j]?.[i] : biaya[i]?.[j]) as number;

  // Indeks 1..n / 1..m; 0 dipakai sebagai sentinel.
  const u = new Float64Array(n + 1);
  const v = new Float64Array(m + 1);
  const p = new Int32Array(m + 1); // p[j] = baris yang memegang kolom j
  const way = new Int32Array(m + 1);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(m + 1).fill(Number.POSITIVE_INFINITY);
    const dipakai = new Uint8Array(m + 1);
    do {
      dipakai[j0] = 1;
      const i0 = p[j0] as number;
      let delta = Number.POSITIVE_INFINITY;
      let j1 = 0;
      for (let j = 1; j <= m; j++) {
        if (dipakai[j]) continue;
        const cur = c(i0 - 1, j - 1) - (u[i0] as number) - (v[j] as number);
        if (cur < (minv[j] as number)) {
          minv[j] = cur;
          way[j] = j0;
        }
        if ((minv[j] as number) < delta) {
          delta = minv[j] as number;
          j1 = j;
        }
      }
      for (let j = 0; j <= m; j++) {
        if (dipakai[j]) {
          const pj = p[j] as number;
          u[pj] = (u[pj] as number) + delta;
          v[j] = (v[j] as number) - delta;
        } else {
          minv[j] = (minv[j] as number) - delta;
        }
      }
      j0 = j1;
    } while ((p[j0] as number) !== 0);
    do {
      const j1 = way[j0] as number;
      p[j0] = p[j1] as number;
      j0 = j1;
    } while (j0 !== 0);
  }

  const hasil: Pasangan[] = [];
  for (let j = 1; j <= m; j++) {
    const i = p[j] as number;
    if (i === 0) continue;
    hasil.push(transpose ? [j - 1, i - 1] : [i - 1, j - 1]);
  }
  hasil.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hasil;
}

export interface HasilCocok {
  pasangan: Pasangan[];
  barisTakCocok: number[];
  kolomTakCocok: number[];
}

/**
 * Penugasan dengan ambang biaya, setara `lap.lapjv(biaya, extend_cost=True, cost_limit=ambang)` yang dipakai
 * ByteTrack/Ultralytics: baris/kolom boleh tidak dipasangkan dengan biaya ambang/2 masing-masing, jadi yang
 * diminimalkan adalah jumlah (biaya - ambang) atas pasangan sah (biaya <= ambang); pasangan > ambang dilarang.
 * Akibatnya SATU pasangan sangat bagus bisa mengalahkan DUA pasangan pas-pasan (bukan memaksimalkan jumlah
 * pasangan dulu). Kasus seri bisa berbeda urutan dengan lapjv.
 */
export function cocokkan(
  biaya: readonly (readonly number[])[],
  ambang: number,
  nBaris: number = biaya.length,
  nKolom: number = biaya[0]?.length ?? 0,
): HasilCocok {
  const pasangan: Pasangan[] = [];
  const barisPakai = new Uint8Array(nBaris);
  const kolomPakai = new Uint8Array(nKolom);
  if (nBaris > 0 && nKolom > 0) {
    // Pasangan terlarang berbiaya 0 = sama dengan tidak dipasangkan; pasangan sah bernilai biaya - ambang <= 0.
    const dibatasi = biaya.map((baris) => baris.map((x) => (x <= ambang ? x - ambang : 0)));
    for (const [i, j] of penugasanOptimal(dibatasi)) {
      if ((biaya[i]?.[j] as number) > ambang) continue;
      pasangan.push([i, j]);
      barisPakai[i] = 1;
      kolomPakai[j] = 1;
    }
  }
  const barisTakCocok: number[] = [];
  for (let i = 0; i < nBaris; i++) if (!barisPakai[i]) barisTakCocok.push(i);
  const kolomTakCocok: number[] = [];
  for (let j = 0; j < nKolom; j++) if (!kolomPakai[j]) kolomTakCocok.push(j);
  return { pasangan, barisTakCocok, kolomTakCocok };
}
