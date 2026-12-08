import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedStep, Pacer, TaskQueue, Loop, createLoop, runSteps,
  damp, dampAngle, dampFromFactor, lerp, clamp,
} from '../src/bytecode-loop.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

// ------------------------------------------------------------------ helpers
test('lerp, clamp', () => {
  assert.equal(lerp(0, 10, 0.25), 2.5);
  assert.equal(clamp(5, 0, 3), 3);
  assert.equal(clamp(-1, 0, 3), 0);
});

test('damp gives the same result at any frame rate', () => {
  const run = (fps) => {
    let x = 0;
    for (let i = 0; i < fps; i++) x = damp(x, 100, 5, 1 / fps);
    return x;
  };
  close(run(30), run(144), 1e-9);
  close(run(60), 100 * (1 - Math.exp(-5)), 1e-9);
});

test('dampFromFactor matches the per-frame factor at that fps', () => {
  const k = dampFromFactor(0.1, 60);
  close(k, 6.3216, 1e-3);
  close(damp(0, 1, k, 1 / 60), 0.1, 1e-12);
});

test('dampAngle takes the short way', () => {
  const a = dampAngle(Math.PI - 0.1, -Math.PI + 0.1, 1e9, 1);
  close(Math.cos(a), Math.cos(-Math.PI + 0.1), 1e-9);
  const half = dampAngle(3, -3, Math.log(2), 1); // half of the 0.28 rad gap, across ±π
  assert.ok(half > 3, 'went up through π, not down through 0');
});

// ------------------------------------------------------------------ fixed step
test('FixedStep: 60 steps per second at any frame rate', () => {
  for (const fps of [24, 30, 60, 75, 144, 240]) {
    const f = new FixedStep();
    let n = 0;
    for (let i = 0; i < fps; i++) n += f.advance(1 / fps);
    assert.ok(n === 60 || n === 59, `${fps} fps gave ${n} steps`);
  }
});

test('FixedStep: alpha is the leftover fraction', () => {
  const f = new FixedStep({ step: 0.1 });
  assert.equal(f.advance(0.25), 2);
  close(f.alpha, 0.5, 1e-9);
});

test('FixedStep: maxSteps drops time instead of spiralling', () => {
  const f = new FixedStep({ step: 0.01, maxSteps: 3, maxFrame: 1 });
  assert.equal(f.advance(0.1), 3);
  assert.equal(f.acc, 0);
  close(f.dropped, 0.07, 1e-9);
});

test('FixedStep: maxFrame caps a huge frame, bad input counts as zero', () => {
  const f = new FixedStep({ step: 0.1, maxSteps: 100, maxFrame: 0.25 });
  assert.equal(f.advance(10), 2);
  f.reset();
  assert.equal(f.advance(NaN), 0);
  assert.equal(f.advance(-1), 0);
  assert.equal(f.advance(Infinity), 0);
});

// ------------------------------------------------------------------ pacer
const feed = (p, hz, seconds, jitter = 0, start = 1000) => {
  const vs = 1000 / hz;
  let drawn = 0;
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const times = [];
  for (let i = 0; i < hz * seconds; i++) {
    const t = start + i * vs + rnd() * jitter;
    if (p.shouldDraw(t)) {
      drawn++;
      times.push(t);
    }
  }
  return { drawn, times };
};

test('Pacer: measures the screen rate', () => {
  for (const hz of [60, 90, 120, 144]) {
    const p = new Pacer();
    feed(p, hz, 1);
    close(p.hz, hz, 0.5);
  }
});

test('Pacer: a 40 cap is a whole number of refreshes', () => {
  const cases = { 60: 30, 90: 30, 120: 40, 144: 36 };
  for (const [hz, want] of Object.entries(cases)) {
    const p = new Pacer(40);
    feed(p, +hz, 1); // learn the rate
    const { drawn } = feed(p, +hz, 2, 0, 5000);
    close(drawn / 2, want, 1);
  }
});

test('Pacer: jitter does not make uneven frames', () => {
  const p = new Pacer(30);
  feed(p, 60, 1, 0.8);
  const { times } = feed(p, 60, 3, 0.8, 5000);
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const longest = Math.max(...gaps);
  assert.ok(longest < 36, `a frame lasted ${longest.toFixed(1)} ms`);
});

test('Pacer: no cap draws every refresh', () => {
  const p = new Pacer(null);
  assert.equal(feed(p, 120, 1).drawn, 120);
});

// ------------------------------------------------------------------ task queue
const fakeClock = () => {
  let t = 0;
  const clock = () => t;
  clock.tick = (ms) => (t += ms);
  return clock;
};

test('TaskQueue: runs generators one yield at a time within the budget', async () => {
  const clock = fakeClock();
  const q = new TaskQueue({ clock });
  const log = [];
  const done = q.add(function* build() {
    for (let i = 0; i < 5; i++) {
      clock.tick(1);
      log.push(i);
      yield 'piece ' + i;
    }
    return 'ok';
  });
  q.run(2.5); // starts the task, then 2 steps of 1 ms, then over budget
  assert.ok(log.length < 5);
  while (q.size) q.run(2.5);
  assert.deepEqual(log, [0, 1, 2, 3, 4]);
  assert.equal(await done, 'ok');
});

test('TaskQueue: always makes progress, names the longest step', () => {
  const clock = fakeClock();
  const q = new TaskQueue({ clock });
  q.add(function* house() {
    clock.tick(1);
    yield 'walls';
    clock.tick(9);
    yield 'roof';
  });
  q.run(0); // start
  q.run(0);
  q.run(0);
  assert.equal(q.longest.name, 'house · roof');
  assert.equal(q.longest.ms, 9);
});

test('TaskQueue: plain functions, errors and clear', async () => {
  const q = new TaskQueue();
  const a = q.add(() => 42);
  const b = q.add(() => {
    throw new Error('boom');
  });
  const c = q.add(function* () {
    yield;
    throw new Error('late');
  });
  const d = q.add(() => 'after');
  q.run(100);
  assert.equal(await a, 42);
  await assert.rejects(b, /boom/);
  await assert.rejects(c, /late/);
  assert.equal(await d, 'after');
  const e = q.add(function* () {
    yield;
    yield;
  });
  q.run(0);
  q.clear();
  await assert.rejects(e, { name: 'AbortError' });
  assert.equal(q.size, 0);
});

test('runSteps: runs to the end and reports steps', async () => {
  const seen = [];
  const r = await runSteps(function* () {
    for (let i = 0; i < 3; i++) yield 'step ' + i;
    return 'loaded';
  }, { onStep: (s) => seen.push(s) });
  assert.equal(r, 'loaded');
  assert.deepEqual(seen, ['step 0', 'step 1', 'step 2']);
});

// ------------------------------------------------------------------ loop
const fakeRaf = () => {
  let cb = null;
  const raf = (f) => ((cb = f), 1);
  raf.fire = (t) => {
    const f = cb;
    cb = null;
    f?.(t);
  };
  return raf;
};

test('Loop: fixed updates and interpolated renders', () => {
  const raf = fakeRaf();
  let updates = 0;
  const alphas = [];
  const loop = createLoop({
    update: (dt) => {
      close(dt, 1 / 60, 1e-12);
      updates++;
    },
    render: (a) => alphas.push(a),
    raf,
    caf: () => {},
    pauseWhenHidden: false,
  }).start();
  for (let i = 0; i <= 144; i++) raf.fire(i * (1000 / 144));
  assert.ok(updates >= 59 && updates <= 60, `${updates} updates`);
  assert.equal(alphas.length, 145);
  assert.ok(alphas.every((a) => a >= 0 && a <= 1));
  loop.stop();
  raf.fire(2000);
  assert.equal(alphas.length, 145, 'no frames after stop');
});

test('Loop: variable step with step null', () => {
  const raf = fakeRaf();
  const dts = [];
  createLoop({ update: (dt) => dts.push(dt), step: null, maxDt: 0.05, raf, caf: () => {}, pauseWhenHidden: false }).start();
  raf.fire(0);
  raf.fire(16);
  raf.fire(1016);
  close(dts[0], 0.016, 1e-12);
  assert.equal(dts[1], 0.05);
});

test('Loop: pause keeps rendering, resume does not catch up', () => {
  const raf = fakeRaf();
  let updates = 0;
  let renders = 0;
  const loop = new Loop({ update: () => updates++, render: () => renders++, raf, caf: () => {}, pauseWhenHidden: false }).start();
  raf.fire(0);
  raf.fire(100);
  const before = updates;
  loop.pause();
  raf.fire(200);
  raf.fire(300);
  assert.equal(updates, before);
  loop.resume();
  raf.fire(5000);
  assert.equal(updates, before, 'the paused time is forgotten');
  raf.fire(5000 + 1000 / 60);
  assert.equal(updates, before + 1);
  assert.equal(renders, 6);
});

test('Loop: background work runs in the time left', async () => {
  const raf = fakeRaf();
  const clock = fakeClock();
  const loop = new Loop({
    update: () => clock.tick(5),
    raf,
    caf: () => {},
    clock,
    budget: { targetMs: 14, minMs: 1, maxMs: 4 },
    pauseWhenHidden: false,
  }).start();
  let pieces = 0;
  const done = loop.background(function* () {
    for (let i = 0; i < 10; i++) {
      clock.tick(1);
      pieces++;
      yield;
    }
  });
  let t = 0;
  raf.fire(t);
  let frames = 0;
  while (loop.queue.size && frames < 50) {
    raf.fire((t += 1000 / 60));
    frames++;
    assert.ok(loop.stats.budgetMs <= 4);
  }
  await done;
  assert.equal(pieces, 10);
  assert.ok(frames >= 2, 'spread over frames');
});

test('Loop: requires update or render', () => {
  assert.throws(() => new Loop({}), /update/);
});
