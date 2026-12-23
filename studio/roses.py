"""Roses grown from numbers: open flower, bud, compound leaf, fallen petal.

A petal is a sheet that follows a meridian (a curve in the r-z plane, from the
receptacle to the rim) and wraps around the flower's axis. The meridians of
all petals come from one continuous family indexed by q: 0 is the innermost
petal of the heart, 1 the outermost one. Neighbouring curves of the family do
not cross, so the petals nest like the leaves of a cabbage. Rims are then
rolled back by bending the end of every meridian outwards.
"""

import math

import bpy
import numpy as np
from mathutils import Matrix, Vector

import kit
from kit import TAU, bezier, mix, smooth, srgb

GOLDEN = math.radians(137.508)

PALETTES = {
    # claw: petal base, heart: inner petals, body: outer petals, deep: throat
    # and shadows, edge: flush towards the margin, rim: thin pale border
    'blush': dict(claw='#ffd890', heart='#ffb483', body='#ffb2c0', deep='#ff5a7c',
                  edge='#f5478a', rim='#ffe6dc'),
    'rose': dict(claw='#ffb46c', heart='#ff6f5c', body='#fa7398', deep='#e02a58',
                 edge='#e23274', rim='#ffc8d2'),
    'lilac': dict(claw='#ead9b8', heart='#ee9ccb', body='#ecbdea', deep='#b858bb',
                  edge='#c263c8', rim='#f3e2fa'),
}

# q, then the four Bezier points (r, z) of the meridian
OPEN_KEYS = np.array([
    [0.00, .010, -.45, .06, -.20, .070, .12, .012, .30],
    [0.15, .020, -.46, .20, -.25, .230, .14, .095, .350],
    [0.30, .030, -.47, .36, -.36, .370, .13, .200, .375],
    [0.50, .040, -.48, .52, -.47, .500, .06, .400, .290],
    [0.70, .050, -.49, .62, -.52, .620, -.04, .680, .150],
    [0.85, .060, -.50, .65, -.52, .740, -.17, .950, .010],
    [1.00, .070, -.51, .60, -.47, .840, -.32, 1.17, -.130],
    [1.20, .070, -.52, .55, -.43, .920, -.46, 1.22, -.360],
])

BUD_KEYS = np.array([
    [0.0, .02, -.46, .16, -.30, .180, .22, .015, .530],
    [0.4, .03, -.49, .36, -.40, .330, .16, .030, .570],
    [0.8, .04, -.51, .49, -.48, .420, .12, .075, .570],
    [1.2, .04, -.52, .52, -.50, .460, .08, .180, .500],
    [2.0, .05, -.53, .52, -.52, .520, -.08, .500, .260],
])


def _colors(palette):
    return {k: srgb(v) for k, v in PALETTES[palette].items()}


def _meridian(keys, q, tau):
    """Points (r, z) of the meridians q (nu,) at parameters tau (nv, nu)."""
    q = np.clip(q, keys[0, 0], keys[-1, 0])
    ctrl = np.stack([np.interp(q, keys[:, 0], keys[:, i]) for i in range(1, 9)], -1)
    ctrl = np.moveaxis(ctrl.reshape(-1, 4, 2), 1, 0)          # (4, nu, 2)
    t = tau[..., None]
    return ((1 - t) ** 3 * ctrl[0] + 3 * (1 - t) ** 2 * t * ctrl[1]
            + 3 * (1 - t) * t * t * ctrl[2] + t ** 3 * ctrl[3])


class Nest:
    """Keeps petals apart. Remembers how far out the flower already reaches for
    every azimuth and height, and pushes the next petal just outside of that."""

    def __init__(self, low=-.8, high=.8, gap=.010, limit=.10):
        self.low, self.high, self.gap, self.limit = low, high, gap, limit
        self.reach = np.zeros((240, 130))

    def add(self, pts):
        na, nz = self.reach.shape
        r = np.hypot(pts[..., 0], pts[..., 1])
        a = np.arctan2(pts[..., 1], pts[..., 0]) / TAU % 1 * na
        h = np.clip((pts[..., 2] - self.low) / (self.high - self.low), 0, 1) * (nz - 1.001)
        ia, ih = a.astype(int) % na, h.astype(int)
        push = np.clip(self.reach[ia, ih] + self.gap - r, 0, self.limit)
        for _ in range(3):                                     # widen, then soften
            push = np.maximum(push, .9 * _blur(push, 2))
        push = _blur(_blur(push, 3), 3)
        scale = 1 + push / np.maximum(r, .02)
        pts = pts * np.stack([scale, scale, np.ones_like(r)], -1)
        r = r + push
        mine = np.zeros_like(self.reach)
        np.maximum.at(mine, (ia, ih), r)
        near = [np.roll(mine, k, 0) for k in (-1, 0, 1)]       # close sampling holes
        near = np.max(near, 0)
        near[:, 1:-1] = np.maximum(near[:, 1:-1], np.maximum(near[:, 2:], near[:, :-2]))
        self.reach = np.maximum(self.reach, near)
        return pts


def _blur(f, n):
    """Box blur of a 2D field with half width n, edges repeated."""
    for axis in (0, 1):
        pad = [(0, 0), (0, 0)]
        pad[axis] = (n + 1, n)
        c = np.cumsum(np.pad(f, pad, 'edge'), axis)
        size = f.shape[axis]
        f = (np.take(c, range(2 * n + 1, 2 * n + 1 + size), axis)
             - np.take(c, range(size), axis)) / (2 * n + 1)
    return f


def _petal(material, colors, rng, q, phi, width, keys=OPEN_KEYS, roll=1.0,
           roll_zone=0.3, lean=0.0, flat=1.0, point=0.05, ruffle=0.02,
           fold=0.0, wrap=2.3, flush=1.0, nest=None,
           uneven=1.0, twist=0.0, cup=None, foot=.26, nu=127, nv=141):
    """One petal. width: half width; roll: how far (rad) the rim turns out;
    lean: change of q from edge to edge, so one side tucks under;
    flat: 1 follows the flower's circle, more is flatter across;
    twist: how far (rad) the petal winds around the axis on its way up;
    cup: a fixed radius of the cross curve, for a petal on its own;
    foot: width of the base relative to the widest part."""
    noise = kit.Noise(int(rng.integers(1 << 30)))
    u = np.sin(np.linspace(-1, 1, nu) * math.pi / 2)
    v = np.linspace(0, 1, nv)[:, None]
    au = np.abs(u)

    # the rim: a broad shield with a soft point, uneven, with small nicks
    top = 0.34 + 0.66 * (1 - au ** rng.uniform(3.0, 4.2)) ** 0.5
    top = top + point * np.exp(-(np.abs(u - rng.uniform(-.08, .08)) / 0.13) ** 1.4)
    middle = 1 - au ** 6
    top += (0.040 * noise(u * 1.8, 3.1) + 0.007 * noise(u * 6, 8.2)
            + 0.003 * noise(u * 24, 5.7)) * middle * uneven
    for _ in range(rng.integers(0, 3)):
        top -= uneven * rng.uniform(.006, .022) * np.exp(
            -((u - rng.uniform(-.8, .8)) / rng.uniform(.012, .03)) ** 2)
    tau = v * top
    d = (1 - v) * top                                          # distance to rim

    # follow the meridian, bending its end outwards
    path = _meridian(keys, q + lean * u, tau)
    step = np.diff(path, axis=0, prepend=path[:1])
    zone = np.minimum(roll_zone * (1 + .35 * noise(u * 1.7, 11.0)), .8 * top)
    turn = roll * (1 + .55 * noise(u * 1.6, 21.0))
    turn = turn * (1 - .35 * np.exp(-(u / .16) ** 2))          # tip stays up: a point
    turn = turn * (1 - .8 * au ** 8)                           # so do the lower corners
    bend = turn * np.clip(1 - d / zone, 0, 1) ** 1.15
    bend = bend + ruffle * 8 * noise(u * 1.7, tau * 2.2, 4.0) * smooth(.35, 1, tau)
    c, s = np.cos(bend), np.sin(bend)
    r = path[0, :, 0] + np.cumsum(step[..., 0] * c + step[..., 1] * s, 0)
    z = path[0, :, 1] + np.cumsum(step[..., 1] * c - step[..., 0] * s, 0)

    # wrap around the axis
    r0 = path[..., 0]
    grow = smooth(0, .62, tau) if cup is None else np.sin(np.clip(tau / .75, 0, 1) * math.pi / 2)
    span = width * (foot + (1 - foot) * grow)
    radius = np.maximum(r0, .012) * flat if cup is None else np.full_like(r0, cup)
    alpha = wrap * np.tanh(u * span / radius / wrap)
    ripple = ruffle * smooth(.45, 1.0, tau) * (
        noise(u * 1.9, tau * 1.5, 9.0) + .22 * noise(u * 5.5, tau * 3, 2.0))
    if fold:
        at = rng.uniform(-.45, .45)
        ripple = ripple - fold * smooth(.25, .95, tau) * np.exp(-np.abs(u - at) / .1)
    alpha = alpha - twist * smooth(.1, 1.1, tau)
    out = radius + (r - r0) + ripple
    x = (r0 - radius) + out * np.cos(alpha)
    y = -out * np.sin(alpha)                                   # inner side is the front
    cp, sp = math.cos(phi), math.sin(phi)
    pts = np.stack([x * cp - y * sp, x * sp + y * cp, z + ripple * .5], -1)
    if nest:
        pts = nest.add(pts)

    # colour
    grow = smooth(.15, .75, q)
    body = mix(colors['heart'], colors['body'], grow)
    body = body * (1 + .10 * rng.uniform(-1, 1))
    cloud = noise.fbm(u * 1.8, tau * 2.2, 1.0)
    streak = noise(u * 26, tau * 2.0, 6.0)
    col = mix(body, colors['deep'], np.clip(
        .72 * smooth(.62, .12, tau) + .20 * cloud + .04 * streak, 0, 1))
    col = mix(col, colors['claw'], .85 * smooth(.26, .04, tau))
    margin = np.minimum(d, .55 * (1 - au) + .02 + d * .4)
    amount = flush * (.55 + .5 * noise(u * 1.9, tau * 1.5, 14.0))
    col = mix(col, colors['edge'], np.clip(amount * smooth(.30, .0, margin), 0, .85))
    col = mix(col, colors['rim'], .42 * smooth(.085, .0, d) + .35 * smooth(.014, .002, d))
    col = col * (1 + .10 * noise.fbm(u * 5, tau * 6, 3.0))[..., None]
    return kit.sheet('petal', pts, col, material)


# ---- green parts ---------------------------------------

GREEN, DARK_GREEN = srgb('#6fa23f'), srgb('#3c6e2c')
RED = srgb('#8c3340')


def _sepal(material, rng, phi, length, start, down, width=0.10, along=None, peel=.5, nest=None):
    """A pointed sepal from start (r, z), hanging down by the angle `down`.
    With along (meridian table, q) it clings to a bud and peels off at `peel`."""
    noise = kit.Noise(int(rng.integers(1 << 30)))
    u, v = kit.grid(25, 90)
    if along:
        path = _meridian(along[0], np.full(25, along[1]), v * length)
        step = np.diff(path, axis=0, prepend=path[:1])
        bend = down * np.clip((v - peel) / (1 - peel), 0, 1) ** 1.3
        r = path[0, :, 0] + .025 + np.cumsum(step[..., 0] * np.cos(bend) + step[..., 1] * np.sin(bend), 0)
        z = path[0, :, 1] + np.cumsum(step[..., 1] * np.cos(bend) - step[..., 0] * np.sin(bend), 0)
    else:
        angle = kit.lerp(.45, 1.5 + down * 1.3, smooth(0, .55, v)) + .5 * v * noise(v * 2, 1.0)
        r = start[0] + np.cumsum(np.sin(angle), 0) * length / 89
        z = start[1] + np.cumsum(np.cos(angle), 0) * length / 89
    w = width * np.sin(math.pi * np.clip(v * .82 + .18, 0, 1)) ** .8 * (1 - v) ** .35
    w = w * (1 + .10 * noise(v * 9, 3.0)) + .004
    side = u * w
    r = r - (side ** 2 / 1.0 if along else .8 * side ** 2 / width)
    side = side + .05 * noise(v * 1.4, 5.0) * v
    c, s = math.cos(phi), math.sin(phi)
    pts = np.stack([r * c + side * s, r * s - side * c, z], -1)
    if nest:
        pts = nest.add(pts)
    col = mix(GREEN, DARK_GREEN, np.clip(.5 + .5 * noise.fbm(u * 2, v * 5), 0, 1))
    col = mix(col, RED, .55 * smooth(.55, 1, np.abs(u)) * smooth(.2, .8, v))
    col = mix(col, GREEN * 1.4, .5 * np.exp(-(u / .1) ** 2))
    return kit.sheet('sepal', pts, col, material)


def _stem(material, points, radius, seed):
    noise = kit.Noise(seed)
    t = np.linspace(0, 1, 90)
    path = bezier(points, t)
    col = mix(GREEN * .85, RED, .35 + .35 * noise(t * 3, 2.0))
    return kit.tube('stem', path, radius * (1 + .06 * noise(t * 7)), col, material, sides=18)


def _water():
    """Dew for a dark set: a clear bead that only adds sharp highlights.
    (Real glass would mirror the black surroundings and look like a pebble.)"""
    m = bpy.data.materials.new('rose dew')
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    new, link = t.nodes.new, t.links.new
    clear, shine = new('ShaderNodeBsdfTransparent'), new('ShaderNodeBsdfGlossy')
    clear.inputs['Color'].default_value = (.95, .95, .97, 1)
    shine.inputs['Roughness'].default_value = .04
    edge = new('ShaderNodeFresnel')
    edge.inputs['IOR'].default_value = 1.5
    limit = new('ShaderNodeMath')
    limit.operation = 'MINIMUM'
    limit.inputs[1].default_value = .27                        # no black outline
    mx, out = new('ShaderNodeMixShader'), new('ShaderNodeOutputMaterial')
    link(edge.outputs[0], limit.inputs[0])
    link(limit.outputs[0], mx.inputs[0])
    link(clear.outputs[0], mx.inputs[1])
    link(shine.outputs[0], mx.inputs[2])
    link(mx.outputs[0], out.inputs[0])
    return m


def _dew(ob, count, size, seed):
    """Beads on the upper side of petals, only where the sky can see them."""
    me, rng, water = ob.data, np.random.default_rng(seed), _water()
    beads = []
    for i in rng.integers(0, len(me.polygons), count * 40):
        if len(beads) == count:
            break
        face = me.polygons[int(i)]
        n = face.normal if face.normal.z > 0 else -face.normal
        p = face.center.copy()
        sky = Vector((p.x, p.y, 1.2)).normalized()
        if n.z < .35 or p.z < -.35 or ob.ray_cast(p + n * .004, sky)[0]:
            continue
        r = size * min(rng.lognormal(0, .5), 2.6)
        b = kit.ball('drop', (0, 0, 0), 1, (1, 1, 1), water, rows=14, sides=20)
        b.matrix_world = (Matrix.Translation(p + n * r * .3) @ kit.frame(n)
                          @ Matrix.Diagonal((r, r * rng.uniform(.8, 1.2), r * .6, 1)))
        beads.append(b)
    bpy.context.view_layer.update()
    return beads


# ---- public functions ----------------------------------

def rose(seed=1, openness=0.7, palette='blush', drops=0):
    """A lush garden rose of radius about 1; drops: number of dew beads."""
    rng = np.random.default_rng(seed)
    colors = _colors(palette)
    skin = kit.petal('rose petal', translucent=.42, rough=.5, vein=.22, bump=.13,
                     sheen=.05, back=.06)
    green = kit.petal('rose sepal', translucent=.12, rough=.5, vein=.1, bump=.2,
                      sheen=.04, back=0)
    n = 46
    reach = .55 + .64 * openness
    nest = Nest()
    parts = []
    for k in range(n):
        q = k / (n - 1)
        parts.append(_petal(
            skin, colors, rng, q * reach + rng.uniform(-.004, .004),
            k * GOLDEN + rng.uniform(-.12, .12),
            width=np.interp(q, [0, .15, .3, .5, .7, .85, 1],
                            [.10, .26, .42, .54, .62, .69, .74]) * rng.uniform(.93, 1.07),
            roll=np.interp(q, [0, .2, .4, .6, .8, 1], [.3, 1.5, 2.3, 2.6, 2.7, 2.5])
            * rng.uniform(.65, 1.25),
            roll_zone=np.interp(q, [0, .2, .5, 1], [.08, .15, .24, .27]),
            lean=.45 / n * reach,
            flat=np.interp(q, [0, .4, 1], [1, 1.03, 1.25]),
            point=rng.uniform(.02, .07),
            ruffle=np.interp(q, [0, .3, .6, 1], [.002, .006, .016, .034]),
            fold=.05 * (q > .5 and rng.random() < .3), nest=nest,
            flush=rng.uniform(.6, 1.5)))
    base = -.50
    for i in range(5):
        parts.append(_sepal(green, rng, i * TAU / 5 + rng.uniform(-.1, .1),
                            rng.uniform(.55, .7), (.06, base - .04), rng.uniform(.6, 1)))
    parts.append(kit.ball('hip', (0, 0, base - .09), .115, GREEN * .8, green, squash=1.05,
                          rows=20, sides=28))
    parts.append(_stem(green, [(0, 0, base - .12), (.01, 0, base - .3), (.04, .02, base - .5)],
                       .042, seed))
    ob = kit.join('rose', parts)
    if drops:
        ob = kit.join('rose', [ob] + _dew(ob, drops, .0115, seed + 7))
    ob.data.transform(Matrix.Scale(.92, 4))
    return ob


def rosebud(seed=1, palette='rose', openness=0.2):
    """A wrapped bud (radius .45, 1.1 tall) on a curved stem 2.5 long."""
    rng = np.random.default_rng(seed)
    colors = _colors(palette)
    skin = kit.petal('bud petal', translucent=.30, rough=.48, vein=.2, bump=.10,
                     sheen=.05, back=.02)
    green = kit.petal('bud sepal', translucent=.12, rough=.5, vein=.1, bump=.2,
                      sheen=.04, back=0)
    colors['body'] = kit.lerp(colors['body'], colors['deep'], .6)
    colors['heart'] = kit.lerp(colors['heart'], colors['deep'], .6)
    n = 16
    nest = Nest(gap=.009, limit=.14)
    parts = []
    outer = .95 + 1.0 * openness
    for k in range(n):
        q = k / (n - 1)
        parts.append(_petal(
            skin, colors, rng, q * outer, k * GOLDEN + rng.uniform(-.1, .1),
            width=np.interp(q, [0, .5, 1], [.36, .72, .74]), keys=BUD_KEYS,
            roll=(.1 + 2.2 * q ** 2 * (.45 + openness)) * rng.uniform(.6, 1.3),
            roll_zone=.10 + .10 * q, lean=.42 / n, point=.03, uneven=.4, twist=.9,
            ruffle=.002 + .012 * q * openness, flush=1.1, nest=nest))
    for i in range(5):
        parts.append(_sepal(green, rng, i * TAU / 5 + rng.uniform(-.12, .12),
                            rng.uniform(.75, 1), None, rng.uniform(.5, 2.4), width=.17,
                            along=(BUD_KEYS, outer + .15), peel=rng.uniform(.25, .6), nest=nest))
    parts.append(kit.ball('hip', (0, 0, -.60), .15, GREEN * .9, green, squash=1.15,
                          rows=20, sides=28))
    bend = rng.uniform(.25, .45) * rng.choice([-1, 1])
    t = np.linspace(0, 1, 90)
    parts.append(_stem(green, [(0, 0, -.66), (0, 0, -1.4), (bend, .05, -2.2), (bend * 1.6, .1, -3.1)],
                       .045 + .03 * np.exp(-t * 18), seed))
    return kit.join('rosebud', parts)


LEAF_TINTS = {
    'green': dict(body='#3f7a38', light='#86ad58', dark='#1f4d2a', rim='#8a3242'),
    'violet': dict(body='#6a5a96', light='#ad96cc', dark='#34406f', rim='#a0456f'),
}


def _leaflet(material, tint, rng, length, matrix, nu=121, nv=201):
    """A serrated oval leaflet; base at the origin, along +Z, face to -Y."""
    noise = kit.Noise(int(rng.integers(1 << 30)))
    u, v = kit.grid(nu, nv)
    au = np.abs(u)
    half = length * rng.uniform(.34, .40)
    veins = 8
    teeth = 25
    saw = np.mod(v * teeth + .2 * np.sign(u) + .3 * noise(v * 6, np.sign(u)), 1)
    w = half * np.sin(math.pi * v ** .82) ** .72 * (1 - .25 * v ** 3)
    x = u * w * (1 + .070 * (saw - .5) * (1 + .6 * noise(v * 9, 2.0)) * au ** 5)
    z = length * (v + .018 * au ** 8 * (saw - .3) * np.sin(math.pi * v))
    # lateral veins leave the midrib at an angle and curve towards the tip
    phase = (v - .20 * au - .13 * au ** 2) * veins + .25 * np.sign(u) + .22 * noise(v * 3, np.sign(u), 8.0)
    near = np.abs(np.mod(phase, 1) - .5)
    lateral = np.exp(-(near / .055) ** 2) * smooth(1.0, .75, au) * smooth(0, .06, v)
    valley = np.exp(-(near / .20) ** 2) * smooth(1, .6, au)
    mid = np.exp(-(u * w / (.012 * length)) ** 2)
    fine = noise(u * 16, v * 26) * .5 + noise(u * 34, v * 55) * .5
    # the small net between the veins: thin lines where noise crosses zero
    net = np.exp(-(noise(u * 9, v * 21, 3.0) / .09) ** 2) + np.exp(-(noise(u * 19, v * 42, 6.0) / .11) ** 2)
    size = length / .7
    y = -.45 * np.abs(x) ** 1.15 / 1.0                         # fold along the midrib
    y = y + .017 * size * valley + .016 * size * mid + .0022 * size * net
    y = y + .0018 * size * fine * (1 - lateral)
    y = y + .035 * size * au ** 2 * noise(v * 4, np.sign(u) * 3)
    curl = rng.uniform(.2, .55)
    y = y + curl * length * .55 * v ** 2.2                     # tip falls back
    z = z - curl * length * .12 * v ** 3
    x = x + .10 * length * noise(v * 1.2, 7.0) * v
    c = {k: srgb(q) for k, q in tint.items()}
    col = mix(c['body'], c['dark'], np.clip(.35 + .7 * noise.fbm(u * 2, v * 3, 2), 0, 1))
    col = mix(col, c['light'], np.clip(.55 * lateral + .8 * mid + .13 * net, 0, .85))
    blush = np.clip(.55 + .8 * noise(v * 3, np.sign(u) * 2, 5.0), .1, 1)
    col = mix(col, c['rim'], np.clip(smooth(.80, 1.02, au + .12 * noise(u * 3, v * 5)) * blush, 0, .8))
    col = col * (1 + .25 * fine)[..., None]
    pts = np.stack([x, y, z], -1).reshape(-1, 3)
    m = np.array(matrix)
    pts = (pts @ m[:3, :3].T + m[:3, 3]).reshape(nv, nu, 3)
    return kit.sheet('leaflet', pts, col, material)


def leaf_spray(seed=1, leaves=5, tint='green'):
    """A compound rose leaf about 2 long, growing along +Z, facing -Y."""
    rng = np.random.default_rng(seed)
    colors = LEAF_TINTS[tint]
    skin = kit.petal('rose leaf', translucent=.16, rough=.43, vein=.12, bump=.14,
                     sheen=.05, back=.3, vein_scale=40)
    sway = rng.uniform(.08, .2) * rng.choice([-1, 1])
    stalk = np.array([(0, 0, 0), (sway, -.10, .45), (sway, -.08, .9), (0, .05, 1.2)])
    t = np.linspace(0, 1, 60)
    path = bezier(stalk, t)
    green = mix(srgb(colors['light']), srgb(colors['rim']), .45 * np.ones(60))
    parts = [kit.tube('stalk', path, .022 - .010 * t, green, skin, sides=12)]

    def place(at, angle, length):
        p = bezier(stalk, at)
        m = (Matrix.Translation(p) @ Matrix.Rotation(angle, 4, 'Y')
             @ Matrix.Rotation(rng.uniform(-.25, .25), 4, 'Z')
             @ Matrix.Rotation(rng.uniform(-.2, .2), 4, 'X'))
        parts.append(_leaflet(skin, colors, rng, length, m))

    pairs = (leaves - 1) // 2
    for i in range(pairs):
        at = kit.lerp(.34 if pairs < 3 else .26, .78, i / max(pairs - 1, 1)) if pairs > 1 else .7
        for side in (-1, 1):
            place(at + rng.uniform(-.02, .02), side * rng.uniform(.95, 1.2),
                  min(1, 5.6 / leaves) * kit.lerp(.64, .80, i / max(pairs - 1, 1)) * rng.uniform(.92, 1.08))
    place(1.0, rng.uniform(-.1, .1), .92)
    return kit.join('leaf_spray', parts)


def loose_petal(seed=1, palette='blush'):
    """One fallen petal, radius about .35, lying hollow side up."""
    rng = np.random.default_rng(seed)
    skin = kit.petal('rose petal', translucent=.40, rough=.5, vein=.15, bump=.08,
                     sheen=.05, back=.06)
    colors = _colors(palette)
    colors['body'] = kit.lerp(colors['body'], colors['deep'], .3)
    ob = _petal(skin, colors, rng, rng.uniform(.75, .9), -math.pi / 2,
                width=.62, roll=rng.uniform(2.4, 3.2), roll_zone=.40, point=.04,
                ruffle=.045, fold=.03, cup=rng.uniform(.34, .46), foot=.10, nu=141, nv=161)
    co = np.empty(len(ob.data.vertices) * 3, np.float32)
    ob.data.vertices.foreach_get('co', co)
    co = co.reshape(-1, 3)
    co -= (co.min(0) + co.max(0)) / 2
    # lay the petal down: its middle normal turns to +Z
    a = rng.uniform(.5, .8)
    c, s = math.cos(a), math.sin(a)
    co = co @ np.array([[1, 0, 0], [0, c, s], [0, -s, c]], np.float32)
    co *= .35 / np.percentile(np.linalg.norm(co, axis=1), 97)
    ob.data.vertices.foreach_set('co', co.reshape(-1))
    ob.data.update()
    return kit.join('loose_petal', [ob])
