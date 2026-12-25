/**
 * 四叉树 LOD 单元测试：尺寸推导、覆盖/不重叠、视距裁剪、最细级、瓦片上限、确定性与滞回。
 */
import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/config/world';
import { distToTile, QuadtreeLod, type TileDescriptor } from '../src/world/terrain/tiles';

const cfg = WORLD.terrain;
const lod = new QuadtreeLod(cfg, { viewDistance: 1024 });

function overlaps(a: TileDescriptor, b: TileDescriptor): boolean {
  return a.originX < b.originX + b.size && b.originX < a.originX + a.size && a.originZ < b.originZ + b.size && b.originZ < a.originZ + a.size;
}

function contains(t: TileDescriptor, x: number, z: number): boolean {
  return x >= t.originX && x <= t.originX + t.size && z >= t.originZ && z <= t.originZ + t.size;
}

describe('四叉树 LOD tiles.ts', () => {
  it('maxLevel 由 rootSize / minTileSize 推导', () => {
    expect(lod.maxLevel).toBe(6);
    expect(cfg.rootSize / 2 ** lod.maxLevel).toBe(cfg.minTileSize);
  });

  it('makeTile 尺寸、原点、间距正确', () => {
    const t = lod.makeTile(2, 1, -3);
    expect(t.size).toBe(cfg.rootSize / 4);
    expect(t.originX).toBe(t.size);
    expect(t.originZ).toBe(-3 * t.size);
    expect(t.spacing).toBeCloseTo(t.size / cfg.gridN, 12);
    expect(t.key).toBe('2/1/-3');
  });

  it('筛选结果：互不重叠、全部在视距内、覆盖相机所在点', () => {
    const camX = 412.5;
    const camZ = -733.25;
    const viewDistance = 1024;
    const { tiles } = lod.select(camX, camZ, { viewDistance, maxTiles: 200 });
    expect(tiles.length).toBeGreaterThan(4);
    expect(tiles.some((t) => contains(t, camX, camZ))).toBe(true);
    for (const t of tiles) {
      expect(distToTile(camX, camZ, t)).toBeLessThanOrEqual(viewDistance);
      expect(t.level).toBeGreaterThanOrEqual(0);
      expect(t.level).toBeLessThanOrEqual(lod.maxLevel);
    }
    for (let i = 0; i < tiles.length; i++) {
      for (let j = i + 1; j < tiles.length; j++) {
        expect(overlaps(tiles[i]!, tiles[j]!)).toBe(false);
      }
    }
  });

  it('视距内每个采样点都被某张瓦片覆盖', () => {
    const camX = 0;
    const camZ = 0;
    const viewDistance = 700;
    const { tiles } = lod.select(camX, camZ, { viewDistance, maxTiles: 500 });
    // 仅检查远离混合层级边界、保证在视距内的内部点
    for (let z = -400; z <= 400; z += 100) {
      for (let x = -400; x <= 400; x += 100) {
        expect(tiles.some((t) => contains(t, x, z))).toBe(true);
      }
    }
  });

  it('相机附近的瓦片细分到最细级', () => {
    const { tiles } = lod.select(10, 10, { viewDistance: 1024, maxTiles: 500 });
    const center = tiles.find((t) => contains(t, 10, 10));
    expect(center).toBeDefined();
    expect(center!.level).toBe(lod.maxLevel);
    expect(center!.size).toBe(cfg.minTileSize);
    expect(distToTile(10, 10, center!)).toBe(0);
  });

  it('预算紧张时按屏幕误差优先：相机附近不会残留巨型粗瓦片', () => {
    // 相机靠近根瓦片角点（四块根瓦片交界）：旧实现按深度优先会把 4096m/64m 间距的根瓦片留在 120m 外
    const camX = 63.5;
    const camZ = 101.8;
    const { tiles } = lod.select(camX, camZ, { viewDistance: 2800, maxTiles: 48 });
    expect(tiles.length).toBeLessThanOrEqual(48);
    const center = tiles.find((t) => contains(t, camX, camZ));
    expect(center?.level).toBe(lod.maxLevel);
    for (const t of tiles) {
      if (distToTile(camX, camZ, t) < 500) expect(t.spacing).toBeLessThanOrEqual(16);
      if (t.level === 0) expect(distToTile(camX, camZ, t)).toBeGreaterThan(2000);
    }
  });

  it('maxTiles 是叶子数量的硬上限', () => {
    for (const maxTiles of [4, 12, 20, 48]) {
      const { tiles } = lod.select(3, 7, { viewDistance: 2048, maxTiles });
      expect(tiles.length).toBeLessThanOrEqual(maxTiles);
      expect(tiles.length).toBeGreaterThan(0);
    }
  });

  it('确定性：同输入结果一致', () => {
    const a = lod.select(123, 456, { viewDistance: 1024, maxTiles: 120 });
    const b = lod.select(123, 456, { viewDistance: 1024, maxTiles: 120 });
    expect(a.tiles.map((t) => t.key)).toEqual(b.tiles.map((t) => t.key));
    expect([...a.splitKeys].sort()).toEqual([...b.splitKeys].sort());
  });

  it('滞回：已细分节点在阈值扩大后保持细分', () => {
    // 阈值 splitFactor × size = 0.35 × 4096 = 1433.6；滞回后 1433.6 × 1.15 = 1648.6
    // 相机放在根瓦片 (0,0) 外，距其 AABB 恰好 1500 m：无历史时不细分，有历史时仍细分
    const camX = -1500;
    const camZ = 100;
    const root = lod.makeTile(0, 0, 0);
    expect(distToTile(camX, camZ, root)).toBeCloseTo(1500, 6);

    const fresh = lod.select(camX, camZ, { viewDistance: 3000, maxTiles: 400 });
    expect(fresh.splitKeys.has(root.key)).toBe(false);

    const sticky = lod.select(camX, camZ, { viewDistance: 3000, maxTiles: 400, prevSplitKeys: new Set([root.key]) });
    expect(sticky.splitKeys.has(root.key)).toBe(true);
    expect(sticky.tiles.length).toBeGreaterThan(fresh.tiles.length);
  });

  it('远离相机的根瓦片不产生子瓦片', () => {
    const { tiles } = lod.select(50000, 50000, { viewDistance: 300, maxTiles: 100 });
    // 相机 ±300 m 内只应覆盖 1 个 4096 m 根瓦片，且距离为 0 → 会细分到最细级；
    // 但所有瓦片都应属于该根瓦片的后代（level 0 的 ix/iz 相同）
    expect(tiles.length).toBeGreaterThan(0);
    const rootIx = Math.floor(50000 / cfg.rootSize);
    const rootIz = Math.floor(50000 / cfg.rootSize);
    for (const t of tiles) {
      expect(Math.floor(t.originX / cfg.rootSize)).toBe(rootIx);
      expect(Math.floor(t.originZ / cfg.rootSize)).toBe(rootIz);
    }
  });
});