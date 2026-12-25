/**
 * 四叉树 LOD 瓦片选择（纯函数，无 GPU 依赖，可在 Node 中单测）。
 * 职责：给定相机 XZ 位置，返回本帧应渲染的叶子瓦片列表（图块互不重叠、完整覆盖视距内区域）。
 * 规则：相机到瓦片 AABB 的水平距离 < splitFactor × 瓦片边长 时细分；已细分的节点退出阈值
 *       乘 leaveHysteresis（滞回，防 LOD 抖动）。叶子数受 maxTiles 硬上限约束。
 */
import type { TerrainConfig } from '../../config/world';

export interface TileDescriptor {
  /** `${level}/${ix}/${iz}` */
  readonly key: string;
  /** 0 = 根瓦片（rootSize），最大 level 为最细瓦片（minTileSize） */
  readonly level: number;
  readonly ix: number;
  readonly iz: number;
  /** 世界边长（米） */
  readonly size: number;
  /** 西南角世界坐标 */
  readonly originX: number;
  readonly originZ: number;
  /** 网格单元数；顶点数 = gridN + 1 */
  readonly gridN: number;
  /** 顶点间距 = size / gridN */
  readonly spacing: number;
}

export interface QuadtreeSelectOptions {
  /** 上一帧被细分的节点 key 集合（用于滞回） */
  readonly prevSplitKeys?: ReadonlySet<string>;
  /** 视距（米）；默认取 cfg 中的构造参数 */
  readonly viewDistance?: number;
  /** 叶子数上限；默认 Infinity */
  readonly maxTiles?: number;
}

export interface QuadtreeSelectResult {
  readonly tiles: TileDescriptor[];
  readonly splitKeys: Set<string>;
}

/** 相机到瓦片 AABB 的水平距离（相机在瓦片内则为 0） */
export function distToTile(camX: number, camZ: number, t: TileDescriptor): number {
  const dx = Math.max(t.originX - camX, 0, camX - (t.originX + t.size));
  const dz = Math.max(t.originZ - camZ, 0, camZ - (t.originZ + t.size));
  return Math.hypot(dx, dz);
}

export class QuadtreeLod {
  readonly maxLevel: number;
  private readonly viewDistance: number;

  constructor(
    private readonly cfg: TerrainConfig,
    opts?: { viewDistance?: number },
  ) {
    this.maxLevel = Math.max(0, Math.round(Math.log2(cfg.rootSize / cfg.minTileSize)));
    this.viewDistance = opts?.viewDistance ?? cfg.rootSize;
  }

  makeTile(level: number, ix: number, iz: number): TileDescriptor {
    const size = this.cfg.rootSize / Math.pow(2, level);
    return {
      key: `${level}/${ix}/${iz}`,
      level,
      ix,
      iz,
      size,
      originX: ix * size,
      originZ: iz * size,
      gridN: this.cfg.gridN,
      spacing: size / this.cfg.gridN,
    };
  }

  /**
   * 选择本帧叶子瓦片。
   * 遍历顺序：根瓦片按距离从近到远；子瓦片亦按距离排序，保证 maxTiles 紧张时优先保留近处细分。
   */
  select(camX: number, camZ: number, opts: QuadtreeSelectOptions = {}): QuadtreeSelectResult {
    const viewDist = opts.viewDistance ?? this.viewDistance;
    const maxTiles = opts.maxTiles ?? Infinity;
    const prevSplit = opts.prevSplitKeys;
    const { splitFactor, leaveHysteresis, rootSize, minTileSize } = this.cfg;
    const maxLevel = Math.max(0, Math.round(Math.log2(rootSize / minTileSize)));

    const tiles: TileDescriptor[] = [];
    const splitKeys = new Set<string>();

    // 覆盖相机 ± viewDist 的根瓦片
    const ix0 = Math.floor((camX - viewDist) / rootSize);
    const ix1 = Math.floor((camX + viewDist) / rootSize);
    const iz0 = Math.floor((camZ - viewDist) / rootSize);
    const iz1 = Math.floor((camZ + viewDist) / rootSize);
    const roots: TileDescriptor[] = [];
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) roots.push(this.makeTile(0, ix, iz));
    }
    roots.sort((a, b) => distToTile(camX, camZ, a) - distToTile(camX, camZ, b));

    const visit = (t: TileDescriptor): void => {
      const d = distToTile(camX, camZ, t);
      if (d > viewDist) return;
      const wasSplit = prevSplit?.has(t.key) ?? false;
      const threshold = (wasSplit ? splitFactor * leaveHysteresis : splitFactor) * t.size;
      const canSplit = t.level < maxLevel && d < threshold && tiles.length + 4 <= maxTiles;
      if (!canSplit) {
        tiles.push(t);
        return;
      }
      splitKeys.add(t.key);
      const h = t.size / 2;
      const children: TileDescriptor[] = [
        { ...t, key: `${t.level + 1}/${t.ix * 2}/${t.iz * 2}`, level: t.level + 1, ix: t.ix * 2, iz: t.iz * 2, size: h, originX: t.originX, originZ: t.originZ, spacing: h / t.gridN },
        { ...t, key: `${t.level + 1}/${t.ix * 2 + 1}/${t.iz * 2}`, level: t.level + 1, ix: t.ix * 2 + 1, iz: t.iz * 2, size: h, originX: t.originX + h, originZ: t.originZ, spacing: h / t.gridN },
        { ...t, key: `${t.level + 1}/${t.ix * 2}/${t.iz * 2 + 1}`, level: t.level + 1, ix: t.ix * 2, iz: t.iz * 2 + 1, size: h, originX: t.originX, originZ: t.originZ + h, spacing: h / t.gridN },
        { ...t, key: `${t.level + 1}/${t.ix * 2 + 1}/${t.iz * 2 + 1}`, level: t.level + 1, ix: t.ix * 2 + 1, iz: t.iz * 2 + 1, size: h, originX: t.originX + h, originZ: t.originZ + h, spacing: h / t.gridN },
      ];
      children.sort((a, b) => distToTile(camX, camZ, a) - distToTile(camX, camZ, b));
      for (const c of children) visit(c);
    };

    for (const r of roots) visit(r);
    if (tiles.length > maxTiles) {
      // 硬上限兜底：按距离保留最近的叶子，保证近处细节优先
      tiles.sort((a, b) => distToTile(camX, camZ, a) - distToTile(camX, camZ, b));
      tiles.length = maxTiles;
    }
    return { tiles, splitKeys };
  }
}