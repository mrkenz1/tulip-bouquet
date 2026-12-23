"""Look at one flower: blender -b --factory-startup -P studio/preview.py --
module function out.png [key=value ...]

Keys: seed, tilt (0 = seen from the side, 90 = straight into the flower),
turn, radius, width, height, samples; anything else goes to the function.
"""

import ast
import importlib
import math
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import kit  # noqa: E402
from mathutils import Matrix  # noqa: E402

module, function, out, *rest = kit.args()
o = dict(seed=1, tilt=55, turn=0, radius=1.25, width=800, height=800, samples=64)
for item in rest:
    k, v = item.split('=', 1)
    try:
        o[k] = ast.literal_eval(v)
    except (ValueError, SyntaxError):
        o[k] = v
view = {k: o.pop(k) for k in ('tilt', 'turn', 'radius', 'width', 'height', 'samples')}

kit.reset()
start = time.time()
ob = getattr(importlib.import_module(module), function)(**o)
ob.matrix_world = (Matrix.Rotation(math.radians(view['tilt']), 4, 'X')
                   @ Matrix.Rotation(math.radians(view['turn']), 4, 'Z'))
print('BUILT', len(ob.data.vertices), 'vertices in', round(time.time() - start, 1), 's')
kit.light()
kit.bpy.context.scene.world.cycles_visibility.camera = False
kit.camera(radius=view['radius'], width=view['width'], height=view['height'])
start = time.time()
kit.shoot(out, view["samples"], gpu=os.environ.get("CPU") is None)
print('RENDERED in', round(time.time() - start, 1), 's')
