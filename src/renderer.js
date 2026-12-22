// renderer.js
// Pass 0: shadow map seen from the key light.
// Pass 1: the lit bouquet, one pixel per tile.
// Pass 2: every tile becomes a flat colour with a faint glyph.

const GLYPHS = '01{}[]<>/\\=+*;:$#%&?!xvzTuLiP~^';
const SPARKS = '+*.';

const COMMON = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
`;

// ---- shaders -------------------------------------------

const PLACE = `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aCol;
layout(location=3) in vec4 aInfo;   // u, v, material, chunk
layout(location=4) in vec2 aAo;     // front, back

uniform sampler2D uPlan;
uniform mat4 uModel;
uniform float uTime;    // build clock
uniform float uDrift;   // 0 = no loose petals
uniform float uLoose;   // ambient clock

vec3 spin(vec3 p, vec3 k, float a) {
  float c = cos(a), s = sin(a);
  return p * c + cross(k, p) * s + k * dot(k, p) * (1.0 - c);
}

// Move the whole chunk rigidly along its own flight path.
float place(out vec3 p, out vec3 n) {
  int id = int(aInfo.w + 0.5);
  ivec2 at = ivec2((id % 64) * 4, id / 64);
  vec4 A = texelFetch(uPlan, at, 0);
  vec4 B = texelFetch(uPlan, at + ivec2(1, 0), 0);
  vec4 C = texelFetch(uPlan, at + ivec2(2, 0), 0);
  vec4 D = texelFetch(uPlan, at + ivec2(3, 0), 0);

  if (D.x > 0.5) {
    // a loose petal, falling forever
    float s = D.y;
    float life = fract(uLoose / (8.0 + 6.0 * fract(s * 7.3)) + s * 5.0);
    float az = s * 41.0 + uLoose * 0.07;
    float r = 1.0 + 1.0 * fract(s * 13.7);
    vec3 q = vec3(sin(az) * r, mix(2.7, -1.35, life), cos(az) * r);
    q.x += 0.22 * sin(uLoose * 1.1 + s * 30.0);
    q.z += 0.16 * cos(uLoose * 0.9 + s * 50.0);
    float size = uDrift * smoothstep(0.0, 0.1, life)
      * (1.0 - smoothstep(0.88, 1.0, life));
    float a = uLoose * (0.8 + s) + s * 20.0;
    vec3 k = normalize(vec3(sin(s * 9.0), 0.7, cos(s * 17.0)));
    p = spin(aPos * size, k, a) + q;
    n = spin(aNor, k, a);
    return 0.0;
  }

  float x = clamp((uTime - A.w) / B.w, 0.0, 1.0);
  float left = (1.0 - x) * (1.0 - x) * (1.0 - x);
  float size = smoothstep(D.z, D.z + 0.3, uTime);
  float a = C.w * left;
  vec3 off = B.xyz;
  float w = left * 1.3;
  off.xz = mat2(cos(w), -sin(w), sin(w), cos(w)) * off.xz;
  off += 0.07 * vec3(
    sin(uTime * 1.3 + D.y * 40.0),
    sin(uTime * 1.7 + D.y * 70.0),
    cos(uTime * 1.1 + D.y * 90.0));
  p = spin((aPos - A.xyz) * size, C.xyz, a) + A.xyz + off * left;
  n = spin(aNor, C.xyz, a);
  p = (uModel * vec4(p, 1.0)).xyz;
  n = mat3(uModel) * n;
  return left;
}
`;

const SCENE_VS = `${COMMON}${PLACE}
uniform mat4 uView;
uniform mat4 uLight;
uniform vec3 uKey;
centroid out vec3 vPos;
centroid out vec3 vNor;
centroid out vec3 vCol;
centroid out vec2 vUv;
centroid out vec2 vAo;
centroid out vec4 vShadow;
flat out int vMat;
centroid out float vFly;
void main() {
  vec3 p, n;
  vFly = place(p, n);
  vPos = p;
  vNor = n;
  vCol = aCol;
  vUv = aInfo.xy;
  vMat = int(aInfo.z + 0.5);
  vAo = mix(aAo, vec2(1.0), min(1.0, vFly * 2.0));
  // step off the surface so it does not shade itself
  float lit = dot(n, uKey) < 0.0 ? -1.0 : 1.0;
  vShadow = uLight * vec4(p + n * lit * 0.03, 1.0);
  gl_Position = uView * vec4(p, 1.0);
}`;

const SCENE_FS = `${COMMON}
centroid in vec3 vPos;
centroid in vec3 vNor;
centroid in vec3 vCol;
centroid in vec2 vUv;
centroid in vec2 vAo;
centroid in vec4 vShadow;
flat in int vMat;
centroid in float vFly;
uniform sampler2DShadow uShadow;
uniform vec3 uKey;
uniform vec3 uEye;
out vec4 outColor;

float shade(vec3 n) {
  vec3 s = vShadow.xyz * 0.5 + 0.5;
  s.z -= 0.004 + 0.006 * (1.0 - abs(dot(n, uKey)));
  float px = 1.0 / float(textureSize(uShadow, 0).x);
  float sum = 0.0;
  for (int j = -1; j <= 1; j++)
    for (int i = -1; i <= 1; i++)
      sum += texture(uShadow, s + vec3(vec2(i, j) * px * 2.4, 0.0));
  return sum / 9.0;
}

void main() {
  vec3 n = normalize(vNor);
  float ao = clamp(gl_FrontFacing ? vAo.x : vAo.y, 0.0, 1.0);
  if (!gl_FrontFacing) n = -n;
  vec3 eye = normalize(uEye - vPos);
  vec3 col = vCol;

  float wrap = 0.12, thin = 0.0, gloss = 0.0;
  if (vMat == 0) {
    // petal: faint veins, light glows through
    float u = vUv.x * 2.0 - 1.0;
    float vein = sin(u * 21.0 / (0.45 + 0.75 * vUv.y));
    float fade = smoothstep(0.12, 0.4, vUv.y);
    float fine = sin(u * 58.0 / (0.45 + 0.75 * vUv.y) + vUv.y * 5.0);
    col *= 1.0 + (0.06 * vein + 0.035 * fine) * fade;
    col *= 1.0 - 0.14 * exp(-u * u * 90.0) * fade;
    wrap = 0.35; thin = 0.6; gloss = 0.08;
  } else if (vMat == 1) {
    wrap = 0.2; gloss = 0.12;
  } else if (vMat == 2) {
    wrap = 0.18; thin = 0.22; gloss = 0.03;
  } else if (vMat == 3) {
    col *= 1.0 + 0.05 * sin(vUv.y * 60.0);
    gloss = 0.35;
  } else {
    wrap = 0.5; thin = 0.3;
  }

  float d = dot(n, uKey);
  float sh = mix(shade(n), 1.0, min(1.0, vFly * 3.0));
  float key = max(0.0, (d + wrap) / (1.0 + wrap)) * sh;
  float through = max(0.0, -d) * thin * (0.35 + 0.65 * sh);
  float dark = pow(ao, vMat == 0 ? 1.05 : vMat == 2 ? 0.8 : 1.3);

  vec3 warm = vec3(1.0, 0.90, 0.76);
  vec3 sky = mix(vec3(0.20, 0.13, 0.13), vec3(0.43, 0.39, 0.41),
    n.y * 0.5 + 0.5);
  float fill = max(0.0, dot(n, normalize(vec3(0.75, 0.1, 0.65))));
  float front = max(0.0, dot(n, eye));

  vec3 light = warm * key * (vMat == 2 ? 1.45 : 1.8) * mix(1.0, dark, 0.45);
  light += (sky * 0.95 + vec3(0.24, 0.20, 0.23) * fill
    + vec3(0.10) * front) * dark;
  vec3 c = col * light;
  c += col * col * through * 1.7 * warm;

  vec3 h = normalize(uKey + eye);
  c += warm * gloss * pow(max(0.0, dot(n, h)), 24.0) * sh;
  c += col * 0.35 * vFly;

  c = c * (1.0 + c * 0.12) / (1.0 + c * 0.42);
  outColor = vec4(pow(max(c, 0.0), vec3(1.0 / 2.2)), 1.0);
}`;

const SHADOW_VS = `${COMMON}${PLACE}
uniform mat4 uLight;
void main() {
  vec3 p, n;
  place(p, n);
  gl_Position = uLight * vec4(p, 1.0);
}`;

const SHADOW_FS = `${COMMON}
void main() {}`;

const TILE_VS = `${COMMON}
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const TILE_FS = `${COMMON}
uniform sampler2D uScene;
uniform sampler2D uGlyphs;
uniform sampler2D uSparks;
uniform vec2 uTile;      // tile size in canvas pixels
uniform vec2 uGrid;      // columns, rows
uniform float uBeams;
uniform float uClock;
uniform float uTwinkle;
uniform vec3 uPetal;
out vec4 outColor;

const vec3 NIGHT = vec3(13.0 / 255.0);
const float SPARK = 3.0;    // size of one sparkle, in tiles
const float CELL = 16.0;    // at most one sparkle per cell
const float GLYPH_COUNT = ${GLYPHS.length}.0;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float bump(float x) {
  return exp(-x * x);
}

// Warm diagonal shafts from the upper left
float beams(vec2 p) {
  float across = p.x * 0.80 + p.y * 0.60;
  float along = p.x * 0.60 - p.y * 0.80;
  float b = 0.0;
  b += bump((across - 0.02) / 0.13);
  b += 0.8 * bump((across - 0.42) / 0.07);
  b += 0.7 * bump((across + 0.36) / 0.09);
  b += 0.5 * bump((across - 0.72) / 0.10);
  b *= 0.88 + 0.12 * sin(uClock * 0.35 + across * 9.0);
  return b * (1.0 - smoothstep(-0.9, 1.25, along));
}

void main() {
  vec2 tile = floor(gl_FragCoord.xy / uTile);
  vec2 local = (gl_FragCoord.xy - tile * uTile) / uTile;
  vec4 s = texelFetch(uScene, ivec2(tile), 0);
  float h = hash(tile);

  // one glyph per tile, chosen by position only
  vec2 g = vec2((floor(h * GLYPH_COUNT) + local.x) / GLYPH_COUNT,
    local.y);
  float ink = texture(uGlyphs, g).a;

  vec2 uv = (tile + 0.5) / uGrid;
  vec2 p = (uv * 2.0 - 1.0) * vec2(uGrid.x * uTile.x
    / (uGrid.y * uTile.y), 1.0);
  float edge = smoothstep(0.0, 0.22, uv.x) * smoothstep(0.0, 0.22, 1.0 - uv.x)
    * smoothstep(0.0, 0.25, uv.y) * smoothstep(-0.02, 0.15, 1.0 - uv.y);

  vec3 c;
  if (s.a > 0.5) {
    c = s.rgb / s.a;
    c *= 0.97 + 0.06 * hash(tile + 71.0);
    c *= mix(0.89, 1.14, ink);
  } else {
    vec3 back = vec3(0.27, 0.17, 0.10) * beams(p) * uBeams;
    // soft glow around the bouquet, also one value per tile
    vec4 halo = textureLod(uScene, uv,
      4.2 + log2(min(uGrid.x / 130.0, uGrid.y / 150.0)));
    back += halo.rgb * halo.rgb * 0.16;
    c = NIGHT + back * edge * mix(0.80, 1.9, ink);

    // twinkling + * . characters
    vec2 cell = floor(tile / CELL);
    float k = hash(cell + 3.7);
    float t = uClock * (0.22 + 0.2 * k) + k * 17.0;
    float turn = floor(t);
    vec2 spot = floor(vec2(hash(cell + turn), hash(cell - turn)) * (CELL - SPARK));
    vec2 in2 = tile - cell * CELL - spot;
    if (hash(cell * 1.7 + turn) < 0.30 && in2.x >= 0.0 && in2.y >= 0.0
        && in2.x < SPARK && in2.y < SPARK) {
      float kind = floor(hash(cell + turn * 3.1) * 3.0);
      vec2 q = (in2 + local) / SPARK;
      float on = texture(uSparks, vec2((kind + q.x) / 3.0, q.y)).a;
      float pulse = sin(fract(t) * 3.14159);
      pulse *= pulse;
      vec3 tint = mix(vec3(1.0, 0.86, 0.66), uPetal, step(0.5, k));
      c += tint * on * pulse * uTwinkle * 0.85
        * smoothstep(0.0, 0.08, uv.y);
    }
  }
  outColor = vec4(c, 1.0);
}`;

// ---- matrices (column major) ---------------------------

const multiply = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
  }
  return o;
};

const perspective = (fov, aspect, near, far) => {
  const f = 1 / Math.tan(fov / 2);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) / (near - far), -1,
    0, 0, (2 * far * near) / (near - far), 0,
  ]);
};

const lookAt = (eye, target) => {
  const norm = (v) => {
    const l = Math.hypot(...v);
    return v.map((x) => x / l);
  };
  const crossed = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const z = norm(eye.map((e, i) => e - target[i]));
  const x = norm(crossed([0, 1, 0], z));
  const y = crossed(z, x);
  const d = (a) => -(a[0] * eye[0] + a[1] * eye[1] + a[2] * eye[2]);
  return new Float32Array([
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    d(x), d(y), d(z), 1,
  ]);
};

// Spin about the vertical axis, then tilt towards the viewer.
// The wrapping is deeper than wide, so step back a little when
// somebody turns it to the side.
const turntable = (yaw, pitch, lift) => {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const side = Math.max(0, Math.abs(s) - 0.45) / 0.55;
  const size = 1 - 0.17 * side * side * (3 - 2 * side);
  const a = Math.cos(pitch) * size;
  const b = Math.sin(pitch) * size;
  const spin = new Float32Array([
    c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, -lift, 0, 1,
  ]);
  const tilt = new Float32Array([
    size, 0, 0, 0, 0, a, b, 0, 0, -b, a, 0, 0, lift, 0, 1,
  ]);
  return multiply(tilt, spin);
};

// ---- renderer ------------------------------------------

const FOV = 0.46;
const CENTER = 1.08;         // height of the middle of the bouquet
const HALF = [2.04, 2.42];    // half width and half height to fit
const VIEW_TILT = 0.17;      // the camera looks slightly down
const KEY = (() => {
  const v = [-0.62, 0.66, 0.62];
  const l = Math.hypot(...v);
  return v.map((x) => x / l);
})();

export class Renderer {
  constructor(canvas, bouquet, petalColor) {
    this.canvas = canvas;
    this.bouquet = bouquet;
    this.petal = petalColor;
    this.quality = 1;
    this.pad = { top: 0, bottom: 0 };
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.build();
  }

  program(vs, fs) {
    const gl = this.gl;
    const p = gl.createProgram();
    for (const [type, text] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ]) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, text);
      gl.compileShader(sh);
      gl.attachShader(p, sh);
      p[type] = sh;
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)
        && !gl.isContextLost()) {
      const log = gl.getProgramInfoLog(p)
        || gl.getShaderInfoLog(p[gl.VERTEX_SHADER])
        || gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER]);
      throw new Error(`Shader failed: ${log}`);
    }
    const at = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    for (let i = 0; i < n; i++) {
      const { name } = gl.getActiveUniform(p, i);
      at[name] = gl.getUniformLocation(p, name);
    }
    return { p, at };
  }

  texture(filter) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER,
      filter === gl.LINEAR ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T,
      gl.CLAMP_TO_EDGE);
    return t;
  }

  // Create every GPU object. Called again after a context loss.
  build() {
    const gl = this.gl;
    const { vertices, indices, plan, chunkCount, stride } = this.bouquet;
    this.scene = this.program(SCENE_VS, SCENE_FS);
    this.shadow = this.program(SHADOW_VS, SHADOW_FS);
    this.tiles = this.program(TILE_VS, TILE_FS);

    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    let offset = 0;
    [3, 3, 3, 4, 2].forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false,
        stride * 4, offset * 4);
      offset += size;
    });
    this.blank = gl.createVertexArray();

    const rows = Math.ceil(chunkCount / 64);
    const texels = new Float32Array(256 * rows * 4);
    texels.set(plan);
    this.plan = this.texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 256, rows, 0,
      gl.RGBA, gl.FLOAT, texels);

    this.shadowSize = 2048;
    this.shadowMap = this.texture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24,
      this.shadowSize, this.shadowSize, 0,
      gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE,
      gl.COMPARE_REF_TO_TEXTURE);
    this.shadowBuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
      gl.TEXTURE_2D, this.shadowMap, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);

    this.drawBuffer = gl.createFramebuffer();
    this.colorStore = gl.createRenderbuffer();
    this.depthStore = gl.createRenderbuffer();
    this.resolveBuffer = gl.createFramebuffer();
    this.sceneMap = null;
    this.glyphMap = this.texture(gl.NEAREST);
    this.sparkMap = this.texture(gl.NEAREST);

    // the key light looks at the bouquet as a parallel beam
    const view = lookAt(
      KEY.map((k, i) => k * 6 + (i === 1 ? CENTER : 0)),
      [0, CENTER, 0],
    );
    const r = 2.75;
    this.light = multiply(new Float32Array([
      1 / r, 0, 0, 0, 0, 1 / r, 0, 0,
      0, 0, -2 / 11, 0, 0, 0, -13 / 11, 1,
    ]), view);
    this.size = '';
  }

  // Draw a row of characters into an alpha texture.
  atlas(texture, text, w, h, scale) {
    const gl = this.gl;
    const c = document.createElement('canvas');
    c.width = w * text.length;
    c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `bold ${Math.round(h * scale)}px ui-monospace, Menlo, `
      + 'Consolas, "Roboto Mono", monospace';
    [...text].forEach((ch, i) => {
      g.save();
      g.beginPath();
      g.rect(i * w, 0, w, h);
      g.clip();
      g.fillText(ch, (i + 0.5) * w, h * 0.54);
      g.restore();
    });
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA,
      gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }

  resize(cssWidth, cssHeight, dpr) {
    const gl = this.gl;
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    const key = [width, height, this.quality].join();
    if (key === this.size) return;
    this.size = key;
    this.canvas.width = width;
    this.canvas.height = height;

    // whole-pixel tiles keep every glyph crisp
    const fit = Math.min(width / 290, height / 384) / this.quality;
    const tw = Math.max(dpr < 1.5 ? 3 : 4, Math.floor(fit));
    const th = Math.round(tw * 1.17);
    this.tile = [tw, th];
    this.grid = [Math.ceil(width / tw), Math.ceil(height / th)];
    const [cols, rows] = this.grid;

    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawBuffer);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.colorStore);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples,
      gl.RGBA8, cols, rows);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
      gl.RENDERBUFFER, this.colorStore);
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depthStore);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples,
      gl.DEPTH_COMPONENT24, cols, rows);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT,
      gl.RENDERBUFFER, this.depthStore);

    if (this.sceneMap) gl.deleteTexture(this.sceneMap);
    this.sceneMap = this.texture(gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER,
      gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0,
      gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.resolveBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D, this.sceneMap, 0);

    this.atlas(this.glyphMap, GLYPHS, tw, th, 0.98);
    this.atlas(this.sparkMap, SPARKS, tw * 3, th * 3, 1.0);

    // Fit the bouquet, leaving room for the texts if there are any.
    const top = this.pad.top / cssHeight;
    const bottom = this.pad.bottom / cssHeight;
    const free = Math.max(0.55, 1 - top - bottom);
    const aspect = (cols * tw) / (rows * th);
    const tan = Math.tan(FOV / 2);
    const distance = Math.max(HALF[1] / (tan * free),
      HALF[0] / (tan * aspect)) + 0.9;
    this.eye = [
      0,
      CENTER + Math.sin(VIEW_TILT) * distance,
      Math.cos(VIEW_TILT) * distance,
    ];
    const lens = perspective(FOV, aspect, 1, distance + 8);
    // shift the picture, keep the shape
    lens[9] = Math.max(-0.45, Math.min(0.45, top - bottom));
    this.view = multiply(lens, lookAt(this.eye, [0, CENTER, 0]));
  }

  draw(state) {
    const gl = this.gl;
    if (gl.isContextLost() || !this.view) return;
    const [cols, rows] = this.grid;
    const model = turntable(state.yaw, state.pitch, CENTER);
    const count = this.bouquet.indices.length;

    const setPlace = (at) => {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.plan);
      gl.uniform1i(at.uPlan, 0);
      gl.uniformMatrix4fv(at.uModel, false, model);
      gl.uniformMatrix4fv(at.uLight, false, this.light);
      gl.uniform1f(at.uTime, state.time);
      gl.uniform1f(at.uDrift, state.drift);
      gl.uniform1f(at.uLoose, state.clock);
    };

    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.vao);

    // pass 0
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadow.p);
    setPlace(this.shadow.at);
    gl.uniform1f(this.shadow.at.uDrift, 0);   // petals cast none
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);

    // pass 1
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawBuffer);
    gl.viewport(0, 0, cols, rows);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.scene.p);
    setPlace(this.scene.at);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    gl.uniform1i(this.scene.at.uShadow, 1);
    gl.uniform3fv(this.scene.at.uKey, KEY);
    gl.uniform3fv(this.scene.at.uEye, this.eye);
    gl.uniformMatrix4fv(this.scene.at.uView, false, this.view);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.drawBuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolveBuffer);
    gl.blitFramebuffer(0, 0, cols, rows, 0, 0, cols, rows,
      gl.COLOR_BUFFER_BIT, gl.NEAREST);

    // pass 2
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.tiles.p);
    gl.bindVertexArray(this.blank);
    const at = this.tiles.at;
    [
      [this.sceneMap, at.uScene],
      [this.glyphMap, at.uGlyphs],
      [this.sparkMap, at.uSparks],
    ].forEach(([map, where], i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, map);
      if (i === 0) gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(where, i);
    });
    gl.uniform2fv(at.uTile, this.tile);
    gl.uniform2fv(at.uGrid, this.grid);
    gl.uniform1f(at.uBeams, state.beams);
    gl.uniform1f(at.uClock, state.clock);
    gl.uniform1f(at.uTwinkle, state.twinkle);
    gl.uniform3fv(at.uPetal, this.petal);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
