import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { png, healthy, image } from './helpers.mjs';

const CLI = path.resolve('bin/glbqa.mjs');
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('help lists every command', () => {
  const r = run('--help'); assert.equal(r.status, 0);
  for (const c of ['run', 'audit', 'render', 'check', 'sheet', 'doctor']) assert.match(r.stdout, new RegExp(`glbqa ${c}`));
});
test('unknown command and unknown flag exit with code 2', () => {
  assert.equal(run('explode').status, 2);
  assert.equal(run('check', '--nope', 'x.png').status, 2);
});
test('check: exit 0 for good renders, 1 when one fails, JSON on request', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glbqa-'));
  try {
    fs.writeFileSync(path.join(dir, 'good.png'), png(healthy()));
    assert.equal(run('check', dir).status, 0);
    fs.writeFileSync(path.join(dir, 'black.png'), png(image(40, 40, () => [2, 2, 2, 255])));
    const r = run('check', dir, '--json'); assert.equal(r.status, 1);
    const res = JSON.parse(r.stdout); assert.deepEqual(res.map((x) => [path.basename(x.file), x.status]), [['black.png', 'FAIL'], ['good.png', 'OK']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
