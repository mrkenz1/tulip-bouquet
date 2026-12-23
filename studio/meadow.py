"""Meadow flowers: white blossom, delphinium, hydrangea, baby's breath, and a
butterfly to visit them. Everything is grown from numbers with numpy.

blossom(seed, palette='white'|'lilac', drops=0)          radius about 0.8
delphinium(seed, length=4, palette='blue'|'violet', florets=14)
hydrangea(seed, palette='blue', drops=0)                 radius about 1.1
breath(seed, size=2)                                     about `size` tall
butterfly_wing(seed), butterfly_body(seed)               flat in XY, facing +Z

A petal here is a fan: its grid lines leave the base like real veins and end
on a smooth closed outline, so no silhouette has a corner or a pole at the tip.
"""

import math

import bpy
import numpy as np

import kit
from kit import TAU, Noise, bezier, grid, lerp, mix, smooth, srgb

GOLDEN = math.pi * (3 - math.sqrt(5))


# ---- building many small surfaces fast -----------------

class Heap:
    """Collects grids of points and turns them into one mesh object."""

    def __init__(self):
        self.parts = []

    def add(self, points, color, material=0, closed=False, rot=None, loc=(0, 0, 0), scale=1.0):
        p = np.asarray(points, float) * scale
        if rot is not None:
            p = p @ np.asarray(rot).T
        c = np.broadcast_to(np.asarray(color, float), p.shape)
        self.parts.append((p + np.asarray(loc, float), c, material, closed))

    def merge(self, other, rot, loc, scale=1.0):
        """Plant a whole finished heap somewhere else."""
        for p, c, m, closed in other.parts:
            self.add(p, c, m, closed, rot, loc, scale)

    def build(self, name, materials):
        quads, uvs, slots, base = [], [], [], 0
        for p, _, m, closed in self.parts:
            nv, nu = p.shape[:2]
            i = np.arange(nv * nu).reshape(nv, nu) + base
            right = np.roll(i, -1, 1) if closed else i[:, 1:]
            left = i if closed else i[:, :-1]
            q = np.stack([left[:-1], right[:-1], right[1:], left[1:]], -1).reshape(-1, 4)
            uu, vv = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
            uvs.append(np.stack([uu, vv], -1).reshape(-1, 2)[q.reshape(-1) - base])
            quads.append(q)
            slots.append(np.full(len(q), m, np.int32))
            base += nv * nu
        quads = np.concatenate(quads)
        co = np.concatenate([p.reshape(-1, 3) for p, *_ in self.parts])
        col = np.ones((base, 4), np.float32)
        col[:, :3] = np.clip(np.concatenate([c.reshape(-1, 3) for _, c, *_ in self.parts]), 0, 1)
        me = bpy.data.meshes.new(name)
        me.vertices.add(base)
        me.vertices.foreach_set('co', co.astype(np.float32).reshape(-1))
        me.loops.add(quads.size)
        me.loops.foreach_set('vertex_index', quads.reshape(-1).astype(np.int32))
        me.polygons.add(len(quads))
        me.polygons.foreach_set('loop_start', np.arange(0, quads.size, 4, dtype=np.int32))
        for m in materials:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', np.concatenate(slots))
        me.update(calc_edges=True)
        me.polygons.foreach_set('use_smooth', np.ones(len(quads), bool))
        me.uv_layers.new(name='UVMap').data.foreach_set(
            'uv', np.concatenate(uvs).astype(np.float32).reshape(-1))
        me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set(
            'color', col.reshape(-1))
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def aim(axis, roll=0.0):
    """3x3 rotation whose +Z points along axis."""
    return np.array(kit.frame(axis, roll))[:3, :3]


def pipe(path, radius, sides=8):
    """Grid of points of a tube along a path (for Heap.add, closed=True)."""
    path = np.asarray(path, float)
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    x = np.cross(t, (0.31, 0.95, 0.07))
    x /= np.linalg.norm(x, axis=1, keepdims=True) + 1e-9
    y = np.cross(t, x)
    a = np.linspace(0, TAU, sides, endpoint=False)
    r = np.broadcast_to(np.asarray(radius, float), (len(path),))[:, None, None]
    return path[:, None] + r * (x[:, None] * np.cos(a)[None, :, None]
                                + y[:, None] * np.sin(a)[None, :, None])


def bead(rx=1.0, ry=1.0, rz=1.0, rows=10, sides=12, groove=0.0):
    """Ellipsoid grid; groove pinches it into two lobes, like an anther."""
    t = np.linspace(0.02, math.pi - 0.02, rows)[:, None]
    a = np.linspace(0, TAU, sides, endpoint=False)[None]
    k = 1 - groove * np.cos(a) ** 8
    return np.stack([np.sin(t) * np.cos(a) * rx, np.sin(t) * np.sin(a) * ry * k,
                     -np.cos(t) * rz * np.ones_like(a)], -1)


def dewdrop():
    """Water that never turns black against a night sky: half true glass, half
    clear film with a bright fresnel shine."""
    m, t, out = kit._nodes('dewdrop')
    new, link = t.nodes.new, t.links.new
    glass, clear, shine = (new('ShaderNodeBsdf' + k) for k in ('Glass', 'Transparent', 'Glossy'))
    glass.inputs['IOR'].default_value = 1.33
    glass.inputs['Roughness'].default_value = 0.0
    shine.inputs['Roughness'].default_value = 0.04
    fresnel, path = new('ShaderNodeFresnel'), new('ShaderNodeLightPath')
    fresnel.inputs['IOR'].default_value = 1.6
    film, water, final = (new('ShaderNodeMixShader') for _ in range(3))
    for mixer, factor, a, b in ((film, fresnel.outputs[0], clear, shine), (water, 0.35, film, glass),
                                (final, path.outputs['Is Shadow Ray'], water, clear)):
        if isinstance(factor, float):
            mixer.inputs[0].default_value = factor
        else:
            link(factor, mixer.inputs[0])
        link(a.outputs[0], mixer.inputs[1])
        link(b.outputs[0], mixer.inputs[2])
    link(final.outputs[0], out.inputs[0])
    return m


# ---- one petal -----------------------------------------

def lobe(seed, length=1.0, width=1.0, claw=0.35, rise=(0.5, 0.1), curl=1.0, cup=0.25,
         roll=0.0, ruffle=0.05, waves=3.0, recurve=0.0, notch=0.0, jag=0.02,
         crease=0.0, pleat=0.01, point=0.0, nu=91, nv=61):
    """A petal growing from the origin along +Y, upper side towards +Z.

    rise: elevation angle at base and tip; curl: how late the bend happens.
    cup: edges lifted; roll: one edge over the neighbour; point: pinched tip.
    Returns points, u (-1..1 around the fan), v (0 base .. 1 rim), y/length.
    """
    n = Noise(seed)
    u, v = grid(nu, nv)
    v = v ** 0.85
    a = u * math.pi / 2 * 0.998
    rim = 1 + jag * n.fbm(u * 5 + 7, 0.3) * 1.6 + 0.35 * jag * n(u * 26, 5.5)
    rim = rim - notch * np.exp(-(((u - 0.04) / 0.10) ** 2))
    # the wobble of the outline fades towards the base of the petal
    k = v * lerp(1, rim, smooth(0.25, 1, v))
    x = 0.5 * np.sin(2 * a) * k
    y = np.cos(a) ** 2 * k
    if point:
        x = x * (1 - point * smooth(0.45, 1.05, y))
        y = y * (1 + 0.12 * point * np.exp(-((u / 0.16) ** 2)) * v ** 4)
    x = x * width * (claw + (1 - claw) * smooth(-0.05, 0.6, y))
    # height above the middle line: cup, twist, ruffles, soft pleats
    q = 2 * x / width
    h = cup * width * 0.5 * q ** 2 * (1 - 0.35 * y) + roll * x
    edge = smooth(0.35, 1.0, v) ** 1.6
    h = h + ruffle * edge * (n(u * waves + 3.1, v * 0.7, 1.7) * 1.3
                             + 0.45 * n(u * waves * 2.7, v * 1.4, 9.2))
    h = h + pleat * smooth(0.05, 0.6, v) * n(u * 11, v * 1.1, 4.4)
    h = h + 0.05 * length * n.fbm(x / width * 2.2 + 5, y * 2.2, 2.0) * smooth(0, 0.5, y)
    h = h - crease * np.exp(-((q / 0.13) ** 2)) * smooth(0.02, 0.25, y) * (1 - 0.7 * smooth(0.5, 1, y))
    h = h - recurve * smooth(0.62, 1.05, v) ** 2 * (0.75 + 0.5 * n(u * 2.2, 8.8))
    # bend the middle line
    s = np.linspace(0, 1.3, 260)
    e = rise[0] + (rise[1] - rise[0]) * s ** curl
    cy = np.concatenate([[0], np.cumsum(np.cos(e))])[:-1] * s[1] * length
    cz = np.concatenate([[0], np.cumsum(np.sin(e))])[:-1] * s[1] * length
    ey = np.interp(y, s, e)
    p = np.stack([x, np.interp(y, s, cy) - h * np.sin(ey),
                  np.interp(y, s, cz) + h * np.cos(ey)], -1)
    return p, u, v, y


def around(points, angle, out=0.0, lift=0.0):
    """Turn a petal about +Z so that it grows towards `angle`."""
    c, s = math.cos(angle), math.sin(angle)
    x, y, z = points[..., 0], points[..., 1] + out, points[..., 2] + lift
    return np.stack([x * s + y * c, -x * c + y * s, z], -1)


def veins(n, u, v, count=9, sharp=9.0):
    """Branching fine lines along the fan, 0..1."""
    wander = 0.10 * n(u * 3, v * 2.5, 6.1)
    a = np.clip(1 - np.abs(n((u + wander) * count, v * 0.9, 2.2)) * sharp, 0, 1)
    b = np.clip(1 - np.abs(n((u + wander) * count * 2.1, v * 1.3, 7.2)) * sharp * 0.8, 0, 1)
    return np.maximum(a, b * smooth(0.3, 0.7, v) * 0.7)


# ---- 1. white blossom ----------------------------------

BLOSSOM = {
    'white': dict(body='#fbf9fe', shade='#b7a6e2', blush='#ddd2f6', throat='#cfd98a', rim='#fffdfd'),
    'lilac': dict(body='#cdb6f0', shade='#7f5fc9', blush='#b088e6', throat='#e9e2c0', rim='#ece2fb'),
}


def _stamens(heap, rng, count, inner, reach, height, size, filament, anther):
    """A loose ring of curved threads with two-lobed anthers."""
    for i in range(count):
        a = i * GOLDEN + rng.normal(0, 0.12)
        k = math.sqrt((i + 0.5) / count)
        r = inner + (reach - inner) * k * rng.uniform(0.82, 1.12)
        z = height * (1.1 - 0.55 * k ** 2) * rng.uniform(0.82, 1.15)
        d = np.array([math.cos(a), math.sin(a), 0])
        side = np.array([-d[1], d[0], 0]) * rng.normal(0, 0.03)
        tip = d * r + side + (0, 0, z)
        path = bezier([d * inner * 0.7, d * inner * 1.1 + (0, 0, z * 0.6), tip - (0, 0, z * 0.12), tip],
                      np.linspace(0, 1, 10))
        shade = mix(srgb(filament[0]), srgb(filament[1]), np.linspace(0, 1, 10))
        heap.add(pipe(path, np.linspace(0.0062, 0.0036, 10) * size, 6), shade[:, None], 1, True)
        axis = d * rng.uniform(-0.2, 0.9) + rng.normal(0, 0.45, 3) + (0, 0, 0.45)
        s = 0.021 * size * rng.uniform(0.8, 1.2)
        tint = mix(srgb(anther[0]), srgb(anther[1]), rng.uniform(0, 1)) * rng.uniform(0.85, 1.1)
        heap.add(bead(0.62, 0.55, 1.15, 10, 14, 0.4) * s, tint, 2, True, aim(axis, rng.uniform(0, 6)), tip)


def blossom(seed=1, palette='white', drops=0, petals=None):
    """White blossom with five or six broad ruffled petals and golden stamens."""
    rng = np.random.default_rng(seed)
    c = {k: srgb(q) for k, q in BLOSSOM[palette].items()}
    count = petals or int(rng.choice([5, 6, 6]))
    heap = Heap()
    turn = rng.uniform(0, TAU)
    for i in range(count):
        # petals alternate between an upper and a lower whorl; with an odd
        # count the last one slips in half-way
        low = 0.5 if count % 2 and i == count - 1 else i % 2
        n = Noise(seed * 101 + i)
        size = rng.uniform(0.93, 1.06)
        p, u, v, y = lobe(
            seed * 57 + i, 0.82 * size, 0.76 * size * rng.uniform(0.92, 1.10) * (6 / count) ** 0.8,
            claw=0.40, rise=(0.80 - 0.42 * low + rng.normal(0, 0.05), rng.uniform(-0.15, 0.25) - 0.28 * low),
            curl=0.8, cup=0.36 - 0.24 * low + rng.normal(0, 0.05), roll=rng.normal(0, 0.05), ruffle=0.062,
            waves=rng.uniform(2.4, 3.6), recurve=rng.uniform(0.0, 0.09),
            notch=rng.uniform(0, 0.09), jag=0.05, crease=0.012, pleat=0.016, nu=181, nv=131)
        p = around(p, turn + i * TAU / count + rng.normal(0, 0.07), 0.045, -0.03 * low)
        line = veins(n, u, v, 10)
        cloud = n.fbm(u * 2.2, v * 2.5, 3.3)
        f = mix(c['body'], c['blush'], smooth(-0.1, 0.45, cloud) * 0.45)
        f = mix(f, c['shade'], (1 - smooth(0.12, 0.62, v)) * 0.55)
        f = mix(f, c['shade'], line * 0.30 * (1 - 0.6 * smooth(0.6, 1, v)))
        f = mix(f, c['throat'], (1 - smooth(0.06, 0.30, v)) * 0.8)
        f = mix(f, c['rim'], smooth(0.955, 0.995, v) * 0.8)
        heap.add(p, f, 0)
    leaf = kit.petal('blossom petal', translucent=0.42, rough=0.52, vein=0.35, vein_scale=22,
                     bump=0.35, sheen=0.2, back=0.1)
    body = heap.build('blossom', [leaf])
    parts = [body]
    if drops:
        parts += kit.scatter_drops(body, drops, 0.012, seed + 5, dewdrop(), keep=lambda q, m: (m[:, 2] > 0.35)
                                   & (np.hypot(q[:, 0], q[:, 1]) > 0.28))
    # the green button: a dome of tiny blunt carpels
    core = Heap()
    core.add(bead(0.085, 0.085, 0.07, 16, 24), srgb('#7f9a2e') * 0.6, 0, True, loc=(0, 0, 0.07))
    core.add(bead(0.075, 0.075, 0.06, 14, 20), srgb('#8fa65a') * 0.7, 0, True, loc=(0, 0, -0.03))
    for i in range(110):
        k = (i + 0.5) / 110
        t = math.acos(1 - k * 0.95)
        a = i * GOLDEN
        d = np.array([math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)])
        tint = mix(srgb('#c9d957'), srgb('#7f9c2c'), k ** 0.7) * rng.uniform(0.8, 1.15)
        core.add(bead(0.0085, 0.0085, 0.017, 7, 8), tint, 0, True, aim(d),
                 d * (0.088, 0.088, 0.075) + (0, 0, 0.07))
    _stamens(core, rng, 78, 0.095, 0.25, 0.155, 1.0, ('#dbe39a', '#fff6d0'), ('#f0b429', '#ffe08a'))
    parts.append(core.build('core', [
        kit.solid('carpel', 0.5), kit.solid('filament', 0.45), kit.solid('anther', 0.75, bump=0.5, bump_scale=160)]))
    return kit.join('blossom', parts)


# ---- 2. delphinium -------------------------------------

DELPHINIUM = {
    'blue': dict(base='#7a32d8', body='#4a48f0', pale='#a19cff', rim='#d3d0ff', eye='#fbf8ff', bud='#5552d6'),
    'violet': dict(base='#5a1fb0', body='#7a3fdc', pale='#b48cf5', rim='#d9c2ff', eye='#fbf3ff', bud='#7a55c4'),
}


def _larkspur(seed, c, openness=1.0):
    """One floret of radius 1 opening towards +Z, with a pale bee and a spur."""
    rng = np.random.default_rng(seed)
    heap = Heap()
    hue = rng.uniform(0, 1)
    for i in range(5):
        n = Noise(seed * 13 + i)
        low = i in (1, 3)
        size = rng.uniform(0.9, 1.06)
        shut = (1 - openness) * 1.15
        p, u, v, y = lobe(
            seed * 7 + i, 0.98 * size, 0.80 * size * rng.uniform(0.88, 1.12), claw=0.25,
            rise=(0.85 + shut * 0.5 - 0.35 * low, rng.uniform(-0.55, 0.25) + shut * 1.3), curl=0.9,
            cup=0.55 - 0.35 * low + rng.normal(0, 0.08), roll=rng.normal(0, 0.10), ruffle=0.10, waves=3.0,
            recurve=rng.uniform(0, 0.14), jag=0.07, crease=0.05, pleat=0.024, point=rng.uniform(0.25, 0.55),
            nu=91, nv=59)
        p = around(p, math.pi / 2 + i * TAU / 5 + rng.normal(0, 0.07), 0.05, -0.05 * low)
        streak = n(u * 13, v * 1.2, 8.3) * 0.16
        f = mix(c['body'], c['pale'], np.clip(0.28 + 0.6 * n.fbm(u * 2, v * 2.2, 1.1) + 0.4 * hue + streak, 0, 1))
        # the mauve second hue: strong at the heart, a loose patch further out
        mauve = np.clip((1 - smooth(0.2, 0.8, v)) * 0.8 + 0.6 * n(u * 1.6, v * 1.8, 4.0) + streak, 0, 1)
        f = mix(f, c['base'], mauve * 0.8)
        f = mix(f, c['base'] * 0.30, veins(n, u, v, 8, 7) * 0.6)
        f = mix(f, c['rim'], np.exp(-((u / 0.10) ** 2)) * smooth(0.82, 1, v) * 0.6)
        f = mix(f, c['rim'], smooth(0.93, 1, v) * 0.6)
        heap.add(p, f, 0)
    # the bee: four small notched petals standing in the throat
    for i in range(4):
        up = i < 2
        n = Noise(seed * 17 + i)
        p, u, v, y = lobe(seed * 19 + i, 0.33 if up else 0.27, 0.25, claw=0.5, rise=(1.25, 0.35), cup=0.6,
                          ruffle=0.05, waves=3, notch=0.35, jag=0.16, pleat=0.01, nu=31, nv=25)
        p = around(p, (0.32 if up else 0.18) * math.pi * (1, -1)[i % 2] + (math.pi / 2 if up else -math.pi / 2),
                   0.02, 0.10)
        f = mix(c['eye'], c['pale'], np.clip(0.2 + n.fbm(u * 3, v * 3), 0, 1) * 0.6)
        f = mix(f, srgb('#cfd58a'), (1 - smooth(0.1, 0.5, v)) * 0.5)
        heap.add(p, f, 0)
    for i in range(9):
        a, r = i * GOLDEN, 0.02 + 0.018 * math.sqrt(i)
        tip = np.array([r * 1.5 * math.cos(a), r * 1.5 * math.sin(a), rng.uniform(0.22, 0.30)])
        heap.add(pipe(bezier([(0, 0, 0.05), tip * (0.6, 0.6, 0.7), tip], np.linspace(0, 1, 6)), 0.008, 5),
                 srgb('#dfe3b0'), 1, True)
        heap.add(bead(0.022, 0.018, 0.032, 6, 8), srgb('#5b4a63'), 1, True, aim(rng.normal(0, 1, 3)), tip)
    # throat cup and the spur curving away behind the flower
    s = np.linspace(0, 1, 18)
    spur = bezier([(0, 0, 0.12), (0, 0.03, -0.2), (0, 0.22, -0.5), (0, 0.16, -0.95)], s)
    heap.add(pipe(spur, 0.10 * (1 - s) ** 0.7 + 0.018, 10), mix(c['base'], c['pale'], s * 0.5)[:, None], 0, True)
    return heap


def _bud(seed, c, ripe):
    """Closed bud of radius 1: a furrowed drop, green when young."""
    rng = np.random.default_rng(seed)
    n = Noise(seed)
    t = np.linspace(0.01, math.pi - 0.01, 30)[:, None]
    a = np.linspace(0, TAU, 40, endpoint=False)[None]
    furrow = np.abs(np.sin(2.5 * a + 0.5 * np.cos(t)))
    r = np.sin(t) ** 0.9 * (0.80 + 0.12 * furrow ** 0.5 + 0.05 * n(np.cos(a) * 2, np.sin(a) * 2, t))
    z = -np.cos(t) * 1.05 + 0.18 * smooth(2.2, 3.1, t)
    p = np.stack([r * np.cos(a), r * np.sin(a), z * np.ones_like(a)], -1)
    green = srgb('#7f9d5c')
    f = mix(green, c['bud'], np.clip(ripe * 1.3 - 0.35 * smooth(0.6, 1.0, z) + 0.2 * n(a, t * 2), 0, 1)
            * np.ones_like(a))
    f = mix(f, c['pale'], np.clip(n(a * 9, t * 1.5, 3.0) + 0.1, 0, 1) * 0.45 * np.ones_like(t))
    f = f * (0.40 + 0.70 * furrow[..., None] ** 0.7 * np.ones_like(t)[..., None])
    heap = Heap()
    heap.add(p, f, 0, True)
    s = np.linspace(0, 1, 10)
    heap.add(pipe(bezier([(0, 0, -0.9), (0, 0.2, -1.3), (0, rng.uniform(0.2, 0.6), -1.9)], s),
                  0.24 * (1 - s) + 0.05, 8), mix(c['bud'], green, 0.4), 0, True)
    return heap


def delphinium(seed=1, length=4.0, palette='blue', florets=14):
    """A bending spike of blue larkspur florets, buds at the tip."""
    rng = np.random.default_rng(seed)
    c = {k: srgb(q) for k, q in DELPHINIUM[palette].items()}
    L = length
    flip = rng.choice([-1, 1])
    spine = np.array([(0, 0, 0), (-0.17 * flip, 0.0, 0.33), (0.20 * flip, 0.02, 0.62),
                      (0.05 * flip, -0.03, 1.0)]) * L
    t = np.linspace(0, 1, 160)
    heap = Heap()
    stem = mix(srgb('#4d6b34'), srgb('#6d6a7c'), smooth(0.3, 1, t))
    heap.add(pipe(bezier(spine, t), lerp(0.034, 0.009, t ** 0.8), 12), stem[:, None], 1, True)
    buds = max(11, int(florets * 1.15))
    total = florets + buds
    for i in range(total):
        k = i / (total - 1)
        opened = i < florets
        at = 0.13 + 0.87 * k ** 0.86
        root = bezier(spine, at)
        # helix around the stem, folded towards the viewer (-Y)
        turn = (i * GOLDEN + rng.normal(0, 0.15)) % TAU - math.pi
        a = -math.pi / 2 + turn * 0.62
        d = np.array([math.cos(a), math.sin(a), 0.0])
        if opened:
            j = i / max(florets - 1, 1)
            r = lerp(0.37, 0.20, j ** 1.5) * rng.uniform(0.92, 1.08)
            reach = lerp(0.36, 0.22, j) * rng.uniform(0.9, 1.15)
            axis = d + (0, -0.35, rng.uniform(-0.12, 0.30))
            place = root + d * reach + (0, 0, reach * 0.35)
            bloom = _larkspur(seed * 1000 + i, c, 1 - 0.75 * smooth(0.62, 1.0, j) * rng.uniform(0.6, 1))
            heap.merge(bloom, aim(axis, rng.normal(0, 0.35)), place, r)
            back = place - axis / np.linalg.norm(axis) * r * 0.10
        else:
            j = (i - florets) / (buds - 1)
            r = lerp(0.095, 0.025, j ** 0.7) * rng.uniform(0.9, 1.1)
            reach = lerp(0.23, 0.030, j ** 0.7)
            axis = d * lerp(1.0, 0.35, j) + (0, 0, lerp(0.35, 1.1, j))
            place = root + d * reach + (0, 0, reach * 0.6)
            heap.merge(_bud(seed * 1000 + i, c, 1 - 0.8 * j), aim(axis, rng.uniform(0, 6)), place, r)
            back = place - axis / np.linalg.norm(axis) * r
        s = np.linspace(0, 1, 14)
        stalk = bezier([root, root + d * reach * 0.35 + (0, 0, -0.01), back - np.array(axis) * reach * 0.3, back], s)
        heap.add(pipe(stalk, lerp(0.013, 0.009, s) * lerp(1, 0.6, k), 7),
                 mix(srgb('#5a7440'), c['bud'], s * 0.6)[:, None], 1, True)
        # a narrow bract under every stalk
        p, u, v, y = lobe(seed * 31 + i, lerp(0.20, 0.08, k), lerp(0.05, 0.02, k), claw=0.8, rise=(1.0, 0.2),
                          cup=0.6, ruffle=0.004, jag=0, pleat=0, point=0.7, nu=13, nv=17)
        heap.add(around(p, a + rng.normal(0, 0.3)), mix(srgb('#6f8f4a'), srgb('#7c7a9a'), v * 0.6), 1, loc=root)
    return heap.build('delphinium', [
        kit.petal('larkspur', translucent=0.34, rough=0.45, vein=0.45, vein_scale=16, bump=0.45, sheen=0.25, back=0.15),
        kit.solid('spike', 0.6, bump=0.15)])


# ---- 3. hydrangea --------------------------------------

HYDRANGEA = {
    'blue': ('#4a68ee', '#6688fb', '#8088fa', '#aa8ef8', '#cdbcfd'),
    'lilac': ('#8a5fe0', '#a678ec', '#c08ff0', '#8f86f0', '#dcbcf8'),
}


def hydrangea(seed=1, palette='blue', drops=0, florets=96):
    """A mop head: a dome of overlapping four-petalled florets."""
    rng = np.random.default_rng(seed)
    n = Noise(seed)
    tones = [srgb(q) for q in HYDRANGEA[palette]]
    heap, rest = Heap(), Heap()
    squash = 0.80
    for i in range(florets):
        k = (i + 0.5) / florets
        t = math.acos(1 - k * 1.22)
        a = i * GOLDEN + rng.normal(0, 0.035)
        d = np.array([math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)])
        layer = (1.0, -1.0, 0.0)[i % 3]             # upper, lower and middle storey
        depth = 0.96 + 0.050 * layer + rng.uniform(-0.015, 0.015)
        place = d * depth * (1, 1, squash)
        axis = d * (1, 1, 1.15) + rng.normal(0, 0.13, 3)
        turn = rng.uniform(0, TAU)
        rot = aim(axis, turn)
        r = rng.uniform(0.20, 0.26)
        # colour drifts over the head and jumps a little between florets
        w = np.clip(1.9 + 2.8 * n(d[0] * 1.4 + 9, d[1] * 1.4, d[2]) + rng.normal(0, 1.0), 0, 3.99)
        body = mix(tones[int(w)], tones[int(w) + 1], w % 1)
        pale = mix(body, srgb('#e6e6ff'), 0.45)
        deep = body ** 1.35 * 0.75
        for j in range(4):
            q = Noise(seed * 977 + i * 4 + j)
            low = j % 2
            size = rng.uniform(0.9, 1.08) * r
            p, u, v, y = lobe(
                seed * 331 + i * 4 + j, size, size * rng.uniform(1.12, 1.32), claw=0.42,
                rise=(0.32 - 0.20 * low + 0.05 * layer, rng.uniform(-0.55, -0.20) + 0.14 * layer - 0.06 * low), cup=rng.uniform(0.08, 0.2) - 0.08 * low,
                roll=rng.normal(0, 0.04), ruffle=0.10 * size, waves=2.4, recurve=0.06 * size,
                jag=0.05, crease=0.05 * size, pleat=0.02 * size, point=rng.uniform(0.12, 0.34), nu=57, nv=41)
            p = around(p, j * TAU / 4 + rng.normal(0, 0.07), 0.004, -0.014 * low)
            f = mix(body, pale, np.clip(0.38 + 0.9 * q.fbm(u * 1.8, v * 2, 1.0), 0, 1) * 0.65)
            f = mix(f, deep, (1 - smooth(0.1, 0.65, v)) * 0.7)
            f = mix(f, deep, veins(q, u, v, 6, 6) * 0.5)
            f = mix(f, srgb('#dfe6d0'), (1 - smooth(0.03, 0.16, v)) * 0.6)
            f = mix(f, pale, smooth(0.92, 1, v) * 0.85)
            heap.add(p, f, 0, rot=rot, loc=place)
        # bead in the middle, with a few tiny ones around
        rest.add(bead(0.017, 0.017, 0.016, 10, 14), mix(body, srgb('#e8ecff'), 0.30), 0, True, rot,
                 place + rot @ (0, 0, 0.018))
        for j in range(4):
            b = j * TAU / 4 + 0.78
            rest.add(bead(0.010, 0.007, 0.005, 7, 10), mix(pale, srgb('#dfe6c0'), 0.35), 0, True,
                     rot @ aim((0, 0, 1), b), place + rot @ (0.021 * math.cos(b), 0.021 * math.sin(b), 0.010))
        s = np.linspace(0, 1, 8)
        foot = d * (0.25, 0.25, 0.12)
        rest.add(pipe(bezier([foot, place * 0.6, place - rot[:, 2] * 0.12, place], s), 0.011, 6),
                 mix(srgb('#4c6a3a'), body, s * 0.5)[:, None], 0, True)
    # unopened buds deep in the gaps
    for i in range(70):
        k = (i + 0.5) / 70
        t = math.acos(1 - k * 1.1)
        a = i * GOLDEN + 1.3
        d = np.array([math.sin(t) * math.cos(a), math.sin(t) * math.sin(a), math.cos(t)])
        rest.add(bead(1, 1, 1.1, 8, 10) * rng.uniform(0.014, 0.026), mix(tones[1], srgb('#8fa06a'), rng.uniform(0.2, 0.8)) * 0.7,
                 0, True, loc=d * (0.86, 0.86, 0.86 * squash) * rng.uniform(0.92, 1.02))
    # a dark heart, so that light never leaks through the head
    rest.add(bead(0.74, 0.74, 0.57, 24, 36), srgb('#141a2a'), 0, True, loc=(0, 0, 0.0))
    head = heap.build('hydrangea', [kit.petal('hydrangea', translucent=0.30, rough=0.5, vein=0.5,
                                              vein_scale=15, bump=0.32, sheen=0.2, back=0.1)])
    parts = [head]
    if drops:
        parts += kit.scatter_drops(head, drops, 0.012, seed + 5, dewdrop(),
                                   keep=lambda q, m: (m[:, 2] > 0.2) & (np.linalg.norm(q, axis=1) > 0.80))
    parts.append(rest.build('beads', [kit.solid('bead', 0.45)]))
    return kit.join('hydrangea', parts)


# ---- 4. baby's breath ----------------------------------

def _puff(seed, layers=(6, 7, 6, 5)):
    """A tiny double white flower of radius 1."""
    rng = np.random.default_rng(seed)
    heap = Heap()
    for k, count in enumerate(layers):
        f = k / (len(layers) - 1)
        for i in range(count):
            p, u, v, y = lobe(
                seed * 41 + k * 10 + i, lerp(1.0, 0.62, f) * rng.uniform(0.85, 1.1), lerp(0.72, 0.50, f), claw=0.3,
                rise=(lerp(0.30, 1.40, f), lerp(-0.35, 1.25, f) + rng.normal(0, 0.18)), cup=rng.uniform(0.0, 0.5),
                roll=rng.uniform(-0.2, 0.2), ruffle=0.09, waves=3, notch=rng.uniform(0.05, 0.2), jag=0.12,
                pleat=0.03, nu=17, nv=11)
            p = around(p, i * TAU / count + k * 0.7 + rng.normal(0, 0.12), 0.03, 0.06 * k)
            c = mix(srgb('#ffffff'), srgb('#d9d2ee'), (1 - smooth(0.1, 0.6, v)) * 0.4)
            c = mix(c, srgb('#c9d79a'), (1 - smooth(0.0, 0.30, v)) * 0.6)
            heap.add(p, c, 0)
    a = np.linspace(0, 1, 9)
    heap.add(pipe(np.stack([a * 0, a * 0, lerp(-0.55, 0.10, a)], -1), 0.07 + 0.17 * np.sin(a * 1.9) ** 0.8, 9),
             mix(srgb('#5f8040'), srgb('#a9c07a'), a)[:, None], 1, True)
    return heap


def breath(seed=1, size=2.0, flowers=120):
    """An airy spray: thread-thin forks that end in tiny white flowers."""
    rng = np.random.default_rng(seed)
    heap = Heap()
    tips = []
    green = (srgb('#4f6f38'), srgb('#8fae68'))

    def grow(start, direction, reach, level):
        direction = direction / np.linalg.norm(direction)
        bend = rng.normal(0, 0.16, 3) * reach
        end = start + direction * reach + (0, 0, 0.10 * reach)
        s = np.linspace(0, 1, 12)
        path = bezier([start, start + direction * reach * 0.5 + bend, end], s)
        r = (0.0095, 0.0062, 0.0044, 0.0033, 0.0028)[level] * size / 2
        heap.add(pipe(path, r * lerp(1.12, 0.85, s), 6), mix(*green, np.clip(level / 4 + s * 0.2, 0, 1))[:, None], 1, True)
        ahead = path[-1] - path[-2]
        ahead /= np.linalg.norm(ahead)
        # short side shoots fill the lower and inner parts of the cloud
        if 0 < level < 4:
            for at in rng.choice([4, 5, 6, 7, 8], 2 if level < 3 else 1, replace=False):
                turn = rng.uniform(0, TAU)
                side = aim(ahead, turn) @ (math.sin(0.95), 0, math.cos(0.95))
                grow(path[at], side, size * rng.uniform(0.06, 0.15) / level ** 0.4, max(level + 1, 3))
        if level == 4 or (level == 3 and rng.random() < 0.25):
            tips.append((path[-1], ahead))
            return
        # a pair of tiny leaves at each fork
        for side in (0, math.pi):
            p, _, v, _ = lobe(int(rng.integers(1 << 30)), 0.045 * size, 0.010 * size, claw=0.8, rise=(0.9, 0.3),
                              ruffle=0, jag=0, pleat=0, point=0.8, nu=9, nv=9)
            heap.add(around(p, side + level), mix(*green, v), 1, rot=aim(ahead), loc=path[-1])
        for i in range((5, 3, 3, 2)[level]):
            around_stem = i * TAU / (5, 3, 3, 2)[level] + rng.uniform(-0.5, 0.5) + level * 0.9
            spread = rng.uniform(0.25, 0.80)
            side = aim(ahead, around_stem) @ (math.sin(spread), 0, math.cos(spread))
            grow(path[-1], side + (0, 0, 0.12), size * (0.24, 0.19, 0.125, 0.07)[level] * rng.uniform(0.6, 1.35), level + 1)

    grow(np.zeros(3), np.array([0.06, 0, 1.0]), size * 0.24, 0)
    kinds = [_puff(seed * 100 + i) for i in range(8)]
    order = rng.permutation(len(tips))
    for rank, i in enumerate(order):
        place, ahead = tips[i]
        axis = ahead + rng.normal(0, 0.35, 3)
        if rank < flowers:
            r = size * rng.uniform(0.019, 0.031)
            heap.merge(kinds[rank % 8], aim(axis, rng.uniform(0, 6)), place + ahead * r * 0.4, r)
        else:
            r = size * rng.uniform(0.005, 0.0095)
            tint = mix(srgb('#f4f5ec'), srgb('#7f9d55'), 1 - smooth(0.35, 0.75, np.linspace(0, 1, 9)))
            heap.add(bead(0.9, 0.9, 1.15, 9, 10) * r, tint[:, None], 1, True, aim(axis), place + ahead * r)
    return heap.build('breath', [
        kit.petal('puff', translucent=0.35, rough=0.6, vein=0.2, vein_scale=8, bump=0.2, sheen=0.2, back=0.0),
        kit.solid('thread', 0.55)])


# ---- 5. butterfly --------------------------------------

def _spline(points, count):
    """Catmull-Rom curve through points, evenly spaced along its length."""
    p = np.asarray(points, float)
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    t = np.linspace(0, len(p) - 1.0001, 4000)
    i = t.astype(int)
    f = (t - i)[:, None]
    a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
    curve = 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f ** 2 + (3 * b - a - 3 * c + d) * f ** 3)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(curve, axis=0), axis=1))])
    want = np.linspace(0, s[-1], count)
    return np.stack([np.interp(want, s, curve[:, k]) for k in range(p.shape[1])], -1)


def _distance(p, path):
    """Distance from every point of a (..., 2) field to a polyline."""
    x, y = p[..., 0].astype(np.float32), p[..., 1].astype(np.float32)
    best = np.full(x.shape, 81, np.float32)
    for a, b in zip(path[:-1], path[1:]):
        (ax, ay), (dx, dy) = a.tolist(), (b - a).tolist()
        t = np.clip(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-12), 0, 1)
        best = np.minimum(best, (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2)
    return np.sqrt(best)


# outline from the root along the front edge, veins as control points, and
# the points where veins meet the outer margin (in order along the outline)
FORE = dict(
    outline=[(0, .06), (.10, .30), (.34, .58), (.66, .82), (.95, .93), (1.09, .915), (1.13, .80), (1.07, .60),
             (.99, .40), (.90, .20), (.80, .06), (.62, -.01), (.30, -.03), (.10, .0), (0, .06)],
    cell=[[(0, .06), (.20, .36), (.58, .60)], [(0, .06), (.25, .15), (.52, .27)],
          [(.58, .60), (.53, .48), (.555, .40), (.52, .27)]],
    ends=[(.98, .94), (1.12, .87), (1.11, .72), (1.05, .55), (.99, .40), (.93, .25), (.82, .08)],
    starts=[(.44, .53), (.58, .60), (.575, .56), (.55, .43), (.52, .27), (.40, .215), (.02, .055)])
HIND = dict(
    outline=[(0, 0), (.12, .13), (.35, .24), (.62, .22), (.81, .07), (.87, -.17), (.78, -.44), (.64, -.62),
             (.47, -.74), (.30, -.78), (.17, -.70), (.09, -.52), (.03, -.25), (0, 0)],
    cell=[[(0, 0), (.20, .03), (.42, -.04)], [(0, 0), (.12, -.14), (.29, -.31)],
          [(.42, -.04), (.37, -.17), (.29, -.31)]],
    ends=[(.74, .14), (.86, -.05), (.84, -.29), (.71, -.55), (.56, -.69), (.38, -.77), (.20, -.73)],
    starts=[(.22, .025), (.42, -.04), (.395, -.12), (.34, -.23), (.29, -.31), (.21, -.225), (.02, -.03)])


def _membrane(heap, plan, seed, lift, scallop, fore, nu=720, nv=340):
    n = Noise(seed)
    rng = np.random.default_rng(seed)
    root = np.array(plan['outline'][0], float)
    line = _spline(plan['outline'], nu)
    ends = np.array(plan['ends'], float)
    at = np.array([np.argmin(np.linalg.norm(line - e, axis=1)) for e in ends])
    # scallops: the margin sinks a little between two veins
    dip = np.zeros(nu)
    for a, b in zip(at[:-1], at[1:]):
        dip[a:b] = np.sin(np.linspace(0, math.pi, b - a)) ** 1.3
    wobble = 0.006 * n.fbm(np.linspace(0, 40, nu), 0.5)
    line = root + (line - root) * (1 - scallop * dip + wobble)[:, None]
    v = np.linspace(0, 1, nv)[:, None] ** 0.8
    p = root + (line - root)[None] * v[..., None]
    size = np.linalg.norm(line - root, axis=1)[None]
    gap = (1 - v) * size                                     # distance from the rim, along the fan
    outer = smooth(at[0] - 60, at[0] + 40, np.arange(nu)) * (1 - smooth(at[-1] - 10, at[-1] + 40, np.arange(nu)))
    # veins
    s = np.linspace(0, 1, 13)
    paths = [bezier(q, s) for q in plan['cell']]
    frame = np.concatenate([bezier(q, np.linspace(0, 1, 60)) for q in plan['cell']])
    for a, b, e in zip(plan['starts'], at, ends):
        a, b = frame[np.argmin(np.linalg.norm(frame - a, axis=1))], line[b]
        d = b - a
        paths.append(bezier([a, a + d * 0.5 + np.array([-d[1], d[0]]) * 0.06 * rng.uniform(-1, 1.4), b], s))
    near = np.min([_distance(p, q) for q in paths], axis=0)
    front = _distance(p, line[:at[0] + 20:24]) if fore else np.full(near.shape, 9.0)
    grain = n.fbm(p[..., 0] * 38, p[..., 1] * 38, 2.0, octaves=3)
    cloud = n.fbm(p[..., 0] * 4, p[..., 1] * 4, 5.0)
    # colour: pearl middle, lavender towards the rim, blue dust at the root
    far = np.linalg.norm(p - root, axis=-1)
    f = mix(srgb('#efe8fb'), srgb('#b9a2ea'), np.clip(smooth(0.25, 1.0, v) * 0.75 + cloud * 0.7, 0, 1))
    f = mix(f, srgb('#7c83dc'), (1 - smooth(0.04, 0.46, far + 0.10 * cloud)) * 0.75)
    ink = srgb('#150d24')
    dark = np.zeros(near.shape)
    # border, much wider at the wing tip
    tip = np.exp(-(np.linalg.norm(p - np.array([1.12, .92]), axis=-1) / 0.30) ** 2) if fore else 0
    band = 0.074 + 0.045 * grain + 0.20 * tip + 0.026 * np.cos(np.clip(near / 0.07, 0, 1) * math.pi)
    dark = np.maximum(dark, (1 - smooth(band - 0.010, band + 0.034, gap)) * outer)
    dark = np.maximum(dark, (1 - smooth(0.010, 0.026 + 0.01 * grain, front)) * 0.9)
    # spots between the veins: a bent row, and marks at the end of the cell
    pale = np.zeros(near.shape)

    def spot(center, rx, ry, angle):
        d = p - np.asarray(center)
        c, s = math.cos(angle), math.sin(angle)
        q = np.hypot((d[..., 0] * c + d[..., 1] * s) / rx, (d[..., 1] * c - d[..., 0] * s) / ry)
        return 1 - smooth(0.78, 1.12, q + 0.5 * grain)

    for k, (a, b) in enumerate(zip(at[:-1], at[1:])):
        m = line[(a + b) // 2]
        d = m - root
        ang = math.atan2(d[1], d[0])
        wide = np.linalg.norm(line[b] - line[a])
        r = rng.uniform(0.020, 0.032) * (1.15 if fore else 1.0)
        dark = np.maximum(dark, spot(root + d * (0.80 if fore else 0.79), r * 1.15, r, ang))
        if fore or k % 2:
            dark = np.maximum(dark, spot(root + d * rng.uniform(0.66, 0.70), r * 0.62, r * 0.55, ang))
        pale = np.maximum(pale, spot(root + d * (1 - 0.036 / np.linalg.norm(d)), 0.0085, wide * 0.13, ang))
        if fore and k < 3:
            pale = np.maximum(pale, spot(root + d * (0.895 - 0.01 * k), 0.022, 0.015, ang))
    for c, rx, ry, ang in ([((.545, .46), .026, .058, .1), ((.36, .33), .020, .042, .5), ((.22, .215), .015, .028, .5)]
                           if fore else [((.36, -.16), .018, .040, .4), ((.20, -.09), .013, .022, .6)]):
        dark = np.maximum(dark, spot(c, rx, ry, ang))
    thick = 0.0022 + 0.0046 * (1 - smooth(0, 0.7, far))
    lines = 1 - smooth(thick, thick + 0.0045, near)
    dusk = (1 - smooth(0, 0.030, near)) * 0.28
    f = mix(f, srgb('#5b4a9c'), np.clip(dusk + 0.22 * np.clip(grain, 0, 1), 0, 1))
    f = mix(f, ink, np.clip(np.maximum(dark, lines * 0.88), 0, 1))
    f = mix(f, srgb('#d8ccfa'), pale * 0.92)
    f = mix(f, srgb('#cfc4ee'), (1 - smooth(0.001, 0.008, gap)) * outer * 0.40 * dip[None] ** 2)      # fringe
    f = f * (1 + 0.16 * n(p[..., 0] * 190, p[..., 1] * 190))[..., None]                          # scales
    # gentle relief: veins are ridges, cells bulge, the wing is hardly flat
    z = lift + 0.012 * smooth(0, 0.07, near) * np.sin(np.clip(v, 0, 1) * math.pi) + 0.020 * cloud * v
    heap.add(np.dstack([p, z]), f, 0)


def butterfly_wing(seed=1):
    """Right fore- and hindwing, flat in XY, hinge on x = 0, seen from +Z."""
    heap = Heap()
    _membrane(heap, HIND, seed * 11 + 1, -0.012, 0.050, False)
    _membrane(heap, FORE, seed * 11 + 2, 0.012, 0.022, True)
    return heap.build('butterfly wing', [kit.petal('wing', translucent=0.28, rough=0.7, vein=0.0, bump=0.18,
                                                   sheen=0.18, back=0.0)])


def butterfly_body(seed=1):
    """Slender dark body along Y, head up, covered with fine short fur."""
    rng = np.random.default_rng(seed)
    n = Noise(seed)
    heap = Heap()
    t = np.linspace(0, 1, 150)
    y = lerp(-0.40, 0.34, t)
    # radius: tapering ringed abdomen, waist, strong thorax, neck, head
    knots = [0, .03, .12, .30, .46, .53, .60, .70, .79, .845, .88, .94, .985, 1]
    radii = [.004, .017, .031, .041, .037, .031, .055, .068, .053, .031, .036, .040, .024, .003]
    r = np.interp(t, knots, radii)
    r = np.convolve(np.pad(r, 4, 'edge'), np.ones(9) / 9, 'valid')
    ring = np.where(t < 0.50, 0.5 + 0.5 * np.cos(t * TAU * 15), 1.0)
    r = r * (0.93 + 0.07 * ring)
    a = np.linspace(0, TAU, 40, endpoint=False)
    skin = mix(srgb('#0d0a14'), srgb('#3a3150'), (1 - ring) ** 3 * 0.8)
    body = np.stack([r[:, None] * np.cos(a), np.repeat(y[:, None], 40, 1), r[:, None] * np.sin(a) * 0.92], -1)
    heap.add(body, skin[:, None], 0, True)
    # fur: thin tapering spikes lying back along the body
    for _ in range(11000):
        k = rng.uniform(0.03, 0.985)
        b = rng.uniform(0, TAU)
        rr = np.interp(k, t, r)
        thorax = smooth(0.52, 0.60, k) * (1 - smooth(0.80, 0.86, k))
        out = np.array([math.cos(b), 0, math.sin(b) * 0.92])
        root = out * rr * 0.96 + (0, np.interp(k, t, y), 0)
        lean = np.array([0, -1.5 + 0.7 * thorax, 0]) + out * (0.55 + 0.5 * thorax) + rng.normal(0, 0.28, 3)
        lean /= np.linalg.norm(lean)
        long = lerp(0.026, 0.050, thorax) * rng.uniform(0.6, 1.3)
        s = np.linspace(0, 1, 4)
        path = root + lean * long * s[:, None] - out * (0.25 * long * s[:, None] ** 2)
        pale = np.clip(0.18 + 0.5 * n(k * 9, b) + rng.normal(0, 0.18) + 0.25 * thorax, 0, 1)
        tint = mix(srgb('#0e0a18'), srgb('#6f62a0'), pale * s ** 0.8)
        heap.add(pipe(path, 0.0011 * (1 - s * 0.85), 3), tint[:, None], 1, True)
    for side in (-1, 1):
        heap.add(bead(0.019, 0.023, 0.021, 14, 18), srgb('#1b1026'), 2, True, loc=(side * 0.031, 0.300, 0.012))
        s = np.linspace(0, 1, 60)
        horn = bezier([(side * 0.010, 0.325, 0.014), (side * 0.05, 0.45, 0.05), (side * 0.12, 0.56, 0.05),
                       (side * 0.24, 0.66, 0.03)], s)
        thick = 0.0036 + 0.0007 * np.cos(s * TAU * 24) + 0.0085 * np.exp(-((s - 0.965) / 0.045) ** 2)
        thick[-1] = 0.001
        tint = mix(srgb('#1a1224'), srgb('#6a5c86'), 0.5 + 0.5 * np.cos(s * TAU * 24))
        heap.add(pipe(horn, thick, 10), mix(tint, srgb('#d9b48a'), smooth(0.975, 1, s))[:, None], 0, True)
    return heap.build('butterfly body', [kit.solid('chitin', 0.7), kit.solid('fur', 0.7), kit.solid('eye', 0.12, coat=0.6)])
