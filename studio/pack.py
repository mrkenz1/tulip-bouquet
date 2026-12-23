"""Pack the photographed layers into two web pictures and one description.

python studio/pack.py renderdir assets     (needs numpy and Pillow)

  assets/flowers.webp   colour and transparency of every layer
  assets/depth.webp     how near every spot is, a quarter of the size
  assets/scene.json     where the layers go, plus the glitch bars
"""

import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from arrangement import FRAME, INSETS, LAYERS, PROPS  # noqa: E402

src, out = sys.argv[1:3]
SIZE = 4096
GAP = 8
SLOPE = 1.25                # steepest relief, world units per world unit
rng = np.random.default_rng(7)


def load16(path):
    """Pillow reads 16-bit RGBA as 8 bits, which is all the web needs."""
    return Image.open(path).convert('RGBA')


def shelves(items, width, scale):
    """Place (w, h) boxes on shelves; returns positions and total height."""
    order = sorted(range(len(items)), key=lambda i: -items[i][1])
    rows, spots, top = [], [None] * len(items), 0
    for i in order:
        w, h = (int(np.ceil(q * scale / 4) * 4) + GAP for q in items[i])
        fit = [r for r in rows if r['x'] + w <= width and h <= r['h']]
        if fit:
            r = min(fit, key=lambda r: r['h'] - h)
        else:
            r = dict(x=0, y=top, h=h)
            rows.append(r)
            top += h
        spots[i] = (r['x'], r['y'])
        r['x'] += w
    return spots, top


# ---- read and trim -------------------------------------

parts = []
for spec in LAYERS + PROPS:
    name = spec['name']
    meta = json.load(open(os.path.join(src, name + '.json')))
    im = load16(os.path.join(src, name + '.png'))
    near = 20 - np.load(os.path.join(src, name + '.npy')).astype(np.float32)
    box = im.getchannel('A').point(lambda a: 255 if a > 6 else 0).getbbox()
    x0, z0, x1, z1 = meta['box']
    sx, sz = (x1 - x0) / im.width, (z1 - z0) / im.height
    meta['box'] = [x0 + box[0] * sx, z1 - box[3] * sz, x0 + box[2] * sx, z1 - box[1] * sz]
    parts.append(dict(meta=meta, im=im.crop(box), near=near[box[1]:box[3], box[0]:box[2]]))
for spec in INSETS:
    im = load16(os.path.join(src, 'inset_' + spec['name'] + '.png'))
    night = Image.new('RGBA', im.size, (9, 9, 14, 255))
    night.alpha_composite(im)
    parts.append(dict(inset=spec, im=night, near=None))

scale = 1.0
while True:
    spots, height = shelves([p['im'].size for p in parts], SIZE, scale)
    if height <= SIZE:
        break
    scale *= 0.985
height = -(-height // 4) * 4
print('packed at scale', round(scale, 3), 'into', SIZE, 'x', height)


# ---- depth ---------------------------------------------

def gentle(d, step):
    """Limit the slope: near parts keep their shape and the parts behind
    them rise towards the edge. A sheet bent like this never folds over
    itself when the picture turns, so edges stay clean."""
    d = d.copy()
    for _ in range(2):
        for q in (d, d[:, ::-1], d.T, d.T[:, ::-1]):
            for i in range(1, q.shape[1]):
                np.maximum(q[:, i], q[:, i - 1] - step, out=q[:, i])
    return d


def soft_depth(near, alpha, size, pixel):
    """Shrink the distance picture, fill the empty parts from their
    neighbours, and bring it to 0..1. Returns picture, low, high."""
    ok = (near > -15) & (alpha > 100)
    lo, hi = np.percentile(near[ok], [0.5, 99.5])
    val = np.clip((near - lo) / (hi - lo + 1e-6), 0, 1) * ok
    small = lambda a: np.asarray(Image.fromarray(a.astype(np.float32)).resize(size, Image.BOX))
    val, weight = small(val), small(ok)
    out, have = val.copy(), weight.copy()
    a, b = val, weight
    for _ in range(9):          # wider and wider blurs fill the holes
        w, h = max(1, a.shape[1] // 2), max(1, a.shape[0] // 2)
        shrink = lambda q: np.asarray(Image.fromarray(q).resize((w, h), Image.BOX))
        a, b = shrink(a), shrink(b)
        grow = lambda q: np.asarray(Image.fromarray(q).resize(size, Image.BILINEAR))
        room = np.clip(1 - have * 4, 0, 1)
        out = out + grow(a) * room
        have = have + grow(b) * room
    full = np.clip(out / np.maximum(have, 1e-5), 0, 1)
    full = gentle(full, SLOPE * pixel / (hi - lo + 1e-6))
    im = Image.fromarray((full * 255).astype(np.uint8))
    return im.filter(ImageFilter.GaussianBlur(1.4)), float(lo), float(hi)


# ---- glitch bars ---------------------------------------

def bars(part, at, pixels):
    """Rows and columns at the rim of a flower that smear outwards.
    Each bar: direction, box in the world, line to sample in the atlas."""
    m = part['meta']
    a = np.asarray(part['im'].getchannel('A')) > 200
    h, w = a.shape
    x0, z0, x1, z1 = m['box']
    unit = (x1 - x0) / w
    found = []
    big = m['name'] in ('lily', 'anemone', 'rose_a', 'rose_b', 'hydrangea',
                        'blossom_c', 'anemone_b')
    outer = 'left' if m['anchor'][0] < 0.1 else 'right'
    if not big and m['kind'] != 'leaf':
        return found
    for side in ('up', 'down') if big else ():
        for _ in range(4):
            t = int(rng.integers(w // 30 + 4, w // 7 + 6))
            c = int(rng.integers(w // 6, max(w // 6 + 1, w - t - w // 6)))
            cols = a[:, c:c + t]
            if not cols.any(0).all():
                continue
            first = cols.argmax(0) if side == 'up' else h - 1 - cols[::-1].argmax(0)
            r = int(first.max() + 5) if side == 'up' else int(first.min() - 5)
            if not 0 <= r < h or not cols[r].all():
                continue
            long = float(rng.uniform(0.8, 3.2))
            z = z1 - r * unit
            found.append(dict(dir=side, box=[x0 + c * unit, z, x0 + (c + t) * unit,
                                             z + (long if side == 'up' else -long)],
                              line=[(at[0] + c * pixels), (at[1] + (r + 0.5) * pixels),
                                    (at[0] + (c + t) * pixels), (at[1] + (r + 0.5) * pixels)]))
    for _ in range(7 if m['kind'] == 'leaf' or m['name'] in ('blossom_c', 'anemone_b') else 24):
        side = outer if rng.random() < 0.8 else {'left': 'right', 'right': 'left'}[outer]
        t = int(max(2, rng.lognormal(1.9, 0.6)))
        r = int(rng.integers(h // 10, max(h // 10 + 1, h - t - h // 10)))
        rows = a[r:r + t]
        if not rows.any(1).all():
            continue
        first = rows.argmax(1) if side == 'left' else w - 1 - rows[:, ::-1].argmax(1)
        c = int(first.max() + 4) if side == 'left' else int(first.min() - 4)
        if not 0 <= c < w or not rows[:, c].all():
            continue
        long = float(min(rng.lognormal(-1.1, 0.7), 1.5))
        x = x0 + c * unit
        found.append(dict(dir=side, box=[x, z1 - (r + t) * unit, x + (long if side == 'right' else -long), z1 - r * unit],
                          line=[(at[0] + (c + 0.5) * pixels), (at[1] + (r + t) * pixels),
                                (at[0] + (c + 0.5) * pixels), (at[1] + r * pixels)]))
    for b in found:
        b['near'] = round(m['near'] - 0.05, 3)
        b['of'] = m['name']
        b['seed'] = round(float(rng.random()), 4)
    return found


# ---- write ---------------------------------------------

atlas = Image.new('RGBA', (SIZE, height))
depth = Image.new('L', (SIZE // 4, height // 4))
scene = dict(frame=FRAME, size=[SIZE, height], layers=[], insets=[], props=[], bars=[])
for p, (x, y) in zip(parts, spots):
    w, h = (int(np.ceil(q * scale / 4) * 4) for q in p['im'].size)
    # premultiplied while shrinking, so that dark rims do not appear
    im = p['im'].convert('RGBa').resize((w, h), Image.LANCZOS).convert('RGBA')
    atlas.paste(im, (x, y))
    if 'inset' in p:
        s = p['inset']
        scene['insets'].append(dict(name=s['name'], uv=[x, y, w, h], size=s['size']))
        continue
    m = p['meta']
    alpha = np.asarray(p['im'].getchannel('A'))
    d, lo, hi = soft_depth(p['near'], alpha, (w // 4, h // 4),
                           (m['box'][2] - m['box'][0]) / (w // 4))
    depth.paste(d, (x // 4, y // 4))
    prop = m['kind'] in ('wing', 'body', 'petal')
    scene['props' if prop else 'layers'].append(dict(
        name=m['name'], kind=m['kind'], uv=[x, y, w, h], order=m['order'],
        box=[round(q, 4) for q in m['box']], near=[round(lo, 3), round(hi, 3)],
        anchor=m['anchor']))
    if not prop:
        scene['bars'] += bars(p, (x, y), w / p['im'].width)
scene['layers'].sort(key=lambda q: q['order'])

os.makedirs(out, exist_ok=True)
atlas.save(os.path.join(out, 'flowers.webp'), quality=91, alpha_quality=95, method=6)
depth.save(os.path.join(out, 'depth.webp'), quality=92, method=6)
for b in scene['bars']:
    b['box'] = [round(q, 4) for q in b['box']]
    b['line'] = [round(q, 1) for q in b['line']]
with open(os.path.join(out, 'scene.json'), 'w') as f:
    json.dump(scene, f, separators=(',', ':'))
for f in ('flowers.webp', 'depth.webp', 'scene.json'):
    print(f, round(os.path.getsize(os.path.join(out, f)) / 1024), 'KB')
