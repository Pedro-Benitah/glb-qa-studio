// Synthetic images for the checker tests: no fixtures on disk, every case is described in code.
import { encodePng } from '../lib/png.mjs';

export function image(width, height, paint) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4);
  return { width, height, data };
}
export const background = [223, 230, 234, 255];
/** A shaded disc on the studio background: what a healthy render looks like. */
export const healthy = (w = 120, h = 160, r = 40, cx = w / 2, cy = h / 2) => image(w, h, (x, y) => {
  const d = Math.hypot(x - cx, y - cy); if (d > r) return background;
  const shade = 60 + Math.round(140 * (1 - d / r)); return [shade, Math.round(shade * 0.7), 40, 255];
});
export const png = (img) => encodePng(img);
