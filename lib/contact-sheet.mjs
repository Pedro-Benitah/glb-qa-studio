// Contact sheets: a captioned grid of images, or A/B pairs side by side, rendered as one PNG by headless Chrome.
import fs from 'node:fs';
import path from 'node:path';

const IMAGE = /\.(png|jpe?g|webp)$/i;
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

export const findChrome = () => CHROME.find((c) => c && fs.existsSync(c)) ?? null;
export const listImages = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => IMAGE.test(f)).sort().map((f) => path.join(p, f)) : [p]);
const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const mime = (f) => (/\.png$/i.test(f) ? 'image/png' : /\.webp$/i.test(f) ? 'image/webp' : 'image/jpeg');
const figure = (file, caption) => `<figure><img src="data:${mime(file)};base64,${fs.readFileSync(file).toString('base64')}"><figcaption>${escapeHtml(caption)}</figcaption></figure>`;

/**
 * @param {object} o
 * @param {string[]} [o.images]        files or folders for a grid
 * @param {[string, string]} [o.compare] two folders: each row shows the same file name from A and B
 * @param {string} o.output            PNG path
 * @param {number} [o.columns] @param {number} [o.width]
 */
export async function contactSheet({ images = [], compare, names = [], output, columns, width = 1800 }) {
  const chrome = findChrome();
  if (!chrome) throw new Error('Chrome not found: set CHROME_PATH');
  let html, cols;
  if (compare) {
    const [a, b] = compare;
    const common = names.length ? names : fs.readdirSync(a).filter((f) => IMAGE.test(f) && fs.existsSync(path.join(b, f))).sort();
    if (!common.length) throw new Error('no file name in common between the two folders');
    html = common.map((n) => figure(path.join(a, n), `A · ${path.basename(a)}/${n}`) + figure(path.join(b, n), `B · ${path.basename(b)}/${n}`)).join('');
    cols = 2;
  } else {
    const files = images.flatMap(listImages);
    if (!files.length) throw new Error('no images found');
    html = files.map((f) => figure(f, path.basename(f))).join('');
    cols = columns || Math.min(4, files.length);
  }
  const { default: puppeteer } = await import('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width, height: 600 });
    await page.setContent(`<style>body{margin:0;background:#111;color:#ccc;font:13px system-ui,sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px}figure{margin:0}img{width:100%;display:block}figcaption{padding:2px 4px}</style>${html}`, { waitUntil: 'load' });
    fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
    await page.screenshot({ path: output, fullPage: true });
  } finally {
    await browser.close();
  }
  return path.resolve(output);
}
