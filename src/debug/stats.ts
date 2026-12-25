/**
 * 性能统计采集（环形缓冲，避免每帧分配）。
 * 职责：记录帧时间，产出 fps / 平均 / P50 / P95 / P99；保存最近一帧的渲染计数；
 *       提供"持续低速"回调（onSustainedSlowP95），供 M4 自动降档使用。
 */
import type { FrameCounters } from '../utils/types';

export interface StatsSnapshot {
  fps: number;
  avgMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  counters: FrameCounters;
}

export interface SlowThresholds {
  /** 评估周期（毫秒，固定 500） */
  readonly windowMs: number;
  /** P95 超过该阈值（毫秒）视为慢帧 */
  readonly p95ThresholdMs: number;
  /** 触发后的冷却时间（毫秒） */
  readonly cooldownMs: number;
}

const EVAL_INTERVAL_MS = 500;

export class StatsCollector {
  private readonly buf: Float32Array;
  private readonly scratch: Float32Array;
  private head = 0;
  private count = 0;
  private lastCounters: FrameCounters = { drawCalls: 0, triangles: 0, instances: 0, resourceBytes: 0 };
  private readonly snap: StatsSnapshot = {
    fps: 0,
    avgMs: 0,
    p50Ms: 0,
    p95Ms: 0,
    p99Ms: 0,
    counters: this.lastCounters,
  };
  private totalFrames = 0;
  private readonly slowListeners = new Set<(p95Ms: number) => void>();
  private evalTimerMs = 0;
  private slowStreakMs = 0;
  private cooldownMs = 0;

  constructor(
    capacity = 600,
    private readonly thresholds?: SlowThresholds,
  ) {
    this.buf = new Float32Array(Math.max(10, capacity));
    this.scratch = new Float32Array(this.buf.length);
  }

  get frames(): number {
    return this.totalFrames;
  }

  recordFrame(frameMs: number, counters: Readonly<FrameCounters>): void {
    if (Number.isFinite(frameMs) && frameMs > 0) {
      this.buf[this.head] = frameMs;
      this.head = (this.head + 1) % this.buf.length;
      if (this.count < this.buf.length) this.count++;
    }
    this.lastCounters = {
      drawCalls: counters.drawCalls,
      triangles: counters.triangles,
      instances: counters.instances,
      resourceBytes: counters.resourceBytes,
    };
    this.totalFrames++;

    const th = this.thresholds;
    if (!th) return;
    if (this.cooldownMs > 0) {
      this.cooldownMs -= frameMs;
      this.slowStreakMs = 0;
      return;
    }
    this.evalTimerMs += frameMs;
    if (this.evalTimerMs < EVAL_INTERVAL_MS) return;
    this.evalTimerMs = 0;
    const p95 = this.computePercentile(0.95);
    if (p95 > th.p95ThresholdMs) {
      this.slowStreakMs += EVAL_INTERVAL_MS;
      if (this.slowStreakMs >= th.windowMs) {
        this.slowStreakMs = 0;
        this.cooldownMs = th.cooldownMs;
        for (const fn of this.slowListeners) fn(p95);
      }
    } else {
      this.slowStreakMs = 0;
    }
  }

  /** 持续低速（P95 连续超过阈值 windowMs 毫秒）时回调；返回取消订阅 */
  onSustainedSlowP95(fn: (p95Ms: number) => void): () => void {
    this.slowListeners.add(fn);
    return () => this.slowListeners.delete(fn);
  }

  /** 当前快照（原地复用对象；调用方不要长期持有） */
  get snapshot(): StatsSnapshot {
    const s = this.snap;
    const n = this.count;
    if (n === 0) {
      s.fps = 0;
      s.avgMs = 0;
      s.p50Ms = 0;
      s.p95Ms = 0;
      s.p99Ms = 0;
    } else {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += this.buf[i]!;
      const avg = sum / n;
      s.avgMs = avg;
      s.fps = avg > 0 ? 1000 / avg : 0;
      s.p50Ms = this.computePercentile(0.5);
      s.p95Ms = this.computePercentile(0.95);
      s.p99Ms = this.computePercentile(0.99);
    }
    s.counters = this.lastCounters;
    return s;
  }

  private computePercentile(p: number): number {
    const n = this.count;
    if (n === 0) return 0;
    const tmp = this.scratch.subarray(0, n);
    tmp.set(this.buf.subarray(0, n));
    tmp.sort();
    const idx = Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
    return tmp[idx]!;
  }
}