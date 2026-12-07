import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { decodePng, encodePng } from '../lib/png.mjs';
import { healthy } from './helpers.mjs';

test('encode → decode round-trips RGBA pixels exactly', () => {
  const img = healthy(37, 23, 9);
  const back = decodePng(encodePng(img));
  assert.equal(back.width, 37); assert.equal(back.height, 23);
  assert.deepEqual(Buffer.from(back.data), Buffer.from(img.data));
});

test('decodes every PNG filter type (sub, up, average, Paeth) and RGB without alpha', () => {
  // Hand-built 3×5 RGB image: one scanline per filter type 0..4, checked against the expected pixels.
  const W = 3, H = 5, rows = [];
  const want = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => [10 + 40 * x + y, 20 * y + x, 200 - 30 * x]));
  const flat = (y) => want[y].flat();
  for (let y = 0; y < H; y++) {
    const cur = flat(y), up = y ? flat(y - 1) : new Array(W * 3).fill(0); const out = [y];
    for (let i = 0; i < cur.length; i++) {
      const a = i >= 3 ? cur[i - 3] : 0, b = up[i], c = i >= 3 ? up[i - 3] : 0;
      const pred = [0, a, b, (a + b) >> 1, (() => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; })()][y];
      out.push((cur[i] - pred) & 0xff);
    }
    rows.push(...out);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const chunk = (k, body) => { const h = Buffer.alloc(8); h.writeUInt32BE(body.length); h.write(k, 4, 'latin1'); return Buffer.concat([h, body, Buffer.alloc(4)]); };
  const file = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
  const img = decodePng(file);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.deepEqual([...img.data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)], [...want[y][x], 255], `pixel ${x},${y}`);
});

test('rejects files that are not PNG', () => {
  assert.throws(() => decodePng(Buffer.from('GIF89a-not-a-png')), /not a PNG/);
});
