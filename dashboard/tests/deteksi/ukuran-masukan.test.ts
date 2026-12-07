/**
 * Ukuran masukan model dari env atau nama berkas (tanpa model).
 */
import { describe, expect, test } from 'bun:test';
import { ukuranMasukan } from '../../server/deteksi/pengelola-bawaan';

describe('ukuranMasukan', () => {
  test('bawaan 448x960 bila tanpa pola nama dan tanpa env', () => {
    expect(ukuranMasukan('')).toEqual({ tinggi: 448, lebar: 960 });
    expect(ukuranMasukan('/x/model-khusus.onnx')).toEqual({ tinggi: 448, lebar: 960 });
  });
  test('dibaca dari nama berkas, dengan atau tanpa -nms', () => {
    expect(ukuranMasukan('storage/model/yolo26s-576x1280-nms.onnx')).toEqual({
      tinggi: 576,
      lebar: 1280,
    });
    expect(ukuranMasukan('C:\\m\\yolo26s-448x960.onnx')).toEqual({ tinggi: 448, lebar: 960 });
  });
  test('env menang atas nama; env tak valid diabaikan', () => {
    expect(ukuranMasukan('a-576x1280.onnx', '640', '1280')).toEqual({ tinggi: 640, lebar: 1280 });
    expect(ukuranMasukan('a-576x1280.onnx', 'abc', '5')).toEqual({ tinggi: 576, lebar: 1280 });
    expect(ukuranMasukan('', '512', '')).toEqual({ tinggi: 512, lebar: 960 });
  });
});
