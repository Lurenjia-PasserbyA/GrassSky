/**
 * 固定步长主循环单元测试：用可注入的假环境手动驱动帧回调。
 */
import { describe, expect, it } from 'vitest';
import { GameLoop, type LoopEnv } from '../src/core/loop';

interface FakeEnv extends LoopEnv {
  stepTo(tMs: number): void;
  pending(): number;
}

function createFakeEnv(): FakeEnv {
  let now = 0;
  let nextId = 1;
  const cbs = new Map<number, (t: number) => void>();
  return {
    now: () => now,
    requestFrame(cb) {
      const id = nextId++;
      cbs.set(id, cb);
      return id;
    },
    cancelFrame(id) {
      cbs.delete(id);
    },
    pending: () => cbs.size,
    stepTo(tMs: number) {
      now = tMs;
      for (const [id, cb] of [...cbs]) {
        cbs.delete(id);
        cb(tMs);
      }
    },
  };
}

describe('固定步长主循环 loop.ts', () => {
  it('按固定步长推进逻辑，渲染用 alpha 插值', () => {
    const env = createFakeEnv();
    const steps: number[] = [];
    const renders: Array<{ alpha: number; dt: number }> = [];
    const loop = new GameLoop({ fixedDt: 1 / 60, maxStepsPerFrame: 5 }, (dt, tick) => {
      expect(dt).toBeCloseTo(1 / 60, 12);
      steps.push(tick);
    }, (alpha, dt) => renders.push({ alpha, dt }), env);

    loop.start();
    expect(env.pending()).toBe(1);

    // 16ms < 16.67ms → 0 步，alpha ≈ 0.96
    env.stepTo(16);
    expect(steps.length).toBe(0);
    expect(renders.length).toBe(1);
    expect(renders[0]!.alpha).toBeCloseTo(16 / 1000 / (1 / 60), 6);
    expect(renders[0]!.dt).toBeCloseTo(0.016, 9);

    // 再推进 20ms，累计 36ms → 2 步
    env.stepTo(36);
    expect(steps.length).toBe(2);
    expect(steps).toEqual([0, 1]);
    expect(renders.length).toBe(2);

    // 之后每个 1000/60 ms 帧恰好 1 步
    let t = 36;
    for (let i = 0; i < 10; i++) {
      t += 1000 / 60;
      env.stepTo(t);
    }
    expect(steps.length).toBe(12);
    expect(loop.ticks).toBe(12);
  });

  it('单帧最多追 maxStepsPerFrame 步，丢弃积压避免死亡螺旋', () => {
    const env = createFakeEnv();
    let stepCount = 0;
    let lastAlpha = 1;
    new GameLoop({ fixedDt: 1 / 60, maxStepsPerFrame: 5 }, () => {
      stepCount++;
    }, (alpha) => {
      lastAlpha = alpha;
    }, env).start();

    // 卡顿 100ms ≈ 6 步，但只允许 5 步
    env.stepTo(100);
    expect(stepCount).toBe(5);
    expect(lastAlpha).toBeLessThanOrEqual(1);
    expect(lastAlpha).toBeGreaterThanOrEqual(0);

    // 积压已丢弃：卡顿后下一帧最多补 2 步（保留的 ≤1 步余量 + 本帧 1 步），随后恢复每帧 1 步
    env.stepTo(100 + 1000 / 60);
    const afterHitch = stepCount;
    expect(afterHitch).toBeGreaterThanOrEqual(6);
    expect(afterHitch).toBeLessThanOrEqual(7);
    let t = 100 + 1000 / 60;
    for (let i = 0; i < 10; i++) {
      t += 1000 / 60;
      env.stepTo(t);
    }
    // 10 帧标准间隔理论上 10 步（浮点累加可能少 1 步），不应多于 10 步
    const steady = stepCount - afterHitch;
    expect(steady).toBeGreaterThanOrEqual(9);
    expect(steady).toBeLessThanOrEqual(10);
  });

  it('超大帧间隔被钳制到 0.25 s 且不产生 NaN alpha', () => {
    const env = createFakeEnv();
    let stepCount = 0;
    let lastAlpha = Number.NaN;
    new GameLoop({ fixedDt: 1 / 60, maxStepsPerFrame: 5 }, () => {
      stepCount++;
    }, (alpha) => {
      lastAlpha = alpha;
    }, env).start();

    // 切后台 10 秒回来：dt 钳制为 0.25 s → 最多 5 步
    env.stepTo(10_000);
    expect(stepCount).toBe(5);
    expect(Number.isFinite(lastAlpha)).toBe(true);
    expect(lastAlpha).toBeGreaterThanOrEqual(0);
    expect(lastAlpha).toBeLessThanOrEqual(1);
  });

  it('时间戳倒退不会产生负步数或异常', () => {
    const env = createFakeEnv();
    let renders = 0;
    const loop = new GameLoop({ fixedDt: 1 / 60, maxStepsPerFrame: 5 }, () => undefined, () => {
      renders++;
    }, env);
    loop.start();
    env.stepTo(100);
    env.stepTo(50); // 倒退
    expect(loop.ticks).toBeGreaterThanOrEqual(0);
    expect(renders).toBe(2);
  });

  it('stop 后取消挂起的帧回调，重复 start 幂等', () => {
    const env = createFakeEnv();
    const loop = new GameLoop({ fixedDt: 1 / 60, maxStepsPerFrame: 5 }, () => undefined, () => undefined, env);
    loop.start();
    loop.start();
    expect(env.pending()).toBe(1);
    expect(loop.isRunning).toBe(true);
    loop.stop();
    expect(loop.isRunning).toBe(false);
    expect(env.pending()).toBe(0);
  });
});