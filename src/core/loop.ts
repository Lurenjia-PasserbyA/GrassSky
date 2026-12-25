/**
 * 固定时间步主循环。
 * 职责：rAF 驱动；逻辑以 fixedDt（1/60 s）固定步长推进；渲染每帧用累加器余量 alpha 插值；
 *       单帧最多追 maxStepsPerFrame 步，避免卡顿后的"死亡螺旋"。
 * 可注入 env 便于单元测试（Node 环境无需浏览器）。
 */

export type FixedStepFn = (fixedDtSec: number, tick: number) => void;
export type RenderFn = (alpha: number, frameDtSec: number) => void;

export interface LoopOptions {
  readonly fixedDt: number;
  readonly maxStepsPerFrame: number;
}

export interface LoopEnv {
  now(): number;
  requestFrame(cb: (t: number) => void): number;
  cancelFrame(id: number): void;
}

export const browserLoopEnv: LoopEnv = {
  now: () => performance.now(),
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (id) => cancelAnimationFrame(id),
};

export class GameLoop {
  private running = false;
  private rafId = 0;
  private lastMs = 0;
  private accSec = 0;
  private tick = 0;
  private frameCount = 0;

  constructor(
    private readonly opts: LoopOptions,
    private readonly step: FixedStepFn,
    private readonly render: RenderFn,
    private readonly env: LoopEnv = browserLoopEnv,
  ) {}

  get isRunning(): boolean {
    return this.running;
  }

  get ticks(): number {
    return this.tick;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastMs = this.env.now();
    this.accSec = 0;
    this.rafId = this.env.requestFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    this.env.cancelFrame(this.rafId);
  }

  private readonly frame = (tMs: number): void => {
    if (!this.running) return;
    let frameDtSec = (tMs - this.lastMs) / 1000;
    this.lastMs = tMs;
    if (!(frameDtSec >= 0)) frameDtSec = 0;
    if (frameDtSec > 0.25) frameDtSec = 0.25; // 切后台回来等大间隔直接钳制

    const { fixedDt, maxStepsPerFrame } = this.opts;
    this.accSec += frameDtSec;
    let steps = 0;
    while (this.accSec >= fixedDt && steps < maxStepsPerFrame) {
      this.step(fixedDt, this.tick);
      this.tick++;
      this.accSec -= fixedDt;
      steps++;
    }
    if (steps === maxStepsPerFrame) {
      // 丢掉追不上的部分，最多保留一步余量
      this.accSec = Math.min(this.accSec, fixedDt);
    }
    const alpha = Math.min(1, Math.max(0, this.accSec / fixedDt));
    this.render(alpha, frameDtSec);
    this.frameCount++;
    this.rafId = this.env.requestFrame(this.frame);
  };
}