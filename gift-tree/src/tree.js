// The fir tree: every needle is a small character placed in 3D.
import { random, glyph } from './gl.js';

export const KIND = { LEAF: 0, WOOD: 1, BAUBLE: 2, LIGHT: 3, STAR: 4 };
const BASE = 0.72;
const TOP = 5.82;
const RUBY = [0.80, 0.07, 0.14];
const GOLD = [0.98, 0.69, 0.22];
const SILVER = [0.76, 0.83, 0.90];
const radius = (t) => 2.12 * Math.pow(1 - t, 0.88) + 0.045;

export function buildTree() {
  const rnd = random(161225);
  const pick = (s) => glyph(s[Math.floor(rnd() * s.length)]);
  const out = [];
  // position, normal, colour, [size, glyph, kind, phase], cue
  const add = (p, n, c, size, g, kind, phase, cue) =>
    out.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], size, g, kind, phase, cue);

  // Garland path first: needles near a bulb catch its warm light.
  const bulbs = [];
  const wire = [];
  const turns = 6.4;
  const steps = 900;
  let since = 0;
  let last = null;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps; // bottom to top
    const t = 0.03 + 0.94 * u;
    const a = -u * turns * Math.PI * 2 + 0.6;
    const sag = 0.09 * Math.sin(a * 3.5) ** 2 * (1 - u * 0.7);
    const r = radius(t) * (1.02 - 0.05 * Math.sin(a * 3.5) ** 2) + 0.05;
    const p = [Math.cos(a) * r, BASE + t * (TOP - BASE) - sag - 0.16 * (1 - t), Math.sin(a) * r];
    if (last) since += Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]);
    last = p;
    wire.push([p, u]);
    if (since > 0.2) { since = 0; bulbs.push([p, u]); }
  }

  // Branches
  for (let y = BASE, row = 0; y < TOP; y += 0.128, row++) {
    const t = (y - BASE) / (TOP - BASE);
    const count = Math.round(16 - 10 * t);
    const tier = [1.06, 0.98, 0.86, 0.76][row % 4]; // long branches, then shorter ones above
    const turn = rnd() * 6.283;
    for (let b = 0; b < count; b++) {
      const a = turn + ((b + (rnd() - 0.5) * 0.5) / count) * 6.283;
      const len = radius(t) * tier * (0.86 + rnd() * 0.24);
      const lift = 0.10 + 0.32 * t;
      const dir = [Math.cos(a), Math.sin(a)];
      for (let d = 0.1; d < len; d += 0.088) {
        const s = d / len;
        const cy = y + lift * d - (0.42 - 0.2 * t) * s * s * len * 0.62 + 0.05 * s ** 6;
        for (let side = -1; side <= 1; side += 2) {
          const twig = (0.40 * (1 - 0.62 * s) + 0.05) * Math.min(1, 0.22 + len * 0.55);
          for (let k = rnd() * 0.05; k < twig; k += 0.082) {
            const q = d + k * 0.62;
            const w = side * k * 0.82;
            const p = [
              dir[0] * q - dir[1] * w + (rnd() - 0.5) * 0.045,
              cy - k * 0.24 + (rnd() - 0.5) * 0.06,
              dir[1] * q + dir[0] * w + (rnd() - 0.5) * 0.045,
            ];
            const tip = Math.min(1, s * 0.55 + (k / twig) * 0.5);
            const v = 0.40 + 0.72 * tip * tip + rnd() * 0.24;
            let c = [0.085 * v + 0.05 * tip, 0.50 * v, 0.29 * v];
            let warm = 0;
            for (const [l] of bulbs) {
              const e = (l[0] - p[0]) ** 2 + (l[1] - p[1]) ** 2 + (l[2] - p[2]) ** 2;
              if (e < 0.14) warm += (1 - e / 0.14) ** 2;
            }
            warm = Math.min(warm, 1.1);
            c = [c[0] + 0.50 * warm, c[1] * (1 - 0.22 * warm) + 0.17 * warm, c[2] * (1 - 0.5 * warm) + 0.02 * warm];
            add(p, [0, 0, 0], c, 0.082 + rnd() * 0.034, pick('YVWXKyvxkMA<>'), KIND.LEAF, rnd(),
              0.7 + 2.3 * t + rnd() * 0.5);
          }
        }
      }
    }
  }

  // Trunk
  for (let i = 0; i < 900; i++) {
    const y = rnd() * 5.2;
    const a = rnd() * 6.283;
    const r = 0.17 * (1 - y / 6.2);
    const v = 0.5 + rnd() * 0.5;
    add([Math.cos(a) * r, y, Math.sin(a) * r], [0, 0, 0], [0.36 * v, 0.2 * v, 0.11 * v],
      0.1, pick('|I!l'), KIND.WOOD, rnd(), 0.5 + y * 0.25);
  }
  for (const [p, u] of wire) {
    add(p, [0, 0, 0], [0.42, 0.28, 0.1], 0.05, pick('~o:-'), KIND.WOOD, rnd(), 3.2 + u * 1.5);
  }

  // Baubles
  const total = 46;
  for (let i = 0; i < total; i++) {
    const t = 0.02 + 0.9 * Math.pow((i + 0.5) / total, 1.18);
    const a = i * 2.39996 + 0.7;
    const r = radius(t) * (0.99 + rnd() * 0.1) + 0.06;
    const size = 0.135 + rnd() * 0.085 - 0.05 * t;
    const y = BASE + t * (TOP - BASE) - 0.24 * (1 - t) - size;
    add([Math.cos(a) * r, y, Math.sin(a) * r], [0, 0, 0], [RUBY, GOLD, RUBY, SILVER, GOLD][i % 5],
      size * 2, pick('o0@&8'), KIND.BAUBLE, rnd(), 3.7 + rnd() * 1.1);
  }

  const glowFrom = out.length / 14;
  for (const [p, u] of bulbs) {
    add([p[0] * 1.05, p[1], p[2] * 1.05], [0, 0, 0], [1, 0.72, 0.34], 0.072, glyph('o'),
      KIND.LIGHT, rnd(), 3.25 + u * 1.5);
  }

  // Star, positions relative to its own centre
  const R = 0.46;
  const ring = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? R * 0.43 : R;
    ring.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }
  for (let i = 0; i < 10; i++) {
    for (const z of [0.15, -0.15]) {
      const A = ring[i];
      const B = ring[(i + 1) % 10];
      const e = [A[0], A[1], -z];
      const f = [B[0], B[1], -z];
      const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      const l = Math.hypot(...n) * (Math.sign(n[2]) === Math.sign(z) ? 1 : -1);
      for (let k = 0; k < 120; k++) {
        let u = rnd();
        let v = rnd();
        if (u + v > 1) { u = 1 - u; v = 1 - v; }
        const c = 1 - u - v;
        add([A[0] * u + B[0] * v, A[1] * u + B[1] * v, z * c], [n[0] / l, n[1] / l, n[2] / l],
          [1, 0.70, 0.27], 0.07, pick('*+x%'), KIND.STAR, rnd(), 4.9);
      }
    }
  }
  add([0, 0, 0], [0, 0, 0], [1, 0.72, 0.36], 0.34, glyph('*'), KIND.LIGHT, 0, 5.0);
  return { data: new Float32Array(out), glowFrom, layout: [3, 3, 3, 4, 1], starY: 6.04 };
}

export function buildSnow(count) {
  const rnd = random(77);
  const out = [];
  for (let i = 0; i < count; i++) out.push(rnd(), rnd(), rnd(), 0.35 + rnd() * 0.9, rnd());
  return { data: new Float32Array(out), layout: [3, 1, 1] };
}
