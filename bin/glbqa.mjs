#!/usr/bin/env node
// glbqa: headless Blender + Chrome tools for checking GLB models and their renders.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findBlender, runScript } from '../lib/blender.mjs';
import { checkRender } from '../lib/check-render.mjs';
import { contactSheet, findChrome, listImages } from '../lib/contact-sheet.mjs';
import { listGlbs, runPipeline } from '../lib/pipeline.mjs';

const HELP = `glbqa: check GLB models and their renders

Usage
  glbqa run <glb|folder>... -o <out> [--views 30,-35] [--samples 64] [--width 800] [--height 1000]
                                     [--background dfe6ea] [--fail-on warnings]
  glbqa audit <glb|folder>... [--report <folder>] [--fail-on warnings]
  glbqa render <glb> -o <png> [--width] [--height] [--samples] [--azimuth] [--elevation] [--zoom] [--background] [--device cpu]
  glbqa check <png|folder>... [--json]
  glbqa sheet -o <png> <image|folder>... [--columns 4] [--width 1800]
  glbqa sheet -o <png> --compare <folderA> <folderB>
  glbqa doctor

Environment: BLENDER_PATH and CHROME_PATH override auto-detection.
Exit codes: 0 ok · 1 a check failed · 2 bad usage or missing tool.`;

const RENDER_FLAGS = ['width', 'height', 'samples', 'azimuth', 'elevation', 'zoom', 'fov', 'background', 'exposure', 'device', 'glass-prefix', 'outline-prefix'];
const options = {
  output: { type: 'string', short: 'o' }, report: { type: 'string' }, json: { type: 'boolean' }, 'fail-on': { type: 'string' }, views: { type: 'string' },
  compare: { type: 'boolean' }, columns: { type: 'string' }, help: { type: 'boolean', short: 'h' }, 'no-floor': { type: 'boolean' },
  ...Object.fromEntries(RENDER_FLAGS.map((k) => [k, { type: 'string' }]))
};

function fail(msg, code = 2) { console.error(msg); process.exit(code); }
function needBlender() {
  const b = findBlender();
  if (!b) fail('Blender not found. Install Blender 5.x or set BLENDER_PATH.');
  return b;
}
const renderFlags = (v) => ({ ...Object.fromEntries(RENDER_FLAGS.filter((k) => v[k] != null).map((k) => [k, v[k]])), 'no-floor': v['no-floor'] || false });

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help' || command === '-h') { console.log(HELP); return 0; }
  let parsed;
  try { parsed = parseArgs({ args: rest, options, allowPositionals: true, strict: true }); } catch (e) { fail(`${e.message}\n\n${HELP}`); }
  const { values: v, positionals: pos } = parsed;
  if (v.help) { console.log(HELP); return 0; }

  switch (command) {
    case 'doctor': {
      const b = findBlender(); const c = findChrome();
      console.log(`node     ${process.version}`);
      console.log(`blender  ${b ? `${b.version} (${b.exe})` : 'not found: set BLENDER_PATH (needed by run, audit, render)'}`);
      console.log(`chrome   ${c ?? 'not found: set CHROME_PATH (needed by sheet; run skips the sheet)'}`);
      return b ? 0 : 2;
    }
    case 'audit': {
      if (!pos.length) fail('audit: give at least one .glb or folder');
      const b = needBlender(); let flagged = 0;
      if (v.report) fs.mkdirSync(v.report, { recursive: true });
      for (const f of listGlbs(pos)) {
        const json = v.report ? path.join(v.report, path.basename(f).replace(/\.(glb|gltf)$/i, '.audit.json')) : undefined;
        const r = runScript(b, 'audit_glb.py', { input: f, json, 'fail-on': v['fail-on'] });
        process.stdout.write(r.stdout.split('\n').filter((l) => /^(AUDIT| {2})/.test(l)).join('\n') + '\n');
        if (r.status === 3) flagged++; else if (r.status !== 0) fail(`audit failed for ${f}:\n${r.stdout}${r.stderr}`, 1);
      }
      return flagged ? 1 : 0;
    }
    case 'render': {
      if (pos.length !== 1 || !v.output) fail('render: give one .glb and -o <png>');
      const r = runScript(needBlender(), 'render_glb.py', { input: pos[0], output: v.output, ...renderFlags(v) });
      if (r.status !== 0) fail(`render failed:\n${r.stdout.slice(-2000)}${r.stderr.slice(-2000)}`, 1);
      const c = checkRender(v.output);
      console.log(`${c.status} ${path.resolve(v.output)}${[...c.fails, ...c.warnings].length ? `  → ${[...c.fails, ...c.warnings].join('; ')}` : ''}`);
      return c.status === 'FAIL' ? 1 : 0;
    }
    case 'check': {
      if (!pos.length) fail('check: give at least one .png or folder');
      const results = pos.flatMap(listImages).filter((f) => /\.png$/i.test(f)).map(checkRender);
      if (v.json) console.log(JSON.stringify(results, null, 2));
      else for (const r of results) console.log(`${r.status.padEnd(4)} ${path.basename(r.file)}  lum ${r.mean} ±${r.stdDev}  object ${(r.object * 100).toFixed(1)}%  blown ${(r.blown * 100).toFixed(2)}%${[...r.fails, ...r.warnings].length ? `  → ${[...r.fails, ...r.warnings].join('; ')}` : ''}`);
      return results.some((r) => r.status === 'FAIL') ? 1 : 0;
    }
    case 'sheet': {
      if (!v.output) fail('sheet: -o <png> is required');
      const out = v.compare
        ? await contactSheet({ compare: [pos[0], pos[1]], names: pos.slice(2), output: v.output, width: Number(v.width ?? 1800) })
        : await contactSheet({ images: pos, output: v.output, columns: v.columns && Number(v.columns), width: Number(v.width ?? 1800) });
      console.log(`sheet: ${out}`);
      return 0;
    }
    case 'run': {
      if (!pos.length || !v.output) fail('run: give .glb files or folders and -o <out>');
      const views = (v.views ?? '30,-35').split(',').map(Number);
      const { report, failed } = await runPipeline({ blender: needBlender(), inputs: pos, output: v.output, views,
        render: { samples: 64, width: 800, height: 1000, ...renderFlags(v) }, failOn: v['fail-on'] });
      const s = report.summary;
      console.log(`\n${s.models} models · ${s.auditWarnings} with audit warnings · ${s.renderFailures} failed renders → ${path.resolve(v.output, 'report.md')}`);
      return failed ? 1 : 0;
    }
    default:
      fail(`unknown command "${command}"\n\n${HELP}`);
  }
}

main().then((code) => process.exit(code ?? 0), (e) => fail(`error: ${e.message}`, 1));
