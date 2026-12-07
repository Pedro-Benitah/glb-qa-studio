"""Render any GLB/glTF in Blender Cycles without the UI: studio lighting, framed camera, shadow catcher.

    blender -b --factory-startup --python-exit-code 1 -P render_glb.py -- --input model.glb --output render.png
        [--width 1200] [--height 1200] [--samples 128] [--azimuth 30] [--elevation 12] [--zoom 1.15]
        [--fov 30] [--background 0c1413|transparent] [--glass-prefix Glass] [--outline-prefix Contorno,Outline]
        [--exposure 0] [--no-floor] [--device auto|cpu]

- The camera frames the model's bounding box. Azimuth 0 looks at the glTF front (+Z in glTF).
- Lighting: warm key, cool fill and rim area lights scaled to the model, a faint gradient sky, and a floor
  that only receives shadows.
- Materials whose name starts with --glass-prefix become real refractive glass instead of alpha blending.
- Inverted-hull outlines (materials starting with --outline-prefix) get a shader that shows the rim to camera
  rays only, so the shell neither darkens the model nor casts shadows. Cycles ignores back-face culling, so
  without this a toon outline renders as a dark blob.
- Output: 8-bit PNG (RGBA when --background transparent), AgX view transform.
"""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _args import parse  # noqa: E402

A = parse(('input', 'output'), 'blender -b --factory-startup -P render_glb.py -- --input model.glb --output render.png [options]')
num = lambda key, default: float(A.get(key, default))  # noqa: E731
scene = bpy.context.scene

for obj in list(bpy.data.objects):
    bpy.data.objects.remove(obj, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=os.path.abspath(A['input']))
meshes = [o for o in scene.objects if o.type == 'MESH']
if not meshes:
    print('ERROR: the file has no meshes')
    sys.exit(2)

# --- inverted-hull outlines -------------------------------------------------------------------------------
outline_prefixes = tuple(p for p in str(A.get('outline-prefix', 'Contorno,Outline')).split(',') if p)
outlines = 0
for m in bpy.data.materials:
    if not m.name.startswith(outline_prefixes):
        continue
    color = m.get('corContorno') or m.get('outlineColor')
    per_vertex = bool(m.get('corContornoVertice') or m.get('outlineVertexColor'))
    if color is None:
        color = (0.05, 0.05, 0.06)
        for node in (m.node_tree.nodes if m.node_tree else []):
            base = node.inputs.get('Base Color') if hasattr(node, 'inputs') else None
            if base is not None and not base.links:
                color = tuple(base.default_value[:3])
                break
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    diffuse = nt.nodes.new('ShaderNodeBsdfDiffuse')
    clear = nt.nodes.new('ShaderNodeBsdfTransparent')
    mix = nt.nodes.new('ShaderNodeMixShader')
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    diffuse.inputs['Color'].default_value = (float(color[0]), float(color[1]), float(color[2]), 1.0)
    if per_vertex:
        vc = nt.nodes.new('ShaderNodeVertexColor')
        vc.layer_name = 'Color'
        nt.links.new(vc.outputs['Color'], diffuse.inputs['Color'])
    # factor = max(Backfacing, 1 - IsCameraRay): transparent from the front AND to every non-camera ray.
    light_path = nt.nodes.new('ShaderNodeLightPath')
    not_camera = nt.nodes.new('ShaderNodeMath')
    not_camera.operation = 'SUBTRACT'
    not_camera.inputs[0].default_value = 1.0
    nt.links.new(light_path.outputs['Is Camera Ray'], not_camera.inputs[1])
    factor = nt.nodes.new('ShaderNodeMath')
    factor.operation = 'MAXIMUM'
    nt.links.new(geo.outputs['Backfacing'], factor.inputs[0])
    nt.links.new(not_camera.outputs[0], factor.inputs[1])
    nt.links.new(factor.outputs[0], mix.inputs['Fac'])
    nt.links.new(diffuse.outputs['BSDF'], mix.inputs[1])
    nt.links.new(clear.outputs['BSDF'], mix.inputs[2])
    nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    outlines += 1
if outlines:
    for o in meshes:
        if o.material_slots and all(s.material and s.material.name.startswith(outline_prefixes) for s in o.material_slots):
            o.visible_shadow = o.visible_diffuse = o.visible_glossy = False
            o.visible_transmission = o.visible_volume_scatter = False
    scene.cycles.transparent_max_bounces = max(scene.cycles.transparent_max_bounces, 16)
    print('outline materials:', outlines)

# --- framing ----------------------------------------------------------------------------------------------
corners = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector((min(p.x for p in corners), min(p.y for p in corners), min(p.z for p in corners)))
hi = Vector((max(p.x for p in corners), max(p.y for p in corners), max(p.z for p in corners)))
center, size = (lo + hi) / 2, hi - lo
radius = max(size.x, size.y, size.z)

glass_prefix = A.get('glass-prefix', 'Glass')
for m in bpy.data.materials:
    if m.node_tree and m.name.startswith(glass_prefix):
        bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if bsdf:
            for name, value in (('Transmission Weight', 1.0), ('Roughness', 0.03), ('IOR', 1.45), ('Alpha', 1.0)):
                if name in bsdf.inputs:
                    for link in list(bsdf.inputs[name].links):
                        m.node_tree.links.remove(link)
                    bsdf.inputs[name].default_value = value

W, H = int(num('width', 1200)), int(num('height', 1200))
fov, az, el = math.radians(num('fov', 30)), math.radians(num('azimuth', 30)), math.radians(num('elevation', 12))
dist = max(size.z, max(size.x, size.y) * H / W) / (2 * math.tan(fov / 2)) * num('zoom', 1.15) + max(size.x, size.y) / 2
cam_data = bpy.data.cameras.new('Camera')
cam_data.sensor_fit = 'VERTICAL'
cam_data.angle_y = fov
cam_data.clip_start = max(0.01, dist / 200)
cam_data.clip_end = dist * 20
cam = bpy.data.objects.new('Camera', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
cam.location = center + Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * dist
cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()


def area_light(name, position, energy, light_size, color=(1, 1, 1)):
    data = bpy.data.lights.new(name, 'AREA')
    data.energy, data.size, data.color = energy, light_size, color
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    obj.location = position
    obj.rotation_euler = (center - obj.location).to_track_quat('-Z', 'Y').to_euler()


k = radius * 2.2
area_light('Key', center + Vector((k * 0.8, -k, k * 0.9)), 260 * radius * radius, radius * 1.5, (1.0, 0.95, 0.88))
area_light('Fill', center + Vector((-k, -k * 0.6, k * 0.3)), 70 * radius * radius, radius * 2.0, (0.85, 0.92, 1.0))
area_light('Rim', center + Vector((-k * 0.3, k, k * 0.8)), 220 * radius * radius, radius * 1.2, (0.7, 1.0, 0.95))

world = bpy.data.worlds.new('Studio')
scene.world = world
wt = world.node_tree
wt.nodes.clear()
coords = wt.nodes.new('ShaderNodeTexCoord')
split = wt.nodes.new('ShaderNodeSeparateXYZ')
wt.links.new(coords.outputs['Generated'], split.inputs[0])
ramp = wt.nodes.new('ShaderNodeValToRGB')
wt.links.new(split.outputs['Z'], ramp.inputs[0])
ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.45, (0.02, 0.025, 0.025, 1)
ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.75, (0.35, 0.4, 0.42, 1)
background = wt.nodes.new('ShaderNodeBackground')
background.inputs['Strength'].default_value = 0.5
wt.links.new(ramp.outputs[0], background.inputs['Color'])
wt.links.new(background.outputs[0], wt.nodes.new('ShaderNodeOutputWorld').inputs['Surface'])

if not A.get('no-floor'):
    bpy.ops.mesh.primitive_plane_add(size=radius * 40, location=(center.x, center.y, lo.z))
    floor = bpy.context.active_object
    floor.name = 'Floor'
    floor.is_shadow_catcher = True

render = scene.render
render.engine = 'CYCLES'
render.resolution_x, render.resolution_y, render.resolution_percentage = W, H, 100
render.film_transparent = True  # the solid background is composited below
render.image_settings.file_format = 'PNG'
render.image_settings.color_mode = 'RGBA'
render.image_settings.color_depth = '8'
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = num('exposure', 0)
cycles = scene.cycles
cycles.samples = int(num('samples', 128))
cycles.use_denoising = True
cycles.use_adaptive_sampling = True
cycles.max_bounces, cycles.glossy_bounces, cycles.transmission_bounces = 10, 6, 8
cycles.caustics_reflective = cycles.caustics_refractive = False

cycles.device = 'CPU'
if A.get('device', 'auto') != 'cpu':
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for backend in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try:
                prefs.compute_device_type = backend
                prefs.refresh_devices()
                if any(dev.type == backend for dev in prefs.devices):
                    break
            except Exception:  # backend not compiled into this build
                pass
        gpu = False
        for dev in prefs.devices:
            dev.use = dev.type != 'CPU'
            gpu = gpu or dev.use
        cycles.device = 'GPU' if gpu else 'CPU'
    except Exception as exc:
        print('GPU unavailable, using CPU:', exc)
print('device:', cycles.device)

output = os.path.abspath(A['output'])
if A.get('background') != 'transparent':
    hex_color = str(A.get('background', '0c1413'))
    srgb = [int(hex_color[j:j + 2], 16) / 255 for j in (0, 2, 4)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    try:  # Blender 5.x compositor API (compositing_node_group)
        tree = bpy.data.node_groups.new('Composite', 'CompositorNodeTree')
        scene.compositing_node_group = tree
        tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
        layers = tree.nodes.new('CompositorNodeRLayers')
        group_out = tree.nodes.new('NodeGroupOutput')
        rgb = tree.nodes.new('CompositorNodeRGB')
        rgb.outputs[0].default_value = (*linear, 1)
        over = tree.nodes.new('CompositorNodeAlphaOver')
        tree.links.new(rgb.outputs[0], over.inputs['Background'])
        tree.links.new(layers.outputs['Image'], over.inputs['Foreground'])
        tree.links.new(over.outputs[0], group_out.inputs[0])
    except Exception as exc:
        print('warning: compositor unavailable, background stays transparent:', exc)
render.filepath = output
bpy.ops.render.render(write_still=True)
print('OK', output)
