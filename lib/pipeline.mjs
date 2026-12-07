// Full pass over a set of GLBs: audit → render views → numeric check → contact sheet → JSON + Markdown report.
import fs from 'node:fs';
import path from 'node:path';
import { runScript } from './blender.mjs';
import { checkRender } from './check-render.mjs';
import { contactSheet, findChrome } from './contact-sheet.mjs';

export function listGlbs(inputs) {
  return inputs.flatMap((p) => (fs.statSync(p).isDirectory()
    ? fs.readdirSync(p).filter((f) => /\.(glb|gltf)$/i.test(f)).sort().map((f) => path.join(p, f))
    : [p]));
}

export async function runPipeline({ blender, inputs, output, views = [30, -35], render = {}, failOn = 'fail', log = console.log }) {
  const files = listGlbs(inputs);
  if (!files.length) throw new Error('no .glb/.gltf files found');
  fs.mkdirSync(output, { recursive: true });
  const models = [];
  for (const file of files) {
    const name = path.basename(file).replace(/\.(glb|gltf)$/i, '');
    const t0 = Date.now();
    const auditJson = path.join(output, `${name}.audit.json`);
    const audit = runScript(blender, 'audit_glb.py', { input: file, json: auditJson });
    const auditReport = audit.status === 0 && fs.existsSync(auditJson) ? JSON.parse(fs.readFileSync(auditJson, 'utf8')) : { status: 'ERROR', error: tail(audit) };
    const renders = [];
    for (const az of views) {
      const png = path.join(output, `${name} az${az}.png`);
      const r = runScript(blender, 'render_glb.py', { input: file, output: png, azimuth: az, ...render });
      renders.push(r.status === 0 && fs.existsSync(png) ? checkRender(png) : { file: png, status: 'FAIL', fails: [`render failed: ${tail(r)}`], warnings: [] });
    }
    const model = { name, file: path.basename(file), seconds: Math.round((Date.now() - t0) / 100) / 10, audit: auditReport, renders };
    models.push(model);
    log(`${verdict(model).padEnd(4)} ${name}  audit ${auditReport.status}  renders ${renders.map((r) => r.status).join('/')}  ${model.seconds}s`);
  }
  let sheet = null;
  if (findChrome()) {
    sheet = await contactSheet({ images: models.flatMap((m) => m.renders.map((r) => r.file)).filter((f) => fs.existsSync(f)), output: path.join(output, '_sheet.png'), columns: Math.min(6, views.length * 3) });
  }
  const summary = {
    models: models.length,
    renderFailures: models.reduce((n, m) => n + m.renders.filter((r) => r.status === 'FAIL').length, 0),
    auditWarnings: models.filter((m) => m.audit.status !== 'OK').length
  };
  const report = { tool: 'glb-qa-studio', blender: blender.version, date: new Date().toISOString(), views, summary, sheet: sheet && path.basename(sheet), models };
  fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(output, 'report.md'), markdown(report));
  const failed = summary.renderFailures > 0 || models.some((m) => m.audit.status === 'ERROR') || (failOn === 'warnings' && summary.auditWarnings > 0);
  return { report, failed };
}

const tail = (r) => `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split('\n').slice(-3).join(' | ');
const verdict = (m) => (m.renders.some((r) => r.status === 'FAIL') || m.audit.status === 'ERROR' ? 'FAIL' : m.audit.status === 'WARN' || m.renders.some((r) => r.status === 'WARN') ? 'WARN' : 'OK');

export function markdown(r) {
  const lines = [`# GLB QA report`, '', `Blender ${r.blender} · ${r.date.slice(0, 10)} · views at azimuth ${r.views.join(', ')}°`, '',
    `**${r.summary.models} models**, ${r.summary.auditWarnings} with audit warnings, ${r.summary.renderFailures} failed renders.`, ''];
  if (r.sheet) lines.push(`![contact sheet](${encodeURI(r.sheet)})`, '');
  lines.push('| Model | Verdict | Meshes | Triangles | Audit | Renders | Time |', '|---|---|---:|---:|---|---|---:|');
  for (const m of r.models) {
    const t = m.audit.totals ?? {};
    lines.push(`| ${m.name} | ${verdict(m)} | ${t.meshes ?? '–'} | ${t.triangles ?? '–'} | ${m.audit.status} | ${m.renders.map((x) => x.status).join(' / ')} | ${m.seconds}s |`);
  }
  const notes = r.models.flatMap((m) => [
    ...(m.audit.meshes ?? []).filter((x) => x.warnings.length).map((x) => `- **${m.name}** · mesh \`${x.name}\`: ${x.warnings.join('; ')}`),
    ...(m.audit.materials ?? []).map((x) => `- **${m.name}** · material \`${x.name}\`: ${x.warnings.join('; ')}`),
    ...((m.audit.floating ?? []).length ? [`- **${m.name}** · possibly floating: ${m.audit.floating.join(', ')}`] : []),
    ...(m.audit.error ? [`- **${m.name}** · audit error: ${m.audit.error}`] : []),
    ...m.renders.filter((x) => x.status !== 'OK').map((x) => `- **${m.name}** · ${path.basename(x.file)}: ${[...x.fails, ...x.warnings].join('; ')}`)
  ]);
  if (notes.length) lines.push('', '## Findings', '', ...notes);
  return lines.join('\n') + '\n';
}
