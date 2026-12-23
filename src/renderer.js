// renderer.js - puts the photographed flowers back into space.
//
// Every flower is a sheet that is bent by its depth picture, so it has real
// relief and real distance to its neighbours. The scene goes into a
// full-resolution picture first; a second pass adds glow, glitch and grain.

import { BUTTERFLY, WINDOWS, seeded, strokes } from './decor.js';

const GRID = 72;             // sheet resolution
const TILE = 0.066;          // glitch tile, in world units
const FLYERS = 2600;         // loose tiles during the build

const COMMON = `#version 300 es
precision highp float;
precision highp int;
`;

// World -> screen. A long lens, turned around the middle of the picture.
const VIEW = `
uniform vec4 uView;          // yaw, pitch, scale x, scale y
uniform vec2 uShift;
vec4 project(vec3 p) {
  p.z *= 1.35;
  float cy = cos(uView.x), sy = sin(uView.x);
  float cp = cos(uView.y), sp = sin(uView.y);
  p = vec3(p.x * cy + p.z * sy, p.y, p.z * cy - p.x * sy);
  p = vec3(p.x, p.y * cp - p.z * sp, p.z * cp + p.y * sp);
  float w = 1.0 - p.z / 21.0;
  return vec4(p.xy * uView.zw + uShift * w, 0.0, w);
}
`;

const HASH = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

const TINT = `
uniform mat3 uTint;
uniform float uGain;
vec3 tint(vec3 c, float a) {
  // leaves and stems keep their own colour
  float green = smoothstep(0.0, 0.06, c.g - max(c.r, c.b) + 0.02);
  return mix(clamp(uTint * c * uGain, 0.0, a), c, green);
}
`;

const LAYER_VS = `${COMMON}${VIEW}
layout(location=0) in vec2 aAt;
uniform sampler2D uDepth;
uniform vec4 uBox, uUv;      // world box; atlas box in 0..1
uniform vec2 uNear, uAnchor;
uniform vec3 uMove;          // sway angle, offset x, offset y
uniform float uFar;
out vec2 vAt;
void main() {
  vec2 uv = uUv.xy + vec2(aAt.x, 1.0 - aAt.y) * uUv.zw;
  float d = textureLod(uDepth, uv, 0.0).r;
  vec2 p = mix(uBox.xy, uBox.zw, aAt) - uAnchor;
  float c = cos(uMove.x), s = sin(uMove.x);
  p = vec2(p.x * c - p.y * s, p.x * s + p.y * c) + uAnchor + uMove.yz;
  gl_Position = project(vec3(p, mix(uNear.x, uNear.y, d) + uFar));
  vAt = aAt;
}`;

const LAYER_FS = `${COMMON}${HASH}${TINT}
uniform sampler2D uAtlas;
uniform vec4 uBox, uUv;
uniform float uForm, uSeed, uClock, uGlitch;
in vec2 vAt;
out vec4 color;
void main() {
  vec2 size = uBox.zw - uBox.xy;
  vec2 at = vAt;
  // slopes are only defined before the first branch
  vec2 gx = dFdx(vAt) * uUv.zw * vec2(0.73, -0.73);
  vec2 gy = dFdy(vAt) * uUv.zw * vec2(0.73, -0.73);
  vec2 cell = floor(at * size / ${TILE});
  float h = hash(cell + uSeed * 91.0);
  // torn rows: a few bands of the flower slip sideways
  float band = floor(at.y * size.y / (${TILE} * 1.0));
  float slip = hash(vec2(band, floor(uClock * 9.0) + uSeed * 7.0));
  float torn = step(0.9, slip) * uGlitch;
  at.x += (hash(vec2(band, uSeed + 3.0)) - 0.5) * torn * 0.22 / size.x;
  float ready = 1.0;
  float flash = 0.0;
  if (uForm < 1.0) {
    float order = mix(h, at.y, 0.6);
    ready = clamp((uForm * 1.4 - order) / 0.4, 0.0, 1.0);
    if (ready <= 0.0) discard;
    if (ready < 0.75) {
      at = (cell + 0.5) * ${TILE} / size;
      flash = 0.75 - ready;
    }
  }
  if (min(at.x, at.y) < 0.0 || max(at.x, at.y) > 1.0) discard;
  vec2 uv = uUv.xy + vec2(at.x, 1.0 - at.y) * uUv.zw;
  vec4 c = flash > 0.0 ? textureLod(uAtlas, uv, 3.0) : textureGrad(uAtlas, uv, gx, gy);
  if (flash > 0.0 && c.a < 0.5) discard;
  if (c.a < 0.004) discard;
  c.rgb = tint(c.rgb, c.a);
  color = vec4(c.rgb * (1.0 + flash * 0.9), c.a);
}`;

// Smears that leave the rim of a flower, like stuck pixels.
const BAR_VS = `${COMMON}${VIEW}
layout(location=0) in vec2 aAt;
layout(location=1) in vec4 aBox;
layout(location=2) in vec4 aLine;
layout(location=3) in vec4 aInfo;   // z, seed, vertical?, time
uniform float uTime, uClock;
out vec2 vAt;                // along, across
out vec2 vWorld;
flat out vec4 vLine;
flat out vec3 vInfo;
flat out float vLong;
void main() {
  bool up = aInfo.z > 0.5;
  float along = up ? aAt.y : aAt.x;
  float across = up ? aAt.x : aAt.y;
  float grow = clamp((uTime - aInfo.w) / 0.7, 0.0, 1.0);
  grow *= 1.0 + 0.16 * sin(uClock * 0.7 + aInfo.y * 40.0);
  vec2 p = up
    ? vec2(mix(aBox.x, aBox.z, across), mix(aBox.y, aBox.w, along * grow))
    : vec2(mix(aBox.x, aBox.z, along * grow), mix(aBox.y, aBox.w, across));
  vAt = vec2(along, across);
  vLine = aLine;
  vInfo = aInfo.xyz;
  vLong = up ? abs(aBox.w - aBox.y) : abs(aBox.z - aBox.x);
  vWorld = up ? vec2(across * abs(aBox.z - aBox.x), 0.0) : vec2(across * abs(aBox.w - aBox.y), 0.0);
  gl_Position = project(vec3(p, aInfo.x));
  if (grow <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;

const BAR_FS = `${COMMON}${HASH}${TINT}
uniform sampler2D uAtlas;
uniform float uClock;
in vec2 vAt;
in vec2 vWorld;
flat in vec4 vLine;
flat in vec3 vInfo;
flat in float vLong;
out vec4 color;
void main() {
  bool up = vInfo.z > 0.5;
  float seed = vInfo.y;
  float s = vAt.x;
  // stairs along the bar, blocks across it
  float part = floor(s * vLong / ${TILE});
  float lane = up ? floor(vWorld.x / 0.021) : 0.0;
  float t = up && fract(seed * 13.0) < 0.6 ? (lane + 0.5) * 0.021 / max(vWorld.x / max(vAt.y, 1e-3), 1e-3) : vAt.y;
  vec4 c = textureLod(uAtlas, mix(vLine.xy, vLine.zw, clamp(t, 0.02, 0.98)), 0.0);
  if (c.a < 0.3) discard;
  c.rgb /= c.a;
  // shadows would only leave dirty strips
  if (dot(c.rgb, vec3(0.3, 0.55, 0.15)) < 0.13) discard;
  c.rgb = tint(c.rgb, 1.0);
  float tick = floor(uClock * 1.7 + seed * 10.0);
  float on = up
    ? step(s * 1.2 - 0.42, hash(vec2(floor(lane / 2.0) * 3.0 + seed * 50.0, floor(part / 3.0))))
    : step(s * 1.05 - 0.2, hash(vec2(part + seed * 77.0, tick * step(0.8, hash(vec2(part, seed))))));
  float pick = fract(seed * 7.31);
  vec3 ink = pick < 0.4 ? vec3(0.23, 0.72, 0.80) : pick < 0.75 ? vec3(1.0, 0.33, 0.47) : vec3(0.55, 0.45, 1.0);
  float luma = dot(c.rgb, vec3(0.3, 0.55, 0.15));
  vec3 smear = mix(c.rgb, ink * (0.42 + luma * 1.0), up ? 0.3 + 0.55 * s : 0.15 + 0.5 * s);
  float a = on * (up ? 0.9 * pow(max(1.0 - s, 0.0), 0.7) : 0.95 * (1.0 - s * s));
  color = vec4(smear * a, a);
}`;

const INK_VS = `${COMMON}${VIEW}
layout(location=0) in vec2 aAt;
layout(location=1) in vec3 aFrom;
layout(location=2) in vec3 aTo;
layout(location=3) in vec3 aInfo;   // width (px, or world if < 0), alpha, time
uniform float uTime;
uniform vec3 uPixel;                // screen size in CSS px, dpr
out float vAlpha;
out vec2 vSide;
void main() {
  float grow = clamp((uTime - aInfo.z) / 0.45, 0.0, 1.0);
  grow = 1.0 - pow(1.0 - grow, 3.0);
  vec4 a = project(aFrom);
  vec4 b = project(mix(aFrom, aTo, max(grow, 1e-3)));
  vec2 pa = a.xy / a.w * uPixel.xy * 0.5, pb = b.xy / b.w * uPixel.xy * 0.5;
  vec2 dir = normalize(pb - pa + vec2(1e-5, 0.0));
  float w = aInfo.x > 0.0 ? max(aInfo.x, 1.0 / uPixel.z)
    : max(-aInfo.x * uView.w * uPixel.y * 0.5, 1.0 / uPixel.z);
  // one more device pixel on each side for a soft edge
  float wide = w + 2.0 / uPixel.z;
  vSide = vec2((aAt.y - 0.5) * wide, w * 0.5) * uPixel.z;
  vec2 p = mix(pa, pb, aAt.x) + vec2(-dir.y, dir.x) * (aAt.y - 0.5) * wide;
  gl_Position = vec4(p / (uPixel.xy * 0.5), 0.0, 1.0);
  if (grow <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vAlpha = aInfo.y * grow;
}`;

const INK_FS = `${COMMON}
in float vAlpha;
in vec2 vSide;
out vec4 color;
void main() {
  float a = vAlpha * clamp(vSide.y + 0.5 - abs(vSide.x), 0.0, 1.0);
  color = vec4(vec3(0.88, 0.87, 0.95) * a, a);
}`;

// Loose tiles that fly to their place while the bouquet is built.
const FLY_VS = `${COMMON}${VIEW}
layout(location=0) in vec2 aAt;
layout(location=1) in vec4 aHome;   // x, y, z, start
layout(location=2) in vec4 aStart;  // offset x, y, z, seed
layout(location=3) in vec3 aUv;     // atlas point, tint?
uniform float uTime;
flat out vec3 vUv;
flat out float vGlow;
void main() {
  float t = clamp((uTime - aHome.w) / 1.0, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - t, 3.0);
  vec3 p = aHome.xyz + aStart.xyz * (1.0 - e);
  float size = ${TILE} * (0.55 + 0.6 * aStart.w);
  p.xy += (aAt - 0.5) * size;
  gl_Position = project(p);
  if (uTime < aHome.w - 0.5 || t >= 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vUv = aUv;
  vGlow = smoothstep(-0.5, 0.0, uTime - aHome.w) * (1.6 - 0.6 * e);
}`;

const FLY_FS = `${COMMON}${TINT}
uniform sampler2D uAtlas;
flat in vec3 vUv;
flat in float vGlow;
out vec4 color;
void main() {
  vec4 c = textureLod(uAtlas, vUv.xy, 3.0);
  if (c.a < 0.6) discard;
  vec3 rgb = c.rgb / c.a;
  if (vUv.z > 0.5) rgb = tint(rgb, 1.0);
  color = vec4(rgb * vGlow, 1.0) * min(vGlow, 1.0);
}`;

// Butterfly, fallen petals and close-up windows: plain turned quads.
const CARD_VS = `${COMMON}${VIEW}
layout(location=0) in vec2 aAt;
uniform vec4 uBox;
uniform mat3 uTurn;
uniform vec3 uAt;
uniform float uFold;
out vec2 vAt;
out float vShade;
void main() {
  vec2 q = mix(uBox.xy, uBox.zw, aAt);
  vec3 p = vec3(q.x * cos(uFold), q.y, abs(q.x) * sin(uFold));
  gl_Position = project(uAt + uTurn * p);
  vec3 n = uTurn * vec3(-sin(uFold) * sign(q.x + 1e-5), 0.0, cos(uFold));
  vShade = 0.45 + 0.6 * abs(dot(n, normalize(vec3(-0.5, 0.55, 0.75))));
  vAt = aAt;
}`;

const CARD_FS = `${COMMON}${HASH}${TINT}
uniform sampler2D uAtlas;
uniform vec4 uUv;
uniform vec4 uCrop;          // pan x, pan y, zoom, shade amount
uniform float uForm;
in vec2 vAt;
in float vShade;
out vec4 color;
void main() {
  float ready = 1.0;
  vec2 at = vAt;
  vec2 gx = dFdx(vAt) * uUv.zw * uCrop.z * vec2(0.75, -0.75);
  vec2 gy = dFdy(vAt) * uUv.zw * uCrop.z * vec2(0.75, -0.75);
  if (uForm < 1.0) {
    vec2 cell = floor(at * vec2(14.0, 14.0));
    ready = clamp((uForm * 1.4 - hash(cell + uUv.xy * 99.0)) / 0.4, 0.0, 1.0);
    if (ready <= 0.0) discard;
    if (ready < 0.8) at = (cell + 0.5) / 14.0;
  }
  at = (at - 0.5) * uCrop.z + 0.5 + uCrop.xy;
  vec2 uv = uUv.xy + vec2(at.x, 1.0 - at.y) * uUv.zw;
  vec4 c = ready < 0.8 ? textureLod(uAtlas, uv, 3.0) : textureGrad(uAtlas, uv, gx, gy);
  if (c.a < 0.004) discard;
  c.rgb = tint(c.rgb, c.a);
  color = vec4(c.rgb * mix(1.0, vShade, uCrop.w), c.a);
}`;

const SCREEN_VS = `${COMMON}
out vec2 vAt;
void main() {
  vAt = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(vAt * 2.0 - 1.0, 0.0, 1.0);
}`;

const NIGHT_FS = `${COMMON}
uniform vec4 uSpan;          // world size of the screen, aim shift
uniform float uGlow;
in vec2 vAt;
out vec4 color;
void main() {
  vec2 p = (vAt - 0.5) * uSpan.xy - uSpan.zw;
  float a = exp(-dot(p * vec2(0.42, 0.2), p * vec2(0.42, 0.2)));
  vec2 q = p - vec2(1.4, 2.2);
  float b = exp(-dot(q, q) * 0.11);
  q = p - vec2(-1.2, -1.2);
  float d = exp(-dot(q, q) * 0.12);
  vec3 c = vec3(0.024, 0.023, 0.034);
  c += uGlow * (vec3(0.028, 0.024, 0.05) * a + vec3(0.03, 0.03, 0.062) * b + vec3(0.046, 0.02, 0.036) * d);
  color = vec4(c, 1.0);
}`;

const FINISH_FS = `${COMMON}${HASH}
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform float uGlitch, uClock, uDpr;
in vec2 vAt;
out vec4 color;
void main() {
  vec2 at = vAt;
  float split = 0.0;
  if (uGlitch > 0.001) {
    float tick = floor(uClock * 14.0);
    float rows = uSize.y / (uDpr * 9.0);
    float band = floor(at.y * rows / (1.0 + 5.0 * hash(vec2(floor(at.y * 7.0), tick))));
    float h = hash(vec2(band, tick));
    float on = step(1.0 - 0.16 * uGlitch, h);
    at.x += on * (hash(vec2(band, tick + 5.0)) - 0.5) * 0.13 * uGlitch;
    split = (0.0012 + on * 0.006) * uGlitch;
  }
  vec3 c = texture(uPicture, at).rgb;
  if (split > 0.0) {
    c.r = texture(uPicture, at + vec2(split, 0.0)).r;
    c.b = texture(uPicture, at - vec2(split, 0.0)).b;
  }
  float base = log2(uSize.y / 420.0);
  vec3 glow = textureLod(uPicture, at, base + 1.0).rgb * 0.45
    + textureLod(uPicture, at, base + 2.6).rgb * 0.35
    + textureLod(uPicture, at, base + 4.0).rgb * 0.3;
  c += glow * glow * 0.34;
  vec2 v = vAt - 0.5;
  c *= 1.0 - 0.55 * smoothstep(0.35, 0.78, length(v * vec2(0.8, 1.0)));
  float grain = hash(floor(gl_FragCoord.xy / max(1.0, uDpr * 0.6)) + floor(uClock * 12.0) * 17.0) - 0.5;
  c += grain * 0.018;
  color = vec4(c, 1.0);
}`;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ease = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const SAME = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// Turn around z, then x, then y. Column-major mat3.
function turn(rx, ry, rz) {
  const [a, b] = [Math.cos(rx), Math.sin(rx)];
  const [c, d] = [Math.cos(ry), Math.sin(ry)];
  const [e, f] = [Math.cos(rz), Math.sin(rz)];
  return [
    c * e + d * b * f, a * f, -d * e + c * b * f,
    -c * f + d * b * e, a * e, d * f + c * b * e,
    d * a, -b, c * a,
  ];
}

export class Renderer {
  constructor(canvas, assets, look) {
    this.canvas = canvas;
    this.assets = assets;
    this.look = look;        // colour change for the roses
    this.quality = 1;
    this.build();
  }

  build() {
    const gl = this.canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.programs = {};
    const add = (name, vs, fs) => {
      this.programs[name] = this.program(vs, fs);
    };
    add('layer', LAYER_VS, LAYER_FS);
    add('bar', BAR_VS, BAR_FS);
    add('ink', INK_VS, INK_FS);
    add('fly', FLY_VS, FLY_FS);
    add('card', CARD_VS, CARD_FS);
    add('night', SCREEN_VS, NIGHT_FS);
    add('finish', SCREEN_VS, FINISH_FS);
    this.loadPictures();
    this.shape();
    this.target = null;
    this.width = this.height = 0;
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  program(vs, fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(p, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
        throw new Error(gl.getShaderInfoLog(s));
      }
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getProgramInfoLog(p));
    }
    const at = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const { name } = gl.getActiveUniform(p, i);
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }

  loadPictures() {
    const gl = this.gl;
    const load = (image, premultiply, mips) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER,
        mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      if (mips) gl.generateMipmap(gl.TEXTURE_2D);
      return t;
    };
    this.atlas = load(this.assets.flowers, true, true);
    this.depth = load(this.assets.depth, false, false);
  }

  // ---- buffers -----------------------------------------

  shape() {
    const gl = this.gl;
    const { scene } = this.assets;
    const [W, H] = scene.size;
    const rand = seeded(5);
    const buffer = (data, kind = gl.ARRAY_BUFFER) => {
      const b = gl.createBuffer();
      gl.bindBuffer(kind, b);
      gl.bufferData(kind, data, gl.STATIC_DRAW);
      return b;
    };
    const instanced = (data, sizes) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      buffer(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]));
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      const count = sizes.reduce((a, b) => a + b, 0);
      const store = data ? buffer(data) : null;
      let at = 0;
      sizes.forEach((n, i) => {
        gl.enableVertexAttribArray(i + 1);
        gl.vertexAttribPointer(i + 1, n, gl.FLOAT, false, count * 4, at * 4);
        gl.vertexAttribDivisor(i + 1, 1);
        at += n;
      });
      return { vao, store, count: data ? data.length / count : 1 };
    };

    // the bendable sheet
    const points = [];
    const faces = [];
    for (let j = 0; j <= GRID; j++) {
      for (let i = 0; i <= GRID; i++) points.push(i / GRID, j / GRID);
    }
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const q = j * (GRID + 1) + i;
        faces.push(q, q + 1, q + GRID + 1, q + 1, q + GRID + 2, q + GRID + 1);
      }
    }
    this.sheet = gl.createVertexArray();
    gl.bindVertexArray(this.sheet);
    buffer(new Float32Array(points));
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    buffer(new Uint16Array(faces), gl.ELEMENT_ARRAY_BUFFER);
    this.sheetCount = faces.length;

    const norm = ([x, y, w, h]) => [x / W, y / H, w / W, h / H];
    // bottom flowers are built first
    this.layers = scene.layers.map((l, i) => {
      const mid = (l.box[1] + l.box[3]) / 2;
      return {
        ...l,
        uv: norm(l.uv),
        seed: rand(),
        start: 0.55 + 2.5 * clamp((mid + 4) / 8, 0, 1) + (i % 3) * 0.08,
        from: [(rand() - 0.5) * 1.4, -0.35 - rand() * 0.5],
        swing: (l.kind === 'spray' ? 0.028 : l.kind === 'flower' ? 0.012 : 0.022),
        tinted: /rose|bud_low/.test(l.name),
      };
    });
    this.props = {};
    for (const p of scene.props) this.props[p.name] = { ...p, uv: norm(p.uv) };
    this.windows = scene.insets.filter((w) => WINDOWS[w.name]).map((w) => {
      const { at, scale } = WINDOWS[w.name];
      const half = [w.size[0] * scale / 2, w.size[1] * scale / 2];
      return { ...w, uv: norm(w.uv), at, half };
    });

    // bars, sorted so that each flower owns one run of them
    const rank = (b) => (b.dir === 'up' || b.dir === 'down' ? -1
      : this.layers.findIndex((l) => l.name === b.of));
    const list = scene.bars.map((b) => ({ ...b, rank: rank(b) }))
      .sort((a, b) => a.rank - b.rank);
    this.runs = {};
    const bars = [];
    list.forEach((b, i) => {
      const owner = this.layers.find((l) => l.name === b.of);
      const run = this.runs[b.rank] || (this.runs[b.rank] = [i, 0]);
      run[1]++;
      const [x0, y0, x1, y1] = b.line;
      bars.push(...b.box, x0 / W, y0 / H, x1 / W, y1 / H,
        b.near, b.seed, b.rank < 0 ? 1 : 0, owner.start + 0.7 + b.seed);
    });
    this.bars = instanced(new Float32Array(bars), [4, 4, 4]);

    this.ink = instanced(strokes(this.windows.map((w) => [
      w.at[0], w.at[1], w.half[0], w.half[1], w.at[2]])), [3, 3, 3]);
    this.topInk = this.windows.length * 12;   // four sides, two handles

    // loose tiles, shared out by the area of each flower
    const area = this.layers.map((l) => (l.box[2] - l.box[0]) * (l.box[3] - l.box[1]));
    const total = area.reduce((a, b) => a + b, 0);
    const fly = [];
    this.layers.forEach((l, i) => {
      for (let n = Math.round(FLYERS * area[i] / total); n > 0; n--) {
        const u = rand();
        const v = rand();
        const a = rand() * Math.PI * 2;
        const far = 1.2 + rand() * 2.6;
        fly.push(
          l.box[0] + u * (l.box[2] - l.box[0]),
          l.box[1] + v * (l.box[3] - l.box[1]),
          l.near[1], l.start + v * 0.9 + rand() * 0.5 - 0.55,
          Math.cos(a) * far, Math.sin(a) * far * 0.7 - 0.5, rand() * 3 - 1, rand(),
          l.uv[0] + u * l.uv[2], l.uv[1] + (1 - v) * l.uv[3], l.tinted ? 1 : 0,
        );
      }
    });
    this.fly = instanced(new Float32Array(fly), [4, 4, 3]);
    this.card = instanced(null, []);
    this.empty = gl.createVertexArray();

    this.petals = Array.from({ length: 11 }, (_, i) => ({
      prop: this.props[['petal_a', 'petal_b', 'petal_c'][i % 3]],
      x: (rand() - 0.5) * 5.5, z: rand() * 2.6 - 1, size: 0.32 + rand() * 0.3,
      speed: 0.22 + rand() * 0.2, at: rand(), spin: rand() * 6,
    }));
  }

  // ---- size --------------------------------------------

  // Returns CSS pixels per world unit, for the texts on the poster.
  resize(width, height, dpr) {
    const gl = this.gl;
    const scale = dpr * this.quality;
    const w = Math.max(2, Math.round(width * scale));
    const h = Math.max(2, Math.round(height * scale));
    this.css = [width, height, scale];
    // the whole height, or the main 4.5 units of width on a narrow phone
    this.unit = Math.min(height / 9.9, width / 4.5);
    if (w === this.width && h === this.height && this.target) return this.unit;
    this.canvas.width = this.width = w;
    this.canvas.height = this.height = h;
    if (this.target) {
      gl.deleteTexture(this.target.texture);
      gl.deleteFramebuffer(this.target.frame);
    }
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D, texture, 0);
    this.target = { texture, frame };
    return this.unit;
  }

  // ---- one frame ---------------------------------------

  use(name, s) {
    const gl = this.gl;
    const { p, at } = this.programs[name];
    gl.useProgram(p);
    const [cw, ch] = this.css;
    if (at.uView) {
      gl.uniform4f(at.uView, s.yaw, s.pitch,
        (this.unit * 2) / cw, (this.unit * 2) / ch);
    }
    if (at.uShift) gl.uniform2f(at.uShift, 0, 0);
    if (at.uAtlas) gl.uniform1i(at.uAtlas, 0);
    if (at.uDepth) gl.uniform1i(at.uDepth, 1);
    if (at.uTime) gl.uniform1f(at.uTime, s.time);
    if (at.uClock) gl.uniform1f(at.uClock, s.clock);
    if (at.uTint) this.tint(at, false);
    return at;
  }

  tint(at, on) {
    this.gl.uniformMatrix3fv(at.uTint, false, on ? this.look.matrix : SAME);
    this.gl.uniform1f(at.uGain, on ? this.look.gain : 1);
  }

  drawBars(rank, s) {
    const run = this.runs[rank];
    if (!run) return;
    const gl = this.gl;
    const at = this.use('bar', s);
    this.tint(at, rank >= 0 && this.layers[rank].tinted);
    gl.bindVertexArray(this.bars.vao);
    // instance offsets without an extension: move the pointers
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bars.store);
    for (let i = 0; i < 3; i++) {
      gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, 48, run[0] * 48 + i * 16);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, run[1]);
  }

  drawCard(at, o) {
    const gl = this.gl;
    gl.uniform4fv(at.uBox, o.box);
    gl.uniform4fv(at.uUv, o.uv);
    gl.uniformMatrix3fv(at.uTurn, false, o.turn || SAME);
    gl.uniform3fv(at.uAt, o.at);
    gl.uniform1f(at.uFold, o.fold || 0);
    gl.uniform4fv(at.uCrop, o.crop || [0, 0, 1, 1]);
    gl.uniform1f(at.uForm, o.form === undefined ? 1 : o.form);
    this.tint(at, Boolean(o.tinted));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  draw(s) {
    const gl = this.gl;
    if (!this.target || gl.isContextLost()) return;
    const [cw, ch, scale] = this.css;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.frame);
    gl.viewport(0, 0, this.width, this.height);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);

    gl.disable(gl.BLEND);
    let at = this.use('night', s);
    gl.uniform4f(at.uSpan, cw / this.unit, ch / this.unit, 0, 0);
    gl.uniform1f(at.uGlow, ease(0.5, 5, s.time));
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);

    at = this.use('ink', s);
    gl.uniform3f(at.uPixel, cw, ch, scale);
    gl.bindVertexArray(this.ink.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.ink.count - this.topInk);
    this.drawBars(-1, s);

    this.drawPetals(s, false);
    this.layers.forEach((l, i) => {
      this.drawBars(i, s);   // behind their own flower
      this.drawLayer(l, s);
    });

    if (s.time < 5.2) {
      this.use('fly', s);
      gl.bindVertexArray(this.fly.vao);
      this.tint(this.programs.fly.at, true);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.fly.count);
    }
    this.drawWindows(s);
    this.drawPetals(s, true);
    this.drawButterfly(s);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, this.target.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    at = this.use('finish', s);
    gl.uniform1i(at.uPicture, 0);
    gl.uniform2f(at.uSize, this.width, this.height);
    gl.uniform1f(at.uGlitch, s.glitch);
    gl.uniform1f(at.uDpr, scale);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  drawLayer(l, s) {
    const form = clamp((s.time - l.start) / 1.7, 0, 1);
    if (form <= 0) return;
    const gl = this.gl;
    const at = this.use('layer', s);
    const rest = (1 - form) ** 3;
    const wind = s.sway * l.swing
      * (Math.sin(s.clock * (0.7 + l.seed * 0.5) + l.seed * 20)
        + 0.5 * Math.sin(s.clock * 1.7 + l.seed * 50));
    gl.uniform4fv(at.uBox, l.box);
    gl.uniform4fv(at.uUv, l.uv);
    gl.uniform2fv(at.uNear, l.near);
    gl.uniform2fv(at.uAnchor, l.anchor);
    gl.uniform3f(at.uMove, wind, l.from[0] * rest, l.from[1] * rest);
    gl.uniform1f(at.uFar, 0);
    gl.uniform1f(at.uForm, form);
    gl.uniform1f(at.uSeed, l.seed);
    gl.uniform1f(at.uGlitch, Math.max(s.glitch, (1 - form) * 0.9));
    this.tint(at, l.tinted);
    gl.bindVertexArray(this.sheet);
    gl.drawElements(gl.TRIANGLES, this.sheetCount, gl.UNSIGNED_SHORT, 0);
  }

  drawWindows(s) {
    const gl = this.gl;
    this.windows.forEach((w, i) => {
      const form = clamp((s.time - 3.3 - i * 0.22) / 0.9, 0, 1);
      if (form <= 0) return;
      const at = this.use('card', s);
      gl.bindVertexArray(this.card.vao);
      // the picture slides behind its window like a real view
      this.drawCard(at, {
        box: [-w.half[0], -w.half[1], w.half[0], w.half[1]],
        uv: w.uv, at: w.at, form, tinted: w.name === 'heart',
        crop: [clamp(-s.yaw * 0.3, -0.05, 0.05), clamp(s.pitch * 0.3, -0.05, 0.05), 0.89, 0],
      });
    });
    // their outlines are the last strokes of the list
    const at = this.use('ink', s);
    gl.uniform3f(at.uPixel, ...this.css);
    gl.bindVertexArray(this.ink.vao);
    this.inkFrom(this.ink.count - this.topInk);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.topInk);
    this.inkFrom(0);
  }

  inkFrom(first) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ink.store);
    for (let i = 0; i < 3; i++) {
      gl.vertexAttribPointer(i + 1, 3, gl.FLOAT, false, 36, first * 36 + i * 12);
    }
  }

  drawPetals(s, front) {
    if (s.drift <= 0) return;
    const at = this.use('card', s);
    this.gl.bindVertexArray(this.card.vao);
    for (const p of this.petals) {
      if (!p.prop || (p.z > 0.6) !== front) continue;
      const fall = (p.at + (s.clock * p.speed) / 11) % 1;
      const t = s.clock * 0.6 + p.spin;
      this.drawCard(at, {
        box: p.prop.box.map((q) => q * p.size), uv: p.prop.uv,
        at: [p.x + Math.sin(t * 0.8) * 0.5, 5.6 - fall * 11.2, p.z],
        turn: turn(Math.sin(t) * 0.9, Math.cos(t * 0.7) * 0.9, t * 0.5),
        crop: [0, 0, 1, 0.8], tinted: true,
        form: s.drift * 1.001,
      });
    }
  }

  drawButterfly(s) {
    const { wing, body } = this.props;
    const t = s.time - 4.4;
    if (!wing || !body || t <= 0) return;
    const at = this.use('card', s);
    this.gl.bindVertexArray(this.card.vao);
    // arrives on a curl, then hovers; wings beat in short bursts
    const e = ease(0, 2.6, t);
    const c = s.clock;
    const place = [
      BUTTERFLY.at[0] + (1 - e) * 2.4 + Math.sin(t * 2.6) * 0.5 * (1 - e)
        + Math.sin(c * 0.55) * 0.07 * s.sway,
      BUTTERFLY.at[1] - (1 - e) * 1.6 + Math.cos(c * 0.8) * 0.06 * s.sway,
      BUTTERFLY.at[2] + (1 - e) * 1.5,
    ];
    const burst = Math.max(1 - e, 0.12 + 0.88 * ease(0.55, 0.9, Math.sin(c * 0.45))) * s.sway;
    this.beat = (this.beat || 0) + s.dt * (1.5 + burst * 15);
    const fold = 0.62 + (0.16 + 0.42 * burst) * Math.sin(this.beat);
    const k = BUTTERFLY.scale;
    const turned = turn(-0.35, -0.42 + 0.12 * Math.sin(c * 0.4), BUTTERFLY.roll);
    const size = (b) => b.map((q) => q * k);
    const right = size(wing.box);
    for (const box of [[-right[0], right[1], -right[2], right[3]], right]) {
      this.drawCard(at, {
        box, at: place, turn: turned, fold, uv: wing.uv, crop: [0, 0, 1, 0.75],
      });
    }
    this.drawCard(at, {
      box: size(body.box), at: place, turn: turned, uv: body.uv, crop: [0, 0, 1, 0.3],
    });
  }
}
