"""Lilies and anemones: an oriental lily, its closed bud, and an open anemone.

Every tepal is one surface: a spine curve in the (radius, height) plane is
swept sideways, bent across, then displaced along its normal by grooves,
pleats, ruffles and papillae. Colour is painted per vertex in the same
coordinates, so freckles sit exactly on their bumps.
"""

import math

import bpy
import numpy as np

import kit
from kit import TAU, Noise, bezier, lerp, mix, smooth, srgb


# ---- shared pieces -------------------------------------

def _material(name, make, **options):
    """One material per name and scene, however many flowers use it."""
    return bpy.data.materials.get(name) or make(name, **options)


def _tissue(name, **options):
    return _material(name, lambda n, **o: kit.petal(n, **o), **options)


def _solid(name, **options):
    return _material(name, lambda n, **o: kit.solid(n, **o), **options)


class Spine:
    """Bezier in (radius, height), walked by arc length s in 0..1."""

    def __init__(self, points):
        p = bezier(points, np.linspace(0, 1, 600))
        d = np.gradient(p, axis=0)
        step = np.linalg.norm(np.diff(p, axis=0), axis=1)
        self.length = step.sum()
        self.s = np.r_[0, np.cumsum(step)] / self.length
        self.p, self.angle = p, np.unwrap(np.arctan2(d[:, 1], d[:, 0]))

    def __call__(self, s):
        r, z, a = (np.interp(s, self.s, q)
                   for q in (self.p[:, 0], self.p[:, 1], self.angle))
        return r, z, a


def _sweep(spine, s, x, height, curl, turn, twist=0.0, sway=0.0):
    """Points of a petal. s: along the spine, x: sideways distance,
    height: along the upper normal, curl: curvature across (+ = cupped),
    turn: direction around the flower, twist: roll about the spine."""
    r, z, a = spine(s)
    k = np.where(np.abs(curl) < 1e-3, 1e-3, curl)
    side, up = np.sin(x * k) / k, (1 - np.cos(x * k)) / k
    side, up = side - height * np.sin(x * k), up + height * np.cos(x * k)
    c, d = np.cos(twist), np.sin(twist)
    side, up = side * c - up * d, side * d + up * c
    radial, z = r - np.sin(a) * up, z + np.cos(a) * up
    side = -(side + sway)
    ct, st = math.cos(turn), math.sin(turn)
    return np.stack([radial * ct - side * st, radial * st + side * ct, z], -1)


def _spots(px, py, x, y, radius):
    """Soft round marks at (px, py) on the metric petal coordinates x, y."""
    out = np.zeros_like(x)
    dx = np.abs(np.diff(x, axis=1)).max() + 1e-6
    dy = np.abs(np.diff(y, axis=0)).max() + 1e-6
    for cx, cy, r in zip(px, py, radius):
        row = int(np.abs(y[:, 0] - cy).argmin())
        col = int(np.abs(x[row] - cx).argmin())
        h, w = int(3.5 * r / dy) + 3, int(5 * r / dx) + 6
        a = np.s_[max(row - h, 0):row + h, max(col - w, 0):col + w]
        q = ((x[a] - cx) ** 2 + ((y[a] - cy) * 0.75) ** 2) / r ** 2
        out[a] = np.maximum(out[a], np.exp(-q * q * 0.8))
    return out


def _dew(body, count, seed, inside):
    """Drops on the upward faces outside radius `inside`; no giant ones."""
    beads = kit.scatter_drops(body, count, 0.0125, seed, keep=lambda c, n: (
        (n[:, 2] > 0.35) & (np.hypot(c[:, 0], c[:, 1]) > inside)))
    for b in beads:
        big = b.matrix_world.to_scale().x / 0.026
        k = 1 / max(big, 1)
        b.matrix_world = b.matrix_world @ kit.Matrix.Diagonal((k, k, k * 1.3, 1))
    bpy.context.view_layer.update()
    return beads


# ---- the lily ------------------------------------------

LILY = {
    'lilac': dict(rim='#ecd6ff', body='#b878f8', middle='#8428cc', stripe='#4c0a92',
                  throat='#b9c46a', green='#6f8c34', freckle='#3f0f52',
                  filament='#d9d6ee', style='#c9b8ea', anther='#4b1f3f', dust='#8a4a63'),
    'pink': dict(rim='#ffe3ea', body='#fa94b6', middle='#e01f6b', stripe='#a00842',
                 throat='#cfcf78', green='#80983c', freckle='#7a0a35',
                 filament='#ecdfd8', style='#edb9c6', anther='#5a1c22', dust='#a4513f'),
}


def _tepal(rng, turn, inner, pal, material):
    """One lily tepal, about 1.9 long from the throat to the rolled tip."""
    noise = Noise(rng.integers(1 << 30))
    nu, nv = (190, 360) if inner else (150, 340)
    u, s = kit.grid(nu, nv)
    j = lambda a: rng.uniform(-a, a)
    reach, drop, roll = 1.0 + j(0.05), j(0.09), rng.uniform(0, 1)
    if inner:
        pts = [(0.055, -0.95), (0.10, -0.45), (0.20, 0.16), (0.62, 0.52),
               (1.10 * reach, 0.62 + drop), (1.46 * reach, 0.34 + drop),
               (lerp(1.50, 1.24, roll) * reach, lerp(-0.12, -0.26, roll) + drop)]
        half = 0.40 + j(0.02)
    else:
        pts = [(0.085, -0.97), (0.14, -0.45), (0.25, 0.08), (0.66, 0.42),
               (1.16 * reach, 0.48 + drop), (1.56 * reach, 0.12 + drop),
               (lerp(1.56, 1.22, roll) * reach, lerp(-0.34, -0.46, roll) + drop)]
        half = 0.245 + j(0.015)
    spine = Spine(pts)
    taper = np.clip((s - 0.36) / 0.64, 0, 1)
    edge = np.where(u < 0, -1.0, 1.0)
    w = half * lerp(0.27, 1, smooth(0.02, 0.50, s)) * (1 - taper ** 2.1) ** 1.05
    w = w * (1 + smooth(0.3, 0.6, s) * (0.07 * noise(s * 7, edge * 5) + 0.03 * noise(s * 31, edge * 9)))
    x, y, a = u * w, s * spine.length, np.abs(u)

    # relief: sunk midrib between two pillows, ribs, ruffled margins
    open_ = smooth(0.22, 0.5, s)
    tip = 1 - smooth(0.86, 1.0, s)
    groove = np.exp(-(x / (0.020 + 0.012 * open_)) ** 2)
    pillow = np.sin(np.pi * a ** 0.55) * w
    ribs = noise(u * 9 + 40, s * 1.3) * 0.6 + noise(u * 21, s * 2.0) * 0.4
    waves = 4.6 if inner else 3.6
    phase = rng.uniform(0, TAU, 2)[(u > 0).astype(int)]
    ruffle = np.sin(TAU * (waves * s + 0.55 * noise(s * 3.1, edge * 3)) + phase)
    ruffle = ruffle * (0.75 + 0.7 * noise(s * 5, edge * 7)) + 0.55 * noise(s * 15, edge * 2)
    frill = noise(s * 46, edge * 4) + 0.5 * noise(s * 90, edge * 6)
    height = (-0.030 * groove * (0.35 + 0.65 * open_) * tip
              + 0.115 * pillow * open_ * tip
              + 0.006 * ribs * (0.3 + open_) * tip
              + 0.022 * noise.fbm(u * 1.8 + 9, s * 5) * open_
              + (0.085 if inner else 0.045) * ruffle * a ** 2.6 * smooth(0.34, 0.58, s) * tip
              + 0.013 * frill * a ** 9 * open_ * tip)

    # papillae and freckles crowd along the lower half, thinning outwards
    n = 190 if inner else 110
    ps = 0.17 + 0.46 * rng.beta(1.3, 2.1, n)
    pu = np.clip(rng.normal(0, 0.33, n), -0.8, 0.8)
    pw = np.interp(ps, s[:, 0], w[:, nu // 2])
    size = rng.uniform(0.0035, 0.0095, n) * (1.15 - 0.7 * np.abs(pu)) * (1.25 - 0.9 * (ps - 0.17))
    spot = _spots(pu * pw, ps * spine.length, x, y, size)
    height = height + 0.010 * spot * (1 - smooth(0.5, 0.68, s))

    r = spine(s)[0]
    curl = 0.85 / np.maximum(r, 0.16) * (1 - smooth(0.2, 0.52, s)) + (0.9 + j(0.9)) * smooth(0.55, 0.95, s)
    points = _sweep(spine, s, x, height, curl, turn,
                    twist=j(0.55) * smooth(0.35, 1, s), sway=j(0.20) * smooth(0.3, 1, s) ** 2)

    # colour: violet flame around the midrib, pale margins, green throat
    c = {k: srgb(v) for k, v in pal.items()}
    blotch = noise.fbm(u * 2.2 + 3, s * 6 + 8)
    streak = noise(u * 26, s * 2.6) * 0.5 + noise(u * 55, s * 4) * 0.4
    fine = np.clip(1 - np.abs(noise(u * 24 + 0.5 * noise(u * 3, s * 5), s * 1.6 + 20)) * 7, 0, 1)
    core = np.clip(1 - a / (0.80 + 0.22 * blotch) + 0.16 * streak, 0, 1)
    along = smooth(0.12, 0.34, s) * (1 - 0.72 * smooth(0.55, 0.98, s))
    col = mix(c['rim'], c['body'], smooth(0.02, 0.62, core) * (0.60 + 0.40 * along) + 0.15 * blotch)
    col = mix(col, c['middle'], smooth(0.32, 1.0, core) * along * (0.85 if inner else 0.7))
    col = mix(col, c['middle'], 0.5 * fine * smooth(0.2, 0.4, s) * (1 - 0.6 * a))
    line = np.exp(-(x / 0.013) ** 2) * smooth(0.16, 0.3, s) * (1 - smooth(0.78, 0.97, s))
    col = mix(col, c['stripe'], 0.8 * line)
    col = mix(col, c['throat'], (1 - smooth(0.13, 0.36, s + 0.10 * a)) * 0.9)
    col = mix(col, c['green'], np.maximum(1 - smooth(0.02, 0.2, s),
              0.7 * np.exp(-(x / 0.02) ** 2) * (1 - smooth(0.2, 0.36, s))))
    col = mix(col, c['freckle'], 0.88 * spot)
    col = mix(col, c['green'], 0.35 * smooth(0.965, 1.0, s))
    col = mix(col, (1, 0.98, 1), 0.4 * smooth(0.965, 1.0, a) * smooth(0.2, 0.4, s))
    return kit.sheet('tepal', points, col, material)


def _anther(rng, center, across, up, length, pal, material):
    """Two dusty pollen sacs lying side by side, slightly bowed."""
    nv, nu = 70, 36
    t = np.linspace(-1, 1, nv)[:, None]
    a = np.linspace(0, TAU, nu, endpoint=False)[None]
    noise = Noise(rng.integers(1 << 30))
    r = 0.036 * np.sqrt(np.clip(1 - np.abs(t) ** 3.2, 0, 1)) + 0.0004
    lobe = 0.80 + 0.26 * np.abs(np.cos(a)) ** 0.8 - 0.08 * np.exp(-(np.sin(a / 2) / 0.2) ** 2)
    grain = noise(t * 42, np.cos(a) * 9, np.sin(a) * 9)
    rr = r * lobe * (1 + 0.10 * grain)
    across, up = np.asarray(across, float), np.asarray(up, float)
    across = across / np.linalg.norm(across)
    up = up - across * (up @ across)
    up /= np.linalg.norm(up)
    side = np.cross(across, up)
    bow = -0.20 * length * t ** 2
    p = (np.asarray(center) + (t * length / 2)[..., None] * across
         + (bow + rr * np.sin(a) * 0.85)[..., None] * up
         + (rr * np.cos(a) * 1.15)[..., None] * side)
    c1, c2 = srgb(pal['anther']), srgb(pal['dust'])
    col = mix(c1, c2, np.clip(0.42 + 0.75 * grain + 0.2 * noise(t * 6, a), 0, 1))
    return kit.sheet('anther', p, col, material, closed=True)


def _lily_heart(rng, pal):
    """Six stamens with hinged anthers and the longer pistil."""
    fil = _solid('lily filament', rough=0.42, coat=0.15)
    dust = _solid('lily pollen', rough=0.95, bump=0.7, bump_scale=230)
    parts = []
    lean = rng.uniform(0, TAU)
    c1, c2 = srgb(pal['green']), srgb(pal['filament'])
    t = np.linspace(0, 1, 70)
    for i in range(6):
        a = TAU * (i + 0.5) / 6 + rng.uniform(-0.13, 0.13)
        out = np.array([math.cos(a), math.sin(a), 0])
        tang = np.array([-math.sin(a), math.cos(a), 0])
        reach, top = rng.uniform(0.40, 0.56), rng.uniform(0.74, 0.92)
        k = rng.uniform(-0.06, 0.06)
        path = bezier([out * 0.05 + (0, 0, -0.92), out * 0.07 + (0, 0, -0.3),
                       out * 0.12 + tang * k + (0, 0, 0.35),
                       out * reach * 0.75 + tang * k + (0, 0, top - 0.12),
                       out * reach + (0, 0, top)], t)
        parts.append(kit.tube('filament', path, lerp(0.021, 0.0095, t ** 0.8),
                              mix(c1, c2, smooth(0.25, 0.6, t)), fil, sides=14))
        end = path[-1] - path[-3]
        end /= np.linalg.norm(end)
        hang = tang * rng.choice([-1, 1]) + out * rng.uniform(-0.55, 0.55) + np.array([0, 0, rng.uniform(-0.45, 0.45)])
        parts.append(_anther(rng, path[-1] + end * 0.022, hang, end,
                             rng.uniform(0.25, 0.30), pal, dust))
    d = np.array([math.cos(lean), math.sin(lean), 0])
    path = bezier([(0, 0, -0.92), (0, 0, -0.2), d * 0.02 + (0, 0, 0.5),
                   d * 0.20 + (0, 0, 0.85), d * 0.24 + (0, 0, 1.10)], t)
    c3, c4 = srgb(pal['style']), srgb(pal['stripe'])
    parts.append(kit.tube('style', path, lerp(0.030, 0.020, t) + 0.014 * smooth(0.93, 1, t),
                          mix(mix(c1, c3, smooth(0.2, 0.55, t)), c4, 0.45 * smooth(0.85, 1, t)), fil, sides=18))
    q, a = np.meshgrid(np.linspace(0, 1, 40), np.linspace(0, TAU, 72, endpoint=False), indexing='ij')
    three = np.abs(np.cos(1.5 * a)) ** 0.7
    r = 0.075 * np.sin(np.pi * np.clip(q, 0.002, 0.998)) ** 0.6 * (0.52 + 0.48 * three)
    z = -0.030 * np.cos(np.pi * q) + (0.02 * np.sin(np.pi * q) + 0.022 * q) * three
    n = Noise(rng.integers(1 << 30))
    r = r * (1 + 0.05 * n(np.cos(a) * 14, np.sin(a) * 14, q * 14))
    m = np.array(kit.frame(path[-1] - path[-4]).to_3x3())
    p = np.stack([r * np.cos(a), r * np.sin(a), z], -1) @ m.T + path[-1] + m[:, 2] * 0.015
    col = mix(srgb(pal['middle']), srgb(pal['stripe']), 0.6 - 0.6 * three * q + 0.3 * (1 - three))
    parts.append(kit.sheet('stigma', p, col, _solid('lily stigma', rough=0.25, coat=0.6), closed=True))
    return parts


def lily(seed=1, palette='lilac', drops=0):
    """Oriental lily, radius about 1.25, seen best from tilt 35-75."""
    rng = np.random.default_rng([seed, 11])
    pal = LILY[palette]
    skin = _tissue('lily tepal', translucent=0.34, rough=0.48, vein=0.35,
                   vein_scale=30, bump=0.22, sheen=0.05, back=0.12)
    tepals = []
    for inner in (False, True):
        for i in range(3):
            turn = TAU * (i + (0.0 if inner else 0.5)) / 3 + rng.uniform(-0.09, 0.09)
            tepals.append(_tepal(rng, turn, inner, pal, skin))
    body = kit.join('tepals', tepals)
    parts = [body]
    if drops:
        parts += _dew(body, drops, seed, 0.4)
    # receptacle and a short pedicel close the trumpet from below
    t = np.linspace(0, 1, 40)
    c1, c2 = srgb(pal['green']), srgb(BUD[palette]['stem'])
    radius = 0.045 + 0.062 * np.exp(-((t - 0.27) / 0.13) ** 2)
    path = bezier([(0, 0, -0.82), (0, 0, -1.10), (0.03, 0, -1.35)], t)
    parts.append(kit.tube('pedicel', path, radius, mix(c1, c2, t), _solid('lily stem', rough=0.5, bump=0.15, bump_scale=70), sides=24))
    ob = kit.join('lily', parts + _lily_heart(rng, pal))
    ob.data.transform(kit.Matrix.Scale(0.82, 4))
    return ob


# ---- the bud -------------------------------------------

BUD = {
    'lilac': dict(base='#5f8a35', low='#a9a6b8', body='#9a68dc', rib='#5a22aa', edge='#dcc8f8', stem='#5c8a26'),
    'pink': dict(base='#6d9138', low='#d8b6a0', body='#ea6f9f', rib='#b51c5c', edge='#fbd3df', stem='#557a34'),
}
BUD['violet'] = BUD['lilac']


def lily_bud(seed=1, palette='violet'):
    """Closed bud, 1.5 long, base at the origin, stem 1.5 long below it."""
    rng = np.random.default_rng([seed, 12])
    c = {k: srgb(v) for k, v in BUD[palette].items()}
    skin = _tissue('lily bud', translucent=0.16, rough=0.42, vein=0.4,
                   vein_scale=22, bump=0.25, sheen=0.25, back=0.1)
    lean = rng.uniform(0, TAU)
    d = np.array([math.cos(lean), math.sin(lean), 0])
    bend = rng.uniform(0.05, 0.11)
    parts = []
    for i in range(3):
        noise = Noise(rng.integers(1 << 30))
        u, v = kit.grid(150, 300)
        profile = bezier([(0.055,), (0.10,), (0.17,), (0.24,), (0.36,), (0.36,), (0.22,), (0.13,)], v)[..., 0]
        profile = profile * np.sqrt(np.clip(1 - np.clip((v - 0.74) / 0.262, 0, 1) ** 1.9, 0, 1)) + 0.004
        # each tepal laps over the next one: right edge out, left edge under
        spread = TAU / 6 * (1.13 + 0.03 * noise(v * 5, np.sign(u) * 3))
        a = TAU * i / 3 + u * spread + 0.30 * v + 0.05 * noise(v * 2.5, 3)
        rib = np.exp(-(u / 0.09) ** 2)
        lap = 0.07 * u - 0.20 * np.abs(u) ** 3
        r = profile * (1 + lap + 0.05 * rib * smooth(0.05, 0.3, v)
                       - 0.05 * np.exp(-((np.abs(u) - 0.2) / 0.10) ** 2)
                       + 0.012 * noise(u * 8, v * 2.5) + 0.03 * noise.fbm(u * 2, v * 5))
        z = 1.5 * v
        p = np.stack([r * np.cos(a), r * np.sin(a), z], -1) + (bend * np.sin(np.pi * v * 0.8))[..., None] * d
        blotch = noise.fbm(u * 2 + 5, v * 6)
        col = mix(c['low'], c['body'], smooth(0.12, 0.5, v + 0.12 * blotch))
        col = mix(col, c['rib'], np.clip(0.85 * np.exp(-(u / 0.2) ** 2) + 0.35 * smooth(0.6, 1, v) + 0.4 * blotch, 0, 1) * smooth(0.15, 0.5, v))
        col = mix(col, c['edge'], 0.75 * smooth(0.80, 1, u) * smooth(0.1, 0.35, v) * (1 - smooth(0.8, 1, v)))
        col = col * (1 - 0.6 * smooth(-0.62, -0.80, u))[..., None]     # shade under the lap
        green = np.clip(1 - smooth(0.03, 0.34, v + 0.10 * blotch) + 0.55 * rib * (1 - smooth(0.2, 0.6, v)), 0, 1)
        col = mix(col, c['base'], green)
        col = mix(col, c['base'], 0.45 * smooth(0.95, 1.0, v))
        parts.append(kit.sheet('bud tepal', p, col, skin))
    t = np.linspace(0, 1, 90)
    side = np.array([math.cos(lean + 0.8), math.sin(lean + 0.8), 0])
    path = bezier([(0, 0, 0.03), (0, 0, -0.35), side * 0.05 + (0, 0, -0.75),
                   side * 0.28 + (0, 0, -1.15), side * 0.42 + (0, 0, -1.48)], t)
    n = Noise(seed + 7)
    radius = lerp(0.036, 0.046, t) + 0.018 * np.exp(-(t / 0.05) ** 2) + 0.002 * n(t * 25)
    col = mix(c['stem'], c['rib'], 0.10 + 0.12 * n(t * 7))
    parts.append(kit.tube('stem', path, radius, col, _solid('lily stem', rough=0.5, bump=0.15, bump_scale=70), sides=22))
    return kit.join('lily bud', parts)


# ---- the anemone ---------------------------------------

ANEMONE = {
    'violet': dict(rim='#cdb8ff', body='#7e48ee', deep='#3a12a8', vein='#3f169c', ring='#efe6ff',
                   blush='#b06be0', heart='#0c0820', anther='#141038', glint='#4a3f94', filament='#4a2f9a'),
    'blue': dict(rim='#d3dcfd', body='#6a86ee', deep='#2436b4', vein='#2737a6', ring='#eef0ff',
                 blush='#8f78e8', heart='#090b20', anther='#101638', glint='#46539c', filament='#35429c'),
    'white': dict(rim='#ffffff', body='#f2eefb', deep='#b4a2e2', vein='#a795d2', ring='#fbf8ff',
                  blush='#dccff4', heart='#0d0920', anther='#171238', glint='#544a92', filament='#5a4596'),
}


def _fan_petal(rng, turn, pts, half, roll, pal, material):
    """A broad petal: u lines fan out from the claw and all reach the rim."""
    noise = Noise(rng.integers(1 << 30))
    q, v = kit.grid(290, 240)
    u = np.sin(q * np.pi / 2)
    j = lambda a: rng.uniform(-a, a)
    spine = Spine(pts)
    # outline: straight claw sides, then an uneven, nicked elliptic top
    shoulder = 0.44 + j(0.05)
    rim = 1 - shoulder * (1 - np.sqrt(np.clip(1 - u ** 2, 0, 1)))
    ragged = 0.050 * noise(q * 2.3, 1) + 0.026 * noise(q * 7, 2) + 0.010 * noise(q * 24, 3)
    for _ in range(rng.integers(2, 5)):
        ragged = ragged - rng.uniform(0.025, 0.085) * np.exp(-np.abs((q - rng.uniform(-0.75, 0.75)) / rng.uniform(0.02, 0.05)) ** 1.3)
    s = v * (rim + ragged * v ** 4) * 0.97
    w = half * lerp(0.20, 1, smooth(-0.05, 0.95, v) ** 0.9)
    w = w * (1 + 0.05 * noise(v * 4, np.sign(q) * 4) * v)
    x = u * w

    # veins branch: a second, finer set fades in towards the rim
    drift = 0.35 * noise(q * 3, v * 2.2)
    v1 = np.clip(1 - np.abs(noise(q * 10 + drift, v * 0.8 + 5)) * 11, 0, 1)
    v2 = np.clip(1 - np.abs(noise(q * 21 + 2 * drift, v * 1.6 + 9)) * 6, 0, 1)
    v3 = np.clip(1 - np.abs(noise(q * 44 + 3 * drift, v * 2.6 + 2)) * 4, 0, 1)
    veins = np.maximum(np.maximum(v1, 0.75 * v2 * smooth(0.2, 0.6, v)), 0.5 * v3)
    pleat = noise(q * 5.5 + drift, v * 0.7) * 0.65 + noise(q * 12 + drift, v * 1.2 + 3) * 0.35
    crinkle = noise.fbm(q * 7, s * 7 + 4)
    wave = noise(q * 2.6 + 7, v * 1.2) + 0.5 * noise(q * 6.5, v * 2 + 6)
    height = (roll * x
              + 0.038 * pleat * smooth(0.08, 0.6, v)
              + 0.012 * crinkle * smooth(0.3, 1, v)
              + 0.070 * wave * v ** 3.5
              + 0.030 * noise(q * 15, v * 5) * v ** 9
              - 0.007 * veins * smooth(0.1, 0.4, v)
              - 0.022 * np.exp(-(x / 0.03) ** 2) * smooth(0, 0.3, v) * (1 - smooth(0.6, 1, v)))
    curl = lerp(1.6, 0.35 + j(0.45), smooth(0.05, 0.8, v))
    points = _sweep(spine, s, x, height, curl, turn, twist=j(0.10) * v, sway=j(0.06) * v ** 2)

    c = {k: srgb(p) for k, p in pal.items()}
    blotch = noise.fbm(q * 2 + 2, v * 3 + 1)
    col = mix(c['body'], c['rim'], np.clip(smooth(0.48, 1.05, v + 0.35 * blotch) * 0.8, 0, 1))
    col = mix(col, c['blush'], np.clip(0.30 + 0.9 * noise.fbm(q * 1.6 + 8, v * 2.4), 0, 0.6))
    streak = 0.5 + 0.5 * noise(q * 16, v * 1.5)
    col = mix(col, c['deep'], np.clip((1 - smooth(0.22, 0.72, v + 0.22 * (streak - 0.5))) * 0.92, 0, 1))
    col = mix(col, c['vein'], 0.72 * veins ** 1.5 * (1 - 0.65 * smooth(0.55, 1, v)))
    ring = np.exp(-((s - 0.345 - 0.05 * (streak - 0.5)) / 0.036) ** 2)
    col = mix(col, c['ring'], 0.72 * ring)
    col = mix(col, c['deep'] * 0.45, 1 - smooth(0.20, 0.33, s))
    col = mix(col, (1, 1, 1), 0.35 * np.maximum(smooth(0.975, 1, v), smooth(0.965, 1, np.abs(q)) * smooth(0.3, 0.5, v)))
    return kit.sheet('fan petal', points, col, material)


def _anemone_heart(rng, pal):
    """Seed-studded dome and a crowd of uneven dark stamens."""
    c = {k: srgb(v) for k, v in pal.items()}
    noise = Noise(rng.integers(1 << 30))
    t, a = np.meshgrid(np.linspace(0.001, 1, 110), np.linspace(0, TAU, 240, endpoint=False), indexing='ij')
    pt = t * np.pi * 0.62
    d = np.stack([np.sin(pt) * np.cos(a), np.sin(pt) * np.sin(a), np.cos(pt)], -1)
    n = 330
    k = np.arange(n) + 0.5
    zz = 1 - k / n * 1.35
    ga = k * 2.399963
    seeds = np.stack([np.sqrt(1 - zz ** 2) * np.cos(ga), np.sqrt(1 - zz ** 2) * np.sin(ga), zz], -1)
    near = np.sqrt(np.clip(2 - 2 * (d @ seeds.T).max(-1), 0, None))
    knob = np.clip(1 - (near / 0.075) ** 2, 0, 1) ** 0.6
    r = 0.150 * (1 + 0.10 * knob + 0.03 * noise(d[..., 0] * 3, d[..., 1] * 3, d[..., 2] * 3))
    p = (d * r[..., None])[::-1] * (1, 1, 0.85) + (0, 0, 0.09)
    col = mix(c['heart'], c['glint'], (0.35 * knob ** 2 * (0.6 + 0.4 * d[..., 2]))[::-1])
    dark = _solid('anemone button', rough=0.38, coat=0.25)
    pollen = _solid('anemone anther', rough=0.6, bump=0.4, bump_scale=160)
    parts = [kit.sheet('button', p, col, dark, closed=True)]
    s = np.linspace(0, 1, 16)
    count = 170
    for i in range(count):
        a = i * 2.399963 + rng.uniform(-0.2, 0.2)
        row = (i + 0.5) / count                       # inner rows stand up, outer lie down
        out = np.array([math.cos(a), math.sin(a), 0])
        tang = np.array([-math.sin(a), math.cos(a), 0])
        reach = lerp(0.19, 0.44, row) * rng.uniform(0.85, 1.14)
        top = lerp(0.30, 0.13, row ** 1.3) * rng.uniform(0.8, 1.2)
        start = out * rng.uniform(0.11, 0.15) + (0, 0, 0.03)
        path = bezier([start, start + out * 0.05 + (0, 0, top * 0.8),
                       out * reach * 0.85 + tang * rng.uniform(-0.05, 0.05) + (0, 0, top),
                       out * reach + tang * rng.uniform(-0.05, 0.05) + (0, 0, top + rng.uniform(-0.03, 0.05))], s)
        parts.append(kit.tube('stamen', path, lerp(0.0052, 0.0036, s),
                              mix(c['filament'], c['deep'] * 0.6, 0.6 - 0.6 * s), dark, sides=7))
        tint = mix(c['anther'], c['glint'], rng.uniform(0, 0.6))
        b = kit.ball('anther', (0, 0, 0), rng.uniform(0.013, 0.019), tint, pollen, squash=1.6, rows=11, sides=12)
        axis = path[-1] - path[-2] + rng.normal(0, 0.012, 3)
        b.matrix_world = kit.Matrix.Translation(path[-1]) @ kit.frame(axis)
        parts.append(b)
    bpy.context.view_layer.update()
    return parts


def anemone(seed=1, palette='violet', drops=0, layers=2):
    """Wide open anemone, radius about 1.2, dark button and stamens."""
    rng = np.random.default_rng([seed, 13])
    pal = ANEMONE[palette]
    skin = _tissue('anemone petal', translucent=0.40, rough=0.52, vein=0.35,
                   vein_scale=34, bump=0.25, sheen=0.05, back=0.08)
    petals = []
    start, spin = rng.uniform(0, TAU), rng.choice([-1, 1])
    for layer in range(layers):
        count = (7, 6, 5)[layer]
        size, lift = (1.0, 0.90, 0.72)[layer], (0.0, 0.17, 0.36)[layer]
        for i in range(count):
            j = lambda a: rng.uniform(-a, a)
            turn = start + TAU * (i + 0.5 * layer) / count + j(0.10)
            k, h = size * (1 + j(0.05)), lift + j(0.05)
            base = 0.035 * layer
            pts = [(0.05, -0.06 + base), (0.32 * k, 0.00 + base), (0.62 * k, 0.16 + h * 0.8),
                   (0.98 * k, 0.20 + h), (1.27 * k, 0.02 + h * 0.9 + j(0.10))]
            petals.append(_fan_petal(rng, turn, pts, 0.50 * k * (1 + j(0.07)),
                                     spin * (0.17 + j(0.03)), pal, skin))
    body = kit.join('petals', petals)
    parts = [body]
    if drops:
        parts += _dew(body, drops, seed, 0.42)
    ob = kit.join('anemone', parts + _anemone_heart(rng, pal))
    ob.data.transform(kit.Matrix.Scale(0.92, 4))
    return ob
