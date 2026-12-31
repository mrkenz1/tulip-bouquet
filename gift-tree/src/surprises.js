// What waits inside each gift, as clouds of points.
import { random, mix } from './gl.js';

// How a point behaves once it has found its place.
export const ACT = { STILL: 0, SNOW: 1, SPARK: 2, WISH: 3, FACING: 4, TAP: 5 };

class Cloud {
  constructor(seed) { this.out = []; this.rnd = random(seed); }

  add(p, n, c, size, act = ACT.STILL) {
    this.out.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], size, act, this.rnd(), this.rnd());
  }

  get data() { return new Float32Array(this.out); }
}
export const LAYOUT = [3, 3, 3, 4];
const NONE = [0, 0, 0];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function flowers() {
  const c = new Cloud(3);
  const { rnd } = c;
  const daisy = (at, face, r, petals) => {
    const z = unit(face);
    const x = unit(cross([0, 1, 0], z));
    const y = cross(z, x);
    const put = (u, v, w) => [0, 1, 2].map((i) => at[i] + x[i] * u + y[i] * v + z[i] * w);
    for (let i = 0; i < petals; i++) {
      const a = (i / petals) * 6.2832 + rnd() * 0.1;
      const long = r * (0.92 + rnd() * 0.13);
      for (let k = 0; k < 260; k++) {
        const s = 0.2 + 0.8 * rnd();
        const wide = r * (1.95 / petals) * Math.sqrt(Math.max(0.03, 1 - ((s - 0.64) / 0.40) ** 2));
        const q = (rnd() - 0.5) * 2;
        const along = long * s;
        const side = q * wide;
        const v = 0.40 + 0.60 * s - Math.abs(q) ** 3 * 0.45;
        c.add(put(Math.cos(a) * along - Math.sin(a) * side, Math.sin(a) * along + Math.cos(a) * side,
          0.10 * r * Math.sin(s * 2.6) - Math.abs(q) * 0.04), NONE, [v, v * 0.98, v * 0.93], 0.036);
      }
    }
    for (let k = 0; k < 420; k++) {
      const a = rnd() * 6.283;
      const s = Math.sqrt(rnd());
      const v = 1 - 0.45 * s;
      c.add(put(Math.cos(a) * s * r * 0.25, Math.sin(a) * s * r * 0.25, 0.10 + 0.10 * r * (1 - s * s)),
        NONE, [v, 0.56 * v, 0.10 * v], 0.05);
    }
  };
  const stem = (to, bend) => {
    for (let k = 0; k < 420; k++) {
      const t = rnd();
      const p = [mix(0, to[0], t * t) + bend * Math.sin(t * 3.14), to[1] * t + 0.05, mix(0, to[2] - 0.12, t)];
      const v = 0.45 + rnd() * 0.35;
      c.add([p[0] + (rnd() - 0.5) * 0.045, p[1], p[2]], NONE, [0.24 * v, 0.85 * v, 0.38 * v], 0.045);
    }
  };
  const leaf = (x0, y0, dx, dy, w) => {
    const l = Math.hypot(dx, dy);
    for (let k = 0; k < 520; k++) {
      const t = rnd();
      const q = (rnd() - 0.5) * 2;
      const half = w * Math.sin(Math.PI * t) ** 0.8;
      const v = 0.36 + 0.42 * (1 - Math.abs(q)) + (Math.abs(q) < 0.12 ? 0.25 : 0);
      c.add([x0 + dx * t - (dy / l) * q * half, y0 + dy * t + (dx / l) * q * half + 0.12 * Math.sin(t * 3.1), 0.12 * t],
        NONE, [0.16 * v, 0.80 * v, 0.36 * v], 0.045);
    }
  };
  const heads = [
    [[0.02, 3.22, 0.10], [0.0, 0.12, 1], 0.88, 8],
    [[-0.98, 2.22, 0.28], [-0.22, 0.10, 1], 0.74, 8],
    [[0.98, 2.30, 0.24], [0.24, 0.08, 1], 0.76, 8],
    [[0.05, 1.62, 0.62], [0.02, 0.05, 1], 0.54, 7],
  ];
  heads.forEach(([at, face, r, n], i) => { stem(at, [0.05, -0.12, 0.12, 0][i]); daisy(at, face, r, n); });
  leaf(0, 0.35, -1.05, 0.78, 0.17);
  leaf(0, 0.35, 1.05, 0.70, 0.17);
  leaf(0, 0.5, -0.5, 1.15, 0.12);
  leaf(0, 0.5, 0.55, 1.1, 0.12);
  return { ascii: c.data };
}

function heart() {
  const c = new Cloud(5);
  const { rnd } = c;
  const f = (x, y, z) => {
    const a = x * x + 2.25 * z * z + y * y - 1;
    return a * a * a - x * x * y * y * y - 0.1125 * z * z * y * y * y;
  };
  const S = 1.16;
  for (let i = 0; i < 15000; i++) {
    const u = rnd() * 2 - 1;
    const a = rnd() * 6.283;
    const q = Math.sqrt(1 - u * u);
    const d = [q * Math.cos(a), u, q * Math.sin(a)];
    let lo = 0;
    let hi = 1.6;
    for (let k = 0; k < 18; k++) {
      const m = (lo + hi) / 2;
      if (f(d[0] * m, d[1] * m, d[2] * m) < 0) lo = m; else hi = m;
    }
    const p = d.map((v) => v * lo);
    const e = 0.002;
    const n = unit([
      f(p[0] + e, p[1], p[2]) - f(p[0] - e, p[1], p[2]),
      f(p[0], p[1] + e, p[2]) - f(p[0], p[1] - e, p[2]),
      f(p[0], p[1], p[2] + e) - f(p[0], p[1], p[2] - e),
    ]);
    c.add([p[0] * S, p[1] * S + 2.25, p[2] * S], n, [1, 0.13, 0.24], 0.055);
  }
  const d = new Cloud(6);
  for (let i = 0; i < 420; i++) {
    const a = d.rnd() * 6.283;
    const u = d.rnd() * 2 - 1;
    const q = Math.sqrt(1 - u * u);
    const k = 0.8 + d.rnd() * 0.7;
    d.add([0, 2.25, 0], [q * Math.cos(a) * k, u * k, q * Math.sin(a) * k], [1, 0.45, 0.55], 0.026, ACT.SPARK);
  }
  return { ascii: c.data, dust: d.data };
}

function globe() {
  const c = new Cloud(9);
  const { rnd } = c;
  const R = 1.28;
  const Y = 2.18;
  const lit = (p, n, col, size = 0.052) => c.add(p, unit(n), col, size);
  // Wooden foot
  for (let i = 0; i < 4200; i++) {
    const a = rnd() * 6.283;
    const v = rnd();
    const r = v < 0.2 ? 1.02 : v > 0.86 ? 0.92 : 0.96;
    const gold = v > 0.44 && v < 0.56;
    lit([Math.sin(a) * r, 0.58 + v * 0.46, Math.cos(a) * r], [Math.sin(a), 0.15, Math.cos(a)],
      gold ? [1, 0.72, 0.28] : [0.62, 0.30, 0.16]);
  }
  // Snow floor
  const floor = -0.62;
  const fr = Math.sqrt(R * R - floor * floor) * 0.97;
  for (let i = 0; i < 3000; i++) {
    const a = rnd() * 6.283;
    const s = Math.sqrt(rnd());
    lit([Math.sin(a) * s * fr, Y + floor + 0.10 * (1 - s * s), Math.cos(a) * s * fr], [0, 1, 0.25], [0.80, 0.88, 1]);
  }
  for (let i = 0; i < 1500; i++) {
    const a = rnd() * 6.283;
    const v = rnd();
    const y = floor - v * 0.52;
    const r = Math.sqrt(Math.max(0, R * R - y * y)) * 0.97;
    lit([Math.sin(a) * r, Y + y, Math.cos(a) * r], [Math.sin(a), 0.1, Math.cos(a)], [0.62, 0.72, 0.92]);
  }
  // House
  const hx = 0.26;
  const hy = Y + floor + 0.05;
  const W = 0.46;
  const H = 0.50;
  const D = 0.32;
  for (let i = 0; i < 2600; i++) {
    const u = rnd() * 2 - 1;
    const v = rnd();
    const side = Math.floor(rnd() * 4);
    const windowHere = side % 2 === 0 && Math.abs(Math.abs(u) - 0.45) < 0.2 && v > 0.36 && v < 0.78;
    const col = windowHere ? [1, 0.86, 0.36] : [0.72, 0.16, 0.12];
    const n = [[0, 0, 1], [1, 0, 0], [0, 0, -1], [-1, 0, 0]][side];
    const p = side % 2 === 0 ? [u * W, v * H, n[2] * D] : [n[0] * W, v * H, u * D];
    c.add([hx + p[0], hy + p[1], p[2]], windowHere ? NONE : n, col, 0.05);
  }
  for (let i = 0; i < 2000; i++) {
    const u = rnd() * 2 - 1;
    const v = rnd();
    const s = rnd() > 0.5 ? 1 : -1;
    lit([hx + u * W * 1.16, hy + H + v * 0.32, s * (1 - v) * D * 1.3], [0, 0.75, s * 0.65], [0.94, 0.97, 1]);
  }
  for (let i = 0; i < 260; i++) {
    lit([hx + 0.22 + (rnd() - 0.5) * 0.10, hy + H + 0.14 + rnd() * 0.3, (rnd() - 0.5) * 0.1], [0, 0, 1], [0.55, 0.30, 0.24]);
  }
  // Two little firs
  for (const [x, z, h] of [[-0.60, 0.20, 1.12], [-0.22, -0.55, 1.36], [0.93, 0.10, 0.62]]) {
    for (let i = 0; i < 1500; i++) {
      const t = Math.sqrt(rnd());
      const tier = (t * 3) % 1;
      const r = h * 0.30 * (t * 0.7 + 0.3 * tier + 0.05);
      const a = rnd() * 6.283;
      const snow = tier < 0.26;
      lit([x + Math.sin(a) * r, hy + h * (1 - t * 0.92), z + Math.cos(a) * r], [Math.sin(a), 0.45, Math.cos(a)],
        snow ? [0.88, 0.95, 1] : [0.10, 0.58, 0.30], 0.046);
    }
  }
  // Glass outline and two reflections, always facing the viewer
  for (let i = 0; i < 1100; i++) {
    const a = rnd() * 6.283;
    const r = R + (rnd() - 0.5) * 0.02;
    if (Math.sin(a) < -0.86) continue;
    c.add([Math.cos(a) * r, Y + Math.sin(a) * r, 0], NONE, [0.52, 0.68, 0.88], 0.034, ACT.FACING);
  }
  for (let i = 0; i < 320; i++) {
    const a = 2.15 + rnd() * 0.62;
    c.add([Math.cos(a) * R * 0.86, Y + Math.sin(a) * R * 0.86, 0.5], NONE, [0.86, 0.94, 1], 0.045, ACT.FACING);
  }
  for (let i = 0; i < 620; i++) {
    c.add([rnd() * 6.283, rnd(), Math.sqrt(rnd())], NONE, [0.86, 0.92, 1], 0.03, ACT.SNOW);
  }
  return { ascii: c.data, globe: [0, Y, 0, R * 0.95] };
}

function fireworks(year) {
  const c = new Cloud(12);
  const { rnd } = c;
  // Trace the year from ordinary text
  const t = document.createElement('canvas');
  t.width = 640; t.height = 220;
  const g = t.getContext('2d', { willReadFrequently: true });
  g.font = '700 210px Georgia, "Times New Roman", "DejaVu Serif", serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(year, 320, 116, 620);
  const px = g.getImageData(0, 0, 640, 220).data;
  const inside = (x, y) => px[((y | 0) * 640 + (x | 0)) * 4 + 3] > 128;
  let n = 0;
  for (let i = 0; i < 90000 && n < 8200; i++) {
    const x = rnd() * 640;
    const y = rnd() * 220;
    if (!inside(x, y)) continue;
    const edge = !(inside(x - 5, y) && inside(x + 5, y) && inside(x, y - 5) && inside(x, y + 5));
    if (!edge && rnd() > 0.42) continue;
    n++;
    const v = edge ? 0.80 : 0.42;
    c.add([(x - 320) / 142, 1.62 - (y - 110) / 142, (rnd() - 0.5) * 0.06], NONE, [v, v * 0.70, v * 0.30], edge ? 0.032 : 0.028);
  }
  const colours = [[1, 0.52, 0.32], [0.98, 0.80, 0.36], [0.45, 0.72, 1], [1, 0.45, 0.70], [0.55, 0.95, 0.70], [0.80, 0.62, 1]];
  const centres = [[-0.95, 3.45, -0.6], [0.95, 3.75, -0.8], [0.05, 3.05, -0.4], [-0.45, 4.45, -1], [1.15, 2.85, -0.5], [-1.2, 2.65, -0.6]];
  const burst = (at, col, count, act) => {
    for (let i = 0; i < count; i++) {
      const u = rnd() * 2 - 1;
      const a = rnd() * 6.283;
      const q = Math.sqrt(1 - u * u);
      const k = (rnd() > 0.35 ? 1 : 0.55) * (0.92 + rnd() * 0.12);
      const w = rnd() * 0.35;
      c.add(at, [q * Math.cos(a) * k, u * k, q * Math.sin(a) * k], col.map((v) => mix(v, 1, w) * 1.25), 0.046, act);
    }
  };
  centres.forEach((at, i) => burst(at, colours[i], 620, ACT.SPARK));
  burst([0, 0, 0], [1, 0.82, 0.55], 700, ACT.TAP);
  return { dust: c.data };
}

function lights() {
  const c = new Cloud(21);
  const { rnd } = c;
  const y0 = 0.92;
  const H = 2.9;
  const width = (t) => {
    const tier = (t * 6.2) % 1;
    return 1.30 * (0.08 + 0.92 * t) * (0.66 + 0.38 * tier);
  };
  for (let i = 0; i < 17000; i++) {
    const t = Math.pow(rnd(), 0.62);
    const a = rnd() * 6.283;
    const shell = 1 - Math.abs(rnd() + rnd() - 1) * 0.42;
    const folds = 0.94 + 0.06 * Math.sin(a * 11 + t * 20);
    const r = width(t) * shell * folds;
    const v = 0.24 + 0.85 * rnd() ** 3;
    c.add([Math.cos(a) * r, y0 + H * (1 - t) - 0.05 * r, Math.sin(a) * r], NONE,
      [v, v * 0.70, v * 0.86], 0.018 + rnd() * 0.018, ACT.WISH);
  }
  for (let i = 0; i < 4200; i++) {
    const t = rnd();
    const a = t * 6.283 * 4.6 + 1;
    const r = width(t) * 1.03 * (0.95 + 0.05 * Math.sin(t * 40)) + 0.03;
    const j = () => (rnd() + rnd() - 1) * 0.045;
    c.add([Math.cos(a) * r + j(), y0 + H * (1 - t) - 0.05 * r + j(), Math.sin(a) * r + j()], NONE,
      [0.85, 0.32, 0.55], 0.028, ACT.WISH);
  }
  // Heart on the tip
  for (let i = 0; i < 1700; i++) {
    const a = rnd() * 6.283;
    const s = rnd() > 0.35 ? 1 : Math.sqrt(rnd());
    const x = 16 * Math.sin(a) ** 3;
    const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
    c.add([x * 0.0155 * s, y0 + H + 0.30 + y * 0.0155 * s, 0], NONE, [0.85, 0.30, 0.50], 0.026, ACT.FACING);
  }
  // Rings of light on the floor
  for (let i = 0; i < 2600; i++) {
    const a = rnd() * 6.283;
    const r = [0.75, 1.15, 1.55, 1.9][Math.floor(rnd() * 4)] + (rnd() - 0.5) * 0.12;
    const v = 0.55 / r;
    c.add([Math.cos(a) * r, 0.42, Math.sin(a) * r], NONE, [v, v * 0.45, v * 0.65], 0.018, ACT.WISH);
  }
  return { dust: c.data };
}

export const SURPRISES = { flowers, heart, globe, fireworks, lights };

// Paper scraps that fly out with every surprise and settle on the floor.
export function confetti() {
  const c = new Cloud(33);
  const { rnd } = c;
  const colours = [[0.95, 0.96, 1], [0.45, 0.70, 1], [1, 0.45, 0.55], [0.60, 0.92, 0.72], [1, 0.80, 0.38], [0.78, 0.62, 1]];
  for (let i = 0; i < 620; i++) {
    const a = rnd() * 6.283;
    const r = 0.5 + 2.3 * Math.sqrt(rnd());
    c.add([Math.cos(a) * r, 0.03, Math.sin(a) * r * 0.9], NONE, colours[Math.floor(rnd() * 6)].map((v) => v * 0.8), 0.04);
  }
  return c.data;
}
