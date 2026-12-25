/**
 * 高度场单元测试：确定性、连续性、法线/坡度与梯度自洽、振幅合理。
 */
import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/config/world';
import { createHeightField, HEIGHT_DIFF_STEP } from '../src/world/terrain/height';

const h = createHeightField(WORLD.terrain);

describe('高度场 height.ts', () => {
  it('相同种子结果完全确定', () => {
    const a = createHeightField(WORLD.terrain);
    const b = createHeightField(WORLD.terrain);
    for (const [x, z] of [
      [0, 0],
      [123.4, -567.8],
      [-2100, 900],
    ] as const) {
      expect(a.sampleHeight(x, z)).toBe(b.sampleHeight(x, z));
    }
  });

  it('不同种子产生不同地形', () => {
    const other = createHeightField({ ...WORLD.terrain, seed: WORLD.terrain.seed + 1 });
    let diff = 0;
    for (let i = 0; i < 20; i++) {
      diff += Math.abs(h.sampleHeight(i * 37, i * 53) - other.sampleHeight(i * 37, i * 53));
    }
    expect(diff).toBeGreaterThan(1);
  });

  it('大范围采样均为有限值且振幅处于合理区间', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let z = -4000; z <= 4000; z += 197) {
      for (let x = -4000; x <= 4000; x += 211) {
        const v = h.sampleHeight(x, z);
        expect(Number.isFinite(v)).toBe(true);
        min = Math.min(min, v);
        max = Math.max(max, v);
      }
    }
    // 振幅预算：|base|+|ridge|+|hills|+|detail| ≤ 180+260+40+1.2
    expect(max - min).toBeGreaterThan(30);
    expect(Math.abs(min)).toBeLessThan(600);
    expect(Math.abs(max)).toBeLessThan(600);
  });

  it('高度函数连续：微小位移不会引起跳变', () => {
    for (let i = 0; i < 50; i++) {
      const x = i * 91.7 - 2000;
      const z = i * 57.3 + 300;
      const eps = 1e-3;
      const jump = Math.abs(h.sampleHeight(x + eps, z) - h.sampleHeight(x, z));
      expect(jump).toBeLessThan(0.05);
    }
  });

  it('法线为单位向量、朝上，且与坡度自洽', () => {
    for (let i = 0; i < 40; i++) {
      const x = i * 73.1 - 1200;
      const z = i * -41.9 + 800;
      const n = h.sampleNormal(x, z);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 6);
      expect(n.y).toBeGreaterThan(0);

      const slope = h.sampleSlope(x, z);
      expect(slope).toBeGreaterThanOrEqual(0);
      expect(slope).toBeLessThan(Math.PI / 2);
      const fromNormal = Math.atan2(Math.hypot(n.x, n.z), n.y);
      expect(slope).toBeCloseTo(fromNormal, 9);
    }
  });

  it('法线方向与高度中心差分一致', () => {
    const x = 321.5;
    const z = -654.25;
    const n = h.sampleNormal(x, z);
    const gx = (h.sampleHeight(x + HEIGHT_DIFF_STEP, z) - h.sampleHeight(x - HEIGHT_DIFF_STEP, z)) / (2 * HEIGHT_DIFF_STEP);
    const gz = (h.sampleHeight(x, z + HEIGHT_DIFF_STEP) - h.sampleHeight(x, z - HEIGHT_DIFF_STEP)) / (2 * HEIGHT_DIFF_STEP);
    expect(n.x / n.y).toBeCloseTo(-gx, 9);
    expect(n.z / n.y).toBeCloseTo(-gz, 9);
  });

  it('sampleNormal 支持写入复用对象', () => {
    const out = { x: 9, y: 9, z: 9 };
    const ret = h.sampleNormal(10, 20, out);
    expect(ret).toBe(out);
    expect(out.y).toBeGreaterThan(0);
  });

  it('seed 属性正确暴露', () => {
    expect(h.seed).toBe(WORLD.terrain.seed);
  });
});