import { describe, expect, it } from 'vitest';
import { GRASS, WORLD } from '../src/config/world';
import { GRASS_INSTANCE_STRIDE, scatterGrassBlock, type ScatterRequest } from '../src/world/grass/scatter';
import { createHeightField, type HeightField } from '../src/world/terrain/height';

const height = createHeightField(WORLD.terrain);
const baseReq: ScatterRequest = {
  // 原点附近为 54.6° 陡坡（无草），取出生点所在平缓区块 (0, -6)
  blockIx: 0,
  blockIz: -6,
  density: 4,
  seed: WORLD.terrain.seed,
  waterLevel: -Infinity,
  shoreMargin: 0.15,
};

describe('scatterGrassBlock（M2 草块散布）', () => {
  it('同一种子与参数下输出完全一致（确定性）', () => {
    const a = scatterGrassBlock(baseReq, height, GRASS);
    const b = scatterGrassBlock(baseReq, height, GRASS);
    expect(a.count).toBe(b.count);
    expect(Array.from(a.data)).toEqual(Array.from(b.data));
    expect(a.data.length).toBe(a.count * GRASS_INSTANCE_STRIDE);
  });

  it('实例位置来自高度场，且形态参数在合理范围', () => {
    const res = scatterGrassBlock(baseReq, height, GRASS);
    expect(res.count).toBeGreaterThan(0);
    for (let i = 0; i < Math.min(res.count, 50); i++) {
      const s = i * GRASS_INSTANCE_STRIDE;
      const x = res.data[s]!;
      const y = res.data[s + 1]!;
      const z = res.data[s + 2]!;
      const h = res.data[s + 3]!;
      const w = res.data[s + 4]!;
      const tint = res.data[s + 7]!;
      const ox = baseReq.blockIx * GRASS.blockSize;
      const oz = baseReq.blockIz * GRASS.blockSize;
      expect(x).toBeGreaterThanOrEqual(ox - 1);
      expect(x).toBeLessThanOrEqual(ox + GRASS.blockSize + 1);
      expect(z).toBeGreaterThanOrEqual(oz - 1);
      expect(z).toBeLessThanOrEqual(oz + GRASS.blockSize + 1);
      expect(Math.abs(y - height.sampleHeight(x, z))).toBeLessThan(1e-3);
      expect(h).toBeGreaterThan(0.1);
      expect(h).toBeLessThan(1.2);
      expect(w).toBeGreaterThan(0.02);
      expect(w).toBeLessThan(0.2);
      expect(tint).toBeGreaterThanOrEqual(0);
      expect(tint).toBeLessThanOrEqual(1);
    }
  });

  it('陡坡处不长草（坡度超过 maxSlopeDeg 被排除）', () => {
    const steep: HeightField = {
      seed: 1,
      sampleHeight: () => 10,
      sampleNormal: () => ({ x: 0.7, y: 0.7, z: 0 }),
      sampleSlope: () => (GRASS.maxSlopeDeg + 15) * (Math.PI / 180),
    };
    const res = scatterGrassBlock(baseReq, steep, GRASS);
    expect(res.count).toBe(0);
  });

  it('水位以上的岸线余量内不长草', () => {
    const res = scatterGrassBlock({ ...baseReq, waterLevel: 1e6 }, height, GRASS);
    expect(res.count).toBe(0);
  });

  it('密度倍率提高时实例数近似按比例增长', () => {
    const low = scatterGrassBlock({ ...baseReq, density: 1 }, height, GRASS);
    const high = scatterGrassBlock({ ...baseReq, density: 4 }, height, GRASS);
    expect(high.count).toBeGreaterThan(low.count * 2.5);
    expect(high.count).toBeLessThan(low.count * 5.5);
  });

  it('不同区块产出不同实例集合（跨块不重复）', () => {
    const a = scatterGrassBlock(baseReq, height, GRASS);
    const b = scatterGrassBlock({ ...baseReq, blockIx: 1 }, height, GRASS);
    expect(b.count).toBeGreaterThan(0);
    expect(a.count).toBeGreaterThan(0);
    expect(b.count).toBeGreaterThan(0);
    const ax = a.data[0]!;
    const bx = b.data[0]!;
    expect(bx).toBeGreaterThanOrEqual(GRASS.blockSize - 1);
    expect(ax).toBeLessThan(GRASS.blockSize + 1);
  });
});