/**
 * bytecode-loop: the game loop for browser games, without an engine.
 *
 * - Fixed timestep with an accumulator and interpolation: the same physics on a 30 Hz phone and a 144 Hz monitor.
 * - Frame pacing for phones: cap the frame rate (say 40) as a whole number of screen refreshes, so every frame has
 *   the same length and nothing judders.
 * - A background queue with a per-frame time budget: heavy work (building a level, generating terrain) runs in
 *   small slices with generators and `yield`, in the time the frame did not use.
 * - Small helpers every loop needs: frame-rate independent `damp`, `lerp`, `runSteps` for loading screens.
 *
 * Extracted from the loops of The Rage (https://bytecodestudio.company/the-rage) and Prisma
 * (https://bytecodestudio.company/prisma).
 *
 * Made by Bytecode Studio · https://bytecodestudio.company · MIT License
 */

// ------------------------------------------------------------------------------------------------ helpers
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Frame-rate independent smoothing: moves `a` toward `b` the same amount per second on any screen.
 * `k` is how fast (per second): after t seconds, e^(-k·t) of the distance is left.
 * Replaces the classic `x += (target - x) * 0.1`, which is faster on faster monitors.
 */
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));

/** `damp` for angles in radians: takes the short way around. */
export function dampAngle(a, b, k, dt) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * (1 - Math.exp(-k * dt));
}

/** The `k` for `damp` that matches the per-frame factor you tuned at some frame rate: dampFromFactor(0.1, 60) ≈ 6.32. */
export const dampFromFactor = (factor, fps = 60) => -Math.log(1 - factor) * fps;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Phones and tablets: coarse pointer without hover (`?touch=1` / `?touch=0` in the URL to force it). */
export function isMobile() {
  if (typeof window === 'undefined') return false;
  const q = new URLSearchParams(window.location.search).get('touch');
  if (q === '1') return true;
  if (q === '0') return false;
  return !!window.matchMedia?.('(pointer: coarse)').matches && !window.matchMedia?.('(hover: hover)').matches;
}

// ------------------------------------------------------------------------------------------------ fixed step
/**
 * Fixed timestep accumulator (pure, no DOM). Feed it the real time of each frame; it tells you how many fixed
 * steps to simulate and how far you are into the next one (`alpha`, 0..1) for interpolation.
 */
export class FixedStep {
  /**
   * @param {object} [o]
   * @param {number} [o.step=1/60] simulation step in seconds
   * @param {number} [o.maxSteps=5] most steps per frame: past it, time is dropped (slow motion instead of the spiral of death)
   * @param {number} [o.maxFrame=0.25] a frame longer than this counts as this (tab in the background, debugger)
   */
  constructor({ step = 1 / 60, maxSteps = 5, maxFrame = 0.25 } = {}) {
    this.step = step;
    this.maxSteps = maxSteps;
    this.maxFrame = maxFrame;
    this.acc = 0;
    this.alpha = 0;
    /** Seconds dropped since the start because of maxSteps (a sign the simulation is too heavy). */
    this.dropped = 0;
  }

  /** Adds `dt` seconds and returns how many steps to run now (0..maxSteps). */
  advance(dt) {
    let d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (d > this.maxFrame) d = this.maxFrame;
    this.acc += d;
    // tiny tolerance: 60 steps in exactly 1 s must not lose one to rounding
    const limit = this.step - 1e-9;
    let n = 0;
    while (this.acc >= limit && n < this.maxSteps) {
      this.acc -= this.step;
      n++;
    }
    if (n === this.maxSteps && this.acc >= limit) {
      this.dropped += this.acc;
      this.acc = 0;
    }
    if (this.acc < 0) this.acc = 0;
    this.alpha = Math.min(1, this.acc / this.step);
    return n;
  }

  /** Forget the pending time (after a pause, so the paused time does not run at once). */
  reset() {
    this.acc = 0;
    this.alpha = 0;
  }
}

// ------------------------------------------------------------------------------------------------ pacing
/**
 * Frame pacing by screen refreshes (pure, no DOM). Measures the refresh interval from requestAnimationFrame
 * timestamps (median of the last 40) and lets a frame through only when a whole number of refreshes has passed,
 * so a 40 fps cap gives 40 on a 120 Hz screen and 30 on 60 Hz and 90 Hz, always with equal frames.
 *
 * A plain `if (t - last < 1000 / 30) skip` judders: refresh timestamps jitter, two 60 Hz frames sometimes add up to
 * 33.2 ms, the frame gets skipped and that one frame lasts 50 ms.
 */
export class Pacer {
  /** @param {number|null} maxFps cap, or null for no cap */
  constructor(maxFps = null) {
    this.maxFps = maxFps;
    /** Screen refresh interval (ms), measured. */
    this.vsyncMs = 1000 / 60;
    this._ring = [];
    this._last = null;
    this._lastDraw = -Infinity;
  }

  /** Screen refresh rate (Hz), measured. */
  get hz() {
    return 1000 / this.vsyncMs;
  }

  /** How many refreshes each drawn frame lasts with the current cap. */
  get every() {
    if (!this.maxFps) return 1;
    return Math.max(1, Math.ceil(1000 / this.vsyncMs / this.maxFps - 0.05));
  }

  /** Call with every requestAnimationFrame timestamp; true when this frame should run. */
  shouldDraw(t) {
    if (this._last !== null) {
      const d = t - this._last;
      if (d > 4 && d < 50) this._ring.push(d);
      if (this._ring.length >= 40) {
        this._ring.sort((a, b) => a - b);
        this.vsyncMs = this._ring[20];
        this._ring.length = 0;
      }
    }
    this._last = t;
    if (this.maxFps) {
      const vs = this.vsyncMs;
      // half a refresh of slack: normal jitter never reaches it
      if (t - this._lastDraw < this.every * vs - vs * 0.5) return false;
    }
    this._lastDraw = t;
    return true;
  }
}

// ------------------------------------------------------------------------------------------------ background queue
/**
 * Work queue with a time budget. Add plain functions, generator functions or generators; `run(ms)` executes as much
 * as fits in `ms`, one `yield` at a time. A generator can yield a string to name the step it just finished
 * ('floor 2'), and the queue reports the longest step of each run: when a frame hitches, you know who did it.
 */
export class TaskQueue {
  constructor({ clock = now } = {}) {
    this.clock = clock;
    this._items = [];
    this._cur = null;
    /** Longest single step of the last run: { name, ms }. */
    this.longest = { name: '', ms: 0 };
  }

  /** Pending tasks (including the one in progress). */
  get size() {
    return this._items.length + (this._cur ? 1 : 0);
  }

  /**
   * Queue a task. Returns a promise that resolves with the task's return value when it finishes.
   * @param {Function|Iterator} task function, generator function or generator
   * @param {string} [name] label for `longest`
   */
  add(task, name = task?.name || 'task') {
    return new Promise((resolve, reject) => this._items.push({ task, name, resolve, reject }));
  }

  /** Drop everything that has not finished (the promises reject with an AbortError). */
  clear() {
    const all = this._cur ? [this._cur, ...this._items] : this._items;
    for (const it of all) it.reject(Object.assign(new Error('task cancelled'), { name: 'AbortError' }));
    this._items = [];
    this._cur = null;
  }

  /** Run tasks for up to `budgetMs`. Always makes progress on at least one step. Returns ms spent. */
  run(budgetMs) {
    const t0 = this.clock();
    this.longest = { name: '', ms: 0 };
    let first = true;
    while ((this._cur || this._items.length) && (first || this.clock() - t0 < budgetMs)) {
      first = false;
      const ts = this.clock();
      const it = this._cur || this._items.shift();
      let label = it.name;
      try {
        if (it.iter) {
          const r = it.iter.next();
          if (typeof r.value === 'string') label += ' · ' + r.value;
          if (r.done) {
            this._cur = null;
            it.resolve(r.value);
          }
        } else {
          const r = typeof it.task === 'function' ? it.task() : it.task;
          if (r && typeof r.next === 'function') this._cur = { ...it, iter: r };
          else it.resolve(r);
        }
      } catch (err) {
        // a task that throws is dropped and its promise rejects; the queue keeps going
        if (this._cur === it) this._cur = null;
        it.reject(err);
      }
      const ms = this.clock() - ts;
      if (ms > this.longest.ms) this.longest = { name: label, ms };
    }
    return this.clock() - t0;
  }
}

/**
 * Run a generator in slices of `sliceMs`, giving the browser a turn between slices (so a loading bar can paint).
 * Yield strings to report progress through `onStep`.
 */
export async function runSteps(gen, { sliceMs = 40, onStep = null } = {}) {
  const it = typeof gen === 'function' ? gen() : gen;
  for (;;) {
    const t0 = now();
    while (now() - t0 < sliceMs) {
      const r = it.next();
      if (r.done) return r.value;
      if (onStep && r.value !== undefined) onStep(r.value);
    }
    await new Promise((res) => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(() => res()) : setTimeout(res, 0)));
  }
}

// ------------------------------------------------------------------------------------------------ the loop
const DEFAULTS = {
  update: null,
  render: null,
  step: 1 / 60,
  maxSteps: 5,
  maxDt: 0.25,
  maxFps: null,
  maxFpsMobile: null,
  budget: { targetMs: 14, minMs: 0.6, maxMs: 4 },
  pauseWhenHidden: true,
  raf: null,
  caf: null,
  clock: null,
};

/**
 * The loop. Calls `update(dt)` with a fixed dt (or the real, capped dt with `step: null`), then `render(alpha, dt)`,
 * then spends what is left of the frame on the background queue.
 */
export class Loop {
  constructor(options = {}) {
    const o = { ...DEFAULTS, ...options, budget: { ...DEFAULTS.budget, ...(options.budget || {}) } };
    if (typeof o.update !== 'function' && typeof o.render !== 'function') throw new Error('bytecode-loop: pass update(dt) and/or render(alpha)');
    this.o = o;
    this.clock = o.clock || now;
    this._raf = o.raf || (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame.bind(globalThis) : null);
    this._caf = o.caf || (typeof cancelAnimationFrame !== 'undefined' ? cancelAnimationFrame.bind(globalThis) : () => {});
    this.fixed = o.step ? new FixedStep({ step: o.step, maxSteps: o.maxSteps, maxFrame: o.maxDt }) : null;
    this.pacer = new Pacer(o.maxFpsMobile && isMobile() ? o.maxFpsMobile : o.maxFps);
    this.queue = new TaskQueue({ clock: this.clock });
    this.running = false;
    this.paused = false;
    /** Live numbers: fps (frames drawn per second), hz (screen), workMs (update + render of the last frame), steps, budgetMs. */
    this.stats = { fps: 0, hz: 60, workMs: 0, steps: 0, budgetMs: o.budget.maxMs, queued: 0, longest: { name: '', ms: 0 } };
    this._id = 0;
    this._last = null;
    this._count = 0;
    this._countT = 0;
    this._frame = (t) => this.frame(t);
    this._vis = () => {
      if (document.visibilityState === 'visible') this._last = null;
    };
  }

  /** Current frame cap (null: none). */
  get maxFps() {
    return this.pacer.maxFps;
  }
  set maxFps(v) {
    this.pacer.maxFps = v || null;
  }

  start() {
    if (this.running) return this;
    if (!this._raf) throw new Error('bytecode-loop: no requestAnimationFrame here (pass raf in the options)');
    this.running = true;
    this._last = null;
    if (this.o.pauseWhenHidden && typeof document !== 'undefined') document.addEventListener('visibilitychange', this._vis);
    this._id = this._raf(this._frame);
    return this;
  }

  stop() {
    this.running = false;
    this._caf(this._id);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._vis);
    return this;
  }

  /** Stop simulating (render keeps running, for menus). */
  pause() {
    this.paused = true;
    return this;
  }

  /** Resume without running the paused time at once. */
  resume() {
    this.paused = false;
    this.fixed?.reset();
    this._last = null;
    return this;
  }

  /** Queue heavy work to run in the time frames leave free. See TaskQueue.add. */
  background(task, name) {
    return this.queue.add(task, name);
  }

  /** One frame. Called by requestAnimationFrame; call it yourself only with your own scheduler. */
  frame(t) {
    if (!this.running) return;
    this._id = this._raf(this._frame);
    if (!this.pacer.shouldDraw(t)) return;

    const s = this.stats;
    s.hz = this.pacer.hz;
    const dt = this._last === null ? 0 : Math.min(this.o.maxDt, Math.max(0, (t - this._last) / 1000));
    this._last = t;
    // frames drawn per second, counted over half-second windows
    this._count++;
    if (t - this._countT >= 500) {
      s.fps = (this._count * 1000) / (t - this._countT || 1);
      this._count = 0;
      this._countT = t;
    }

    const w0 = this.clock();
    let steps = 0;
    if (!this.paused && this.o.update) {
      if (this.fixed) {
        steps = this.fixed.advance(dt);
        for (let i = 0; i < steps; i++) this.o.update(this.fixed.step);
      } else if (dt > 0) {
        steps = 1;
        this.o.update(dt);
      }
    }
    const alpha = this.fixed && !this.paused ? this.fixed.alpha : 1;
    this.o.render?.(alpha, dt);
    s.workMs = this.clock() - w0;
    s.steps = steps;

    // what this frame left free goes to the background queue
    const b = this.o.budget;
    s.budgetMs = clamp(b.targetMs - s.workMs, b.minMs, b.maxMs);
    if (this.queue.size) {
      this.queue.run(s.budgetMs);
      s.longest = this.queue.longest;
    }
    s.queued = this.queue.size;
  }
}

/** Shortcut: `createLoop({ update, render, ... }).start()`. */
export const createLoop = (options) => new Loop(options);
