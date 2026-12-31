const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;
const GLYPH = `
uniform sampler2D uSheet;
float glyphAt(float index, vec2 uv) {
  vec2 cell = vec2(mod(index, 16.), floor(index / 16.));
  return texture(uSheet, (cell + clamp(uv, .04, .96)) / vec2(16., 6.)).r;
}`;

// ---- Backdrop -------------------------------------------------------------
export const backdrop = [`${HEAD}
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p; gl_Position = vec4(p * 2. - 1., 0., 1.);
}`, `${HEAD}
in vec2 vUv; out vec4 o;
uniform sampler2D uImage; uniform vec4 uView; // offset x, y, zoom, light
void main() {
  vec2 uv = vec2(vUv.x, 1. - vUv.y);
  uv = (uv - .5) / uView.z + .5 + uView.xy;
  o = vec4(texture(uImage, uv).rgb * uView.w, 1.);
}`];

// ---- Pool of light and shadows on the snow ---------------------------------
export const floor = [`${HEAD}
uniform mat4 uVP; out vec2 vP;
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.;
  vP = q * 6.5; gl_Position = uVP * vec4(vP.x, 0., vP.y, 1.);
}`, `${HEAD}
in vec2 vP; out vec4 o;
uniform vec4 uGifts[5]; uniform vec4 uLight; // warm, tree, seed, dim
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
void main() {
  float r = length(vP * vec2(1., 1.12));
  float warm = exp(-r * r * .10) * uLight.x;
  float seed = exp(-r * r * 2.2) * uLight.z;
  float shade = (1. - smoothstep(.0, 2.5, r)) * .55 * uLight.y;
  for (int i = 0; i < 5; i++) {
    vec4 g = uGifts[i];
    float d = length((vP - g.xy) * vec2(1., 1.25)) / max(g.z, .001);
    shade = max(shade, (1. - smoothstep(.45, 1.15, d)) * .72 * step(.01, g.z));
  }
  vec2 c = floor(vP * 34.);
  float glint = step(.988, hash(c)) * warm;
  vec3 col = vec3(1., .66, .34) * (warm * .30 + seed * 1.5) + vec3(1., .9, .7) * glint * .4;
  float edge = 1. - smoothstep(4., 6.4, length(vP));
  o = vec4(col * edge * uLight.w * (1. - shade * .8), shade * edge);
}`];

// ---- Tree of characters ----------------------------------------------------
export const tree = [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol;
layout(location=3) in vec4 aA; layout(location=4) in float aCue;
uniform mat4 uVP; uniform vec4 uT; // time, intro, spin, pixels per unit
uniform vec4 uStar; // height, turn, flare, still
uniform float uHalo, uDim;
out vec3 vCol; flat out vec4 vG; // glyph, kind, angle, spin
out float vA;
vec3 turn(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
void main() {
  float size = aA.x, kind = aA.z, ph = aA.w;
  float time = uT.x, intro = uT.y;
  float p = clamp((intro - aCue) / 1.25, 0., 1.);
  float e = 1. - pow(1. - p, 3.);
  vec3 col = aCol; vA = 1.;
  vec3 pos = aPos;
  float light = 1.;
  if (kind > 3.5) {
    pos = turn(aPos * mix(.2, 1., e) * (1. + uStar.z * .12), uStar.y);
    vec3 n = turn(aNrm, uStar.y);
    light = .42 + .85 * max(dot(n, normalize(vec3(-.45, .6, .7))), 0.) + uStar.z * .5;
    pos.y += uStar.x; size *= step(.001, p);
  } else {
    if (kind < .5) {
      float sway = sin(time * .9 + pos.y * 1.4 + ph * 2.) * .010 * length(pos.xz);
      pos += vec3(sway, sway * .7, -sway);
    }
    pos = turn(pos, uT.z);
    if (kind > 2.5 && aCue > 4.95) { pos.y = uStar.x; light = 1. + uStar.z; }
    light *= mix(.46, 1.06, smoothstep(-1.6, 1.5, pos.z));
    if (kind > 1.5) light = kind > 2.5 ? mix(light, 1.1, .5) : 1.;
    if (p < 1. && kind < 2.5) {
      // Dust rises from the glowing spot in a spiral before it settles.
      float h = mix(.05, aPos.y + .5, smoothstep(0., .75, p));
      float a = ph * 6.283 + intro * 2.2 + h * 1.1;
      float r = (.25 + 1.5 * fract(ph * 17.3)) * smoothstep(-.1, .5, p) * mix(1., .75, h / 6.);
      vec3 dust = vec3(cos(a) * r, h, sin(a) * r);
      pos = mix(dust, pos, smoothstep(.35, 1., p));
      col = mix(vec3(1., .74, .52), col, smoothstep(.55, 1., p));
      light = mix(1.2, light, p);
      size *= mix(.42, 1., smoothstep(.5, 1., p)) * smoothstep(0., .06, p);
    }
    if (kind > 1.5 && kind < 2.5) size *= p <= 0. ? 0. : 1. + 1.6 * pow(p - 1., 3.) + .6 * pow(p - 1., 2.);
    if (kind > 2.5) {
      float tw = .80 + .20 * sin(time * (1.2 + ph * 2.) + ph * 40.);
      light *= mix(tw, .95, uStar.w) * smoothstep(0., .25, p) + 1.6 * exp(-14. * abs(p - .12)) * step(.001, p);
      size *= step(.001, p);
    }
  }
  vCol = col * light * uDim;
  vG = vec4(aA.y, kind, (ph - .5) * 2.2 * (kind < .5 ? 1. : 0.), uT.z + aPos.y);
  gl_Position = uVP * vec4(pos, 1.);
  float px = size * uT.w / gl_Position.w;
  if (uHalo > .5) { px *= kind > 3.5 ? 0. : aCue > 4.95 ? 5.5 + uStar.z * 4. : 8.5; vA = .34; }
  gl_PointSize = px;
  if (px <= 0.) gl_Position = vec4(2., 2., 2., 1.);
}`, `${HEAD}
in vec3 vCol; flat in vec4 vG; in float vA; out vec4 o;
uniform float uHalo;
${GLYPH}
void main() {
  vec2 q = gl_PointCoord * 2. - 1.;
  float d = dot(q, q);
  if (uHalo > .5) { float f = max(0., 1. - sqrt(d)); o = vec4(vCol * f * f * f * vA, 0.); return; }
  if (vG.y > 1.5 && vG.y < 2.5) {
    if (d > 1.) discard;
    vec3 n = vec3(q.x, -q.y, sqrt(1. - d));
    vec2 ll = vec2(atan(n.x, n.z) - vG.w, asin(n.y)) * 3.6;
    float g = glyphAt(vG.x, fract(ll));
    float dif = max(dot(n, normalize(vec3(-.5, .65, .6))), 0.);
    float spec = pow(max(dot(n, normalize(vec3(-.32, .45, .85))), 0.), 26.);
    vec3 c = vCol * (.24 + .95 * dif) * (.62 + .58 * g) + vec3(1., .93, .82) * spec * .75;
    c += vec3(1., .62, .28) * pow(1. - n.z, 3.) * .20 * length(vCol);
    o = vec4(c, smoothstep(1., .90, d));
    return;
  }
  if (vG.y > 2.5 && vG.y < 3.5) { if (d > 1.) discard; o = vec4(vCol + vec3(.5, .45, .36) * (1. - d) * vCol.r, smoothstep(1., .6, d)); return; }
  float c = cos(vG.z), s = sin(vG.z);
  vec2 uv = mat2(c, s, -s, c) * q * .5 + .5;
  float a = glyphAt(vG.x, uv);
  if (a < .28) discard;
  o = vec4(vCol, smoothstep(.2, .62, a));
}`];

// ---- Falling snow ----------------------------------------------------------
export const snow = [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in float aSize; layout(location=2) in float aPh;
uniform mat4 uVP; uniform vec4 uT; uniform float uDim; out float vA;
void main() {
  vec3 p = aPos;
  p.y = fract(p.y - uT.x * (.018 + .022 * aSize));
  p.x = fract(p.x + sin(uT.x * .3 + aPh * 6.3) * .02 + uT.x * .004);
  vec3 w = vec3((p.x - .5) * 15., p.y * 11. - .3, (p.z - .45) * 13.);
  gl_Position = uVP * vec4(w, 1.);
  gl_PointSize = aSize * .055 * uT.w / gl_Position.w;
  vA = smoothstep(0., .1, p.y) * (.35 + .5 * aPh) * uDim;
}`, `${HEAD}
in float vA; out vec4 o;
void main() { float d = length(gl_PointCoord * 2. - 1.); float f = smoothstep(1., .1, d); o = vec4(vec3(.86, .9, 1.) * f * vA, f * vA); }`];

// ---- Wrapped gifts, printed with characters ---------------------------------
export const gift = [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec3 aUv;
uniform mat4 uVP; uniform vec3 uEye; out vec3 vN, vCol, vUv, vP;
void main() {
  vN = dot(aNrm, uEye - aPos) < 0. ? -aNrm : aNrm;
  vCol = aCol; vUv = aUv; vP = aPos; gl_Position = uVP * vec4(aPos, 1.);
}`, `${HEAD}
in vec3 vN, vCol, vUv, vP; out vec4 o;
uniform float uDim, uPrint; // uPrint 0 = plain colours for the character screen
${GLYPH}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
void main() {
  vec3 n = normalize(vN);
  float key = max(dot(n, normalize(vec3(-.42, .62, .66))), 0.);
  if (uPrint < .5) {
    float l = .30 + .85 * key;
    o = vec4(vCol * mix(l, 1.25, clamp(vUv.z, 0., 1.)) * uDim, 1.);
    return;
  }
  vec2 q = vUv.xy / .078;
  float r = hash(floor(q) + floor(vCol.rg * 50.));
  float g = glyphAt(floor(33. + r * 57.), fract(q));
  vec3 lamp = vec3(1., .70, .40) * exp(-max(0., length(vP.xz) - .6) * .55) * .35 * max(-n.z * .3 + n.y * .8 + .35, 0.);
  vec3 c = vCol * (.26 + .80 * key + lamp) * (.66 + .62 * g);
  c = mix(c, vCol, clamp(vUv.z, 0., 1.));
  o = vec4(c * uDim, 1.);
}`];

// ---- Contents of a gift ----------------------------------------------------
export const surprise = [`${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aCol; layout(location=3) in vec4 aA;
uniform mat4 uVP;
uniform vec4 uT;     // time, seconds since the lid flew off, pixels per unit, yaw
uniform vec4 uMove;  // beat scale, sway, seconds since tap, shake
uniform vec4 uGlobe; // centre, radius
uniform vec4 uSnow;  // fall, swirl, dust pass, fade
uniform vec3 uTapAt;
uniform float uScraps;
out vec4 vCol;
vec3 turn(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
float ease(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
void main() {
  float size = aA.x, act = aA.y, ph = aA.z, rn = aA.w;
  float t = uT.y, time = uT.x, tap = uMove.z;
  vec3 pos = aPos, col = aCol; float a = 1.;
  vec3 mid = vec3(0., 2.25, 0.);
  if (act < .5) {
    pos = mid + (pos - mid) * uMove.x;
    float sw = uMove.y * pos.y * pos.y;
    pos.x += sin(time * 1.1 + pos.x * .5) * sw; pos.z += cos(time * .8) * sw * .6;
    pos = turn(pos, uT.w);
    if (dot(aNrm, aNrm) > .1) {
      vec3 n = turn(aNrm, uT.w);
      float d = max(dot(n, normalize(vec3(-.42, .62, .66))), 0.);
      col *= .34 + .72 * d + .55 * pow(max(dot(n, normalize(vec3(-.25, .42, .87))), 0.), 14.);
    }
    if (uScraps > .5) pos = aPos;
  } else if (act < 1.5) {
    float y = 1. - 2. * fract(aPos.y + uSnow.x * (.7 + .6 * rn));
    y = mix(-.42, .97, y * .5 + .5);
    float r = sqrt(max(0., 1. - y * y)) * aPos.z * .94;
    float an = aPos.x + time * .15 + uSnow.y * (1. + rn) + sin(time + ph * 6.) * .1;
    pos = uGlobe.xyz + uGlobe.w * vec3(cos(an) * r, y, sin(an) * r);
    a = step(ph, .30 + uMove.w * .9); // shaking stirs up the snow that has settled
  } else if (act < 2.5 || act > 4.5) {
    float period = 2.6 + fract(aPos.x * 7.3 + aPos.y * 3.1) * 1.6;
    float life = fract(time / period + fract(aPos.x * 3.7 + aPos.y * 5.3));
    vec3 at = aPos; float reach = 1.05;
    if (uGlobe.w < -.5) { life = fract(time / 1.7); reach = 1.9; }   // heart beat sparks
    if (act > 4.5) { life = tap / 1.9; at = uTapAt; reach = 1.25; }
    float grow = 1. - exp(-4.2 * life);
    pos = at + aNrm * reach * grow - vec3(0., .55 * life * life, 0.);
    a = life >= 1. ? 0. : pow(1. - life, 1.4) * smoothstep(0., .03, life) * (.75 + .25 * sin(time * 30. + ph * 50.));
    if (uGlobe.w < -.5) a *= smoothstep(.12, .3, life);
    size *= mix(1.2, .75, life);
  } else {
    if (act < 3.5) pos = turn(pos, uT.w);
    a = .72 + .28 * sin(time * (1. + 3. * rn) + ph * 60.);
  }
  // A tap sends lights up as wishes, or shakes solid things gently apart.
  if (act > 2.5 && act < 4.5 && uSnow.z > .5) {
    float w = tap - ph * .7;
    float lift = ease(w / 1.3) * (1. - ease((w - 1.5) / 1.5));
    pos.y += lift * (1.2 + 3.2 * rn);
    pos.xz += vec2(cos(ph * 40. + w * 2.), sin(ph * 40. + w * 2.)) * lift * (.3 + .8 * rn);
    a *= 1. + lift * 1.1;
  } else if (act < .5 && uScraps < .5 && uGlobe.w <= 0.) {
    float k = tap < 2. ? exp(-3.2 * tap) * sin(min(tap * 9., 3.1416)) : 0.;
    pos += normalize(pos - mid + vec3(.001)) * k * (.15 + .7 * rn);
  }

  // Burst out of the box, float, then gather.
  float h1 = fract(ph * 91.7 + rn * 37.1), h2 = fract(ph * 53.3 + rn * 71.9), h3 = fract(ph * 17.9 + rn * 113.3);
  float an = h1 * 6.283, lift2 = 1. - 1.5 * h2, flat2 = sqrt(max(0., 1. - lift2 * lift2)), far = .35 + .75 * h3;
  vec3 dir = vec3(cos(an) * flat2 * far * 1.05, 1.05 + lift2 * far, sin(an) * flat2 * far * .7);
  float g = 1. - exp(-2.7 * max(t, 0.));
  vec3 fly = vec3(0., .85, 0.) + dir * g * 1.75 + vec3(sin(time * 1.4 + ph * 30.), cos(time * 1.1 + rn * 30.), 0.) * .07 * g;
  if (uScraps > .5) {
    fly.y -= 1.5 * max(0., t - .5) * max(0., t - .5) * (.6 + rn);
    float land = ease((t - 1.1 - rn * .5) / .9);
    pos = mix(fly, pos, land); pos.y = max(pos.y, .03);
  } else if (act < 1.5 || act > 2.5) {
    if (act < 4.5) {
      float join = ease((t - .85 - rn * .75) / 1.15);
      pos = mix(fly, pos, join);
      vec3 party = .55 + .45 * cos(6.283 * (vec3(0., .33, .67) + floor(h3 * 7.) / 7.));
      col = mix(mix(vec3(.9), party, .6) * (uSnow.z > .5 ? .35 : .9), col, smoothstep(.5, 1., join));
      // Only some scraps show while they fly, so the cloud stays airy.
      if (uSnow.z < .5) { a *= mix(step(h2, .22), 1., step(.35 + .5 * h1, join)); size *= mix(.7, 1., join); }
    }
  } else a *= smoothstep(1.9, 2.6, t);
  a *= smoothstep(0., .08, t);
  vCol = vec4(col, a);
  gl_Position = uVP * vec4(pos, 1.);
  gl_PointSize = max(size * uT.z / gl_Position.w, uSnow.z > .5 ? 1.5 : 1.);
  if (a <= .01) gl_Position = vec4(2., 2., 2., 1.);
}`, `${HEAD}
in vec4 vCol; out vec4 o; uniform vec4 uSnow;
void main() {
  if (uSnow.z > .5) {
    float d = length(gl_PointCoord * 2. - 1.);
    float f = max(0., 1. - d);
    o = vec4(vCol.rgb * vCol.a * uSnow.w * (f * f * 1.5 + smoothstep(.45, .1, d) * .9), 0.);
  } else {
    if (vCol.a < .1) discard;
    o = vec4(vCol.rgb, 1.);
  }
}`];

// ---- Turns the small stage picture into rows of characters -------------------
export const screen = [backdrop[0], `${HEAD}
in vec2 vUv; out vec4 o;
uniform sampler2D uImage; uniform vec4 uGrid; // columns, rows, samples x, y
uniform float uFade;
${GLYPH}
const int N = 10;
const float RAMP[10] = float[10](0., 14., 26., 13., 11., 29., 88., 6., 5., 32.);
void main() {
  vec2 g = vUv * uGrid.xy;
  ivec2 cell = ivec2(floor(g));
  ivec2 s = ivec2(uGrid.zw);
  vec3 sum = vec3(0.); float hits = 0.;
  for (int y = 0; y < s.y; y++) for (int x = 0; x < s.x; x++) {
    vec3 c = texelFetch(uImage, cell * s + ivec2(x, y), 0).rgb;
    sum += c; hits += step(.02, max(c.r, max(c.g, c.b)));
  }
  sum /= float(s.x * s.y);
  float m = max(sum.r, max(sum.g, sum.b));
  if (m < .02) { o = vec4(0., 0., 0., uFade); return; }
  int i = clamp(int(pow(m, .75) * 9.6), 1, N - 1);
  vec2 q = fract(g); q.y = 1. - q.y;
  float a = glyphAt(RAMP[i], vec2(.5 + (q.x - .5) * .56, .5 + (q.y - .5) * .86));
  vec3 c = sum / m * (.42 + .70 * m);
  o = vec4((c * smoothstep(.12, .7, a) * 1.12 + c * .10) * uFade, uFade);
}`];
