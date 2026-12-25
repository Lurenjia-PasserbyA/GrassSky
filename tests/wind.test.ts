import { describe, expect, it } from 'vitest';
import { WIND } from '../src/config/world';
import { WindSystem, type WindSample } from '../src/world/weather/wind';

describe('WindSystem（M2 全局风场）', () => {
  it('阵风与强度始终有界', () => {
    const w = new WindSystem(WIND, 7);
    for (let t = 0; t < 240; t += 0.25) {
      w.update(t);
      const s = w.state;
      expect(s.gust).toBeGreaterThanOrEqual(-1e-9);
      expect(s.gust).toBeLessThanOrEqual(WIND.gustAmp + 1e-9);
      expect(s.strength).toBeGreaterThanOrEqual(0);
      expect(s.strength).toBeLessThanOrEqual(1);
      expect(Number.isFinite(s.dirRad)).toBe(true);
    }
  });

  it('同一种子下完全确定', () => {
    const a = new WindSystem(WIND, 42);
    const b = new WindSystem(WIND, 42);
    for (let t = 0; t < 30; t += 1.3) {
      a.update(t);
      b.update(t);
      expect(a.state.dirRad).toBe(b.state.dirRad);
      expect(a.state.strength).toBe(b.state.strength);
      expect(a.state.gust).toBe(b.state.gust);
    }
  });

  it('阵风随时间有起伏（不是常量）', () => {
    const w = new WindSystem(WIND, 3);
    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t < 30; t += 0.5) {
      w.update(t);
      min = Math.min(min, w.state.gust);
      max = Math.max(max, w.state.gust);
    }
    expect(max - min).toBeGreaterThan(0.05);
  });

  it('风向在基准方向 ± turnRangeDeg 内缓慢摆动', () => {
    const w = new WindSystem(WIND, 9);
    const base = (WIND.baseDirDeg * Math.PI) / 180;
    const range = (WIND.turnRangeDeg * Math.PI) / 180 + 1e-6;
    for (let t = 0; t < 400; t += 2) {
      w.update(t);
      const d = w.state.dirRad - base;
      expect(Math.abs(d)).toBeLessThanOrEqual(range);
    }
  });

  it('sample(x,z) 存在空间相位差', () => {
    const w = new WindSystem(WIND, 5);
    w.update(1.5);
    const a: WindSample = { dirX: 0, dirZ: 0, strength: 0, gust: 0 };
    const b: WindSample = { dirX: 0, dirZ: 0, strength: 0, gust: 0 };
    w.sample(0, 0, a);
    w.sample(WIND.spatialWavelength * 0.5, 0, b);
    expect(Math.hypot(a.dirX, a.dirZ)).toBeCloseTo(1, 3);
    expect(Math.hypot(b.dirX, b.dirZ)).toBeCloseTo(1, 3);
    const diff = Math.abs(a.strength - b.strength) + Math.abs(a.gust - b.gust) + Math.abs(a.dirX - b.dirX);
    expect(diff).toBeGreaterThan(1e-4);
  });

  it('风强倍率置 0 时无风（strength=0，采样强度也为 0）', () => {
    const w = new WindSystem(WIND, 11);
    w.setStrengthScale(0);
    w.update(10);
    expect(w.state.strength).toBe(0);
    const out: WindSample = { dirX: 0, dirZ: 0, strength: 0, gust: 0 };
    w.sample(12, 34, out);
    expect(out.strength).toBe(0);
    expect(Number.isFinite(out.dirX)).toBe(true);
  });

  it('风强倍率线性放大强度并在上限截断', () => {
    const w1 = new WindSystem(WIND, 13);
    const w2 = new WindSystem(WIND, 13);
    w1.update(4.2);
    w2.setStrengthScale(2);
    w2.update(4.2);
    const s1 = w1.state.strength;
    const s2 = w2.state.strength;
    expect(s1).toBeGreaterThan(0);
    if (s1 * 2 <= 1) expect(s2).toBeCloseTo(s1 * 2, 6);
    else expect(s2).toBeCloseTo(1, 6);
  });
});