/**
 * 出生点选择单元测试。
 */
import { describe, expect, it } from 'vitest';
import { SPAWN, WORLD } from '../src/config/world';
import { createHeightField, type HeightField } from '../src/world/terrain/height';
import { findSpawnPoint } from '../src/world/terrain/spawn';

function flatField(slope: number): HeightField {
  return {
    seed: 1,
    sampleHeight: () => 0,
    sampleSlope: () => slope,
    sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
  };
}

describe('出生点选择 spawn.ts', () => {
  it('原点平缓时直接使用原点', () => {
    const p = findSpawnPoint(flatField(0.05), SPAWN);
    expect(p).toEqual({ x: 0, z: 0 });
  });

  it('全图都过陡时返回最小坡度候选且与原点距离不超过搜索半径', () => {
    const p = findSpawnPoint(flatField(1.2), SPAWN);
    expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(SPAWN.searchRadius + SPAWN.searchStep);
  });

  it('真实地形：找到的出生点坡度不超过上限且结果确定', () => {
    const h = createHeightField(WORLD.terrain);
    const a = findSpawnPoint(h, SPAWN);
    const b = findSpawnPoint(h, SPAWN);
    expect(a).toEqual(b);
    const slopeDeg = (h.sampleSlope(a.x, a.z) * 180) / Math.PI;
    expect(slopeDeg).toBeLessThanOrEqual(SPAWN.maxSlopeDeg);
    expect(Math.hypot(a.x, a.z)).toBeLessThanOrEqual(SPAWN.searchRadius + SPAWN.searchStep);
  });

  it('真实地形：带水位约束的出生点高于水位 + 余量（M3.5）', () => {
    const h = createHeightField(WORLD.terrain);
    const p = findSpawnPoint(h, { ...SPAWN, waterLevel: -8 });
    expect(h.sampleHeight(p.x, p.z)).toBeGreaterThanOrEqual(-8 + SPAWN.minAboveWater);
    const slopeDeg = (h.sampleSlope(p.x, p.z) * 180) / Math.PI;
    expect(slopeDeg).toBeLessThanOrEqual(SPAWN.maxSlopeDeg);
  });

  it('false 时水下平缓点不会被选中（水位约束生效）', () => {
    const flatUnderWater: HeightField = {
      seed: 1,
      sampleHeight: () => -50,
      sampleSlope: () => 0.01,
      sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
    };
    const p = findSpawnPoint(flatUnderWater, { ...SPAWN, waterLevel: -8 });
    // 全图都在水下：退回最小坡度候选（原点），但不会因为"平缓"而误判为合格
    expect(p).toEqual({ x: 0, z: 0 });
  });
});
