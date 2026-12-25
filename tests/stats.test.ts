import { describe, expect, it } from 'vitest';
import { AUTO_DEGRADE } from '../src/config/quality';
import { StatsCollector } from '../src/debug/stats';
import type { FrameCounters } from '../src/utils/types';

const counters: FrameCounters = { drawCalls: 1, triangles: 2, instances: 0, resourceBytes: 0 };
const thresholds = { windowMs: AUTO_DEGRADE.windowMs, p95ThresholdMs: AUTO_DEGRADE.p95ThresholdMs, cooldownMs: AUTO_DEGRADE.cooldownMs };

describe('StatsCollector 持续慢帧检测（M4 自动降档触发源）', () => {
  it('P95 连续超过阈值达到 windowMs 后触发一次回调', () => {
    const s = new StatsCollector(60, thresholds);
    const triggers: number[] = [];
    s.onSustainedSlowP95((p95) => triggers.push(p95));
    // 50 ms/帧 连续 3 秒（> windowMs 2000）
    for (let t = 0; t < 3000; t += 50) s.recordFrame(50, counters);
    expect(triggers.length).toBe(1);
    expect(triggers[0]).toBeGreaterThan(thresholds.p95ThresholdMs);
  });

  it('冷却期内不会重复触发；冷却结束且仍慢时再次触发', () => {
    const s = new StatsCollector(60, thresholds);
    let count = 0;
    s.onSustainedSlowP95(() => count++);
    for (let t = 0; t < 3000; t += 50) s.recordFrame(50, counters);
    expect(count).toBe(1);
    // 再持续 4 秒：仍处于 5 秒冷却内（触发点后约 2.5 s），不应触发
    for (let t = 0; t < 2000; t += 50) s.recordFrame(50, counters);
    expect(count).toBe(1);
    // 冷却结束（5 s）+ 重新累计 2 s 慢帧 → 第二次触发
    for (let t = 0; t < 6000; t += 50) s.recordFrame(50, counters);
    expect(count).toBe(2);
  });

  it('快帧（低于阈值）永不触发', () => {
    const s = new StatsCollector(60, thresholds);
    let count = 0;
    s.onSustainedSlowP95(() => count++);
    for (let t = 0; t < 8000; t += 10) s.recordFrame(10, counters);
    expect(count).toBe(0);
  });

  it('未提供阈值时不做慢帧评估；取消订阅后不再回调', () => {
    const plain = new StatsCollector(60);
    let c1 = 0;
    plain.onSustainedSlowP95(() => c1++);
    for (let t = 0; t < 4000; t += 50) plain.recordFrame(50, counters);
    expect(c1).toBe(0);

    const s = new StatsCollector(60, thresholds);
    let c2 = 0;
    const unsub = s.onSustainedSlowP95(() => c2++);
    unsub();
    for (let t = 0; t < 4000; t += 50) s.recordFrame(50, counters);
    expect(c2).toBe(0);
  });

  it('snapshot 给出 FPS/分位数与最近一帧计数器', () => {
    const s = new StatsCollector(30, thresholds);
    for (let i = 0; i < 30; i++) s.recordFrame(16, { drawCalls: 7, triangles: 100, instances: 5, resourceBytes: 1024 });
    const snap = s.snapshot;
    expect(snap.fps).toBeCloseTo(1000 / 16, 3);
    expect(snap.p95Ms).toBeCloseTo(16, 5);
    expect(snap.counters.drawCalls).toBe(7);
    expect(snap.counters.resourceBytes).toBe(1024);
  });
});