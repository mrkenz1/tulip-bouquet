// decor.js - the drawn part of the poster: thin frames, handles, dot
// grids, and where the close-up windows and the butterfly go.
// Units are the same as in scene.json: the picture is 10 units tall,
// x to the right, y up, z towards the viewer.

export function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Close-ups: middle of the window, z, size factor.
export const WINDOWS = {
  petal: { at: [-1.62, 3.42, 0.5], scale: 0.8 },
  stamens: { at: [1.17, 1.02, 1.3], scale: 0.8 },
  heart: { at: [-1.44, -3.3, 1.0], scale: 0.8 },
  dew: { at: [1.4, -2.5, 1.2], scale: 0.7 },
};

export const BUTTERFLY = { at: [1.5, 3.62, 1.0], scale: 0.5, roll: -0.42 };

// x0, y0, x1, y1, z
const FRAMES = [
  [-0.95, 4.55, 0.7, 2.6, -1.3],
  [-2.1, 4.2, -0.6, 2.05, -1.2],
  [0.1, 3.95, 1.75, 1.6, -1.1],
  [-2.2, 1.55, -0.3, -0.35, -1.2],
  [0.9, 1.75, 2.25, 0.2, -1.0],
  [-1.75, -0.6, 0.2, -3.15, -1.1],
  [0.35, -0.7, 2.1, -2.3, -1.2],
  [-0.95, -3.3, 0.3, -4.6, -1.0],
  // seen on wide screens only
  [-4.6, 2.4, -2.1, 0.5, -1.6],
  [-3.9, -1.2, -1.7, -3.6, -1.7],
  [2.2, 3.1, 4.9, 1.1, -1.7],
  [2.0, -0.4, 4.3, -2.0, -1.6],
  [-6.6, 1.7, -4.2, -0.8, -2.0],
  [4.1, 2.2, 6.7, -1.3, -2.0],
];

// left, top, columns, rows, z
const GRIDS = [
  [-2.15, 1.9, 11, 14, -1.4],
  [0.35, 3.75, 10, 9, -1.4],
  [-1.5, -1.9, 9, 13, -1.4],
  [1.25, 0.1, 9, 10, -1.4],
  [-0.75, -3.35, 8, 9, -1.4],
  [-0.7, 4.5, 6, 9, -1.5],
  [-4.4, 1.2, 14, 16, -1.8],
  [2.6, 2.6, 16, 13, -1.8],
  [2.5, -0.9, 13, 9, -1.8],
  [-3.7, -1.9, 13, 12, -1.8],
];

// Every stroke is a line from a to b with a width in CSS pixels.
// Returns floats: ax ay az, bx by bz, width, alpha, time of appearance
export function strokes(windows) {
  const rand = seeded(11);
  const out = [];
  const line = (x0, y0, x1, y1, z, w, a, t) => {
    out.push(x0, y0, z, x1, y1, z, w, a, t);
  };
  const box = (x0, y0, x1, y1, z, a, t) => {
    line(x0, y0, x1, y0, z, 0.8, a, t);
    line(x1, y0, x1, y1, z, 0.8, a, t + 0.25);
    line(x1, y1, x0, y1, z, 0.8, a, t + 0.5);
    line(x0, y1, x0, y0, z, 0.8, a, t + 0.75);
  };
  const handle = (x, y, z, t, s = 0.035) => {
    line(x - s, y - s, x + s, y - s, z, 0.9, 0.85, t);
    line(x + s, y - s, x + s, y + s, z, 0.9, 0.85, t);
    line(x + s, y + s, x - s, y + s, z, 0.9, 0.85, t);
    line(x - s, y + s, x - s, y - s, z, 0.9, 0.85, t);
  };
  FRAMES.forEach(([x0, y0, x1, y1, z], i) => {
    const t = 0.3 + i * 0.22;
    box(x0, y0, x1, y1, z, 0.38, t);
    for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) {
      if (rand() < 0.72) handle(x, y, z, t + 0.3);
    }
  });
  const step = 0.125;
  for (const [left, top, cols, rows, z] of GRIDS) {
    const phase = rand() * 6;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // columns fade in and out like a punched card
        const wave = 0.5 + 0.5 * Math.sin(c * 0.9 + phase)
          * Math.cos(r * 0.35 + phase * 1.7);
        if (rand() > 0.25 + wave * 0.75) continue;
        const x = left + c * step;
        const y = top - r * step;
        const s = 0.006 + 0.011 * wave * wave;
        line(x - s, y, x + s, y, z, -s * 2, 0.35 + 0.6 * wave,
          0.4 + rand() * 3.4);
      }
    }
  }
  // a few plus signs and rulers
  for (let i = 0; i < 26; i++) {
    const x = (rand() - 0.5) * (i < 12 ? 4.4 : 11);
    const y = (rand() - 0.5) * 9;
    const s = 0.045;
    line(x - s, y, x + s, y, -1.2, 0.8, 0.6, 2 + rand() * 2);
    line(x, y - s, x, y + s, -1.2, 0.8, 0.6, 2 + rand() * 2);
  }
  // the outlines of the windows must stay last: they are drawn on top
  for (const [cx, cy, w, h, z] of windows) {
    box(cx - w, cy + h, cx + w, cy - h, z + 0.01, 0.8, 3.2);
    handle(cx - w, cy + h, z + 0.02, 3.6);
    handle(cx + w, cy - h, z + 0.02, 3.8);
  }
  return new Float32Array(out);
}
