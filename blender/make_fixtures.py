"""Build small GLB files with known defects, used by the integration tests and as examples.

    blender -b --factory-startup --python-exit-code 1 -P make_fixtures.py -- --output test/fixtures
"""
import os
import sys

import bmesh
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _args import parse  # noqa: E402

A = parse(('output',), 'blender -b --factory-startup -P make_fixtures.py -- --output <folder>')
out_dir = os.path.abspath(A['output'])
os.makedirs(out_dir, exist_ok=True)


def reset():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for block in (bpy.data.meshes, bpy.data.materials):
        for item in list(block):
            block.remove(item)


def material(name, rgb):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*rgb, 1)
    return m


def cube(name, location=(0, 0, 0.5), size=1.0, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=size, location=location)
    obj = bpy.context.active_object
    obj.name = name
    if mat:
        obj.data.materials.append(mat)
    return obj


def edit(obj, fn):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    fn(bm)
    bm.to_mesh(obj.data)
    bm.free()


def export(name):
    path = os.path.join(out_dir, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True)
    print('fixture', path)


# 1. clean: a closed cube on a closed plinth → no warnings
reset()
cube('Body', mat=material('Orange', (0.9, 0.4, 0.1)))
cube('Plinth', location=(0, 0, -0.1), size=1.0, mat=material('Grey', (0.4, 0.4, 0.45))).scale = (1.5, 1.5, 0.2)
export('clean')

# 2. open mesh: one face deleted
reset()
box = cube('OpenBox', mat=material('Blue', (0.2, 0.4, 0.9)))
edit(box, lambda bm: bmesh.ops.delete(bm, geom=[bm.faces[:][0]], context='FACES_ONLY'))
export('open_mesh')

# 3. inverted normals: every face flipped
reset()
inv = cube('Inverted', mat=material('Green', (0.2, 0.8, 0.3)))
edit(inv, lambda bm: bmesh.ops.reverse_faces(bm, faces=bm.faces[:]))
export('inverted_normals')

# 4. floating part: a second cube hanging far from the first
reset()
cube('Base', mat=material('Orange', (0.9, 0.4, 0.1)))
cube('Floater', location=(0, 0, 3.0), size=0.4, mat=material('Red', (0.9, 0.1, 0.1)))
export('floating_part')

# 5. toon outline: a cube plus an inside-out shell with an outline material → no warnings
reset()
cube('Body', mat=material('Orange', (0.9, 0.4, 0.1)))
shell = cube('Contorno Body', size=1.04, mat=material('Contorno #1d2733', (0.02, 0.03, 0.04)))
edit(shell, lambda bm: bmesh.ops.reverse_faces(bm, faces=bm.faces[:]))
export('outlined')
