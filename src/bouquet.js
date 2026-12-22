// bouquet.js
// A bouquet of tulips, grown entirely from math.
// No models and no images: only curves, noise and light.

const { PI, sin, cos, abs, sqrt, pow, exp } = Math;
const { min, max } = Math;
const TAU = PI * 2;

// ---- small helpers -------------------------------

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => min(b, max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const add = (a, b) => [
  a[0] + b[0], a[1] + b[1], a[2] + b[2],
];
const sub = (a, b) => [
  a[0] - b[0], a[1] - b[1], a[2] - b[2],
];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a) => mul(a, 1 / (sqrt(dot(a, a)) || 1));
const mix3 = (a, b, t) => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];
const bezier = (a, b, c, d, t) => {
  const s = 1 - t;
  return s * s * s * a + 3 * s * s * t * b
    + 3 * s * t * t * c + t * t * t * d;
};

// The same seed always grows the same bouquet.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// sRGB hex -> linear light
const hex = (n) => [n >> 16, (n >> 8) & 255, n & 255]
  .map((c) => pow(c / 255, 2.2));

// Any axis -> three perpendicular directions
function frame(axis, roll = 0) {
  const y = unit(axis);
  const ref = abs(y[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
  const x0 = unit(cross(ref, y));
  const z0 = cross(x0, y);
  const c = cos(roll);
  const s = sin(roll);
  const x = add(mul(x0, c), mul(z0, s));
  return { x, y, z: cross(x, y) };
}

// ---- materials and build order -------------------------

export const MATERIAL = {
  petal: 0, stem: 1, paper: 2, ribbon: 3, filler: 4,
};

// Seconds. Every part is assembled from bottom to top.
const SCHEDULE = {
  skirt: { start: 0.6, span: 0.5, fly: 0.95 },
  cone: { start: 1.05, span: 1.0, fly: 0.95 },
  stem: { start: 1.7, span: 0.8, fly: 0.85 },
  tulip: { start: 2.3, span: 1.2, fly: 0.95 },
  filler: { start: 3.3, span: 0.6, fly: 0.75 },
  ribbon: { start: 4.05, span: 0.3, fly: 0.6 },
};

// ---- mesh builder --------------------------------------

class Sculptor {
  constructor(rand) {
    this.rand = rand;
    this.vertices = [];
    this.indices = [];
    this.chunks = [];
    this.count = 0;
  }

  // Turn f(u, v) into triangles, cut into loose chunks.
  surface(f, o) {
    const { nu, nv, color, material, group } = o;
    const cu = o.cu || nu;
    const cv = o.cv || nv;
    const row = nu + 1;
    const pts = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) pts.push(f(i / nu, j / nv));
    }
    const at = (i, j) => pts[j * row + i];
    const normal = (i, j) => {
      const wrap = o.closed;
      const l = i > 0 ? i - 1 : wrap ? nu - 1 : 0;
      const r = i < nu ? i + 1 : wrap ? 1 : nu;
      const du = sub(at(r, j), at(l, j));
      const dv = sub(at(i, min(nv, j + 1)), at(i, max(0, j - 1)));
      return unit(cross(du, dv));
    };
    const normals = pts.map((_, q) => normal(q % row, (q / row) | 0));
    const colors = pts.map((_, q) => color(
      (q % row) / nu, ((q / row) | 0) / nv,
    ));
    for (let b = 0; b < nv; b += cv) {
      for (let a = 0; a < nu; a += cu) {
        const w = min(cu, nu - a);
        const h = min(cv, nv - b);
        const id = this.chunks.length;
        const base = this.count;
        let mid = [0, 0, 0];
        for (let j = b; j <= b + h; j++) {
          for (let i = a; i <= a + w; i++) {
            const p = at(i, j);
            const n = normals[j * row + i];
            const c = colors[j * row + i];
            this.vertices.push(
              p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2],
              i / nu, j / nv, material, id, 1, 1,
            );
            this.count++;
            mid = add(mid, p);
          }
        }
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const q = base + j * (w + 1) + i;
            const n = q + w + 1;
            this.indices.push(q, q + 1, n, q + 1, n + 1, n);
          }
        }
        const total = (w + 1) * (h + 1);
        this.chunks.push({ mid: mul(mid, 1 / total), group });
      }
    }
  }

  // A thin tube along a cubic curve
  tube(a, b, c, d, radius, o) {
    const curve = (t) => [0, 1, 2]
      .map((k) => bezier(a[k], b[k], c[k], d[k], t));
    let at = -1;
    let p;
    let f;
    this.surface((u, v) => {
      if (v !== at) {
        // the frame is shared by one ring of the tube
        at = v;
        p = curve(v);
        f = frame(sub(curve(min(1, v + 0.02)), curve(max(0, v - 0.02))));
      }
      const r = radius * (o.taper ? lerp(1, o.taper, v) : 1);
      return add(p, add(
        mul(f.x, cos(u * TAU) * r),
        mul(f.z, -sin(u * TAU) * r),
      ));
    }, { nu: 8, closed: true, material: MATERIAL.stem, ...o });
  }
}

// ---- tulips --------------------------------------------

// One cupped petal: u runs across, v runs base to tip.
function petal(s, head, k, inner, look, rand) {
  const { origin, f, open, size } = head;
  const turn = (k + (inner ? 0.5 : 0)) * (TAU / 3)
    + (rand() - 0.5) * 0.16;
  const R = 0.345 * size * (inner ? 0.84 : 1);
  const H = 0.8 * size * (inner ? 1.02 : 0.93 + rand() * 0.12);
  const lip = lerp(0.1, 0.43, open) * size
    * (inner ? 0.8 : 1) + (rand() - 0.5) * 0.05;
  const wide = 0.375 * size * (inner ? 0.92 : 1);
  const wave = rand() * TAU;
  const curl = open * open * 0.14 * (inner ? 0.3 : 1);
  const ct = cos(turn);
  const st = sin(turn);

  s.surface((u01, v01) => {
    const u = u01 * 2 - 1;
    const v = v01 * 0.992;
    const rho = bezier(0.045, R * 1.3, R * 1.2, lip, v);
    const y = bezier(0, 0, H * 0.62, H, v);
    // half width: narrow claw, full belly, soft pointed tip
    const w = wide * (0.26 + 0.74 * smooth(0, 0.42, v))
      * pow(1 - pow(v, 3), 0.76);
    const bend = lerp(rho + 0.05, R * 1.12, smooth(0, 0.5, v));
    const th = (u * w) / bend;
    let out = rho - bend * (1 - cos(th));
    out += 0.035 * abs(u) ** 3 * v * (inner ? 0.3 : 1);
    out += 0.012 * sin(u * 6 + wave) * v;
    out -= 0.02 * exp(-u * u * 40) * smooth(0.1, 0.6, v);
    out += curl * pow(v, 5);
    const side = bend * sin(th);
    const px = ct * out - st * side;
    const pz = st * out + ct * side;
    return add(origin, add(
      mul(f.y, y),
      add(mul(f.x, px), mul(f.z, pz)),
    ));
  }, {
    nu: 16, nv: 18, cu: 4, cv: 6,
    group: 'tulip', material: MATERIAL.petal,
    color: (u01, v) => {
      const u = u01 * 2 - 1;
      const edge = clamp(u * u * 0.72 + pow(v, 3.5) * 0.6);
      let c = mix3(look.deep, look.pale, smooth(0.05, 0.82, edge));
      c = mix3(c, look.mid, 0.12 + 0.16 * head.shade);
      return mix3(look.base, c, smooth(0.1, 0.54, v));
    },
  });
}

function tulip(s, head, look, rand) {
  for (let k = 0; k < 3; k++) petal(s, head, k, true, look, rand);
  for (let k = 0; k < 3; k++) petal(s, head, k, false, look, rand);
  // pistil, only seen in the open flowers
  const top = add(head.origin, mul(head.f.y, 0.34 * head.size));
  const a = head.origin;
  s.tube(a, mix3(a, top, 0.3), mix3(a, top, 0.7), top, 0.045, {
    nv: 3, group: 'tulip', color: () => look.pistil,
  });
}

// 17 heads on a dome: one on top, then two rings.
function plantHeads(rand) {
  const heads = [];
  const place = (n, tilt, reach, phase, spread) => {
    for (let i = 0; i < n; i++) {
      const az = phase + (i / n) * TAU + (rand() - 0.5) * 0.14;
      const t = tilt + (rand() - 0.5) * spread;
      const dir = [sin(t) * sin(az), cos(t), sin(t) * cos(az)];
      const far = reach + (rand() - 0.5) * 0.12;
      const size = 0.96 + rand() * 0.14;
      const lean = [
        dir[0] + (rand() - 0.5) * 0.24,
        dir[1] + 0.06,
        dir[2] + (rand() - 0.5) * 0.24 + (n === 1 ? 0.22 : 0),
      ];
      const f = frame(lean, rand() * TAU);
      const origin = sub(mul(dir, far), mul(f.y, 0.4 * size));
      const open = n === 1 ? 0.2 : 0.1 + pow(rand(), 1.4) * 0.62;
      heads.push({
        origin, f, open, size, shade: rand(),
        center: mul(dir, far),
      });
    }
  };
  place(1, 0.05, 2.92, 0, 0);
  place(6, 0.29, 2.66, 0.3, 0.05);
  place(10, 0.53, 2.27, 0.0, 0.06);
  return heads;
}

// ---- stems and filler ----------------------------------

const GREENS = [0x6f9a4e, 0x5d8a45, 0x86ab5c, 0x4f7a3f].map(hex);

// Every stem passes through the tie point at the origin.
function stem(s, tip, axis, radius, rand, group = 'stem') {
  const a = rand() * TAU;
  const r = sqrt(rand()) * 0.13;
  const knot = [sin(a) * r, -0.3, cos(a) * r];
  const green = GREENS[(rand() * GREENS.length) | 0];
  const light = mix3(green, hex(0xc4d69a), 0.45);
  s.tube(
    knot,
    [knot[0] * 0.9, 0.45, knot[2] * 0.9],
    sub(tip, mul(axis, 0.7)),
    tip, radius,
    {
      nv: 12, cv: 4, group, taper: 0.9,
      color: (u, v) => mix3(green, light, v * v),
    },
  );
}

// Sprigs of tiny blossoms that peek out between the heads
function fillerFlowers(s, heads, rand) {
  const white = hex(0xf6f7e6);
  const lime = hex(0xb9cc74);
  const blossom = (p, dir) => {
    const f = frame(add(dir, [0, 0.15, 0.35]), rand() * TAU);
    const size = 0.052 + rand() * 0.03;
    // five round petals drawn as one ruffled disc
    s.surface((u, v) => {
      const a = u * TAU;
      const r = size * v * (0.72 + 0.28 * abs(cos(a * 2.5)));
      return add(p, add(
        mul(f.y, 0.5 * r * v),
        add(mul(f.x, cos(a) * r), mul(f.z, -sin(a) * r)),
      ));
    }, {
      nu: 20, nv: 2, closed: true,
      group: 'filler', material: MATERIAL.filler,
      color: (u, v) => mix3(lime, white, smooth(0.1, 0.6, v)),
    });
  };
  let made = 0;
  for (let tries = 0; made < 30 && tries < 3000; tries++) {
    const az = rand() * TAU;
    const t = sqrt(rand()) * 0.74;
    const far = 2.98 - t * 0.95 + (rand() - 0.5) * 0.2;
    const dir = [sin(t) * sin(az), cos(t), sin(t) * cos(az)];
    const p = mul(dir, far);
    // stay clear of every head, measured along its own axis
    const free = heads.every((h) => {
      const d = sub(p, h.center);
      const y = dot(d, h.f.y);
      const out = dot(d, d) - y * y;
      return out / 0.13 + (y * y) / 0.26 > 1;
    });
    if (!free) continue;
    made++;
    stem(s, p, dir, 0.017, rand);
    const f = frame(dir);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + rand();
      const r = 0.05 + rand() * 0.06;
      const q = add(p, add(
        mul(dir, (rand() - 0.3) * 0.12),
        add(mul(f.x, cos(a) * r), mul(f.z, sin(a) * r)),
      ));
      blossom(q, dir);
    }
  }
}

// ---- wrapping paper ------------------------------------

// Soft pleats: rounded ridges with tighter valleys.
const pleat = (a, n, k) => {
  const w = a * n + 0.7 * sin(a * 3 + k) + k;
  return 1 - 2 * pow(abs(sin(w * 0.5)), 0.75);
};

// Azimuth 0 looks at the viewer; the cone opens there.
function conePoint(a, y, lift, k) {
  const r = 0.17 + 0.64 * y + 0.42 * smooth(0.5, 1.5, y) + lift;
  const fold = 0.036 * (0.6 + y) * pleat(a, 15, k);
  const q = r + fold * smooth(0, 0.35, y + 0.12);
  return [sin(a) * q, y, cos(a) * q];
}

function wrapping(s) {
  const cream = hex(0xe8d6b6);
  const warm = hex(0xc9ad84);
  const tissue = hex(0xf5ead4);

  const sheet = (o) => {
    const gap = (v) => lerp(-0.42, o.gap, pow(v, 0.8));
    const rim = (a) => {
      const back = 0.5 - 0.5 * cos(a);
      const zig = abs(((a * o.points / TAU + o.shift) % 1) * 2 - 1);
      return o.low + o.rise * pow(back, 1.15) + o.zig * zig;
    };
    const shape = (u01, v) => {
      const u = u01 * 2 - 1;
      const a = PI + u * (PI - gap(v));
      return conePoint(a, v * rim(a), o.lift + u * 0.025, o.k);
    };
    s.surface(shape, {
      nu: 210, nv: 30, cu: 7, cv: 5,
      group: 'cone', material: MATERIAL.paper,
      color: (u01, v) => {
        const u = u01 * 2 - 1;
        const a = PI + u * (PI - gap(v));
        // valleys of the pleats stay darker
        const deep = 0.5 - 0.5 * pleat(a, 15, o.k);
        const c = mix3(o.dark, o.light, smooth(-0.1, 0.4, v));
        return mix3(c, o.dark, deep * 0.6);
      },
    });
    if (!o.lapel) return;
    // both front edges are folded back over the outside
    for (const side of [0, 1]) {
      s.surface((q, v) => {
        const t = side ? 1 - q : q;
        const sign = side ? 1 : -1;
        const edge = PI + sign * (PI - gap(v));
        const a = edge - sign * t * (0.1 + 0.46 * v);
        const y = v * rim(edge) * (1 - 0.16 * t * v);
        const puff = 0.02 + 0.05 * sin(PI * min(1, t * 1.4))
          + 0.025 * t;
        return conePoint(a, y, o.lift + sign * 0.025 + puff, o.k);
      }, {
        nu: 14, nv: 30, cu: 7, cv: 5,
        group: 'cone', material: MATERIAL.paper,
        color: (u, v) => mix3(warm, tissue, smooth(-0.3, 0.45, v)),
      });
    }
  };

  sheet({
    gap: 0.86, low: 1.5, rise: 1.12, zig: 0.2, points: 9,
    shift: 0.2, lift: -0.05, k: 2.1, dark: warm, light: tissue,
  });
  sheet({
    gap: 0.6, low: 1.34, rise: 0.98, zig: 0.13, points: 7,
    shift: 0.55, lift: 0.02, k: 0.4, dark: warm, light: cream,
    lapel: true,
  });

  // the skirt flares out again below the ribbon
  s.surface((u, v) => skirtPoint(-u * TAU, v), {
    nu: 240, nv: 20, cu: 10, cv: 5, closed: true,
    group: 'skirt', material: MATERIAL.paper,
    color: (u, v) => {
      const ridge = 0.5 + 0.5 * skirtWave(-u * TAU);
      return mix3(warm, cream, smooth(0, 0.35, v) * (0.2 + 0.8 * ridge));
    },
  });
}

const skirtWave = (a) => sin(a * 11 + 0.8 * sin(a * 2)) * 0.7
  + sin(a * 5 + 1.3) * 0.3;

function skirtPoint(a, v) {
  const wave = skirtWave(a);
  const r = 0.17 + 0.24 * v + 0.36 * v * v
    + wave * (0.02 + 0.075 * v);
  const hem = 1.04 + 0.03 * sin(a * 3 + 1) + 0.025 * wave;
  return [sin(a) * r, 0.03 - v * hem, cos(a) * r];
}

// ---- ribbon --------------------------------------------

function ribbon(s) {
  const rose = hex(0xb96d7b);
  const dark = hex(0x8a4657);
  const look = {
    group: 'ribbon', material: MATERIAL.ribbon,
    color: (u, v) => mix3(rose, dark, 0.35 * abs(u * 2 - 1)),
  };
  // band around the waist
  s.surface((u, v) => {
    const a = -u * TAU;
    const y = 0.1 - v * 0.2;
    const r = 0.245 + 0.03 * sin(v * PI)
      + 0.008 * sin(a * 11 + v * 9);
    return [sin(a) * r, y, cos(a) * r];
  }, { ...look, nu: 48, nv: 5, cu: 12, closed: true });

  // two loops, pinched at the knot and full at the far end
  for (const side of [-1, 1]) {
    s.surface((u, v) => {
      // v goes out along the front and comes home behind it,
      // a little higher, so the inside of the loop shows
      const full = pow(sin(PI * v), 0.85);
      const round = sin(TAU * v) * (0.55 + 0.45 * full);
      const w = 0.045 + 0.1 * sin(PI * 0.76 * full);
      const h = (u * 2 - 1) * w;
      return [
        side * (0.02 + 0.7 * full + h * 0.12),
        0.03 + 0.13 * full - 0.11 * round + h * 0.96,
        0.31 + 0.13 * round + 0.04 * full - h * 0.25,
      ];
    }, { ...look, nu: 10, nv: 56, cu: 5, cv: 14 });

    // long tail with an angled end
    s.surface((u, v) => {
      const cut = side * (u - 0.5) * 0.16;
      const t = v * (1 + cut * v);
      const a = side * (0.1 + 0.36 * t + 0.07 * sin(t * 6.5));
      const p = skirtPoint(a, clamp(t * 1.02));
      const r = 0.31 + 0.2 * t + 0.4 * t * t
        + 0.035 * sin(t * 8 + side) + 0.04;
      const w = lerp(0.05, 0.105, smooth(0, 0.35, t));
      const h = (u - 0.5) * 2 * w;
      return [
        sin(a) * r + h * 0.97,
        lerp(-0.02, p[1], smooth(0, 0.2, t)) - side * h * 0.2
          - 0.1 * t,
        max(cos(a) * r, 0.3) + h * 0.12 * sin(t * 7 + side),
      ];
    }, { ...look, nu: 8, nv: 40, cu: 8, cv: 10 });
  }

  // the knot itself
  s.surface((u, v) => {
    const a = -u * TAU;
    const p = PI * (0.04 + 0.92 * v);
    const pinch = 1 + 0.09 * cos(a * 5);
    return [
      0.105 * sin(p) * sin(a) * pinch,
      0.02 + 0.115 * cos(p),
      0.335 + 0.085 * sin(p) * cos(a),
    ];
  }, { ...look, nu: 20, nv: 8, closed: true });
}

// ---- loose petals that drift down afterwards -----------

function loosePetals(s, look, rand) {
  for (let i = 0; i < 15; i++) {
    const size = 0.085 + rand() * 0.06;
    s.surface((u01, v) => {
      const u = u01 * 2 - 1;
      const w = size * 0.75 * sqrt(max(0, sin(PI * (0.08 + v * 0.9))));
      return [
        u * w,
        (v - 0.5) * size * 2,
        0.5 * size * (u * u + (v - 0.4) ** 2),
      ];
    }, {
      nu: 8, nv: 10, group: 'drift', material: MATERIAL.petal,
      color: (u, v) => mix3(look.deep, look.pale, 0.3 + v * 0.6),
    });
  }
}

// ---- ambient occlusion ---------------------------------

const STRIDE = 15;

// Fill a coarse grid with the bouquet, then let every
// vertex look around: the less sky it sees, the darker.
function bakeOcclusion(data, chunks) {
  const cell = 0.08;
  const nx = 56;
  const ny = 62;
  const org = [-2.2, -1.35, -2.2];
  let grid = new Float32Array(nx * ny * nx);
  const index = (x, y, z) => {
    const i = ((x - org[0]) / cell) | 0;
    const j = ((y - org[1]) / cell) | 0;
    const k = ((z - org[2]) / cell) | 0;
    if (i < 1 || j < 1 || k < 1) return 0;
    if (i > nx - 2 || j > ny - 2 || k > nx - 2) return 0;
    return i + nx * (j + ny * k);
  };
  for (let q = 0; q < data.length; q += STRIDE) {
    if (chunks[data[q + 12]].group === 'drift') continue;
    grid[index(data[q], data[q + 1], data[q + 2])] = 1;
  }
  grid[0] = 0;
  for (const step of [1, nx, nx * ny]) {
    const next = new Float32Array(grid.length);
    for (let i = step; i < grid.length - step; i++) {
      next[i] = grid[i] * 0.5
        + (grid[i - step] + grid[i + step]) * 0.25;
    }
    grid = next;
  }
  const rays = [];
  for (let i = 0; i < 18; i++) {
    const y = 1 - ((i + 0.5) / 18) * 2;
    const r = sqrt(1 - y * y);
    const a = i * 2.39996;
    rays.push([cos(a) * r, y, sin(a) * r]);
  }
  for (let q = 0; q < data.length; q += STRIDE) {
    if (chunks[data[q + 12]].group === 'drift') continue;
    const sum = [0, 0];
    const all = [1e-4, 1e-4];
    for (const d of rays) {
      const c = d[0] * data[q + 3] + d[1] * data[q + 4]
        + d[2] * data[q + 5];
      const face = c > 0 ? 0 : 1;
      const w = abs(c) * (1 + 0.4 * d[1]);
      if (w < 0.1) continue;
      let light = 1;
      for (let h = 2; h < 9; h += 1.4) {
        light *= 1 - 0.62 * grid[index(
          data[q] + d[0] * cell * h,
          data[q + 1] + d[1] * cell * h,
          data[q + 2] + d[2] * cell * h,
        )];
      }
      sum[face] += w * light;
      all[face] += w;
    }
    data[q + 13] = sum[0] / all[0];
    data[q + 14] = sum[1] / all[1];
  }
}

// ---- flight plan ---------------------------------------

// 16 floats per chunk: middle + start, offset + duration,
// spin axis + angle, kind + seed + appear + ribbon flag
function planFlight(chunks, rand) {
  const plan = new Float32Array(chunks.length * 16);
  const low = {};
  const high = {};
  for (const { group: g, mid } of chunks) {
    low[g] = g in low ? min(low[g], mid[1]) : mid[1];
    high[g] = g in high ? max(high[g], mid[1]) : mid[1];
  }
  chunks.forEach(({ mid, group: g }, i) => {
    const seed = rand();
    const spin = unit([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
    if (g === 'drift') {
      plan.set([...mid, 0, 0, 0, 0, 1, ...spin, 0, 1, seed, 0, 0],
        i * 16);
      return;
    }
    const s = SCHEDULE[g];
    const rise = (mid[1] - low[g]) / (high[g] - low[g] || 1);
    const start = s.start + s.span * rise + rand() * 0.28;
    const a = rand() * TAU;
    const near = g === 'ribbon' ? 0.45 : 1;
    const far = (1.1 + rand() * 1.5) * near;
    // a few clusters are already floating in the dark
    const early = g !== 'ribbon' && rand() < 0.03;
    const offset = [
      sin(a) * far + mid[0] * 0.35,
      (rand() - 0.35) * 1.9 * near,
      cos(a) * far * 0.8 + mid[2] * 0.35,
    ];
    const appear = early ? rand() * 0.25 : start - 0.4;
    const turn = (1.2 + rand() * 2.6) * (rand() < 0.5 ? -1 : 1);
    plan.set([
      ...mid, start, ...offset, s.fly,
      ...spin, turn, 0, seed, appear, g === 'ribbon' ? 1 : 0,
    ], i * 16);
  });
  return plan;
}

// ---- all together --------------------------------------

export function growBouquet(color, seed = 20) {
  const rand = seeded(seed);
  const s = new Sculptor(rand);
  const look = {
    ...color,
    base: hex(0xe4ebc4),
    pistil: hex(0xc9cf7a),
  };
  const heads = plantHeads(rand);

  wrapping(s);
  for (const h of heads) {
    stem(s, h.origin, h.f.y, 0.034, rand);
    tulip(s, h, look, rand);
  }
  fillerFlowers(s, heads, rand);
  ribbon(s);
  loosePetals(s, look, rand);

  const vertices = new Float32Array(s.vertices);
  bakeOcclusion(vertices, s.chunks);
  return {
    vertices,
    indices: new Uint32Array(s.indices),
    plan: planFlight(s.chunks, rand),
    chunkCount: s.chunks.length,
    stride: STRIDE,
  };
}
