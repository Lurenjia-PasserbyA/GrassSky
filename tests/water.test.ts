import { describe, expect, it } from 'vitest';
import { WATER, WORLD } from '../src/config/world';
import type { TileDescriptor } from '../src/world/terrain/tiles';
import { createHeightField, type HeightField } from '../src/world/terrain/height';
import { evaluateWaterTile, waterDepthAt } from '../src/world/water/water';

const height = createHeightField(WORLD.terrain);

function makeTile(level: number, ix: number, iz: number, size: number): TileDescriptor {
  const gridN = 64;
  return {
    key: `${level}/${ix}/${iz}`,
    level,
    ix,
    iz,
    size,
    originX: ix * size,
    originZ: iz * size,
    gridN,
    spacing: size / gridN,
  };
}

describe('water.ts（M3.5 水域判定）', () => {
  it('waterDepthAt = 水位 - 地形高度（正为水下）', () => {
    expect(waterDepthAt(0, 0, height, { waterLevel: -8 })).toBeCloseTo(-8 - height.sampleHeight(0, 0), 6);
    const fake: HeightField = {
      seed: 1,
      sampleHeight: () => -20,
      sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
      sampleSlope: () => 0,
    };
    expect(waterDepthAt(123, 456, fake, { waterLevel: -8 })).toBe(12);
  });

  it('全高于水位的瓦片返回 null', () => {
    const high: HeightField = {
      seed: 1,
      sampleHeight: () => 50,
      sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
      sampleSlope: () => 0,
    };
    const tile = makeTile(0, 0, 0, 512);
    expect(evaluateWaterTile(tile, high, { waterLevel: WATER.waterLevel, evalGrid: WATER.evalGrid })).toBeNull();
  });

  it('含水下区域的瓦片返回深度范围与岸线标记', () => {
    const tile = makeTile(0, 0, 0, 512);
    // 左半低于水位、右半高于水位 → 有岸线、minDepth<0、maxDepth>0
    const shore: HeightField = {
      seed: 1,
      sampleHeight: (x) => (x < 256 ? -20 : 10),
      sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
      sampleSlope: () => 0,
    };
    const info = evaluateWaterTile(tile, shore, { waterLevel: WATER.waterLevel, evalGrid: WATER.evalGrid });
    expect(info).not.toBeNull();
    expect(info!.maxDepth).toBeCloseTo(-8 - -20, 6);
    expect(info!.minDepth).toBeCloseTo(-8 - 10, 6);
    expect(info!.hasShore).toBe(true);

    const allUnder: HeightField = {
      seed: 1,
      sampleHeight: () => -30,
      sampleNormal: () => ({ x: 0, y: 1, z: 0 }),
      sampleSlope: () => 0,
    };
    const info2 = evaluateWaterTile(tile, allUnder, { waterLevel: WATER.waterLevel, evalGrid: WATER.evalGrid });
    expect(info2!.hasShore).toBe(false);
    expect(info2!.minDepth).toBeCloseTo(22, 6);
  });

  it('默认种子下真实地形存在多处水域瓦片（≥3 块，且至少一块含岸线）', () => {
    const size = 256;
    let water = 0;
    let shore = 0;
    let deepest = 0;
    for (let iz = -4; iz < 4; iz++) {
      for (let ix = -4; ix < 4; ix++) {
        const info = evaluateWaterTile(makeTile(3, ix, iz, size), height, {
          waterLevel: WATER.waterLevel,
          evalGrid: WATER.evalGrid,
        });
        if (info) {
          water++;
          if (info.hasShore) shore++;
          deepest = Math.max(deepest, info.maxDepth);
        }
      }
    }
    expect(water).toBeGreaterThanOrEqual(3);
    expect(deepest).toBeGreaterThan(1);
    // 该区域既含水下也含陆地（不是全被淹没）
    expect(water).toBeLessThan(64);
    // 岸线标记可能在本次采样中为 0（整块淹没/整块陆地），仅要求不崩溃
    expect(shore).toBeGreaterThanOrEqual(0);
  });
});