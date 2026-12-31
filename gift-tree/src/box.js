// Gift boxes as plain triangles, rebuilt whenever they move.
import { clamp } from './gl.js';

export const GIFTS = [
  { id: 'heart',     x: -1.74, z: 1.75, w: 0.70, h: 0.84, yaw: 0.42,  paper: [0.93, 0.84, 0.68], ribbon: [0.80, 0.08, 0.13] },
  { id: 'flowers',   x: -0.88, z: 2.45, w: 0.78, h: 0.62, yaw: -0.30, paper: [0.76, 0.06, 0.11], ribbon: [0.98, 0.70, 0.24] },
  { id: 'globe',     x: 0.03,  z: 2.90, w: 0.64, h: 0.56, yaw: 0.52,  paper: [0.05, 0.42, 0.25], ribbon: [0.82, 0.88, 0.94] },
  { id: 'lights',    x: 0.88,  z: 2.40, w: 0.70, h: 0.72, yaw: 0.24,  paper: [0.86, 0.42, 0.60], ribbon: [1.00, 0.93, 0.95] },
  { id: 'fireworks', x: 1.72,  z: 1.80, w: 0.74, h: 0.62, yaw: -0.46, paper: [0.18, 0.28, 0.66], ribbon: [0.98, 0.72, 0.28] },
];

export class Mesh {
  constructor(triangles) { this.data = new Float32Array(triangles * 3 * 12); this.n = 0; }

  clear() { this.n = 0; }

  get count() { return this.n / 12; }

  quad(a, b, c, d, col, glow = 0) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const U = Math.hypot(ux, uy, uz), V = Math.hypot(vx, vy, vz);
    const o = this.data;
    const put = (p, u, v) => {
      let n = this.n;
      o[n++] = p[0]; o[n++] = p[1]; o[n++] = p[2];
      o[n++] = nx; o[n++] = ny; o[n++] = nz;
      o[n++] = col[0]; o[n++] = col[1]; o[n++] = col[2];
      o[n++] = u; o[n++] = v; o[n++] = glow;
      this.n = n;
    };
    if (this.n + 72 > o.length) return;
    put(a, 0, 0); put(b, U, 0); put(c, U, V);
    put(a, 0, 0); put(c, U, V); put(d, 0, V);
  }
}

// s: bow (0 tied .. 1 pulled out), bowGone, lift, tilt, shift (lid), unfold,
//    drape (0 tails lie on the lid .. 1 hang over it), glow (light inside), pop (0..1 size), hop, lean
export function addGift(mesh, g, place, s) {
  const pop = s.pop ?? 1;
  if (pop <= 0.01) return;
  const w = g.w * pop;
  const h = g.h * pop * (1 + (s.squash || 0));
  const cy = Math.cos(place.yaw), sy = Math.sin(place.yaw);
  const lean = s.lean || 0;
  const world = ([x, y, z]) => {
    const px = x + y * lean;
    return [place.x + px * cy + z * sy, place.y + (s.hop || 0) + y, place.z - px * sy + z * cy];
  };
  const band = 0.115;
  const cuts = [-0.5, -band, band, 0.5];
  const paper = g.paper;
  const ribbon = g.ribbon;
  const dark = paper.map((v) => v * 0.45);

  // Four sides, hinged at the floor
  const open = (s.unfold || 0) * 1.53;
  const so = Math.sin(open), co = Math.cos(open);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const ox = Math.sin(a), oz = Math.cos(a);
    const at = (u, v) => {
      const out = w / 2 + v * so;
      return world([ox * out + oz * u, v * co + 0.004 * k * so, oz * out - ox * u]);
    };
    for (let i = 0; i < 3; i++) {
      const u0 = cuts[i] * w, u1 = cuts[i + 1] * w;
      mesh.quad(at(u0, 0), at(u1, 0), at(u1, h), at(u0, h), i === 1 ? ribbon : paper);
    }
  }
  const e = w / 2;
  mesh.quad(world([-e, 0.01, e]), world([e, 0.01, e]), world([e, 0.01, -e]), world([-e, 0.01, -e]), dark, (s.glow || 0) * 0.5);
  if (s.glow && !s.unfold) {
    const y = h * 0.86;
    const q = e * 0.97;
    mesh.quad(world([-q, y, q]), world([q, y, q]), world([q, y, -q]), world([-q, y, -q]), [1, 0.80, 0.50], s.glow);
  }

  // Lid
  const lidGone = s.lidGone || 0;
  if (lidGone < 1) {
    const W = w * 1.08 * (1 - lidGone);
    const H = h * 0.24;
    const c = Math.cos(s.tilt || 0), n = Math.sin(s.tilt || 0);
    const base = h * 0.82 + (s.lift || 0);
    const lid = ([x, y, z]) => {
      const X = x * c - y * n + (s.shift || 0);
      const Y = x * n + y * c + base;
      // The lid tips sideways on screen, whatever way the box is turned.
      const p = world([x, 0, z]);
      return [p[0] + (X - x), place.y + (s.hop || 0) + Y, p[2]];
    };
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        const col = i === 1 || j === 1 ? ribbon : paper;
        mesh.quad(lid([cuts[i] * W, H, cuts[j + 1] * W]), lid([cuts[i + 1] * W, H, cuts[j + 1] * W]),
          lid([cuts[i + 1] * W, H, cuts[j] * W]), lid([cuts[i] * W, H, cuts[j] * W]), col);
      }
    }
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const ox = Math.sin(a), oz = Math.cos(a);
      const at = (u, v) => lid([ox * W / 2 + oz * u, v, oz * W / 2 - ox * u]);
      for (let i = 0; i < 3; i++) {
        mesh.quad(at(cuts[i] * W, 0), at(cuts[i + 1] * W, 0), at(cuts[i + 1] * W, H), at(cuts[i] * W, H),
          i === 1 ? ribbon : paper.map((v) => v * 0.94));
      }
    }
    if (!s.bowGone) bow(mesh, lid([0, H, 0]), w, s.bow || 0, ribbon, s.tilt || 0, s.big || 1, s.drape ?? 1);
  }
}

// The bow always faces the viewer so it reads clearly at any size.
function bow(mesh, at, w, pull, col, tilt, big, drape) {
  const c = Math.cos(tilt), n = Math.sin(tilt);
  const P = (x, y, z) => [at[0] + x * c - y * n, at[1] + x * n + y * c, at[2] + z];
  const half = w * 0.052 * big;
  const strip = (curve, steps, shade) => {
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const p = curve(t);
      const q = curve(t + 0.01);
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const nx = (-(q[1] - p[1]) / l) * half, ny = ((q[0] - p[0]) / l) * half;
      const now = [P(p[0] + nx, p[1] + ny, p[2]), P(p[0] - nx, p[1] - ny, p[2])];
      if (prev) mesh.quad(prev[0], now[0], now[1], prev[1], col.map((v) => v * shade), 0.12);
      prev = now;
    }
  };
  const loop = Math.max(0, 1 - pull * 1.25);
  for (const side of [-1, 1]) {
    // Tail
    const reach = (0.36 + pull * 5) * w * big;
    const drop = (0.34 * (1 - clamp(pull * 2.2))) * w * big * drape;
    strip((t) => [
      side * reach * (1 - (1 - t) ** 1.8),
      half - drop * t * t * 1.4 + Math.sin(t * 9 + pull * 14) * 0.03 * w * pull,
      0.04 * w + t * w * (drape ? 0.62 : 0.34),
    ], 16, 0.88);
    // Loop
    if (loop > 0.02) {
      const L = 0.50 * w * loop * big;
      const a = 0.86;
      strip((t) => {
        const r = (1 - Math.cos(t * 6.2832)) / 2;
        const x = L * r;
        const y = L * 0.40 * Math.sin(t * 6.2832) * (0.35 + 0.65 * r);
        return [side * (x * Math.cos(a) - y * Math.sin(a)), half + x * Math.sin(a) + y * Math.cos(a), 0.05 * w];
      }, 22, 1);
    }
  }
  const k = w * 0.085 * big * (1 - pull * 0.6);
  mesh.quad(P(-k, half - k * 0.7, 0.09 * w), P(k, half - k * 0.7, 0.09 * w), P(k, half + k, 0.09 * w), P(-k, half + k, 0.09 * w), col, 0.2);
}
