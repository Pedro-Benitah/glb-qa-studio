// Numeric sanity check of a rendered image, before anyone looks at it: catches black, blown-out, flat,
// empty and cropped renders. It does not judge the content: a render of the wrong model passes.
import fs from 'node:fs';
import { decodePng } from './png.mjs';

export const THRESHOLDS = {
  blackMean: 0.04,       // mean luminance below this (and mostly opaque) → FAIL
  flatStdDev: 0.015,     // luminance standard deviation below this → FAIL
  emptyObject: 0.005,    // fewer than 0.5 % of pixels differ from the background → FAIL
  blownFail: 0.06,       // more than 6 % pure white → FAIL
  blownWarn: 0.015,      // more than 1.5 % pure white → WARN
  backgroundDistance: 0.1
};

/** Measures an RGBA image. Background = per-row mean of the left and right border pixels (tolerates vertical gradients). */
export function measure({ width: W, height: H, data: d }) {
  const rowBg = [];
  for (let y = 0; y < H; y++) { const a = y * W * 4, z = (y * W + W - 1) * 4; rowBg.push([0, 1, 2, 3].map((k) => (d[a + k] + d[z + k]) / 2)); }
  let sum = 0, sum2 = 0, black = 0, blown = 0, object = 0, transparent = 0, x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, a = d[i + 3];
    if (a === 0) { transparent++; continue; }
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b; sum += l; sum2 += l * l;
    if (l < 0.03) black++;
    if (r > 0.985 && g > 0.985 && b > 0.985) blown++;
    const bg = rowBg[y]; const dist = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]) / 255 + Math.abs(a - bg[3]) / 255;
    if (dist > THRESHOLDS.backgroundDistance) { object++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const n = W * H, visible = Math.max(1, n - transparent); const mean = sum / visible;
  const round = (v, k = 4) => Number(v.toFixed(k));
  return {
    width: W, height: H, mean: round(mean, 3), stdDev: round(Math.sqrt(Math.max(0, sum2 / visible - mean * mean)), 3),
    black: round(black / visible), blown: round(blown / visible), object: round(object / n), transparent: round(transparent / n, 3),
    box: object ? [x0, y0, x1, y1] : null,
    edges: object ? ['top', 'bottom', 'left', 'right'].filter((_, k) => [y0 <= 1, y1 >= H - 2, x0 <= 1, x1 >= W - 2][k]) : []
  };
}

/** Turns measurements into a verdict: OK, WARN or FAIL, with reasons. */
export function judge(m) {
  const fails = [], warnings = [];
  if (m.mean < THRESHOLDS.blackMean && m.transparent < 0.5) fails.push('almost entirely black');
  if (m.stdDev < THRESHOLDS.flatStdDev) fails.push('flat (no variation)');
  if (m.object < THRESHOLDS.emptyObject) fails.push('empty (nothing differs from the background)');
  if (m.blown > THRESHOLDS.blownFail) fails.push(`blown out (${(m.blown * 100).toFixed(1)} % pure white)`);
  else if (m.blown > THRESHOLDS.blownWarn) warnings.push(`blown-out areas (${(m.blown * 100).toFixed(1)} %)`);
  const sides = m.edges.filter((e) => e !== 'bottom'); // the bottom edge is usually the floor
  if (sides.length >= 2) warnings.push(`object touches ${sides.join(' and ')} (possibly cropped)`);
  else if (sides.length) warnings.push(`object touches the ${sides[0]} edge`);
  if (m.object > 0.9) warnings.push('object fills almost the whole frame (background not found, or zoomed in too far)');
  return { status: fails.length ? 'FAIL' : warnings.length ? 'WARN' : 'OK', fails, warnings };
}

export function checkRender(file) {
  const m = measure(decodePng(fs.readFileSync(file)));
  return { file, ...m, ...judge(m) };
}
