# Changelog

## 1.0.0 (2026-12-09)

First public release, extracted from the game loops of [The Rage](https://bytecodestudio.company/the-rage) and
[Prisma](https://bytecodestudio.company/prisma).

- `createLoop` / `Loop`: fixed timestep with interpolation `alpha` (or a variable step), `maxSteps` and `maxDt`
  guards, pause / resume, tab switching without a jump, live `stats`.
- Frame cap in whole screen refreshes (`maxFps`, `maxFpsMobile`), with the refresh rate measured from
  `requestAnimationFrame`.
- Background queue with a per-frame time budget for functions and generators, reporting the slowest step.
- `FixedStep`, `Pacer` and `TaskQueue` usable on their own (no DOM).
- `runSteps` for loading screens; `damp`, `dampAngle`, `dampFromFactor`, `lerp`, `clamp`, `isMobile`.
- TypeScript types, unit tests (`node --test`), live demo and examples.
