/**
 * 水域判定（纯函数，M3.5）。
 * 职责：给定位置/瓦片与高度场、水位，求出水深与瓦片是否需要渲染水面。
 * 约定：水深 = 水位 - 地形高度（>0 为水下，<=0 为陆地）。
 */
import type { WaterConfig } from '../../config/world';
import type { HeightField } from '../terrain/height';
import type { TileDescriptor } from '../terrain/tiles';

export interface WaterTileInfo {
  /** 瓦片内最大水深（米，最低点处），>=0 */
  readonly maxDepth: number;
  /** 瓦片内最小水深（米，最高点处），可能为负（露出水面的部分） */
  readonly minDepth: number;
  /** 瓦片内是否既含水下区域又含出露陆地（岸线） */
  readonly hasShore: boolean;
}

/** 单点水深（米）：>0 在水下 */
export function waterDepthAt(x: number, z: number, height: HeightField, cfg: Pick<WaterConfig, 'waterLevel'>): number {
  return cfg.waterLevel - height.sampleHeight(x, z);
}

/**
 * 评估一个地形瓦片是否包含水域：
 * 在瓦片内按 evalGrid×evalGrid 采样（含边界），若全部采样点都 ≥ 水位则返回 null（无需水面）；
 * 否则返回水深范围与是否含岸线。
 */
export function evaluateWaterTile(
  tile: TileDescriptor,
  height: HeightField,
  cfg: Pick<WaterConfig, 'waterLevel' | 'evalGrid'>,
): WaterTileInfo | null {
  const n = Math.max(2, cfg.evalGrid);
  const step = tile.size / (n - 1);
  let minH = Infinity;
  let maxH = -Infinity;
  for (let j = 0; j < n; j++) {
    const z = tile.originZ + j * step;
    for (let i = 0; i < n; i++) {
      const x = tile.originX + i * step;
      const h = height.sampleHeight(x, z);
      if (h < minH) minH = h;
      if (h > maxH) maxH = h;
    }
  }
  if (minH >= cfg.waterLevel) return null;
  return {
    maxDepth: cfg.waterLevel - minH,
    minDepth: cfg.waterLevel - maxH,
    hasShore: maxH > cfg.waterLevel,
  };
}