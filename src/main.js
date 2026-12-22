// main.js - timeline, input, layout and the code panel.

import { CONFIG } from './config.js';
import { growBouquet } from './bouquet.js';
import { Renderer } from './renderer.js';

const $ = (id) => document.getElementById(id);
const app = $('app');
const stage = $('stage');
const canvas = $('view');
const panel = $('panel');

const FINISHED = 5;          // seconds until the bouquet is complete
const MESSAGE_AT = 6;
const SWAY = 25 * (Math.PI / 180);
const SWAY_PERIOD = 9;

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
  red: '#d8303f',
  peach: '#f5a27c',
  yellow: '#f3c63c',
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

// One colour becomes a deep centre and a pale, creamy edge.
function petalLook(rgb) {
  const linear = (c) => c.map((x) => clamp(x, 0, 1) ** 2.2);
  const grey = rgb[0] * 0.3 + rgb[1] * 0.59 + rgb[2] * 0.11;
  const cream = [1, 0.94, 0.9];
  return {
    mid: linear(rgb),
    deep: linear(rgb.map((x) => (grey + (x - grey) * 1.35) * 0.84)),
    pale: linear(rgb.map((x, i) => x + (cream[i] - x) * 0.72)),
  };
}

// ---- texts ---------------------------------------------

function showTexts() {
  for (const [id, text] of [
    ['title', CONFIG.TITLE],
    ['message', CONFIG.MESSAGE],
  ]) {
    const value = String(text || '').trim();
    $(id).textContent = value;
    $(id).hidden = !value;
  }
}

// ---- code panel ----------------------------------------

const TOKEN = new RegExp([
  '(\\/\\/.*)',
  '(`[^`]*`|\'[^\']*\'|"[^"]*")',
  '\\b(const|let|for|of|if|else|return|function|class|new|this'
    + '|export|import|from|continue|constructor)\\b',
  '\\b(0x[\\da-f]+|\\d+(?:\\.\\d+)?(?:e-?\\d+)?)\\b',
  '([A-Za-z_$][\\w$]*)(?=\\()',
].join('|'), 'g');
const KINDS = ['', 'c', 's', 'k', 'n', 'f'];

// Split one line into [text, kind] pieces.
function tokens(line) {
  const out = [];
  let last = 0;
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > last) out.push([line.slice(last, m.index), '']);
    out.push([m[0], KINDS[m.findIndex((x, i) => i > 0 && x)]]);
    last = m.index + m[0].length;
  }
  if (last < line.length) out.push([line.slice(last), '']);
  return out;
}

class CodePanel {
  constructor(root, source) {
    this.root = root;
    this.lines = source.replace(/\r/g, '').trimEnd().split('\n');
    this.cursor = document.createElement('span');
    this.cursor.className = 'cursor';
    this.keep = 80;
    this.restart();
  }

  restart() {
    this.root.replaceChildren();
    this.row = -1;
    this.wait = 0.5;
    this.nextLine();
  }

  nextLine() {
    this.row++;
    if (this.row >= this.lines.length) return;
    const line = document.createElement('div');
    line.className = 'line';
    const number = document.createElement('i');
    number.textContent = this.row + 1;
    this.text = document.createElement('b');
    this.text.append(this.cursor);
    line.append(number, this.text);
    this.root.append(line);
    if (this.root.childElementCount > this.keep) {
      this.root.firstElementChild.remove();
    }
    this.queue = tokens(this.lines[this.row]);
    this.span = null;
    this.left = '';
  }

  // Type one character. Returns the pause after it.
  type() {
    if (this.row >= this.lines.length) {
      this.restart();
      return 0;
    }
    if (!this.left) {
      const piece = this.queue.shift();
      if (!piece) {
        const empty = !this.lines[this.row];
        this.nextLine();
        return this.row >= this.lines.length ? 6 : empty ? 0.02 : 0.045;
      }
      this.span = document.createElement('span');
      this.span.className = piece[1];
      this.text.insertBefore(this.span, this.cursor);
      this.left = piece[0];
      if (!this.left.trim()) {
        this.span.textContent = this.left;
        this.left = '';
        return 0.004;
      }
    }
    this.span.textContent += this.left[0];
    this.left = this.left.slice(1);
    return 0.005 + Math.random() * 0.007;
  }

  step(dt) {
    this.wait -= dt;
    for (let i = 0; this.wait <= 0 && i < 40; i++) this.wait += this.type();
    if (this.wait < 0) this.wait = 0;
  }

  // Show a finished page without any typing.
  fill(count) {
    for (let guard = 0; this.row < count && guard < 1e5; guard++) {
      this.type();
    }
  }
}

let code = null;

async function openPanel() {
  if (!CONFIG.SHOW_CODE_PANEL) return;
  panel.hidden = false;
  app.classList.add('with-panel');
  try {
    const reply = await fetch('./src/bouquet.js');
    if (!reply.ok) throw new Error(`HTTP ${reply.status}`);
    code = new CodePanel($('code'), await reply.text());
    if (calm.matches) code.fill(60);
    else if (frozen) code.fill(24);
  } catch (error) {
    // the bouquet is still fine without its source code
    console.warn('Code panel is off:', error.message);
    panel.hidden = true;
    app.classList.remove('with-panel');
    layout();
  }
}

// ---- timeline ------------------------------------------

let renderer = null;
let time = 0;                // build clock, restarts on replay
let clock = 0;               // never restarts
let last = 0;
let request = 0;

const drag = {
  id: null, x: 0, y: 0, moved: 0, yaw: 0, pitch: 0, speed: 0,
};

function pose() {
  const settle = 1 - smooth(0, FINISHED + 0.5, time);
  const sway = calm.matches ? 0.12 : 1;
  const t = Math.max(0, time - FINISHED);
  const ramp = smooth(0, 3, t);
  const yaw = -0.75 * settle
    + SWAY * sway * ramp * Math.sin((t / SWAY_PERIOD) * Math.PI * 2);
  return { yaw: yaw + drag.yaw, pitch: drag.pitch };
}

function render() {
  const formed = smooth(FINISHED - 0.4, FINISHED + 1.6, time);
  renderer.draw({
    ...pose(),
    time,
    clock,
    drift: calm.matches ? 0 : formed,
    beams: formed,
    twinkle: calm.matches ? 0.5 * formed : formed,
  });
}

// Independent of WebGL: the greeting also joins the still picture.
function greet() {
  $('message').classList.toggle('shown', time >= MESSAGE_AT);
}

function advance(dt) {
  time += dt;
  if (!calm.matches) clock += dt;
  if (drag.id === null) {
    // let go: coast a little, then ease back into the sway
    drag.speed *= Math.exp(-dt * 4);
    drag.yaw += drag.speed * dt;
    const pull = 1 - Math.exp(-dt * 1.5);
    drag.yaw -= drag.yaw * pull;
    drag.pitch -= drag.pitch * pull;
  }
  if (code && !calm.matches) code.step(dt);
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
  if (document.hidden || frozen) return;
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

// Too slow? Use fewer, larger tiles; undo it if that did not help.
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
  } else if (mean > limit && renderer.quality > 0.42) {
    pace.before = mean;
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
  if (!renderer) return;
  const box = stage.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return;
  const title = $('title');
  const message = $('message');
  renderer.pad.top = title.hidden ? 0
    : title.offsetTop + title.offsetHeight;
  renderer.pad.bottom = message.hidden ? 0
    : box.height - message.offsetTop + 6;
  const dpr = clamp(window.devicePixelRatio || 1, 1, 3);
  renderer.resize(box.width, box.height, dpr);
  render();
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
    drag.yaw += dx * 0.009;
    drag.pitch = clamp(drag.pitch + dy * 0.005, -0.4, 0.55);
    drag.speed = clamp(
      drag.speed * 0.6 + ((dx * 0.009) / dt) * 0.4, -6, 6);
  });
  const release = (e) => {
    if (e.pointerId !== drag.id) return;
    drag.id = null;
    stage.classList.remove('held');
    if (e.timeStamp - drag.at > 80) drag.speed = 0;
    // take the short way home after several full turns
    const turn = Math.PI * 2;
    drag.yaw -= Math.round(drag.yaw / turn) * turn;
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
      if (e.matches && code) code.fill(60);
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
  canvas.hidden = true;
  const image = $('fallback');
  image.src = './assets/fallback.png';
  image.hidden = false;
}

// ---- start ---------------------------------------------

function start() {
  showTexts();
  openPanel();
  if (calm.matches) time = clock = FINISHED + 5;
  if (frozen) time = clock = still;
  const look = petalLook(readColor(CONFIG.FLOWER_COLOR));
  try {
    const bouquet = growBouquet(look);
    renderer = new Renderer(canvas, bouquet,
      look.pale.map((x) => x ** (1 / 2.2)));
  } catch (error) {
    renderer = null;
    showFallback(error);
  }
  listen();
  layout();
  play();
  window.started = true;   // see the safety net in index.html
}

start();
