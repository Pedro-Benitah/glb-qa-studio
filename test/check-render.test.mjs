import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measure, judge } from '../lib/check-render.mjs';
import { image, healthy, background } from './helpers.mjs';

const verdict = (img) => judge(measure(img));

test('a shaded object on the studio background is OK', () => {
  const v = verdict(healthy()); assert.equal(v.status, 'OK', JSON.stringify(v));
});
test('an almost black frame fails', () => {
  const v = verdict(image(80, 80, (x, y) => [3 + (x % 5), 3, 4 + (y % 3), 255]));
  assert.equal(v.status, 'FAIL'); assert.ok(v.fails.some((f) => f.includes('black')));
});
test('a frame with only background fails as empty', () => {
  const v = verdict(image(80, 80, () => background));
  assert.equal(v.status, 'FAIL'); assert.ok(v.fails.some((f) => f.includes('empty')));
});
test('a blown-out frame fails', () => {
  const v = verdict(image(100, 100, (x, y) => (Math.hypot(x - 50, y - 50) < 35 ? [255, 255, 255, 255] : background)));
  assert.equal(v.status, 'FAIL'); assert.ok(v.fails.some((f) => f.includes('blown out')));
});
test('an object cut by the left and right edges warns about cropping', () => {
  const v = verdict(healthy(120, 160, 90));
  assert.equal(v.status, 'WARN'); assert.ok(v.warnings.some((w) => w.includes('cropped')), JSON.stringify(v));
});
test('touching only the bottom edge is fine (the floor)', () => {
  const v = verdict(healthy(120, 160, 40, 60, 140));
  assert.equal(v.status, 'OK', JSON.stringify(v));
});
test('transparent background: the object is measured against alpha', () => {
  const m = measure(image(60, 60, (x, y) => (Math.hypot(x - 30, y - 30) < 15 ? [80 + 8 * (x - 15), 120, 40, 255] : [0, 0, 0, 0])));
  assert.ok(m.transparent > 0.7 && m.object > 0.1, JSON.stringify(m));
  assert.equal(judge(m).status, 'OK');
});
