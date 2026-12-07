// Integration: the real Blender scripts on fixtures with known defects. Skipped when Blender is not installed.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findBlender, runScript } from '../lib/blender.mjs';
import { checkRender } from '../lib/check-render.mjs';
import { runPipeline } from '../lib/pipeline.mjs';

const blender = findBlender();
const skip = blender ? false : 'Blender not found (set BLENDER_PATH)';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glbqa-blender-'));
const fx = (n) => path.join(dir, 'fixtures', `${n}.glb`);
const audit = (n) => {
  const json = path.join(dir, `${n}.json`); const r = runScript(blender, 'audit_glb.py', { input: fx(n), json });
  assert.equal(r.status, 0, r.stdout + r.stderr); return JSON.parse(fs.readFileSync(json, 'utf8'));
};

before(() => {
  if (!blender) return;
  const r = runScript(blender, 'make_fixtures.py', { output: path.join(dir, 'fixtures') });
  assert.equal(r.status, 0, r.stdout + r.stderr);
});

test('audit: clean model has no warnings', { skip }, () => {
  const r = audit('clean'); assert.equal(r.status, 'OK', JSON.stringify(r.meshes.map((m) => m.warnings)));
  assert.equal(r.totals.meshes, 2); assert.equal(r.totals.triangles, 24);
});
test('audit: a missing face is reported as an open mesh', { skip }, () => {
  const m = audit('open_mesh').meshes[0]; assert.equal(m.closed, false); assert.ok(m.nonManifoldEdges >= 4);
  assert.ok(m.warnings.some((w) => w.startsWith('open mesh')));
});
test('audit: flipped faces are reported as inverted normals', { skip }, () => {
  const m = audit('inverted_normals').meshes[0]; assert.ok(m.volume < 0); assert.ok(m.warnings.includes('inverted normals (negative volume)'));
});
test('audit: a part hanging in the air is listed as floating', { skip }, () => {
  assert.ok(audit('floating_part').floating.includes('Floater'));
});
test('audit: an inside-out outline hull is expected, not a defect', { skip }, () => {
  const r = audit('outlined'); assert.equal(r.status, 'OK', JSON.stringify(r)); assert.equal(r.totals.outlineHulls, 1);
});
test('audit: --fail-on warnings turns warnings into exit code 3', { skip }, () => {
  assert.equal(runScript(blender, 'audit_glb.py', { input: fx('inverted_normals'), 'fail-on': 'warnings' }).status, 3);
  assert.equal(runScript(blender, 'audit_glb.py', { input: fx('clean'), 'fail-on': 'warnings' }).status, 0);
});
test('render: a CPU render of the outlined model passes the numeric check', { skip }, () => {
  const out = path.join(dir, 'outlined.png');
  const r = runScript(blender, 'render_glb.py', { input: fx('outlined'), output: out, width: 160, height: 160, samples: 8, device: 'cpu', background: 'dfe6ea' });
  assert.equal(r.status, 0, r.stdout.slice(-1500) + r.stderr.slice(-1500)); assert.match(r.stdout, /outline materials: 1/);
  const c = checkRender(out); assert.notEqual(c.status, 'FAIL', JSON.stringify(c)); assert.ok(c.object > 0.05);
});
test('pipeline: report flags the defective fixtures and keeps the clean ones OK', { skip, timeout: 10 * 60 * 1000 }, async () => {
  const out = path.join(dir, 'run');
  const { report, failed } = await runPipeline({ blender, inputs: [path.join(dir, 'fixtures')], output: out, views: [30],
    render: { width: 120, height: 120, samples: 4, device: 'cpu' }, failOn: 'warnings', log: () => {} });
  const status = Object.fromEntries(report.models.map((m) => [m.name, m.audit.status]));
  assert.deepEqual(status, { clean: 'OK', floating_part: 'WARN', inverted_normals: 'WARN', open_mesh: 'WARN', outlined: 'OK' });
  assert.equal(failed, true);
  const md = fs.readFileSync(path.join(out, 'report.md'), 'utf8'); assert.match(md, /inverted normals/); assert.match(md, /possibly floating: .*Floater/);
});
