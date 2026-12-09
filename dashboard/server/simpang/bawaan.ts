/** Repo simpang bawaan: kamera dianggap ada bila ada di daftar CCTV proses ini (berkas atau tambahan). */
import { layananCctv } from '../cctv/layanan';
import { RepoSimpang } from './repo';

let repo: RepoSimpang | null = null;

export function repoSimpang(): RepoSimpang {
  repo ??= new RepoSimpang({ kameraAda: (id) => layananCctv().daftar.cari(id) !== null });
  return repo;
}
