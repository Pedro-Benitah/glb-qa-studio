// Locates Blender and runs the bundled scripts headless.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const SCRIPTS = path.resolve(import.meta.dirname, '../blender');

const CANDIDATES = {
  win32: () => {
    const base = 'C:/Program Files/Blender Foundation';
    if (!fs.existsSync(base)) return [];
    return fs.readdirSync(base).sort().reverse().map((d) => path.join(base, d, 'blender.exe'));
  },
  darwin: () => ['/Applications/Blender.app/Contents/MacOS/Blender'],
  linux: () => ['/usr/bin/blender', '/snap/bin/blender', '/opt/blender/blender']
};

/** BLENDER_PATH, then `blender` on PATH, then the usual install folders. Returns null if none works. */
export function findBlender(env = process.env) {
  const tries = [env.BLENDER_PATH, 'blender', ...(CANDIDATES[process.platform]?.() ?? [])].filter(Boolean);
  for (const exe of tries) {
    const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 60000 });
    if (r.status === 0 && /Blender\s+\d/.test(r.stdout)) return { exe, version: r.stdout.match(/Blender\s+([\d.]+)/)[1] };
  }
  return null;
}

/** Runs one script from blender/ with `--flag value` arguments. Returns { status, stdout, stderr }. */
export function runScript(blender, script, flags = {}, { timeout = 15 * 60 * 1000 } = {}) {
  const args = ['-b', '--factory-startup', '--python-exit-code', '1', '-P', path.join(SCRIPTS, script), '--'];
  for (const [k, v] of Object.entries(flags)) {
    if (v === false || v == null) continue;
    args.push(`--${k}`);
    if (v !== true) args.push(String(v));
  }
  const r = spawnSync(blender.exe, args, { encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw r.error;
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
