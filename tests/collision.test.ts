/**
 * 水平移动碰撞单元测试：用可控的模拟高度场验证通过 / 阻挡 / 下坡放行 / 沿等高线滑动。
 */
import { describe, expect, it } from 'vitest';
import { FEEL_PRESETS, type ControlsConfig } from '../src/config/controls';
import { WORLD } from '../src/config/world';
import { resolveHorizontalMove } from '../src/player/collision';
import { createHeightField, type HeightField } from '../src/world/terrain/height';

const DEG = Math.PI / 180;
const cfg: ControlsConfig = FEEL_PRESETS.relaxed;

function makeField(h: (x: number, z: number) => number, slope: (x: number, z: number) => number): HeightField {
  return {
    seed: 1,
    sampleHeight: h,
    sampleSlope: slope,
    sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
  };
}

describe('水平移动碰撞 collision.ts', () => {
  const flat = makeField(() => 5, () => 0);

  it('零位移直接返回原位置与当前坡度', () => {
    const r = resolveHorizontalMove(1, 2, 0, 0, flat, cfg);
    expect(r).toEqual({ x: 1, z: 2, blocked: false, slopeRad: 0 });
  });

  it('平地：目标点直接到达', () => {
    const r = resolveHorizontalMove(0, 0, 0.5, -0.25, flat, cfg);
    expect(r.blocked).toBe(false);
    expect(r.x).toBeCloseTo(0.5, 12);
    expect(r.z).toBeCloseTo(-0.25, 12);
    expect(r.slopeRad).toBe(0);
  });

  it('可行走坡度内（≤ 上限）允许通过', () => {
    const slope = (cfg.maxSlopeRad * 0.8);
    const field = makeField((x) => x * Math.tan(slope), () => slope);
    const r = resolveHorizontalMove(0, 0, 1, 0, field, cfg);
    expect(r.blocked).toBe(false);
    expect(r.x).toBe(1);
    expect(r.slopeRad).toBeCloseTo(slope, 12);
  });

  it('下坡放行：目标坡度大于上限但比当前位置更缓也允许', () => {
    const steep = 70 * DEG;
    const gentler = 50 * DEG;
    const field = makeField((x) => x * Math.tan(steep), (x) => (x < 0.5 ? steep : gentler));
    const r = resolveHorizontalMove(0.4, 0, 0.2, 0, field, cfg);
    expect(r.blocked).toBe(false);
    expect(r.x).toBeCloseTo(0.6, 12);
    expect(r.slopeRad).toBeCloseTo(gentler, 12);
  });

  // 物理自洽的 60° 斜面：h = a·(x+z)，|∇h| = tan60°；陡带位于 x+z ∈ (1, 2)
  const steep = 60 * DEG;
  const gentle = 10 * DEG;
  const a = Math.tan(steep) / Math.SQRT2;
  const bandSlope = (x: number, z: number): number => {
    const s = x + z;
    return s > 1 && s < 2 ? steep : gentle;
  };
  const bandField = makeField((x, z) => a * (x + z), bandSlope);

  it('正对上坡（纯梯度方向）无法滑动：被阻挡，位置不变', () => {
    const r = resolveHorizontalMove(0, 0.2, 0.5, 0.5, bandField, cfg);
    expect(r.blocked).toBe(true);
    expect(r.x).toBe(0);
    expect(r.z).toBe(0.2);
    expect(r.slopeRad).toBeCloseTo(steep, 12);
  });

  it('沿等高线滑动成功：直行进入陡带时被重定向到等高线方向', () => {
    // 起点 (0,0.2) 在缓坡；目标 (0.2,1.0) 在陡带；等高线方向 c = (-1/√2, 1/√2)
    // along = d·c = 0.6/√2；滑动点 = 起点 + c·along ≈ (-0.4243, 0.6243)，仍处于缓坡
    const r = resolveHorizontalMove(0, 0.2, 0.2, 0.8, bandField, cfg);
    expect(r.blocked).toBe(false);
    expect(r.x).toBeCloseTo(-0.6 / 2, 6);
    expect(r.z).toBeCloseTo(0.2 + 0.6 / 2, 6);
    expect(r.slopeRad).toBeCloseTo(gentle, 12);
  });

  it('真实高度场：从原点朝四个方向小步移动均返回有限结果', () => {
    const h = createHeightField(WORLD.terrain);
    for (const [dx, dz] of [
      [0.05, 0],
      [-0.05, 0],
      [0, 0.05],
      [0, -0.05],
    ] as const) {
      const r = resolveHorizontalMove(0, 0, dx, dz, h, cfg);
      expect(Number.isFinite(r.x)).toBe(true);
      expect(Number.isFinite(r.z)).toBe(true);
      expect(Number.isFinite(r.slopeRad)).toBe(true);
      expect(Math.hypot(r.x, r.z)).toBeLessThanOrEqual(Math.hypot(dx, dz) + 1e-9);
    }
  });
});