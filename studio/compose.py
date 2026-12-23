"""Arrange the flowers and photograph them, one see-through layer at a time.

blender -b --factory-startup -P studio/compose.py -- outdir [key=value ...]
  ppu=256      pixels per world unit (the picture is 10 units tall)
  samples=128
  only=a,b     render just these layers or insets
  whole=1      also render everything in one picture (whole.png)

While one layer is photographed the others stay in the scene, unseen by the
camera, so they still throw their shadows and coloured light on it. That is
why the layers fit together again in the browser, with nothing missing
behind them when the bouquet turns.
"""

import importlib
import json
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy  # noqa: E402
import numpy as np  # noqa: E402
import OpenImageIO as oiio  # noqa: E402
from mathutils import Matrix, Vector  # noqa: E402

import kit  # noqa: E402
from arrangement import FRAME, INSETS, LAYERS, PROPS  # noqa: E402

out, *rest = kit.args()
opt = dict(ppu='256', samples='128', only='', whole='')
opt.update(item.split('=', 1) for item in rest)
ppu, samples = float(opt['ppu']), int(opt['samples'])
only = set(filter(None, opt['only'].split(',')))
os.makedirs(out, exist_ok=True)

kit.reset()
scene = bpy.context.scene

# ---- grow and place ------------------------------------


def stand(spec):
    """Blooms look along aim. Stalks grow along aim and keep the side they
    were modelled for (-Y) turned towards the viewer."""
    if spec['kind'] not in ('spray', 'leaf', 'bud'):
        return kit.frame(spec['aim'], math.radians(spec['roll']))
    z = Vector(spec['aim']).normalized()
    y = Vector((0, 1, 0))
    y = (y - z * y.dot(z)).normalized()
    m = Matrix((y.cross(z), y, z)).transposed()
    return m.to_4x4() @ Matrix.Rotation(math.radians(spec['roll']), 4, 'Z')


placed = {}
for spec in LAYERS + PROPS:
    if only and spec in PROPS and spec['name'] not in only:
        continue
    start = time.time()
    make = getattr(importlib.import_module(spec['module']), spec['make'])
    ob = make(**spec.get('options', {}))
    x, z, near = spec['at']
    size = spec.get('scale', 1)
    ob.matrix_world = (Matrix.Translation((x, -near, z))
                       @ stand(spec)
                       @ Matrix.Diagonal((size, size, size, 1)))
    ob.name = spec['name']
    placed[spec['name']] = ob
    print('LAYER', spec['name'], 'grown in', round(time.time() - start, 1), 's', flush=True)
bpy.context.view_layer.update()


def corners(ob):
    """World positions of all vertices, (n, 3)."""
    co = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get('co', co)
    m = np.array(ob.matrix_world)
    return co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]


def rig(center, scale, dim=1.0):
    for o in [o for o in bpy.data.objects if o.type == 'LIGHT']:
        bpy.data.objects.remove(o, do_unlink=True)
    kit.light(center, scale)
    for lamp in bpy.data.lights:
        lamp.energy *= dim if lamp.users else 0
    scene.world.cycles_visibility.camera = False
    scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.11


PROP_NAMES = {spec['name'] for spec in PROPS}


def show(names):
    alone = bool(PROP_NAMES & set(names))
    for name, ob in placed.items():
        ob.visible_camera = name in names
        ob.hide_render = name not in names if alone else name in PROP_NAMES


# ---- photograph the layers -----------------------------

kit.engine(samples, transparent=True)
scene.render.use_persistent_data = True
scene.view_layers[0].use_pass_z = True

W, H = FRAME
flat = bpy.data.cameras.new('flat')
flat.type = 'ORTHO'
flat.ortho_scale = max(W, H)
eye = bpy.data.objects.new('flat', flat)
scene.collection.objects.link(eye)
eye.location = (0, -20, 0)
eye.rotation_euler = (math.pi / 2, 0, 0)
flat.clip_end = 60
scene.camera = eye
scene.render.resolution_x = round(W * ppu)
scene.render.resolution_y = round(H * ppu)


def save(name):
    im = scene.render.image_settings
    im.media_type = 'MULTI_LAYER_IMAGE'
    im.file_format = 'OPEN_EXR_MULTILAYER'
    im.color_depth = '32'
    scene.render.filepath = os.path.join(os.path.abspath(out), name + '.exr')
    bpy.ops.render.render(write_still=True)
    im.media_type = 'IMAGE'
    im.file_format = 'PNG'
    im.color_mode = 'RGBA'
    im.color_depth = '16'
    bpy.data.images['Render Result'].save_render(
        os.path.join(os.path.abspath(out), name + '.png'), scene=scene)
    # keep only the distance channel of the big file
    exr = os.path.join(os.path.abspath(out), name + '.exr')
    picture = oiio.ImageInput.open(exr)
    at = 0
    while picture.seek_subimage(at, 0):
        channels = list(picture.spec().channelnames)
        depth = [i for i, c in enumerate(channels) if c.endswith('Depth.Z') or c == 'Z']
        if depth:
            z = picture.read_image(at, 0, depth[0], depth[0] + 1, 'float')
            np.save(exr[:-4] + '.npy', np.asarray(z, np.float32)[..., 0])
            break
        at += 1
    picture.close()
    os.remove(exr)


for spec in LAYERS + PROPS:
    name = spec['name']
    if only and name not in only:
        continue
    start = time.time()
    p = corners(placed[name])
    pad = 6 / ppu
    x0, x1 = p[:, 0].min() - pad, p[:, 0].max() + pad
    z0, z1 = p[:, 2].min() - pad, p[:, 2].max() + pad
    x0, x1 = max(x0, -W / 2), min(x1, W / 2)
    z0, z1 = max(z0, -H / 2), min(z1, H / 2)
    r = scene.render
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = x0 / W + 0.5, x1 / W + 0.5
    r.border_min_y, r.border_max_y = z0 / H + 0.5, z1 / H + 0.5
    mid = Vector(((x0 + x1) / 2, float(np.median(p[:, 1])), (z0 + z1) / 2))
    rig(mid, spec.get('light', 1.35), spec['dim'])
    show({name})
    save(name)
    meta = dict(name=name, box=[float(q) for q in (x0, z0, x1, z1)],
                near=spec['at'][2], anchor=[spec['at'][0], spec['at'][1]],
                kind=spec.get('kind', 'flower'), order=spec.get('order', spec['at'][2]))
    with open(os.path.join(out, name + '.json'), 'w') as f:
        json.dump(meta, f)
    print('LAYER', name, 'photographed in', round(time.time() - start, 1), 's', flush=True)

if opt['whole']:
    scene.render.use_border = False
    rig((0, 0, 0), 3.2)
    show(set(placed) - PROP_NAMES)
    save('whole')

# ---- close-ups -----------------------------------------

scene.render.use_border = False
scene.view_layers[0].use_pass_z = False
for spec in INSETS:
    name = 'inset_' + spec['name']
    if only and name not in only:
        continue
    start = time.time()
    ob = placed[spec['layer']]
    target = ob.matrix_world @ Vector(spec['target'])
    w = round(spec['size'][0] * ppu * 1.12)
    h = round(spec['size'][1] * ppu * 1.12)
    cam = kit.camera(target, spec['radius'], lens=100, width=w, height=h,
                     direction=spec.get('direction', (0, -1, 0.1)))
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance = (cam.location - target).length
    cam.data.dof.aperture_fstop = spec.get('fstop', 0.5)
    rig(target, spec.get('light', 1.2))
    show(set(placed) - PROP_NAMES)
    save(name)
    print('LAYER', name, 'photographed in', round(time.time() - start, 1), 's', flush=True)
print('BUILT everything')
