"""Where every flower stands. One world unit is a tenth of the picture height.

at    = (right, up, towards the viewer)
aim   = where the flower looks: (right, away from the viewer, up)
"""

FRAME = (5.0, 10.0)


def layer(name, module, make, at, aim, scale=1.0, roll=0, kind='flower', dim=1.0, **options):
    return dict(name=name, module=module, make=make, at=at, aim=aim, scale=scale,
                roll=roll, kind=kind, dim=dim, options=options)


LAYERS = [
    # stems, leaves and airy sprays at the back
    layer('spray_top', 'meadow', 'delphinium', (-0.28, 1.5, -1.0), (0.03, 0.0, 1),
          0.85, kind='spray', seed=2, length=3.9),
    layer('spray_end', 'meadow', 'delphinium', (-0.15, -2.0, -0.8), (0.02, 0.0, -1),
          0.78, kind='spray', seed=3, length=3.7, palette='violet'),
    layer('spray_side', 'meadow', 'delphinium', (0.7, 1.9, -0.95), (0.62, 0.0, 1),
          0.62, kind='spray', seed=6, length=3.2, palette='violet', florets=9),
    layer('spray_low', 'meadow', 'delphinium', (-0.6, -2.0, -0.95), (-0.75, 0.0, -1),
          0.62, kind='spray', seed=4, length=3.0, florets=10),
    layer('breath_left', 'meadow', 'breath', (-0.45, 1.1, -0.9), (-0.6, 0.0, 1),
          1.0, kind='spray', seed=4, size=2.3),
    layer('breath_right', 'meadow', 'breath', (0.6, 0.1, -0.9), (1, 0.0, 0.55),
          0.95, kind='spray', seed=2, size=2.0),
    layer('breath_low', 'meadow', 'breath', (0.35, -2.1, -0.9), (0.75, 0.0, -1),
          0.95, kind='spray', seed=3, size=2.1),
    layer('leaf_a', 'roses', 'leaf_spray', (-0.9, -0.45, -0.7), (-1, 0.0, -0.1), 0.72, kind='leaf', seed=1),
    layer('leaf_b', 'roses', 'leaf_spray', (0.9, 0.9, -0.75), (1, 0.0, 0.6), 0.75, kind='leaf', seed=4),
    layer('leaf_c', 'roses', 'leaf_spray', (-0.45, -2.0, -0.5), (-1, 0.0, -0.65), 0.85, kind='leaf', seed=2, tint='violet'),
    layer('leaf_d', 'roses', 'leaf_spray', (0.55, -2.2, -0.5), (0.45, 0.0, -1), 0.9, kind='leaf', seed=3, tint='violet', leaves=7),
    layer('leaf_e', 'roses', 'leaf_spray', (-0.7, 1.0, -0.7), (-1, 0.0, 0.5), 0.78, kind='leaf', seed=5),
    layer('leaf_f', 'roses', 'leaf_spray', (0.1, -2.2, -0.55), (-0.3, 0.0, -1), 0.85, kind='leaf', seed=6),
    layer('leaf_g', 'roses', 'leaf_spray', (1.0, -1.0, -0.6), (1, 0.0, 0.05), 0.72, kind='leaf', seed=2, tint='violet'),
    layer('leaf_h', 'roses', 'leaf_spray', (0.3, 2.3, -0.8), (-0.35, 0.0, 1), 0.7, kind='leaf', seed=2, tint='violet'),
    layer('bud_rose', 'roses', 'rosebud', (-1.1, 2.75, -0.5), (-0.3, -0.15, 1), 0.72, kind='bud', seed=2, openness=0.35),
    layer('bud_low', 'roses', 'rosebud', (-1.62, -2.5, -0.4), (-0.8, -0.2, -0.35), 0.52, kind='bud', seed=4, openness=0.15),
    layer('bud_lily', 'lilies', 'lily_bud', (1.62, 0.95, -0.4), (0.8, -0.2, 0.75), 0.68, kind='bud', roll=60, seed=2),
    # small flowers
    layer('hydrangea', 'meadow', 'hydrangea', (1.05, -1.75, -0.1), (0.3, -1, 0.15), 0.92, seed=1, drops=60),
    layer('blossom_a', 'meadow', 'blossom', (-0.72, 1.8, -0.2), (-0.35, -1, 0.3), 0.88, dim=0.8, seed=6),
    layer('blossom_b', 'meadow', 'blossom', (-1.35, -1.2, 0.0), (-0.5, -1, 0.05), 0.9, dim=0.8, seed=2),
    layer('blossom_c', 'meadow', 'blossom', (-0.3, -2.95, -0.1), (-0.1, -1, -0.15), 0.78, seed=3, palette='lilac'),
    layer('blossom_d', 'meadow', 'blossom', (-0.05, 3.0, -0.6), (0.2, -1, 0.5), 0.46, dim=0.8, seed=5),
    layer('blossom_e', 'meadow', 'blossom', (0.42, -3.02, -0.35), (0.4, -1, -0.3), 0.44, dim=0.8, seed=7),
    layer('blossom_f', 'meadow', 'blossom', (-1.72, 0.95, -0.3), (-0.6, -1, 0.35), 0.42, seed=3, palette='lilac'),
    layer('anemone_b', 'lilies', 'anemone', (-1.1, -2.2, -0.2), (-0.45, -1, -0.2), 0.5, seed=2, palette='blue'),
    # the big ones
    layer('lily', 'lilies', 'lily', (0.75, 2.0, 0.2), (0.3, -1, 0.42), 1.1, roll=15, seed=5, drops=130),
    layer('anemone', 'lilies', 'anemone', (1.0, -0.05, 0.3), (0.3, -1, 0.05), 0.98, seed=7, drops=110),
    layer('rose_a', 'roses', 'rose', (-0.82, 0.4, 0.6), (-0.3, -1, 0.35), 1.13, seed=5, drops=120, openness=0.85),
    layer('rose_b', 'roses', 'rose', (0.0, -1.5, 0.7), (0.05, -1, 0.3), 1.06, seed=3, palette='rose', drops=120),
]

INSETS = [
    dict(name='petal', layer='lily', target=(0.62, 0.02, 0.42), radius=0.26, size=(1.15, 1.25)),
    dict(name='heart', layer='rose_a', target=(0.1, -0.35, 0.3), radius=0.36, size=(1.3, 0.95)),
    dict(name='stamens', layer='lily', target=(0, 0, 0.75), radius=0.45, size=(1.75, 0.95), direction=(0.7, -1, 0.3)),
    dict(name='dew', layer='hydrangea', target=(0.1, 0.1, 0.95), radius=0.36, size=(1.35, 1.55)),
]

# Single things that move on their own in the browser, photographed alone.
PROPS = [
    layer('wing', 'meadow', 'butterfly_wing', (0, 0, 0), (0, -1, 0), 1.0, kind='wing', seed=1),
    layer('body', 'meadow', 'butterfly_body', (0, 0, 0), (0, -1, 0), 1.0, kind='body', seed=1),
    layer('petal_a', 'roses', 'loose_petal', (0, 0, 0), (0.2, -1, 0.3), 1.0, kind='petal', seed=3),
    layer('petal_b', 'roses', 'loose_petal', (0, 0, 0), (-0.5, -1, 0.2), 1.0, kind='petal', seed=2, palette='rose'),
    layer('petal_c', 'roses', 'loose_petal', (0, 0, 0), (0.3, -1, -0.6), 1.0, kind='petal', seed=4, palette='lilac'),
]
