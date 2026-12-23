// main.js - loading, timeline, input and layout.

import { CONFIG } from './config.js';
import { Renderer } from './renderer.js';

const $ = (id) => document.getElementById(id);
const stage = $('stage');
const canvas = $('view');

const FINISHED = 5;          // seconds until the bouquet is complete
const MESSAGE_AT = 6;
const SWAY = 6.5 * (Math.PI / 180);
const SWAY_PERIOD = 9;
const REACH = 0.26;          // how far a drag can turn the picture

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// '?still=8' freezes the picture at 8 s; used to capture assets/.
const still = parseFloat(new URLSearchParams(location.search).get('still'));
const frozen = Number.isFinite(still);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const calm = { matches: motion.matches };

// ---- flower colour -------------------------------------

const NAMED = {
  'soft pink': '#f08cab',
  red: '#d8203a',
  peach: '#f5a27c',
  yellow: '#f0c23c',
  white: '#efe6df',
  lilac: '#c3a0e0',
  purple: '#8a4fb5',
};

function readColor(name) {
  const g = document.createElement('canvas').getContext('2d');
  g.fillStyle = NAMED['soft pink'];
  g.fillStyle = NAMED[String(name).trim().toLowerCase()] || name;
  g.fillRect(0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3)
    .map((c) => c / 255);
}

// The roses are photographed in soft pink. Another colour is reached by
// turning the hue around the grey axis and changing how vivid it is.
function roseLook(rgb) {
  const polar = ([r, g, b]) => {
    const x = r - (g + b) / 2;
    const y = (g - b) * Math.sqrt(0.75);
    return { angle: Math.atan2(y, x), vivid: Math.hypot(x, y), grey: (r + g + b) / 3 };
  };
  const from = polar(readColor('soft pink'));
  const to = polar(rgb);
  const angle = to.angle - from.angle;
  const k = clamp(to.vivid / from.vivid, 0, 1.75);
  const c = Math.cos(angle) * k;
  const s = Math.sin(angle) * k;
  // rows of: grey + (turned colour part)
  const row = (i) => [0, 1, 2].map((j) => {
    const same = i === j ? 1 : 0;
    const side = [[0, -1, 1], [1, 0, -1], [-1, 1, 0]][i][j] / Math.sqrt(3);
    return 1 / 3 + (same - 1 / 3) * c + side * s;
  });
  const m = [row(0), row(1), row(2)];
  return {
    matrix: [0, 1, 2].flatMap((j) => [m[0][j], m[1][j], m[2][j]]),
    gain: clamp((to.grey / from.grey) ** 0.8, 0.45, 1.25),
  };
}

// ---- texts ---------------------------------------------

function showTexts() {
  const lines = (root, list, tag) => {
    root.replaceChildren(...list.map((text) => {
      const line = document.createElement(tag);
      line.textContent = text;
      return line;
    }));
  };
  const title = [].concat(CONFIG.TITLE || []).filter(Boolean);
  lines($('title'), title, 'span');
  $('subtitle').textContent = CONFIG.SUBTITLE || '';
  $('heading').hidden = !title.length && !CONFIG.SUBTITLE;
  const notes = [].concat(CONFIG.NOTES || []).slice(0, 4);
  $('notes').replaceChildren(...notes.map((words) => {
    const note = document.createElement('p');
    lines(note, [].concat(words), 'span');
    return note;
  }));
  $('message').textContent = CONFIG.MESSAGE || '';
  $('message').hidden = !CONFIG.MESSAGE;
  $('poster').classList.toggle('with-message', Boolean(CONFIG.MESSAGE));
}

// ---- timeline ------------------------------------------

let renderer = null;
let time = 0;                // build clock, restarts on replay
let clock = 0;               // never restarts
let step = 0;
let last = 0;
let request = 0;
let loaded = false;

const drag = {
  id: null, x: 0, y: 0, moved: 0, yaw: 0, pitch: 0, speed: 0,
};

function pose() {
  const settle = 1 - smooth(0, FINISHED + 0.5, time);
  const sway = calm.matches ? 0.12 : 1;
  const t = Math.max(0, time - FINISHED);
  const ramp = smooth(0, 3, t);
  const yaw = -0.16 * settle
    + SWAY * sway * ramp * Math.sin((t / SWAY_PERIOD) * Math.PI * 2);
  const pitch = 0.05 * settle
    + 0.022 * sway * ramp * Math.sin((t / SWAY_PERIOD) * Math.PI * 1.3);
  return {
    yaw: clamp(yaw + drag.yaw, -0.3, 0.3),
    pitch: clamp(pitch + drag.pitch, -0.2, 0.2),
  };
}

// Strong while building, later a short flicker every few seconds.
function glitch() {
  if (calm.matches) return 0;
  const building = 0.55 * (1 - smooth(3.6, 5.2, time)) * smooth(0.4, 1, time);
  if (!CONFIG.GLITCH || time < 7) return building;
  const t = (time - 7) % 7.3;
  return 0.8 * smooth(0, 0.05, t) * (1 - smooth(0.16, 0.42, t));
}

function render() {
  const formed = smooth(FINISHED - 0.4, FINISHED + 1.6, time);
  renderer.draw({
    ...pose(),
    time,
    clock,
    dt: step,
    glitch: glitch(),
    sway: calm.matches ? 0.1 : 1,
    drift: calm.matches ? 0 : formed,
  });
}

// Independent of WebGL: the texts also join the still picture.
function greet() {
  $('message').classList.toggle('shown', time >= MESSAGE_AT);
  $('poster').classList.toggle('shown', time >= 2.6);
}

function advance(dt) {
  time += dt;
  step = calm.matches ? 0 : dt;
  if (!calm.matches) clock += dt;
  if (drag.id === null) {
    // let go: coast a little, then ease back into the sway
    drag.speed *= Math.exp(-dt * 4);
    drag.yaw = clamp(drag.yaw + drag.speed * dt, -REACH, REACH);
    const pull = 1 - Math.exp(-dt * 1.5);
    drag.yaw -= drag.yaw * pull;
    drag.pitch -= drag.pitch * pull;
  }
}

function frame(now) {
  request = requestAnimationFrame(frame);
  const gap = (now - last) / 1000;
  last = now;
  advance(clamp(gap, 0, 0.1));
  greet();
  if (renderer) {
    render();
    watchSpeed(gap);
  }
}

function play() {
  cancelAnimationFrame(request);
  if (document.hidden || frozen || !loaded) return;
  last = performance.now();
  pace.skip = 20;
  request = requestAnimationFrame(frame);
}

function replay() {
  time = calm.matches ? FINISHED + 5 : 0;
  drag.yaw = drag.pitch = drag.speed = 0;
}

// ---- automatic quality ---------------------------------

const pace = {
  skip: 20, sum: 0, count: 0, before: 0, done: false, hitch: false,
};

// Too slow? Draw fewer pixels; undo it if that did not help.
function watchSpeed(gap) {
  if (pace.done) return;
  // a single long frame is a hitch, two in a row mean trouble
  const hitch = gap > 0.1;
  const ignore = hitch && !pace.hitch;
  pace.hitch = hitch;
  if (ignore || gap > 0.5) return;
  if (pace.skip > 0) {
    pace.skip--;
    return;
  }
  pace.sum += gap;
  if (++pace.count < 45) return;
  const mean = pace.sum / pace.count;
  pace.sum = pace.count = 0;
  // while things are flying, a steady 30 fps is good enough
  const limit = time < FINISHED + 1 ? 1 / 27 : 1 / 46;
  if (pace.before && mean > pace.before * 0.92) {
    renderer.quality /= 0.8;
    pace.done = true;
    layout();
  } else if (mean > limit && renderer.quality > 0.45) {
    // the build gets heavier as it goes on, so it is no fair reference
    pace.before = time < FINISHED + 1 ? 0 : mean;
    pace.skip = 10;
    renderer.quality *= 0.8;
    layout();
  } else {
    pace.before = 0;
  }
}

// ---- layout --------------------------------------------

function layout() {
  greet();
  const box = stage.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return;
  const dpr = clamp(window.devicePixelRatio || 1, 1, 3);
  const unit = renderer ? renderer.resize(box.width, box.height, dpr)
    : Math.min(box.height / 9.9, box.width / 4.5);
  // the texts are sized in the same units as the picture
  stage.style.setProperty('--u', `${unit.toFixed(2)}px`);
  const message = $('message');
  const room = message.hidden ? 0 : message.offsetHeight + 20;
  stage.style.setProperty('--m', `${room}px`);
  if (renderer) render();
}

// ---- input ---------------------------------------------

let tap = { at: -1e9, x: 0, y: 0 };

function listen() {
  stage.addEventListener('pointerdown', (e) => {
    if (drag.id !== null || e.button > 0) return;
    drag.id = e.pointerId;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.at = e.timeStamp;
    drag.moved = 0;
    drag.speed = 0;
    stage.setPointerCapture(e.pointerId);
    stage.classList.add('held');
  });
  stage.addEventListener('pointermove', (e) => {
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    const dt = Math.max(1, e.timeStamp - drag.at) / 1000;
    drag.x = e.clientX;
    drag.y = e.clientY;
    drag.at = e.timeStamp;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    drag.yaw = clamp(drag.yaw + dx * 0.0022, -REACH, REACH);
    drag.pitch = clamp(drag.pitch + dy * 0.0016, -REACH * 0.7, REACH * 0.7);
    drag.speed = clamp(
      drag.speed * 0.6 + ((dx * 0.0022) / dt) * 0.4, -1.5, 1.5);
  });
  const release = (e) => {
    if (e.pointerId !== drag.id) return;
    drag.id = null;
    stage.classList.remove('held');
    if (e.timeStamp - drag.at > 80) drag.speed = 0;
    if (e.type !== 'pointerup' || drag.moved > 12) return;
    const near = Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 40;
    if (e.timeStamp - tap.at < 350 && near) {
      tap.at = -1e9;
      replay();
    } else {
      tap = { at: e.timeStamp, x: e.clientX, y: e.clientY };
    }
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);

  // no page scroll, pinch or double-tap zoom while playing
  for (const name of ['touchmove', 'gesturestart', 'dblclick']) {
    document.addEventListener(name, (e) => e.preventDefault(),
      { passive: false });
  }

  document.addEventListener('visibilitychange', play);
  if (motion.addEventListener) {
    motion.addEventListener('change', (e) => {
      calm.matches = e.matches;
      replay();
    });
  }
  if (window.ResizeObserver) new ResizeObserver(layout).observe(stage);
  window.addEventListener('resize', layout);

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (renderer) showFallback(new Error('context lost'));
  });
  canvas.addEventListener('webglcontextrestored', () => {
    if (!renderer) return;
    try {
      renderer.build();
      canvas.hidden = false;
      $('fallback').hidden = true;
      layout();
    } catch (error) {
      renderer = null;
      showFallback(error);
    }
  });
}

function showFallback(error) {
  console.warn('Showing the still picture:', error.message);
  const image = $('fallback');
  image.src = './assets/fallback.jpg';
  image.hidden = false;
  canvas.hidden = true;
}

// ---- start ---------------------------------------------

async function picture(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  // weak devices get a picture with half the detail
  const small = navigator.deviceMemory && navigator.deviceMemory <= 2;
  if (!small || !window.createImageBitmap) return image;
  return createImageBitmap(image, {
    resizeWidth: image.width >> 1, resizeHeight: image.height >> 1,
    resizeQuality: 'high', premultiplyAlpha: 'premultiply',
  }).catch(() => image);
}

async function load() {
  const reply = await fetch('./assets/scene.json');
  if (!reply.ok) throw new Error(`scene.json: HTTP ${reply.status}`);
  const [scene, flowers, depth] = await Promise.all([
    reply.json(), picture('./assets/flowers.webp'), picture('./assets/depth.webp'),
  ]);
  return { scene, flowers, depth };
}

async function start() {
  showTexts();
  window.started = true;     // see the safety net in index.html
  if (calm.matches) time = FINISHED + 5;
  if (frozen) time = clock = Math.max(0, still);
  document.body.classList.toggle('frozen', frozen);
  listen();
  layout();
  try {
    // fail early, before anything is downloaded
    if (!window.WebGL2RenderingContext) throw new Error('WebGL2 is not available');
    renderer = new Renderer(canvas, await load(), roseLook(readColor(CONFIG.FLOWER_COLOR)));
  } catch (error) {
    renderer = null;
    showFallback(error);
  }
  loaded = true;
  document.body.classList.add('ready');
  layout();
  play();
}

start();
