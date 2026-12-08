import { Loop, FixedStep, damp, lerp, isMobile } from '../src/bytecode-loop.js';

// ------------------------------------------------------------------ canvas
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const gcv = document.getElementById('frames');
const g = gcv.getContext('2d');
let W = 0;
let H = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  W = innerWidth;
  H = innerHeight;
  cv.width = W * dpr;
  cv.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const r = gcv.getBoundingClientRect();
  gcv.width = r.width * dpr;
  gcv.height = r.height * dpr;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

const C = { void: '#07070b', grafite: '#16161f', chumbo: '#262633', nevoa: '#9a98a8', osso: '#f4f1ea', faisca: '#05f5ff', rosa: '#ff2e7e', ambar: '#ffb22e', lima: '#b6ff3b' };

// ------------------------------------------------------------------ the world (16 × 9 units, y up)
const WW = 16;
const WH = 9;
const GRAVITY = -18;
const JUMP = 12; // every bounce starts at the same speed, so every jump should reach the same height
const ball = { x: 3, y: 0.5, vx: 4.3, vy: JUMP, px: 3, py: 0.5, top: 0 };
const slider = { x: 1, px: 1, dir: 1 };
let apex = 0; // last jump height
let apexRef = 0; // a full jump after the last settings change: the dashed line
let bounces = 0;
const recent = [];

function update(dt) {
  ball.px = ball.x;
  ball.py = ball.y;
  slider.px = slider.x;
  // semi-implicit Euler: velocity first, then position
  ball.vy += GRAVITY * dt;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.top = Math.max(ball.top, ball.y);
  if (ball.y < 0.5) {
    ball.y = 0.5;
    ball.vy = JUMP;
    apex = ball.top;
    ball.top = 0;
    if (++bounces === 2) apexRef = apex;
    if (bounces >= 2) recent.push(apex), recent.length > 8 && recent.shift();
  }
  if (ball.x < 0.5 || ball.x > WW - 0.5) {
    ball.vx = -ball.vx;
    ball.x = Math.min(WW - 0.5, Math.max(0.5, ball.x));
  }
  slider.x += 4 * slider.dir * dt;
  if (slider.x > WW - 1) (slider.x = WW - 1), (slider.dir = -1);
  if (slider.x < 1) (slider.x = 1), (slider.dir = 1);
}

// ------------------------------------------------------------------ the city (heavy work)
const city = [];
const busy = (ms) => {
  const end = performance.now() + ms;
  while (performance.now() < end);
};
function* buildCity() {
  city.length = 0;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) {
    busy(1.5); // pretend this is real geometry
    const w = 0.25 + rnd() * 0.5;
    const h = 0.6 + rnd() * rnd() * 4.2;
    const lit = [];
    for (let k = 0; k < 6; k++) lit.push(rnd() < 0.35);
    city.push({ x: (i / 160) * WW + rnd() * 0.1, w, h, lit, warm: rnd() < 0.7 });
    yield 'building ' + (i + 1);
  }
}

// ------------------------------------------------------------------ pointer + damp
const eye = { x: WW / 2, y: 6.5 };
const aim = { x: WW / 2, y: 6.5 };
let view = { s: 1, ox: 0, oy: 0 };
const toWorld = (px, py) => ({ x: (px - view.ox) / view.s, y: (view.oy - py) / view.s });
cv.addEventListener('pointermove', (e) => Object.assign(aim, toWorld(e.clientX, e.clientY)));
cv.addEventListener('pointerdown', (e) => Object.assign(aim, toWorld(e.clientX, e.clientY)));

// ------------------------------------------------------------------ state of the controls
const S = { step: 'fixed', interp: 'on', cap: isMobile() ? '40' : 'none', lag: '0' };
const frames = new Float32Array(150);
let fi = 0;

function render(alpha, dt) {
  // slow device
  if (S.lag === 'steady') busy(9);
  else if (S.lag === 'spikes' && Math.random() < 0.1) busy(70);

  frames[fi++ % frames.length] = dt * 1000;
  // damp: same speed on 30 Hz and 144 Hz
  eye.x = damp(eye.x, aim.x, 8, dt);
  eye.y = damp(eye.y, aim.y, 8, dt);

  const a = S.interp === 'on' ? alpha : 1;
  const bx = lerp(ball.px, ball.x, a);
  const by = lerp(ball.py, ball.y, a);
  const sx = lerp(slider.px, slider.x, a);

  // fit the world
  const s = Math.min(W / (WW + 1), (H - 40) / (WH + 1));
  view = { s, ox: (W - WW * s) / 2, oy: H / 2 + (WH * s) / 2 };
  const X = (x) => view.ox + x * s;
  const Y = (y) => view.oy - y * s;

  ctx.fillStyle = C.void;
  ctx.fillRect(0, 0, W, H);

  // grid
  ctx.strokeStyle = C.grafite;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= WW; x++) ctx.moveTo(X(x), Y(0)), ctx.lineTo(X(x), Y(WH));
  for (let y = 0; y <= WH; y++) ctx.moveTo(X(0), Y(y)), ctx.lineTo(X(WW), Y(y));
  ctx.stroke();

  // city
  for (const b of city) {
    ctx.fillStyle = C.grafite;
    ctx.fillRect(X(b.x), Y(b.h), b.w * s, b.h * s);
    ctx.fillStyle = b.warm ? C.ambar : C.faisca;
    for (let k = 0; k < b.lit.length; k++) {
      if (!b.lit[k]) continue;
      const wy = b.h - 0.3 - k * 0.55;
      if (wy < 0.2) break;
      ctx.fillRect(X(b.x + b.w * 0.35), Y(wy), Math.max(2, b.w * s * 0.3), Math.max(2, s * 0.12));
    }
  }

  // apex line
  ctx.strokeStyle = C.chumbo;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  if (apexRef) {
    ctx.moveTo(X(0), Y(apexRef + 0.5));
    ctx.lineTo(X(WW), Y(apexRef + 0.5));
    ctx.stroke();
    ctx.fillStyle = C.nevoa;
    ctx.font = '11px ui-monospace, Menlo, monospace';
    ctx.fillText('top of the ball, first jump', X(0.15), Y(apexRef + 0.6));
  }
  ctx.setLineDash([]);

  // ground
  ctx.fillStyle = C.chumbo;
  ctx.fillRect(X(0), Y(0), WW * s, 3);

  // slider (shows interpolation)
  ctx.fillStyle = C.lima;
  ctx.fillRect(X(sx) - s * 0.3, Y(8.2), s * 0.6, s * 0.35);

  // ball
  ctx.fillStyle = C.faisca;
  ctx.beginPath();
  ctx.arc(X(bx), Y(by), s * 0.5, 0, Math.PI * 2);
  ctx.fill();

  // eye
  ctx.strokeStyle = C.rosa;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(X(eye.x), Y(eye.y), s * 0.35, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = C.rosa;
  ctx.beginPath();
  ctx.arc(X(eye.x), Y(eye.y), s * 0.1, 0, Math.PI * 2);
  ctx.fill();

  drawGraph();
}

function drawGraph() {
  const w = gcv.clientWidth;
  const h = gcv.clientHeight;
  const max = 70;
  g.clearRect(0, 0, w, h);
  const yOf = (ms) => h - (Math.min(ms, max) / max) * h;
  g.strokeStyle = C.chumbo;
  g.fillStyle = C.nevoa;
  g.font = '10px ui-monospace, Menlo, monospace';
  for (const ms of [16.7, 33.3, 50]) {
    g.beginPath();
    g.moveTo(0, yOf(ms) + 0.5);
    g.lineTo(w, yOf(ms) + 0.5);
    g.stroke();
    g.fillText(ms.toFixed(0), w - 16, yOf(ms) - 2);
  }
  const n = frames.length;
  const bw = w / n;
  // the typical frame: anything well above it is a visible hitch
  const sorted = Array.from(frames).filter((v) => v > 0).sort((a, b) => a - b);
  const median = sorted[sorted.length >> 1] || 16.7;
  for (let i = 0; i < n; i++) {
    const v = frames[(fi + i) % n];
    if (!v) continue;
    g.fillStyle = v > median * 1.35 ? C.rosa : C.faisca;
    g.fillRect(i * bw, yOf(v), Math.max(1, bw - 1), h - yOf(v));
  }
}

// ------------------------------------------------------------------ the loop
const loop = new Loop({ update, render, maxFpsMobile: 40 }).start();
const pacerDraw = loop.pacer.shouldDraw.bind(loop.pacer);
let naiveLast = -Infinity;

function apply() {
  loop.fixed = S.step === 'variable' ? null : new FixedStep({ step: S.step === 'slow' ? 1 / 10 : 1 / 60 });
  if (S.cap === 'naive') {
    // what most loops do: skip a frame if less than 1000/30 ms passed. Timestamps jitter, so 16.6 + 16.6 = 33.2
    // gets skipped now and then, and that frame lasts 50 ms.
    loop.maxFps = null;
    loop.pacer.shouldDraw = (t) => {
      pacerDraw(t);
      if (t - naiveLast < 1000 / 30) return false;
      naiveLast = t;
      return true;
    };
  } else {
    loop.pacer.shouldDraw = pacerDraw;
    loop.maxFps = S.cap === 'none' ? null : +S.cap;
  }
  apex = apexRef = bounces = 0;
  recent.length = 0;
  for (const group of document.querySelectorAll('[data-group]')) {
    for (const b of group.querySelectorAll('button')) b.setAttribute('aria-pressed', String(S[group.dataset.group] === b.dataset.v));
  }
}

for (const group of document.querySelectorAll('[data-group]')) {
  group.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    S[group.dataset.group] = b.dataset.v;
    apply();
  });
}
document.getElementById('bg').onclick = () => {
  loop.queue.clear();
  loop.background(buildCity, 'city');
};
document.getElementById('sync').onclick = () => {
  loop.queue.clear();
  for (const _ of buildCity());
};
document.getElementById('clear').onclick = () => {
  loop.queue.clear();
  city.length = 0;
};
apply();
// small screens: the controls start folded, so the game is visible
if (matchMedia('(max-width: 560px), (max-height: 520px)').matches) document.getElementById('ctl').open = false;

// ------------------------------------------------------------------ numbers (4× per second is plenty)
const $ = (id) => document.getElementById(id);
setInterval(() => {
  const s = loop.stats;
  $('s-fps').textContent = s.fps.toFixed(0);
  $('s-hz').textContent = s.hz.toFixed(0) + ' Hz';
  $('s-steps').textContent = String(s.steps);
  $('s-work').textContent = s.workMs.toFixed(1) + ' ms';
  $('s-budget').textContent = s.budgetMs.toFixed(1) + ' ms';
  $('s-queue').textContent = s.queued ? s.queued + ' · ' + city.length + '/160' : '0';
  // jump height: the same every time with a fixed step; spread shows how much it varies
  const spread = recent.length ? Math.max(...recent) - Math.min(...recent) : 0;
  $('s-apex').textContent = recent.length ? apex.toFixed(3) + ' ±' + (spread / 2).toFixed(3) : '…';
  $('s-apex').style.color = spread > 0.0005 ? C.rosa : '';
  $('g-last').textContent = (frames[(fi - 1 + frames.length) % frames.length] || 0).toFixed(1);
}, 250);
