"""Shared tools for growing flowers in Blender: meshes, petals, light, camera.

Run inside Blender (blender -b --factory-startup -P script.py -- args).
World: Z is up, X is right, the camera sits on -Y and looks towards +Y.
Flowers are built around the origin and open towards +Z; about 1 unit radius.
"""

import math
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

TAU = math.tau


# ---- numbers -------------------------------------------

def smooth(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def srgb(code):
    """'#rrggbb' -> linear rgb array."""
    c = np.array([int(code[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def mix(a, b, t):
    """Mix two colours (or colour fields) by a scalar field t."""
    t = np.asarray(t, float)[..., None]
    return np.asarray(a) * (1 - t) + np.asarray(b) * t


def bezier(points, t):
    """Bezier curve of any degree. points (n, k), t (...) -> (..., k)."""
    p = np.asarray(points, float)
    t = np.asarray(t, float)[..., None]
    n = len(p) - 1
    return sum(math.comb(n, i) * (1 - t) ** (n - i) * t ** i * p[i]
               for i in range(n + 1))


class Noise:
    """Smooth, seeded value noise in 2D or 3D, roughly -1..1."""

    def __init__(self, seed):
        self.table = np.random.default_rng(seed).uniform(-1, 1, 65536)

    def __call__(self, x, y=0.0, z=0.0):
        x, y, z = np.broadcast_arrays(*(np.asarray(q, float) for q in (x, y, z)))
        i, j, k = (np.floor(q).astype(np.int64) for q in (x, y, z))
        f = [q - np.floor(q) for q in (x, y, z)]
        a, b, c = (q * q * q * (q * (q * 6 - 15) + 10) for q in f)
        out = 0
        for dx in (0, 1):
            for dy in (0, 1):
                for dz in (0, 1):
                    h = ((i + dx) * 73856093 ^ (j + dy) * 19349663
                         ^ (k + dz) * 83492791) & 65535
                    w = ((a if dx else 1 - a) * (b if dy else 1 - b)
                         * (c if dz else 1 - c))
                    out = out + w * self.table[h]
        return out

    def fbm(self, x, y=0.0, z=0.0, octaves=4):
        total, amp, size = 0, 0.5, 1.0
        for _ in range(octaves):
            total = total + amp * self(np.asarray(x) * size,
                                       np.asarray(y) * size,
                                       np.asarray(z) * size)
            amp, size = amp / 2, size * 2.03
        return total


def grid(nu, nv):
    """u across (-1..1) and v from base to tip (0..1), shape (nv, nu)."""
    return np.meshgrid(np.linspace(-1, 1, nu), np.linspace(0, 1, nv))


def frame(axis, roll=0.0):
    """4x4 matrix whose +Z points along axis."""
    q = Vector(axis).normalized().to_track_quat('Z', 'Y')
    return q.to_matrix().to_4x4() @ Matrix.Rotation(roll, 4, 'Z')


# ---- meshes --------------------------------------------

def sheet(name, points, color, material, closed=False):
    """A smooth surface from a (nv, nu, 3) grid of points.

    color: one linear rgb or a (nv, nu, 3) field, stored as attribute 'Col'.
    UVMap holds (u, v) in 0..1; closed joins the last column to the first.
    """
    p = np.asarray(points, np.float32)
    nv, nu = p.shape[:2]
    idx = np.arange(nv * nu).reshape(nv, nu)
    right = np.roll(idx, -1, 1) if closed else idx[:, 1:]
    left = idx if closed else idx[:, :-1]
    quads = np.stack([left[:-1], right[:-1], right[1:], left[1:]], -1)
    quads = quads.reshape(-1, 4)
    me = bpy.data.meshes.new(name)
    me.vertices.add(nv * nu)
    me.vertices.foreach_set('co', p.reshape(-1))
    me.loops.add(quads.size)
    me.loops.foreach_set('vertex_index', quads.reshape(-1).astype(np.int32))
    me.polygons.add(len(quads))
    me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
    me.update(calc_edges=True)
    me.polygons.foreach_set('use_smooth', np.ones(len(quads), bool))
    uu, vv = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
    uv = np.stack([uu, vv], -1).reshape(-1, 2)[quads.reshape(-1)]
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv.astype(np.float32).reshape(-1))
    col = np.ones((nv, nu, 4), np.float32)
    col[..., :3] = np.clip(color, 0, 1)
    me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set(
        'color', col.reshape(-1))
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def tube(name, path, radius, color, material, sides=12):
    """A tube along a (n, 3) path; radius and color may vary along it."""
    path = np.asarray(path, float)
    n = len(path)
    tangent = np.gradient(path, axis=0)
    tangent /= np.linalg.norm(tangent, axis=1, keepdims=True) + 1e-9
    ref = np.array([0.31, 0.95, 0.07])
    x = np.cross(tangent, ref)
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9
    y = np.cross(tangent, x)
    a = np.linspace(0, TAU, sides, endpoint=False)
    r = np.broadcast_to(np.asarray(radius, float), (n,))[:, None, None]
    ring = (x[:, None] * np.cos(a)[None, :, None]
            + y[:, None] * np.sin(a)[None, :, None])
    c = np.asarray(color, float)
    if c.ndim == 2:
        c = np.repeat(c[:, None], sides, 1)
    return sheet(name, path[:, None] + ring * r, c, material, closed=True)


def ball(name, center, radius, color, material, squash=1.0, rows=10, sides=14):
    """An ellipsoid; squash scales it along Z."""
    t = np.linspace(0.001, math.pi - 0.001, rows)[:, None]
    a = np.linspace(0, TAU, sides, endpoint=False)[None]
    p = np.stack([np.sin(t) * np.cos(a), np.sin(t) * np.sin(a),
                  -np.cos(t) * squash * np.ones_like(a)], -1)
    return sheet(name, np.asarray(center) + p * radius, color, material, closed=True)


def join(name, objects, matrix=None):
    """Join objects into one mesh object. Applies their transforms."""
    objects = [o for o in objects if o]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    ob.name = name
    if matrix is not None:
        ob.matrix_world = matrix
    return ob


def scatter_drops(target, count, size, seed, material=None, keep=None):
    """Dew: small flattened glass beads sitting on the faces of a mesh.

    keep(center, normal) -> bool array can restrict where they land.
    """
    me = target.data
    rng = np.random.default_rng(seed)
    n = len(me.polygons)
    area = np.empty(n)
    me.polygons.foreach_get('area', area)
    center = np.empty(n * 3)
    me.polygons.foreach_get('center', center)
    normal = np.empty(n * 3)
    me.polygons.foreach_get('normal', normal)
    center, normal = center.reshape(-1, 3), normal.reshape(-1, 3)
    if keep is not None:
        area = area * keep(center, normal)
    pick = rng.choice(n, count, p=area / area.sum())
    material = material or dew()
    beads = []
    for q in pick:
        r = size * rng.lognormal(0, 0.55)
        b = ball('drop', (0, 0, 0), 1, (1, 1, 1), material, rows=12, sides=16)
        axis = Vector(normal[q])
        b.matrix_world = (Matrix.Translation(Vector(center[q]) + axis * r * 0.25)
                          @ frame(axis) @ Matrix.Diagonal((r, r * rng.uniform(0.85, 1.15), r * 0.62, 1)))
        beads.append(b)
    bpy.context.view_layer.update()
    return beads


# ---- materials -----------------------------------------

def _nodes(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial')
    return m, t, out


def petal(name='petal', translucent=0.35, rough=0.5, vein=0.25, vein_scale=26,
          bump=0.25, sheen=0.25, back=0.25):
    """Thin living tissue: colour attribute, veins, fibres, light through it.

    vein: how much the veins darken. bump: relief of veins and fibres.
    back: how much paler the back side is.
    """
    m, t, out = _nodes(name)
    new, link = t.nodes.new, t.links.new

    def math_node(op, a, b=None, clamp=False):
        n = new('ShaderNodeMath')
        n.operation = op
        n.use_clamp = clamp
        for i, q in enumerate((a, b)):
            if q is None:
                continue
            if isinstance(q, (int, float)):
                n.inputs[i].default_value = q
            else:
                link(q, n.inputs[i])
        return n.outputs[0]

    col = new('ShaderNodeVertexColor')
    col.layer_name = 'Col'
    uv = new('ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    rnd = new('ShaderNodeNewGeometry')

    def stretched(su, sv, detail):
        s = new('ShaderNodeVectorMath')
        s.operation = 'MULTIPLY'
        s.inputs[1].default_value = (su, sv, 0)
        link(uv.outputs[0], s.inputs[0])
        a = new('ShaderNodeVectorMath')
        a.operation = 'ADD'
        link(s.outputs[0], a.inputs[0])
        scale = new('ShaderNodeVectorMath')
        scale.operation = 'SCALE'
        scale.inputs[0].default_value = (37, 91, 53)
        link(rnd.outputs['Random Per Island'], scale.inputs['Scale'])
        link(scale.outputs[0], a.inputs[1])
        n = new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = 1
        n.inputs['Detail'].default_value = detail
        link(a.outputs[0], n.inputs['Vector'])
        return n.outputs[0]

    # thin ridges where the stretched noise crosses its middle value
    lines = stretched(vein_scale, 2.2, 2)
    ridge = math_node('ABSOLUTE', math_node('SUBTRACT', lines, 0.5))
    ridge = math_node('SUBTRACT', 1, math_node('MULTIPLY', ridge, 11), clamp=True)
    fibre = stretched(vein_scale * 9, 9, 3)
    cells = stretched(420, 520, 2)

    dark = new('ShaderNodeMix')
    dark.data_type = 'RGBA'
    dark.blend_type = 'MULTIPLY'
    link(math_node('MULTIPLY', ridge, vein), dark.inputs['Factor'])
    link(col.outputs[0], dark.inputs[6])
    gamma = new('ShaderNodeGamma')
    gamma.inputs[1].default_value = 0.9
    link(col.outputs[0], gamma.inputs[0])
    link(gamma.outputs[0], dark.inputs[7])

    pale = new('ShaderNodeMix')
    pale.data_type = 'RGBA'
    link(math_node('MULTIPLY', rnd.outputs['Backfacing'], back), pale.inputs['Factor'])
    link(dark.outputs[2], pale.inputs[6])
    pale.inputs[7].default_value = (0.9, 0.86, 0.88, 1)

    height = math_node('ADD', math_node('MULTIPLY', ridge, -0.5),
                       math_node('ADD', math_node('MULTIPLY', fibre, 0.32),
                                 math_node('MULTIPLY', cells, 0.18)))
    b = new('ShaderNodeBump')
    b.inputs['Strength'].default_value = bump
    b.inputs['Distance'].default_value = 0.02
    link(height, b.inputs['Height'])

    p = new('ShaderNodeBsdfPrincipled')
    link(pale.outputs[2], p.inputs['Base Color'])
    link(b.outputs[0], p.inputs['Normal'])
    p.inputs['Roughness'].default_value = rough
    p.inputs['Specular IOR Level'].default_value = 0.35
    p.inputs['Sheen Weight'].default_value = sheen
    p.inputs['Sheen Roughness'].default_value = 0.4
    tr = new('ShaderNodeBsdfTranslucent')
    link(pale.outputs[2], tr.inputs['Color'])
    link(b.outputs[0], tr.inputs['Normal'])
    mx = new('ShaderNodeMixShader')
    mx.inputs[0].default_value = translucent
    link(p.outputs[0], mx.inputs[1])
    link(tr.outputs[0], mx.inputs[2])
    link(mx.outputs[0], out.inputs[0])
    return m


def solid(name, rough=0.55, subsurface=0.0, bump=0.0, bump_scale=60, coat=0.0):
    """Stems, stamens, seeds: colour attribute with optional soft inside."""
    m, t, out = _nodes(name)
    col = t.nodes.new('ShaderNodeVertexColor')
    col.layer_name = 'Col'
    p = t.nodes.new('ShaderNodeBsdfPrincipled')
    t.links.new(col.outputs[0], p.inputs['Base Color'])
    p.inputs['Roughness'].default_value = rough
    p.inputs['Subsurface Weight'].default_value = subsurface
    p.inputs['Subsurface Radius'].default_value = (0.06, 0.05, 0.04)
    p.inputs['Subsurface Scale'].default_value = 1
    p.inputs['Coat Weight'].default_value = coat
    if bump:
        co = t.nodes.new('ShaderNodeTexCoord')
        n = t.nodes.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = bump_scale
        n.inputs['Detail'].default_value = 4
        b = t.nodes.new('ShaderNodeBump')
        b.inputs['Strength'].default_value = bump
        b.inputs['Distance'].default_value = 0.02
        t.links.new(co.outputs['Object'], n.inputs['Vector'])
        t.links.new(n.outputs[0], b.inputs['Height'])
        t.links.new(b.outputs[0], p.inputs['Normal'])
    t.links.new(p.outputs[0], out.inputs[0])
    return m


def dew():
    """Water: clear glass with a little added gloss, so that the lamps keep a
    bright spot in every drop. Shadows stay light under it."""
    if 'dew' in bpy.data.materials:
        return bpy.data.materials['dew']
    m, t, out = _nodes('dew')
    new, link = t.nodes.new, t.links.new
    glass, gloss = new('ShaderNodeBsdfGlass'), new('ShaderNodeBsdfAnisotropic')
    glass.inputs['IOR'].default_value = 1.33
    glass.inputs['Roughness'].default_value = 0.02
    gloss.inputs['Color'].default_value = (0.10, 0.10, 0.11, 1)
    gloss.inputs['Roughness'].default_value = 0.16
    both, pick = new('ShaderNodeAddShader'), new('ShaderNodeMixShader')
    clear, path = new('ShaderNodeBsdfTransparent'), new('ShaderNodeLightPath')
    clear.inputs['Color'].default_value = (0.86, 0.86, 0.9, 1)
    link(glass.outputs[0], both.inputs[0])
    link(gloss.outputs[0], both.inputs[1])
    link(path.outputs['Is Shadow Ray'], pick.inputs[0])
    link(both.outputs[0], pick.inputs[1])
    link(clear.outputs[0], pick.inputs[2])
    link(pick.outputs[0], out.inputs[0])
    return m


# ---- light, camera, render -----------------------------

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _area(name, location, target, size, power, color):
    d = bpy.data.lights.new(name, 'AREA')
    d.shape = 'DISK'
    d.size = size
    d.energy = power
    d.color = color
    o = bpy.data.objects.new(name, d)
    bpy.context.scene.collection.objects.link(o)
    o.location = location
    o.rotation_euler = (Vector(target) - Vector(location)).to_track_quat('-Z', 'Y').to_euler()
    return o


def light(center=(0, 0, 0), scale=1.0):
    """The one light rig of the whole picture, sized for a subject of radius
    `scale` around `center`: warm-white key from the upper left, violet rim
    from the right and behind, blush light from below left, faint sky."""
    c = Vector(center)
    s = scale
    k = s * s
    _area('key', c + Vector((-4.6, -2.6, 4.4)) * s, c, 1.5 * s, 640 * k, (1, 0.94, 0.88))
    _area('rim', c + Vector((4.4, 2.2, 1.8)) * s, c, 1.6 * s, 620 * k, (0.66, 0.62, 1))
    _area('back', c + Vector((-2.2, 4.6, 2.8)) * s, c, 2.0 * s, 380 * k, (1, 0.72, 0.84))
    _area('low', c + Vector((0.5, -5.0, -2.6)) * s, c, 3.5 * s, 34 * k, (0.9, 0.7, 1))
    w = bpy.data.worlds.new('night')
    bpy.context.scene.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes.get('Background') or w.node_tree.nodes.new('ShaderNodeBackground')
    out = w.node_tree.nodes.get('World Output') or w.node_tree.nodes.new('ShaderNodeOutputWorld')
    w.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[0].default_value = (0.45, 0.45, 0.8, 1)
    bg.inputs[1].default_value = 0.035


def camera(center=(0, 0, 0), radius=1.2, lens=90, width=900, height=900, direction=(0, -1, 0.0)):
    """Look at center so that a ball of `radius` fills the shorter side."""
    d = bpy.data.cameras.new('camera')
    d.lens = lens
    d.sensor_width = 36
    d.sensor_fit = 'AUTO'
    o = bpy.data.objects.new('camera', d)
    sc = bpy.context.scene
    sc.collection.objects.link(o)
    short = min(width, height) / max(width, height)
    dist = radius / (18 / lens * short)
    v = Vector(direction).normalized()
    o.location = Vector(center) + v * dist
    o.rotation_euler = (-v).to_track_quat('-Z', 'Y').to_euler()
    d.clip_end = dist * 10
    sc.camera = o
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    return o


def engine(samples=96, transparent=False, gpu=True):
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    cy.samples = samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.02
    cy.use_denoising = True
    cy.denoiser = 'OPENIMAGEDENOISE'
    cy.max_bounces = 7
    cy.diffuse_bounces = 3
    cy.glossy_bounces = 3
    cy.transmission_bounces = 6
    cy.transparent_max_bounces = 12
    cy.caustics_reflective = cy.caustics_refractive = False
    cy.sample_clamp_indirect = 4
    sc.render.film_transparent = transparent
    sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Punchy'
    sc.view_settings.exposure = 0.6
    cy.device = 'CPU'
    if gpu:
        try:
            prefs = bpy.context.preferences.addons['cycles'].preferences
            prefs.compute_device_type = 'ONEAPI'
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == 'ONEAPI'
            cy.device = 'GPU'
        except Exception as error:
            print('GPU not available, using the CPU:', error)


def shoot(path, samples=96, transparent=False, gpu=True):
    engine(samples, transparent, gpu)
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    sc.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


def args():
    return sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
