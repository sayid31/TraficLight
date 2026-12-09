/** Pembantu tes CCTV tambahan dan simpang: pengguna per peran, spy log, daftar CCTV sintetis (tanpa jaringan). */

import { spyOn } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api } from '../../server/api';
import { buatLayananCctv, gantiLayananCctv } from '../../server/cctv/layanan';
import { logger } from '../../server/logger';
import * as rolesMod from '../../server/roles';
import { buatPengguna, hapusPengguna, type PenggunaUji } from './sesi';

export const CACABAN = [
  'magelang-atcs-cctv-simpang-cacaban-timur',
  'magelang-atcs-cctv-simpang-cacaban-selatan',
  'magelang-atcs-cctv-simpang-cacaban-barat',
  'magelang-atcs-cctv-simpang-cacaban-ptz',
];

export function siapkanPengguna() {
  const dibuat: PenggunaUji[] = [];
  const superIds = new Set<string>();
  const roleSpy = spyOn(rolesMod, 'resolveUserRole').mockImplementation((async (u: {
    id: string;
    role?: string | null;
  }) => (superIds.has(u.id) ? 'super-admin' : (u.role ?? 'user'))) as never);
  return {
    async pengguna(peran: 'user' | 'admin' | 'super') {
      const p = await buatPengguna({ peran: peran === 'super' ? 'user' : peran });
      dibuat.push(p);
      if (peran === 'super') superIds.add(p.id);
      return p;
    },
    async bersihkan() {
      roleSpy.mockRestore();
      for (const p of dibuat) await hapusPengguna(p);
    },
  };
}

export function tangkapLog() {
  const semua: string[] = [];
  const spies = (['info', 'warn', 'error', 'debug'] as const).map((n) =>
    spyOn(logger, n).mockImplementation(((...a: unknown[]) => {
      semua.push(JSON.stringify(a));
    }) as never),
  );
  return {
    semua,
    pulihkan: () => {
      for (const s of spies) s.mockRestore();
    },
  };
}

/** Daftar CCTV sintetis: kamera berkas `ids` + CSV berisi alamat berpenanda unik (tidak boleh bocor). */
export function pasangDaftar(ids: string[], penanda: string) {
  const dir = mkdtempSync(join(tmpdir(), 'cctv-simpang-'));
  const csv = join(dir, 'urlcctv.csv');
  const pilihan = join(dir, 'cctv-pilihan.json');
  writeFileSync(
    csv,
    `kelompok,lokasi,no,id,nama,format,keterangan,url\n${ids
      .map(
        (id, i) => `ATCS,Kota,${i + 1},${id},${id},HLS,,https://${penanda}.example.org/${id}.m3u8`,
      )
      .join('\n')}\n`,
  );
  writeFileSync(
    pilihan,
    JSON.stringify({ kamera: ids.map((id) => ({ id, lokasi: 'Kota', nama: `Kamera ${id}` })) }),
  );
  gantiLayananCctv(buatLayananCctv({ jalurCsv: () => csv, jalurPilihan: () => pilihan }));
  return () => {
    gantiLayananCctv(null);
    rmSync(dir, { recursive: true, force: true });
  };
}

export async function panggilJson(
  method: string,
  jalur: string,
  cookie?: string,
  body?: unknown,
  mentah?: string,
): Promise<{ status: number; teks: string; json: Record<string, any> }> {
  const r = await api.handle(
    new Request(`http://localhost/api/app${jalur}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined || mentah !== undefined
          ? { 'content-type': 'application/json' }
          : {}),
      },
      ...(mentah !== undefined
        ? { body: mentah }
        : body !== undefined
          ? { body: JSON.stringify(body) }
          : {}),
    }),
  );
  const teks = await r.text();
  let json: Record<string, any> = {};
  try {
    json = JSON.parse(teks);
  } catch {
    // bukan JSON
  }
  return { status: r.status, teks, json };
}
