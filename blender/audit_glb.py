"""Audit the geometry and materials of a GLB/glTF in headless Blender, before rendering or shipping it.

    blender -b --factory-startup --python-exit-code 1 -P audit_glb.py -- --input model.glb
        [--json report.json] [--gap 0.01] [--outline-prefix Contorno,Outline] [--fail-on never|warnings]

Per mesh, after welding coincident vertices (the glTF importer splits them at UV/normal seams):
triangles, non-manifold edges (open mesh), degenerate faces, loose vertices, signed volume (negative on a
closed mesh = inverted normals), negative scale. Inverted-hull outline meshes are expected to be inside-out
and are checked the other way round.
Per material: data textures (normal, roughness, metallic) not set to Non-Color.
Possibly floating parts: objects whose bounding box touches no other one (gap relative to model size).
Decorations that float on purpose show up too, so treat them as candidates.

Exit code: 0 when the audit ran (or 3 with --fail-on warnings if anything was flagged), 1 on bad usage.
"""
import json
import os
import sys

import bmesh
import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _args import parse  # noqa: E402

A = parse(('input',), 'blender -b --factory-startup -P audit_glb.py -- --input model.glb [--json report.json]')
outline_prefixes = tuple(p for p in str(A.get('outline-prefix', 'Contorno,Outline')).split(',') if p)

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(A['input']))
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
depsgraph = bpy.context.evaluated_depsgraph_get()


def bounds(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return (Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts))),
            Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts))))


report = {'file': os.path.basename(A['input']), 'meshes': [], 'materials': [], 'floating': [], 'totals': {}}
boxes = {o.name: bounds(o) for o in meshes}
if meshes:
    lo = Vector([min(boxes[o.name][0][k] for o in meshes) for k in range(3)])
    hi = Vector([max(boxes[o.name][1][k] for o in meshes) for k in range(3)])
    model_size = max((hi - lo).length, 1e-6)
else:
    model_size = 1.0

total_tris = 0
for o in meshes:
    bm = bmesh.new()
    bm.from_object(o, depsgraph)
    bm.transform(o.matrix_world)
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-6 * model_size)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
    loose = sum(1 for v in bm.verts if not v.link_edges)
    degenerate = sum(1 for f in bm.faces if f.calc_area() < 1e-12)
    closed = non_manifold == 0 and len(bm.faces) > 0
    volume = bm.calc_volume(signed=True) if closed else None
    tris = len(bm.faces)
    total_tris += tris
    scale = o.matrix_world.to_scale()
    negative_scale = (scale.x * scale.y * scale.z) < 0
    outline = o.name.startswith(outline_prefixes) or any(
        s.material and s.material.name.startswith(outline_prefixes) for s in o.material_slots)
    warnings = []
    if not closed:
        warnings.append(f'open mesh ({non_manifold} non-manifold edges)')
    if closed and volume < 0 and not outline:
        warnings.append('inverted normals (negative volume)')
    if outline and closed and volume > 0:
        warnings.append('outline hull faces outwards (should be inverted)')
    if negative_scale:
        warnings.append('negative scale')
    if degenerate:
        warnings.append(f'{degenerate} degenerate faces')
    if loose:
        warnings.append(f'{loose} loose vertices')
    report['meshes'].append({
        'name': o.name, 'triangles': tris, 'nonManifoldEdges': non_manifold, 'looseVertices': loose,
        'degenerateFaces': degenerate, 'closed': closed, 'volume': None if volume is None else round(volume, 6),
        'negativeScale': negative_scale, 'outlineHull': outline,
        'materials': [s.material.name for s in o.material_slots if s.material], 'warnings': warnings})
    bm.free()

DATA_SOCKETS = {'Normal', 'Roughness', 'Metallic', 'data'}
for m in bpy.data.materials:
    if not m.node_tree:
        continue
    problems = []
    for node in m.node_tree.nodes:
        if node.type != 'TEX_IMAGE' or not node.image:
            continue
        targets, stack = set(), [link for sock in node.outputs for link in sock.links]
        while stack:
            link = stack.pop()
            dest = link.to_node
            if dest.type == 'BSDF_PRINCIPLED':
                targets.add(link.to_socket.name)
            elif dest.type in ('NORMAL_MAP', 'BUMP', 'SEPARATE_COLOR', 'SEPRGB', 'SEPARATE_RGB'):
                targets.add('Normal' if dest.type in ('NORMAL_MAP', 'BUMP') else 'data')
                stack += [l2 for sock in dest.outputs for l2 in sock.links]
        data = targets & DATA_SOCKETS
        if data and node.image.colorspace_settings.name not in ('Non-Color', 'Linear Rec.709', 'Raw'):
            problems.append(f'{node.image.name}: feeds {sorted(data)} but is {node.image.colorspace_settings.name}')
    if problems:
        report['materials'].append({'name': m.name, 'warnings': problems})

gap = float(A.get('gap', 0.01)) * model_size


def touches(a, b):
    return all(a[0][k] - gap <= b[1][k] and b[0][k] - gap <= a[1][k] for k in range(3))


for o in meshes:
    if len(meshes) > 1 and not any(touches(boxes[o.name], boxes[q.name]) for q in meshes if q is not o):
        report['floating'].append(o.name)

t = report['totals'] = {
    'meshes': len(meshes), 'triangles': total_tris,
    'openMeshes': sum(1 for r in report['meshes'] if not r['closed']),
    'meshesWithWarnings': sum(1 for r in report['meshes'] if r['warnings']),
    'outlineHulls': sum(1 for r in report['meshes'] if r['outlineHull']),
    'materialsWithWarnings': len(report['materials']), 'floating': len(report['floating'])}
flagged = t['meshesWithWarnings'] + t['materialsWithWarnings'] + t['floating']
report['status'] = 'WARN' if flagged else 'OK'

print(f"AUDIT {report['file']}: {report['status']} - {t['meshes']} meshes, {t['triangles']} triangles, "
      f"{t['openMeshes']} open, {t['meshesWithWarnings']} with warnings, {t['materialsWithWarnings']} materials with warnings, "
      f"{t['floating']} possibly floating, {t['outlineHulls']} outline hulls")
for r in report['meshes']:
    if r['warnings']:
        print('  mesh', r['name'], '->', '; '.join(r['warnings']))
for m in report['materials']:
    print('  material', m['name'], '->', '; '.join(m['warnings']))
if report['floating']:
    print('  floating:', ', '.join(report['floating'][:30]) + (' ...' if len(report['floating']) > 30 else ''))
if 'json' in A:
    with open(A['json'], 'w', encoding='utf-8') as f:
        json.dump(report, f, ensure_ascii=False, indent=2)
if A.get('fail-on') == 'warnings' and flagged:
    sys.exit(3)
