<p align="center">
  <a href="https://bytecodestudio.company"><img src="assets/bytecode-logo.svg" alt="Bytecode Studio" height="48"></a>
</p>

<h1 align="center">bytecode-loop</h1>

<p align="center">
  <b>The game loop for browser games, without an engine.</b><br>
  Fixed timestep with interpolation, a frame cap for phones that does not judder,<br>
  and a background queue that does heavy work in the time each frame leaves free.
</p>

<p align="center">
  <a href="https://bytecode-studio.github.io/bytecode-loop/demo/"><b>Live demo</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#api">API</a> ·
  <a href="README.pt-BR.md">Português</a>
</p>

---

- **Same physics on every screen.** `update(dt)` always gets the same `dt` (1/60 s by default), on a 30 Hz phone and on a 240 Hz monitor. A jump reaches the same height everywhere.
- **Smooth anyway.** `render(alpha)` tells you how far you are between two updates, so you draw in between and motion stays fluid at any frame rate.
- **A frame cap that does not judder.** Capping phones at 40 fps saves battery and heat, but the usual `if (elapsed < 1000 / 40) skip` makes uneven frames. bytecode-loop measures the screen's refresh rate and only draws on whole refreshes: 40 fps on a 120 Hz screen, 30 on 60 Hz, every frame the same length.
- **Heavy work without hitches.** Queue a generator, `yield` between pieces, and the loop runs it in what is left of each frame's budget. The queue tells you which piece was the slowest.
- **The small things every loop needs.** Frame-rate independent `damp` (smoothing that does not speed up on fast monitors), `lerp`, `runSteps` for loading screens, pause, resume and tab switching that do not make the game jump.
- **Zero dependencies.** One ES module + TypeScript types. Works with canvas, three.js, Babylon, PixiJS or anything else that draws.
- **Extracted from real games.** The fixed step comes from [Prisma](https://bytecodestudio.company/prisma); the frame cap and the background queue from [The Rage](https://bytecodestudio.company/the-rage). Both are browser games by Bytecode Studio that run on desktop and mobile.

<p align="center">
  <a href="https://bytecode-studio.github.io/bytecode-loop/demo/"><img src="assets/demo.png" alt="bytecode-loop demo: a bouncing ball, a city built in the background, live loop numbers and a frame time graph" width="720"></a>
</p>

## Install

It is a single file. Pick one:

**Copy it** into your project: [`src/bytecode-loop.js`](src/bytecode-loop.js) (and [`src/bytecode-loop.d.ts`](src/bytecode-loop.d.ts) if you use TypeScript).

**CDN** (jsDelivr serves straight from this repo, pinned to a version):

```js
import { createLoop } from 'https://cdn.jsdelivr.net/gh/Bytecode-Studio/bytecode-loop@v1.0.0/src/bytecode-loop.js';
```

**npm from GitHub**:

```bash
npm install github:Bytecode-Studio/bytecode-loop#v1.0.0
```

```js
import { createLoop } from 'bytecode-loop';
```

## Quick start

```js
import { createLoop, lerp } from 'bytecode-loop';

const player = { x: 0, px: 0, vx: 120 };

const loop = createLoop({
  // simulation: always called with the same dt (1/60 s)
  update(dt) {
    player.px = player.x; // remember where it was
    player.x += player.vx * dt;
  },
  // drawing: alpha (0..1) is how far we are between the last two updates
  render(alpha) {
    draw(lerp(player.px, player.x, alpha));
  },
  maxFpsMobile: 40, // phones and tablets: 40 fps, or 30 on a 60 Hz screen
});

loop.start();
```

Heavy work goes to the background queue. Each `yield` is a point where the loop may stop and continue next frame:

```js
loop.background(function* buildCity() {
  for (const block of blocks) {
    buildGeometry(block); // a few ms each
    yield block.name;     // optional: names the step in loop.stats.longest
  }
});
```

A loading screen, where you want the work done as fast as possible but still want the bar to move:

```js
import { runSteps } from 'bytecode-loop';

await runSteps(loadLevel, {
  sliceMs: 40, // work 40 ms, let the browser paint, repeat
  onStep: (p) => (bar.style.width = p * 100 + '%'), // whatever your generator yields
});
```

More in [`examples/`](examples): [`minimal.html`](examples/minimal.html) and [`loading.html`](examples/loading.html).

## How it works

The long version, with the history of each piece in a real game, is on the Bytecode Studio devlog (in Portuguese): [**Um jogo sem motor pronto**](https://bytecodestudio.company/blog/sem-motor). The short version:

### Fixed step and accumulator

The screen decides how often you get a frame: 60, 90, 120, 144 times a second, or less when the device is busy. If the game moves things by `speed * frameTime`, everything works, until it does not: collisions are checked at different points, a jump peaks at a slightly different height, and a slow frame lets a bullet go through a wall.

So time goes into an accumulator, and the simulation consumes it in fixed slices:

```
accumulator += frameTime
while (accumulator >= STEP) { update(STEP); accumulator -= STEP }
alpha = accumulator / STEP
```

A 144 Hz monitor runs 0 or 1 updates per frame, a 30 Hz phone runs 2. Same physics.

Two limits keep it safe. `maxDt` (0.25 s): a frame longer than that (a tab coming back, a debugger pause) counts as 0.25 s, so the game does not try to simulate ten seconds at once. `maxSteps` (5): if the device cannot keep up, the leftover time is dropped and the game runs in slow motion instead of falling into the spiral of death, where each frame has more updates to run than the last.

### Interpolation

With a fixed step, the screen is usually between two updates. Drawing the last update as is makes motion stutter on screens that are not a multiple of 60 Hz. `alpha` is how far you are into the next step: draw at `lerp(previous, current, alpha)`. The demo has a 1/10 s step so you can see the difference by turning interpolation off.

### Frame cap in whole refreshes

The screen only shows a new image at its refresh. If you skip frames with a timer, the frames you keep do not land on an even pattern: two 60 Hz refreshes measure 33.2 ms, less than 1000/30, so the frame is skipped and that one lasts 50 ms. The game feels choppy at "30 fps".

bytecode-loop measures the refresh interval (the median of the last 40 `requestAnimationFrame` intervals), turns the cap into a whole number of refreshes (`ceil(hz / maxFps)`) and accepts a frame when that many refreshes have passed, with half a refresh of slack for jitter. Try the `30 naive` button in the demo and look at the graph.

### Background budget

Each frame, after `update` and `render`, the loop computes what is left: `clamp(14 ms − work, 0.6 ms, 4 ms)`. The background queue runs until that budget is used, one `yield` at a time, so a task made of small pieces never makes a frame late. A heavy frame still gives the queue 0.6 ms, so work always moves forward.

### damp instead of `x += (target - x) * 0.1`

The classic smoothing moves 10% per frame, so it is twice as fast at 120 fps as at 60. `damp(x, target, k, dt)` moves the same amount per second on any screen. To convert a factor you tuned by feel: `dampFromFactor(0.1, 60)` gives `k ≈ 6.32`.

## API

### `createLoop(options)` / `new Loop(options)`

| Option | Default | |
| --- | --- | --- |
| `update(dt)` | | Simulation. `dt` is `step` (or the real, capped frame time when `step` is `null`). |
| `render(alpha, dt)` | | Drawing. `alpha` 0..1 for interpolation (1 with a variable step or while paused); `dt` is the real frame time, capped by `maxDt`. |
| `step` | `1/60` | Fixed step in seconds. `null` for a variable step. |
| `maxSteps` | `5` | Most updates in one frame. |
| `maxDt` | `0.25` | Longest frame counted, in seconds. |
| `maxFps` | `null` | Frame cap on every device. |
| `maxFpsMobile` | `null` | Frame cap only on phones and tablets (coarse pointer without hover). |
| `budget` | `{ targetMs: 14, minMs: 0.6, maxMs: 4 }` | Background budget: `clamp(targetMs − work, minMs, maxMs)`. |
| `pauseWhenHidden` | `true` | When the tab comes back, the hidden time is forgotten. |
| `raf`, `caf`, `clock` | browser | Your own scheduler and clock (tests, workers). |

At least one of `update` and `render` is required.

| Instance | |
| --- | --- |
| `start()`, `stop()` | Start or stop the loop. Both return the loop. |
| `pause()`, `resume()` | Stop simulating (render keeps running, for menus); resume without running the paused time. |
| `background(task, name?)` | Queue a function, generator function or generator. Returns a promise with its return value. |
| `maxFps` | Read or change the cap at any time (a settings menu, a battery saver). |
| `stats` | `{ fps, hz, workMs, steps, budgetMs, queued, longest: { name, ms } }`, updated every frame. |
| `fixed`, `pacer`, `queue` | The pieces below, if you need them directly. |
| `frame(t)` | One frame. Called by `requestAnimationFrame`; call it yourself only with your own scheduler. |

### Pieces

Each piece is pure (no DOM) and can be used on its own, for example in your own loop or on a server.

| | |
| --- | --- |
| `new FixedStep({ step, maxSteps, maxFrame })` | `advance(dt)` returns how many steps to run; then read `alpha`. `reset()` forgets pending time; `dropped` counts the seconds lost to `maxSteps`. |
| `new Pacer(maxFps)` | `shouldDraw(t)` with every `requestAnimationFrame` timestamp. `hz` and `vsyncMs` are the measured screen rate, `every` is how many refreshes each drawn frame lasts. |
| `new TaskQueue({ clock })` | `add(task, name?)`, `run(budgetMs)`, `clear()` (pending promises reject with an `AbortError`), `size`, `longest`. A task that throws rejects its promise and the queue keeps going. |
| `runSteps(gen, { sliceMs, onStep })` | Runs a generator to the end in slices, yielding to the browser between them. Resolves with the generator's return value. |

### Helpers

| | |
| --- | --- |
| `damp(a, b, k, dt)` | Moves `a` toward `b`, `k` per second, frame-rate independent. |
| `dampAngle(a, b, k, dt)` | Same for angles in radians, the short way around. |
| `dampFromFactor(factor, fps = 60)` | The `k` equivalent to a per-frame factor tuned at `fps`. |
| `lerp(a, b, t)`, `clamp(v, lo, hi)` | The usual. |
| `isMobile()` | Coarse pointer without hover. `?touch=1` or `?touch=0` in the URL forces it, to test on a desktop. |

## Tips

- **Keep `update` free of drawing, and `render` free of game rules.** `update` may run 0, 1 or 5 times in a frame.
- **Camera and effects that follow the player** go in `render`, with `damp` and the real `dt`: they are about how things look, not about the simulation.
- **Input**: read it in `update` (once per step) for anything that affects the game, so it behaves the same at any frame rate.
- **Make background pieces small.** A piece of 1 to 3 ms is fine; the queue can not cut a piece in the middle. `loop.stats.longest` tells you which one to split.
- **A battery saver** is one line: `loop.maxFps = 30`.

## Development

```bash
npm test                         # unit tests (node --test, Node 18+)
python3 -m http.server 8080      # then open http://localhost:8080/demo/ and /examples/
```

There is no build step: the file in `src/` is the file you ship.

Bug reports and pull requests are welcome. Please keep it dependency-free.

## Made by Bytecode Studio

bytecode-loop is made by [**Bytecode Studio**](https://bytecodestudio.company), an indie studio making games that run in the browser.

- **Play The Rage**, one of the games this loop came from: [the-rage.company/play](https://the-rage.company/play) · [about the game](https://bytecodestudio.company/the-rage)
- **Devlog**: [bytecodestudio.company/blog](https://bytecodestudio.company/blog)
- **Instagram**: [@bytecode.std](https://www.instagram.com/bytecode.std/)
- **Also from us**: [bytecode-touch](https://github.com/Bytecode-Studio/bytecode-touch), on-screen touch controls for browser games.

If you ship a game with it, we'd love to see it: open an issue or tag us.

## License

[MIT](LICENSE) © Bytecode Studio
