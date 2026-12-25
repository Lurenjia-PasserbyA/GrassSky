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
   * 选择本帧叶子瓦片（按屏幕空间误差优先的 best-first 细分，最小堆）。
   * 误差度量 = 顶点间距 spacing / max(相机到瓦片距离, 1)：粗瓦片贴脸（如 4096m 根瓦片在 120m 外，spacing 64m）
   * 误差极大，会优先被细分；同一根子树内自然沿相机所在象限逐级细分，远处保持粗粒度。
   * 拆分一次使叶子总数 +3；当堆顶（误差最大）的可拆分叶子都会超预算时停止拆分，其余候选直接作为叶子。
   */
  select(camX: number, camZ: number, opts: QuadtreeSelectOptions = {}): QuadtreeSelectResult {
    const viewDist = opts.viewDistance ?? this.viewDistance;
    const maxTiles = opts.maxTiles ?? Infinity;
    const prevSplit = opts.prevSplitKeys;
    const { splitFactor, leaveHysteresis, rootSize } = this.cfg;
    const maxLevel = Math.max(0, Math.round(Math.log2(rootSize / this.cfg.minTileSize)));
    const splitKeys = new Set<string>();

    const makeChildren = (t: TileDescriptor): TileDescriptor[] => {
      const h = t.size / 2;
      const bx = t.ix * 2;
      const bz = t.iz * 2;
      const lv = t.level + 1;
      const mk = (ix: number, iz: number, ox: number, oz: number): TileDescriptor => ({
        ...t, key: `${lv}/${ix}/${iz}`, level: lv, ix, iz, size: h, originX: ox, originZ: oz, spacing: h / t.gridN,
      });
      return [
        mk(bx, bz, t.originX, t.originZ),
        mk(bx + 1, bz, t.originX + h, t.originZ),
        mk(bx, bz + 1, t.originX, t.originZ + h),
        mk(bx + 1, bz + 1, t.originX + h, t.originZ + h),
      ];
    };

    // 最大堆：键 = 屏幕空间误差 ≈ 顶点间距 / 距离（误差越大越优先细分；堆顶为当前误差最大的叶子）
    interface HeapItem {
      t: TileDescriptor;
      d: number;
      e: number;
    }
    const errOf = (t: TileDescriptor, d: number): number => t.spacing / Math.max(d, 1);
    const heap: HeapItem[] = [];
    const swap = (i: number, j: number): void => {
      const tmp = heap[i]!;
      heap[i] = heap[j]!;
      heap[j] = tmp;
    };
    const push = (t: TileDescriptor): void => {
      const d = distToTile(camX, camZ, t);
      if (d > viewDist) return; // 整块在视距外：不入堆（子瓦片比父瓦片更远，可能是出界的兄弟）
      heap.push({ t, d, e: errOf(t, d) });
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p]!.e >= heap[i]!.e) break;
        swap(p, i);
        i = p;
      }
    };
    const pop = (): HeapItem => {
      const top = heap[0]!;
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < heap.length && heap[l]!.e > heap[m]!.e) m = l;
          if (r < heap.length && heap[r]!.e > heap[m]!.e) m = r;
          if (m === i) break;
          swap(i, m);
          i = m;
        }
      }
      return top;
    };

    // 覆盖相机 ± viewDist 的根瓦片（仅保留距离 ≤ viewDist 的）
    const ix0 = Math.floor((camX - viewDist) / rootSize);
    const ix1 = Math.floor((camX + viewDist) / rootSize);
    const iz0 = Math.floor((camZ - viewDist) / rootSize);
    const iz1 = Math.floor((camZ + viewDist) / rootSize);
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const t = this.makeTile(0, ix, iz);
        push(t);
      }
    }

    const leaves: TileDescriptor[] = [];
    let exhausted = false;
    while (heap.length > 0) {
      const { t, d } = pop();
      if (d > viewDist) continue; // 父瓦片在视距内但子瓦片整块超出视距：直接丢弃（不渲染视距外瓦片）
      if (exhausted) {
        leaves.push(t);
        continue;
      }
      const wasSplit = prevSplit?.has(t.key) ?? false;
      const threshold = (wasSplit ? splitFactor * leaveHysteresis : splitFactor) * t.size;
      const canSplit = t.level < maxLevel && d < threshold;
      // 当前若把堆内其余候选都当叶子，加上 t（不拆）共 heap.length + 1 个；拆 t 则为 heap.length + 4 个
      const allowSplit = canSplit && leaves.length + heap.length + 4 <= maxTiles;
      if (allowSplit) {
        splitKeys.add(t.key);
        for (const c of makeChildren(t)) push(c);
        continue;
      }
      leaves.push(t);
      if (canSplit) exhausted = true; // 误差最大的可拆分叶子都超预算 → 其余同样不能拆
    }
    // 理论上不会超限；兜底防御（按距离保留最近叶子）
    if (leaves.length > maxTiles) {
      leaves.sort((a, b) => distToTile(camX, camZ, a) - distToTile(camX, camZ, b));
      leaves.length = maxTiles;
    }
    return { tiles: leaves, splitKeys };
  }
}
