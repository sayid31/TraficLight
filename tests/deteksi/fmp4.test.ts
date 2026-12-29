/**
 * Logika murni mode `mse`: pemisah fMP4 (init/fragmen), jumlah sampel, kodek/MIME, pemilihan mode, argumen ffmpeg,
 * pembaca `showinfo`, dan jaminan bahwa alamat sumber hanya ada di argumen ffmpeg A (bukan B/C).
 */
import { describe, expect, test } from 'bun:test';
import { argsDeteksi, argsEncode, argsHulu, parseShowinfo } from '../../server/deteksi/aliran-mse';
import {
  hitungSampel,
  kodekDariInit,
  kodekDariStderr,
  mimeDariInit,
  PemisahFmp4,
  perluEncodeUlang,
  pilihModeVideo,
} from '../../server/deteksi/fmp4';

const enc = new TextEncoder();
const u32 = (n: number) =>
  new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
function gabung(...b: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(b.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of b) {
    out.set(x, o);
    o += x.length;
  }
  return out;
}
const kotak = (tipe: string, ...isi: Uint8Array[]) => {
  const p = gabung(...isi);
  return gabung(u32(8 + p.length), enc.encode(tipe), p);
};

const ftyp = kotak('ftyp', enc.encode('isom'), u32(512), enc.encode('isomiso2avc1mp41'));
const avcC = kotak('avcC', new Uint8Array([1, 0x64, 0x00, 0x1f, 0xff]));
const moov = kotak('moov', kotak('trak', kotak('stsd', enc.encode('avc1'), avcC)));
const init = gabung(ftyp, moov);

function fragmen(sampel: number, ukuranMdat = 20): Uint8Array {
  const trun = kotak('trun', u32(0x000001), u32(sampel));
  const moof = kotak(
    'moof',
    kotak('mfhd', u32(0), u32(1)),
    kotak('traf', kotak('tfhd', u32(0)), trun),
  );
  return gabung(moof, kotak('mdat', new Uint8Array(ukuranMdat).fill(7)));
}

describe('PemisahFmp4', () => {
  const aliran = gabung(
    init,
    fragmen(3),
    kotak('free', new Uint8Array(4)),
    fragmen(5, 100),
    fragmen(1),
  );

  test('init (ftyp+moov) lalu fragmen (moof+mdat), kotak lain dibuang', () => {
    const h = new PemisahFmp4().push(aliran);
    expect(h.init).toEqual(init);
    expect(h.fragmen.map(hitungSampel)).toEqual([3, 5, 1]);
    expect(h.fragmen[0]).toEqual(fragmen(3));
  });

  test('hasil sama untuk pemotongan byte sembarang (satu byte, acak)', () => {
    for (const ukuran of [1, 3, 7, 64]) {
      const p = new PemisahFmp4();
      let inisial: Uint8Array | null = null;
      const frag: Uint8Array[] = [];
      for (let i = 0; i < aliran.length; i += ukuran) {
        const h = p.push(aliran.slice(i, i + ukuran));
        if (h.init) inisial = h.init;
        frag.push(...h.fragmen);
      }
      expect(inisial).toEqual(init);
      expect(frag.map(hitungSampel)).toEqual([3, 5, 1]);
      expect(p.tertahan).toBe(0);
    }
  });

  test('kotak belum lengkap ditahan; ukuran tak masuk akal ditolak', () => {
    const p = new PemisahFmp4();
    const f = fragmen(2);
    expect(p.push(f.slice(0, f.length - 1)).fragmen).toHaveLength(0);
    expect(p.tertahan).toBeGreaterThan(0);
    expect(p.push(f.slice(f.length - 1)).fragmen).toHaveLength(1);
    expect(() => new PemisahFmp4().push(gabung(u32(3), enc.encode('abcd')))).toThrow();
    expect(() => new PemisahFmp4().push(gabung(u32(0x7fffffff), enc.encode('mdat')))).toThrow();
  });
});

describe('kodek dan mode', () => {
  test('MIME dari avcC dan kodek dari entri sampel', () => {
    expect(mimeDariInit(init)).toBe('video/mp4; codecs="avc1.64001f"');
    expect(kodekDariInit(init)).toBe('h264');
    expect(mimeDariInit(gabung(ftyp, kotak('moov')))).toBeNull();
    expect(kodekDariInit(gabung(ftyp, kotak('moov', kotak('hvcC', new Uint8Array(4)))))).toBe(
      'hevc',
    );
    expect(kodekDariInit(gabung(ftyp, kotak('moov', enc.encode('mp4v'))))).toBe('lain');
  });

  test('kodek dari stderr ffmpeg', () => {
    expect(kodekDariStderr('  Stream #0:0: Video: h264 (High), yuv420p, 1280x720, 25 fps')).toBe(
      'h264',
    );
    expect(kodekDariStderr('  Stream #0:0: Video: hevc (Main), yuv420p, 1920x1080')).toBe('hevc');
    expect(kodekDariStderr('  Stream #0:0: Video: mpeg4 (Simple Profile), yuv420p')).toBe('lain');
    expect(kodekDariStderr('tidak ada aliran')).toBeNull();
  });

  test('encode ulang hanya bila bukan H.264 atau ada area privasi', () => {
    expect(perluEncodeUlang('h264', null)).toBe(false);
    expect(perluEncodeUlang('h264', "drawbox=x='iw*0.1'")).toBe(true);
    expect(perluEncodeUlang('hevc', null)).toBe(true);
    expect(perluEncodeUlang('lain', null)).toBe(true);
    expect(perluEncodeUlang(null, null)).toBe(true);
  });

  test('pilihan mode: jpeg bila browser tak mendukung atau dipaksa server', () => {
    expect(pilihModeVideo(true, null)).toBe('mse');
    expect(pilihModeVideo(false, null)).toBe('jpeg');
    expect(pilihModeVideo(true, 'jpeg')).toBe('jpeg');
  });
});

describe('argumen ffmpeg', () => {
  const url = 'https://kamera-uji-4d2b.invalid/hidup/kunci-5566.m3u8?token=zz9988';
  const dasar = { fpsMaks: 5, filterPrivasi: null, lebar: 1280, tinggi: 574 };

  test('A: salin video tanpa audio, fMP4 ke stdout, laju asli; HLS hanya protokol jaringan', () => {
    const a = argsHulu({ ...dasar, sumber: url, jenis: 'hls' });
    expect(a).toContain('-re');
    expect(a.join(' ')).toContain('-c:v copy');
    expect(a).toContain('-an');
    expect(a.join(' ')).toContain('frag_keyframe+empty_moov+default_base_moof');
    expect(a.at(-1)).toBe('pipe:1');
    expect(a).toContain('-protocol_whitelist');
    expect(a).not.toContain('-stream_loop');
    const b = argsHulu({ ...dasar, sumber: 'klip.mp4', jenis: 'berkas' });
    expect(b.join(' ')).toContain('-stream_loop -1');
    expect(b).not.toContain('-protocol_whitelist');
  });

  test('B dan C membaca stdin: alamat sumber TIDAK ada di argumen mereka', () => {
    for (const a of [argsDeteksi(dasar), argsEncode(dasar)]) {
      expect(a).toContain('pipe:0');
      expect(a.join(' ')).not.toContain('kamera-uji-4d2b');
      expect(a.join(' ')).not.toContain('kunci-5566');
    }
    expect(argsHulu({ ...dasar, sumber: url, jenis: 'hls' }).join(' ')).toContain(url);
  });

  test('B: select per waktu (pts asli), showinfo, rgb24; C: libx264 ultrafast + filter privasi + ukuran genap', () => {
    const b = argsDeteksi({ fpsMaks: 4 }).join(' ');
    expect(b).toContain('-copyts');
    expect(b).toContain('select=');
    expect(b).toContain('0.2500');
    expect(b).toContain('showinfo');
    expect(b).toContain('rgb24');
    // dekoder tanpa penundaan thread-frame (hasil deteksi tidak boleh terlambat dari video)
    expect(b).toContain('-threads 1');
    expect(b).toContain('-flags low_delay');
    expect(b.indexOf('-threads 1')).toBeLessThan(b.indexOf('-i pipe:0'));
    const c = argsEncode({
      filterPrivasi: "drawbox=x='iw*0.1':color=black:t=fill",
      lebar: 1281,
      tinggi: 574,
    }).join(' ');
    expect(c).toContain('libx264');
    expect(c).toContain('ultrafast');
    expect(c).toContain('drawbox');
    expect(c).toContain('scale=trunc(iw/2)*2');
    expect(argsEncode({ filterPrivasi: null, lebar: 1280, tinggi: 574 }).join(' ')).not.toContain(
      '-vf',
    );
  });

  test('parseShowinfo membaca n dan pts_time', () => {
    const baris =
      '[Parsed_showinfo_1 @ 000001] n:   7 pts:  23040 pts_time:1.5360 duration:512 fmt:rgb24 pos:0';
    expect(parseShowinfo(baris)).toEqual({ n: 7, pts: 1.536 });
    expect(parseShowinfo('Stream #0:0: Video: h264')).toBeNull();
  });
});
