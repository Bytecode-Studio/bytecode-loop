// Type definitions for bytecode-loop · Bytecode Studio · https://bytecodestudio.company · MIT

export function clamp(v: number, lo: number, hi: number): number;
export function lerp(a: number, b: number, t: number): number;
/** Frame-rate independent smoothing toward `b`; `k` per second. */
export function damp(a: number, b: number, k: number, dt: number): number;
/** `damp` for angles (radians), the short way around. */
export function dampAngle(a: number, b: number, k: number, dt: number): number;
/** The `k` for `damp` equivalent to a per-frame factor tuned at `fps`. */
export function dampFromFactor(factor: number, fps?: number): number;
/** Coarse pointer without hover; `?touch=1|0` forces it. */
export function isMobile(): boolean;

export interface FixedStepOptions {
  /** Simulation step in seconds. Default 1/60. */
  step?: number;
  /** Most steps per frame; past it, time is dropped. Default 5. */
  maxSteps?: number;
  /** Longest frame counted, in seconds. Default 0.25. */
  maxFrame?: number;
}

export class FixedStep {
  constructor(options?: FixedStepOptions);
  step: number;
  maxSteps: number;
  maxFrame: number;
  /** Time waiting for the next step, in seconds. */
  acc: number;
  /** How far into the next step (0..1), for interpolation. */
  alpha: number;
  /** Seconds dropped because of maxSteps. */
  dropped: number;
  /** Adds `dt` seconds and returns how many steps to run now. */
  advance(dt: number): number;
  reset(): void;
}

export class Pacer {
  constructor(maxFps?: number | null);
  maxFps: number | null;
  /** Measured screen refresh interval (ms). */
  vsyncMs: number;
  readonly hz: number;
  /** Refreshes per drawn frame with the current cap. */
  readonly every: number;
  /** Feed every requestAnimationFrame timestamp; true when this frame should run. */
  shouldDraw(t: number): boolean;
}

export type Task<T = unknown> = (() => T | Iterator<unknown, T, undefined>) | Iterator<unknown, T, undefined>;

export class TaskQueue {
  constructor(options?: { clock?: () => number });
  readonly size: number;
  /** Longest single step of the last run. */
  longest: { name: string; ms: number };
  add<T = unknown>(task: Task<T>, name?: string): Promise<T>;
  clear(): void;
  /** Runs tasks for up to `budgetMs` (at least one step). Returns ms spent. */
  run(budgetMs: number): number;
}

export function runSteps<T = unknown>(
  gen: Iterator<unknown, T, undefined> | (() => Iterator<unknown, T, undefined>),
  options?: { sliceMs?: number; onStep?: ((value: unknown) => void) | null },
): Promise<T>;

export interface LoopOptions {
  /** Simulation. Called with the fixed step (or the real dt with `step: null`). */
  update?: (dt: number) => void;
  /** Drawing. `alpha` (0..1) is how far between the last two updates; `dt` is the real frame time. */
  render?: (alpha: number, dt: number) => void;
  /** Fixed step in seconds, or null for a variable step. Default 1/60. */
  step?: number | null;
  /** Most updates per frame. Default 5. */
  maxSteps?: number;
  /** Longest frame counted, in seconds. Default 0.25. */
  maxDt?: number;
  /** Frame cap everywhere (null: screen rate). */
  maxFps?: number | null;
  /** Frame cap on phones and tablets only, e.g. 40. */
  maxFpsMobile?: number | null;
  /** Background budget per frame: clamp(targetMs − work, minMs, maxMs). Default { targetMs: 14, minMs: 0.6, maxMs: 4 }. */
  budget?: { targetMs?: number; minMs?: number; maxMs?: number };
  /** Forget the hidden time when the tab comes back. Default true. */
  pauseWhenHidden?: boolean;
  /** Custom scheduler (tests, workers). */
  raf?: (cb: (t: number) => void) => number;
  caf?: (id: number) => void;
  clock?: () => number;
}

export interface LoopStats {
  fps: number;
  hz: number;
  workMs: number;
  steps: number;
  budgetMs: number;
  queued: number;
  longest: { name: string; ms: number };
}

export class Loop {
  constructor(options: LoopOptions);
  readonly fixed: FixedStep | null;
  readonly pacer: Pacer;
  readonly queue: TaskQueue;
  readonly running: boolean;
  readonly paused: boolean;
  readonly stats: LoopStats;
  maxFps: number | null;
  start(): this;
  stop(): this;
  pause(): this;
  resume(): this;
  background<T = unknown>(task: Task<T>, name?: string): Promise<T>;
  frame(t: number): void;
}

export function createLoop(options: LoopOptions): Loop;
