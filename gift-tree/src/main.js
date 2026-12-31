import { CONFIG } from './config.js';
import {
  program, buffer, perspective, lookAt, multiply, project, glyphSheet,
  clamp, mix, ramp, smooth, easeOut, backOut,
} from './gl.js';
import { buildTree, buildSnow } from './tree.js';
import { paintForest } from './forest.js';
import { GIFTS, Mesh, addGift } from './box.js';
import { SURPRISES, LAYOUT, confetti } from './surprises.js';
import * as shaders from './shaders.js';
import { MusicBox } from './music.js';
import { Song } from './song.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const song = CONFIG.MUSIC && CONFIG.SONG ? new Song(CONFIG.SONG) : null;
const music = new MusicBox(CONFIG.MUSIC && !song);

// ---- Words ------------------------------------------------------------------
const NAMES = { flowers: 'Улаан бэлэг', heart: 'Цагаан бэлэг', globe: 'Ногоон бэлэг', fireworks: 'Хөх бэлэг', lights: 'Ягаан бэлэг' };
$('title').textContent = CONFIG.TITLE;
$('title').hidden = !CONFIG.TITLE;
$('to').textContent = CONFIG.TO;
$('to').hidden = !CONFIG.TO;
$('sound').hidden = !CONFIG.MUSIC;
const buttons = GIFTS.map((g) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('aria-label', `${NAMES[g.id]} нээх`);
  $('gifts').append(b);
  return b;
});

// ---- WebGL ------------------------------------------------------------------
const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
if (!gl) throw new Error('WebGL2 is not available');
const P = {};
for (const name of Object.keys(shaders)) P[name] = program(gl, ...shaders[name]);
const sheet = glyphSheet(gl);
const treeData = buildTree();
const fir = buffer(gl, treeData.data, treeData.layout);
const snowData = buildSnow(still ? 120 : 420);
const flakes = buffer(gl, snowData.data, snowData.layout);
const mesh = new Mesh(5000);
const wraps = buffer(gl, mesh.data, [3, 3, 3, 3], gl.DYNAMIC_DRAW);
const empty = gl.createVertexArray();
const scraps = buffer(gl, confetti(), LAYOUT);
const contents = {};
const forest = gl.createTexture();
const small = { tex: gl.createTexture(), depth: gl.createRenderbuffer(), fbo: gl.createFramebuffer() };

// ---- State ------------------------------------------------------------------
const GIFT_AT = 4.6;      // seconds into the intro when gifts land
const INTRO_END = 7;
const state = {
  time: 0, intro: still ? 99 : 0, spin: 0.3, spinSpeed: 0.16,
  mode: song ? 'gate' : 'intro', // gate, intro, tree, open, closing
  gift: 0, zoom: 0, stageT: 0, stageFade: 0, stageYaw: 0,
  tap: 99, tapAt: [0, 0, 0], snowFall: 0, swirl: 0, shake: 0, flare: 0,
  opened: GIFTS.map(() => false), openness: GIFTS.map(() => 0), wiggle: GIFTS.map(() => 0),
  nextNudge: 0, hover: -1, done: false,
};
const LID = 1.62;         // seconds into the opening when the lid flies off
let W = 1, H = 1, scale = 1, quality = 1, grid = [1, 1], tall = true;
let camera, stage;

// ---- Layout -----------------------------------------------------------------
function resize() {
  W = canvas.clientWidth; H = canvas.clientHeight;
  tall = W / H < 0.9;
  scale = Math.min(window.devicePixelRatio || 1, 2.5) * quality;
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);

  const fov = 0.6;
  const aspect = W / H;
  const wide = tall ? 5.35 : 5.6;
  const foot = tall ? Math.max(0.20, 0.275 - 0.075 * ramp(aspect, 0.42, 0.6)) : 0.2;
  // Leave room above the star for the greeting on short phones
  const words = tall ? $('title').parentElement.offsetHeight + 34 : 0;
  const high = tall ? Math.max(9.2, 6.75 / (1 - foot - words / H)) : 8.8;
  const dist = Math.max(high / 2, wide / 2 / aspect) / Math.tan(fov / 2);
  const seen = 2 * dist * Math.tan(fov / 2);
  camera = { fov, dist, high: seen, look: seen * (0.5 - foot) - 0.1, proj: perspective(fov, aspect, 0.3, 70) };
  camera.eye = [0, camera.look + dist * 0.075, dist];

  // Paint the forest so that its horizon matches the camera
  const horizon = clamp(project(multiply(camera.proj, lookAt(camera.eye, [0, camera.look, 0])), [0, 0, -60])[1], 0.3, 0.8);
  const paint = Math.min(1, 1400 / Math.max(W, H)) * Math.min(1.5, scale);
  gl.bindTexture(gl.TEXTURE_2D, forest);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, paintForest(Math.round(W * paint), Math.round(H * paint), horizon));
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

  // Stage where one gift opens
  const sfov = 0.52;
  const sWide = 4.35;
  const sHigh = tall ? 6.4 : 5.9;
  const sDist = Math.max(sHigh / 2, sWide / 2 / aspect) / Math.tan(sfov / 2);
  const sSeen = 2 * sDist * Math.tan(sfov / 2);
  const sLook = sSeen * (0.5 - (tall ? clamp(0.2 + 128 / H, 0.33, 0.42) : 0.25));
  stage = { fov: sfov, dist: sDist, seen: sSeen };
  stage.vp = multiply(perspective(sfov, aspect, 0.3, 60), lookAt([0, sLook + sDist * 0.36, sDist * 0.93], [0, sLook, 0]));
  stage.look = sLook;

  // Characters: small enough for detail, large enough to read as text
  const cellW = clamp(Math.min(W, H * 0.62) / 84, 4.6, 8);
  grid = [Math.round(W / cellW), Math.round(H / (cellW * 1.72))];
  gl.bindTexture(gl.TEXTURE_2D, small.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid[0] * 2, grid[1] * 3, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.bindRenderbuffer(gl.RENDERBUFFER, small.depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, grid[0] * 2, grid[1] * 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, small.fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, small.tex, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, small.depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // Real buttons sit exactly over the drawn gifts
  const vp = multiply(camera.proj, lookAt(camera.eye, [0, camera.look, 0]));
  GIFTS.forEach((g, i) => {
    const [cx, bottom] = project(vp, [g.x, 0, g.z + g.w * 0.6]);
    const [, top] = project(vp, [g.x, g.h * 1.5, g.z]);
    const [right] = project(vp, [g.x + g.w * 0.62, 0, g.z]);
    const w = Math.max(48, (right - cx) * 2 * W);
    const h = Math.max(48, (bottom - top) * H + 6);
    Object.assign(buttons[i].style, {
      left: `${cx * W - w / 2}px`, top: `${bottom * H - h + 3}px`, width: `${w}px`, height: `${h}px`,
    });
  });
  const star = project(vp, [0, treeData.starY + 0.5, 0]);
  document.documentElement.style.setProperty('--star', `${star[1] * H}px`);
  document.documentElement.style.setProperty('--floor', `${project(vp, [0, 0, 3.6])[1] * H}px`);
}

// ---- Drawing helpers --------------------------------------------------------
function use(p) { gl.useProgram(p.p); return p.u; }
function bind(unit, tex, where) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(where, unit); }
function points(b, from = 0, count = b.count - from) { gl.bindVertexArray(b.vao); gl.drawArrays(gl.POINTS, from, count); }
function wrapping(vp, eye, dim, print) {
  const u = use(P.gift);
  gl.bindVertexArray(wraps.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, wraps.vbo);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.data.subarray(0, mesh.n));
  gl.uniformMatrix4fv(u.uVP, false, vp);
  gl.uniform3fv(u.uEye, eye);
  gl.uniform1f(u.uDim, dim); gl.uniform1f(u.uPrint, print);
  bind(0, sheet, u.uSheet);
  gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
}

function drawTree() {
  const s = state;
  const f = smooth(s.zoom);
  const g = GIFTS[s.gift];
  const sway = still ? 0 : Math.sin(s.time * 0.21) * 0.35;
  const eye = [mix(camera.eye[0] + sway, g.x * 1.05, f), mix(camera.eye[1], g.h + 0.7, f), mix(camera.eye[2], g.z + 3.4, f)];
  const at = [mix(0, g.x, f), mix(camera.look, g.h * 0.55, f), mix(0, g.z, f)];
  const vp = multiply(camera.proj, lookAt(eye, at));
  const dim = 1 - smooth(s.zoom, 0.35, 0.95);
  const perUnit = canvas.height / 2 / Math.tan(camera.fov / 2);
  const wake = smooth(s.intro, 0.2, 4.5);

  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  let u = use(P.backdrop);
  bind(0, forest, u.uImage);
  gl.uniform4f(u.uView, sway * 0.006, 0, 1.012 + f * 0.7, dim * mix(0.16, 1, wake));
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);

  u = use(P.floor);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniformMatrix4fv(u.uVP, false, vp);
  const spots = new Float32Array(20);
  mesh.clear();
  GIFTS.forEach((k, i) => {
    const land = still ? 1 : ramp(s.intro, GIFT_AT + i * 0.13, GIFT_AT + i * 0.13 + 0.55);
    const drop = land < 1 ? (1 - land * land) * 1.6 : 0;
    const after = ramp(s.intro, GIFT_AT + i * 0.13 + 0.5, GIFT_AT + i * 0.13 + 0.85);
    const w = s.wiggle[i];
    const jig = w > 0 ? Math.sin(w * 26) * w : 0;
    const o = backOut(s.openness[i]);
    spots.set([k.x, k.z, k.w * 0.95 * land, 0], i * 4);
    addGift(mesh, k, { x: k.x, y: 0, z: k.z, yaw: k.yaw }, {
      pop: land > 0 ? mix(0.6, 1, land) : 0, hop: drop + Math.abs(jig) * 0.10,
      squash: -Math.sin(after * 3.1416) * 0.16 * (after < 1 ? 1 : 0), lean: jig * 0.10, drape: 0,
      lift: o * 0.16, tilt: o * 0.42 * (k.x > 0 ? -1 : 1), shift: o * 0.13 * (k.x > 0 ? 1 : -1),
      glow: s.openness[i] * (0.85 + 0.15 * Math.sin(s.time * 2 + i)),
    });
  });
  gl.uniform4fv(u.uGifts, spots);
  const seed = still ? 0 : smooth(s.intro, 0, 0.7) * (1 - smooth(s.intro, 2, 4));
  gl.uniform4f(u.uLight, smooth(s.intro, 1.5, 5.2) * (1 + s.flare * 0.5), smooth(s.intro, 1, 3), seed, dim);
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

  gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST);
  if (mesh.n) wrapping(vp, eye, dim, 1);

  gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
  u = use(P.tree);
  gl.uniformMatrix4fv(u.uVP, false, vp);
  gl.uniform4f(u.uT, still ? 1 : s.time, s.intro, s.spin, perUnit);
  gl.uniform4f(u.uStar, treeData.starY, still ? 0.25 : Math.sin(s.time * 0.6) * 0.45, s.flare, still ? 1 : 0);
  gl.uniform1f(u.uHalo, 0); gl.uniform1f(u.uDim, dim);
  bind(0, sheet, u.uSheet);
  points(fir);
  gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);

  // Soft light around bulbs and star
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.depthMask(false);
  gl.uniform1f(u.uHalo, 1);
  points(fir, treeData.glowFrom);

  u = use(P.snow);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniformMatrix4fv(u.uVP, false, vp);
  gl.uniform4f(u.uT, still ? 1 : s.time, 0, 0, perUnit);
  gl.uniform1f(u.uDim, dim * mix(0.3, 1, wake));
  points(flakes);
  gl.depthMask(true); gl.disable(gl.BLEND);
}

function drawStage() {
  const s = state;
  const g = GIFTS[s.gift];
  const t = s.stageT;
  const since = t - LID;
  const set = contents[g.id];
  const eye = [0, stage.look + stage.dist * 0.36, stage.dist * 0.93];

  mesh.clear();
  const lid = ramp(t, LID, LID + 0.85);
  const strain = Math.sin(ramp(t, 1.15, LID) * 20) * 0.02 * ramp(t, 1.15, 1.5) * (t < LID ? 1 : 0);
  addGift(mesh, { ...g, w: 1.34, h: 1.18 }, { x: strain, y: 0, z: 0, yaw: Math.PI / 4 }, {
    pop: easeOut(ramp(t, 0, 0.45)), big: 1.12,
    bow: ramp(t, 0.6, 1.25) ** 1.7, bowGone: t > 1.32,
    lift: easeOut(lid) * 2.3 + (t < LID ? ramp(t, 1.45, LID) * 0.10 : 0), tilt: lid * 1.25, shift: lid * 1.1,
    lidGone: ramp(t, LID + 0.35, LID + 0.85),
    unfold: backOut(ramp(t, LID + 0.42, LID + 1.0)), glow: t > 1.4 ? 1 : 0,
  });

  gl.bindFramebuffer(gl.FRAMEBUFFER, small.fbo);
  gl.viewport(0, 0, grid[0] * 2, grid[1] * 3);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  wrapping(stage.vp, eye, 1 - 0.42 * smooth(since, 0.9, 2.4), 0); // wrapping dims so the surprise stands out

  const beat = g.id === 'heart' && !still ? s.time % 1.7 : 9;
  const pulse = 1 + 0.085 * Math.exp(-7 * beat) * Math.min(1, beat * 18) + 0.05 * Math.exp(-7 * Math.max(0, beat - 0.28)) * clamp((beat - 0.28) * 18);
  const u = use(P.surprise);
  const uniforms = (height, dust) => {
    gl.uniformMatrix4fv(u.uVP, false, stage.vp);
    gl.uniform4f(u.uT, still ? 1.1 : s.time, since, height / 2 / Math.tan(stage.fov / 2), s.stageYaw);
    gl.uniform4f(u.uMove, pulse, g.id === 'flowers' && !still ? 0.006 : 0, s.tap, s.shake);
    gl.uniform4fv(u.uGlobe, set.globe || [0, 0, 0, g.id === 'heart' ? -1 : 0]);
    gl.uniform4f(u.uSnow, s.snowFall, s.swirl, dust, s.stageFade);
    gl.uniform3fv(u.uTapAt, s.tapAt);
  };
  if (since > 0) {
    uniforms(grid[1] * 3, 0);
    gl.uniform1f(u.uScraps, 1); points(scraps);
    gl.uniform1f(u.uScraps, 0); if (set.ascii) points(set.ascii);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const v = use(P.screen);
  bind(0, sheet, v.uSheet); bind(1, small.tex, v.uImage);
  gl.uniform4f(v.uGrid, grid[0], grid[1], 2, 3);
  gl.uniform1f(v.uFade, s.stageFade);
  gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);

  if (since > 0 && set.dust) {
    use(P.surprise);
    uniforms(canvas.height, 1);
    gl.uniform1f(u.uScraps, 0);
    gl.blendFunc(gl.ONE, gl.ONE);
    points(set.dust);
  }
  gl.disable(gl.BLEND);
}

// ---- Opening and closing ----------------------------------------------------
function say(text) {
  if ($('hint').textContent !== text) $('hint').textContent = text;
  $('hint').classList.toggle('on', Boolean(text));
}

function ready() {
  if (state.mode !== 'intro') return;
  state.mode = 'tree';
  document.body.classList.add('ready');
  say(CONFIG.HINT);
  state.nextNudge = state.time + 2.2;
}

// The first tap starts the song, and the tree grows with it.
function begin() {
  if (state.mode !== 'gate') return;
  state.mode = 'intro';
  if (!still) state.intro = 0.75;
  document.body.classList.remove('waiting');
  $('gifts').inert = false;
  start.remove();
  if (still) ready();
}
let start = null;
if (song) {
  start = document.createElement('button');
  start.id = 'start';
  start.type = 'button';
  const call = document.createElement('span');
  call.textContent = CONFIG.START;
  const name = document.createElement('small');
  name.textContent = CONFIG.SONG_NAME;
  start.append(call);
  if (CONFIG.SONG_NAME) start.append(name);
  document.querySelector('main').append(start);
  document.body.classList.add('waiting');
  $('gifts').inert = true;
  // Without the song the music box takes over, so the page is never silent.
  const useBox = () => { if (song.on) music.on = true; };
  start.addEventListener('click', () => {
    song.play().catch(useBox);
    begin();
  });
  // Some browsers allow sound right away. Then no tap is needed.
  song.play().then(begin).catch(() => {});
}

function openGift(i) {
  if (state.mode === 'intro') { state.intro = Math.max(state.intro, INTRO_END); ready(); }
  if (state.mode !== 'tree') return;
  const g = GIFTS[i];
  if (!contents[g.id]) {
    const made = SURPRISES[g.id](CONFIG.YEAR);
    contents[g.id] = {
      ascii: made.ascii && buffer(gl, made.ascii, LAYOUT),
      dust: made.dust && buffer(gl, made.dust, LAYOUT),
      globe: made.globe,
    };
  }
  const nth = state.opened.filter(Boolean).length;
  Object.assign(state, { mode: 'open', gift: i, stageT: still ? 9 : -0.75, stageFade: 0, stageYaw: 0, tap: 99, swirl: 0, shake: 0, zoom: still ? 1 : state.zoom });
  music.wake();
  music.line(nth, still ? 0.1 : 1.1);
  document.body.classList.add('inside');
  $('message').textContent = CONFIG.MESSAGES[g.id] || '';
  $('opened').hidden = false;
  $('gifts').inert = true;
  $('opened').classList.remove('on');
  setTimeout(() => {
    if (state.mode !== 'open') return;
    $('opened').classList.add('on');
    $('back').focus({ preventScroll: true });
  }, still ? 50 : 4700);
}

function closeGift() {
  if (state.mode !== 'open') return;
  const first = !state.opened[state.gift];
  state.opened[state.gift] = true;
  state.mode = 'closing';
  if (still) { state.zoom = 0; state.stageFade = 0; }
  $('opened').classList.remove('on');
  document.body.classList.remove('inside');
  const b = buttons[state.gift];
  b.setAttribute('aria-label', `${NAMES[GIFTS[state.gift].id]} дахин үзэх`);
  $('gifts').inert = false;
  b.focus({ preventScroll: true });
  setTimeout(() => { if (state.mode !== 'open') $('opened').hidden = true; }, 400);
  const left = state.opened.filter((x) => !x).length;
  say(left ? `Дахиад ${left} бэлэг байна` : CONFIG.ALL_OPENED);
  if (!left && first && !state.done) {
    state.done = true;
    music.song(0.9);
    state.flare = 1;
  } else music.stop();
}

buttons.forEach((b, i) => {
  b.addEventListener('click', () => openGift(i));
  b.addEventListener('pointerenter', () => { state.wiggle[i] = 0.7; });
});
$('back').addEventListener('click', closeGift);
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeGift(); });
$('sound').addEventListener('click', () => {
  const on = song && !music.on && song.started ? song.toggle() : music.toggle();
  $('sound').setAttribute('aria-pressed', String(on));
  $('sound').setAttribute('aria-label', on ? 'Хөгжмийг хаах' : 'Хөгжмийг нээх');
});
$('sound').setAttribute('aria-pressed', String(CONFIG.MUSIC));

// ---- Dragging and tapping the picture ----------------------------------------
let grab = null;
canvas.addEventListener('pointerdown', (e) => { grab = { x: e.clientX, y: e.clientY, last: e.clientX, moved: 0 }; });
addEventListener('pointermove', (e) => {
  if (!grab) return;
  const d = e.clientX - grab.last;
  grab.last = e.clientX;
  grab.moved += Math.abs(d);
  if (state.mode === 'open') state.stageYaw += d * 0.009;
  else { state.spin += d * 0.009; state.spinSpeed = clamp(d * 0.45, -5, 5); }
});
addEventListener('pointercancel', () => { grab = null; });
addEventListener('pointerup', (e) => {
  if (!grab) return;
  const tapped = grab.moved < 8 && Math.abs(e.clientY - grab.y) < 12;
  grab = null;
  if (!tapped) return;
  if (state.mode === 'intro') { state.intro = Math.max(state.intro, INTRO_END - 1.2); return; }
  if (state.mode === 'open' && state.stageT > LID + 2.4) touchSurprise(e.clientX / W, e.clientY / H);
});
function touchSurprise(x, y) {
  const id = GIFTS[state.gift].id;
  if (id === 'lights' && state.tap < 3.4) return;
  state.tap = 0;
  if (id === 'globe') state.shake = 1;
  const wide = stage.seen * (W / H);
  state.tapAt = [(x - 0.5) * wide, stage.look + (0.5 - y) * stage.seen * 1.02, 0];
  music.wake();
  music.sparkle();
}

// ---- Clock ------------------------------------------------------------------
let before = 0;
let slow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const raw = (now - before) / 1000;
  before = now;
  const dt = Math.min(raw, 0.05);
  const s = state;

  // Step down the resolution on phones that cannot keep up
  if (raw < 0.25) slow = raw > 0.027 ? slow + 1 : Math.max(0, slow - 1.5);
  if (slow > 45 && quality > 0.5) { quality *= 0.78; slow = -40; resize(); }

  s.time += dt;
  // While waiting, light dust breathes in and out of the snow
  if (s.mode === 'gate') s.intro = still ? 99 : 0.98 + 0.27 * Math.sin(s.time * 1.1 - 1.2);
  else s.intro += dt;
  if (s.mode === 'intro' && s.intro > INTRO_END - 0.8) ready();
  s.spinSpeed = mix(s.spinSpeed, still ? 0 : 0.16, 1 - Math.exp(-dt * 1.6));
  if (!grab) s.spin += s.spinSpeed * dt;
  s.tap += dt;
  s.shake *= Math.exp(-dt * 0.7);
  s.snowFall += dt * (0.05 + s.shake * 0.38);
  s.swirl += dt * s.shake * 3.2;
  if (s.flare > 0) s.flare = Math.max(0, s.flare - dt * 0.11);
  if (s.mode === 'open') {
    s.zoom = Math.min(1, s.zoom + dt / 1.05);
    s.stageT += dt;
    s.stageFade = still ? 1 : smooth(s.stageT, -0.1, 0.3);
    // The light tree keeps turning, everything else sways back to its best side
    if (!grab && !still) {
      s.stageYaw = GIFTS[s.gift].id === 'lights' ? s.stageYaw + dt * 0.35
        : mix(s.stageYaw, Math.sin(s.time * 0.6) * 0.36, 1 - Math.exp(-dt * 1.3));
    }
  } else if (s.mode === 'closing') {
    s.stageFade = Math.max(0, s.stageFade - dt / 0.35);
    if (s.stageFade <= 0) s.zoom = Math.max(0, s.zoom - dt / 1.0);
    if (s.zoom <= 0) { s.mode = 'tree'; s.nextNudge = s.time + 3; }
  }
  GIFTS.forEach((_, i) => {
    if (s.opened[i] && s.zoom < 0.55) s.openness[i] = Math.min(1, s.openness[i] + dt / 0.5);
    s.wiggle[i] = Math.max(0, s.wiggle[i] - dt * 1.1);
  });
  // One unopened gift at a time gives a small hop
  if (s.mode === 'tree' && !still && s.time > s.nextNudge) {
    const closed = GIFTS.map((_, i) => i).filter((i) => !s.opened[i]);
    if (closed.length) s.wiggle[closed[Math.floor(Math.random() * closed.length)]] = 1;
    s.nextNudge = s.time + 2.6;
  }

  gl.viewport(0, 0, canvas.width, canvas.height);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (s.zoom < 1) drawTree();
  if (s.stageFade > 0) drawStage();
}

let waiting = 0;
addEventListener('resize', () => { clearTimeout(waiting); waiting = setTimeout(resize, 120); });
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); location.reload(); });
resize();
document.fonts?.ready.then(resize);
if (still && !song) ready();
requestAnimationFrame((t) => { before = t; frame(t); });
