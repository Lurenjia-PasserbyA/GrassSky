/**
 * 地形瓦片流式管理。
 * 职责：按相机位置计算目标叶子瓦片集，与上一帧比较后发出 chunk:loaded / chunk:unloaded 事件；
 *       每 tick 最多选一次（仅在相机移动 ≥2 m 或间隔 ≥0.25 s 时重算），带细分裂滞回避免 LOD 抖动。
 */
import type { EventBus, EventMap } from '../../core/events';
import type { TerrainConfig } from '../../config/world';
import type { HeightField } from './height';
import { QuadtreeLod, type TileDescriptor } from './tiles';

export interface StreamerStats {
  /** 当前激活（应渲染）的瓦片数 */
  readonly rendered: number;
  /** 各 level 的瓦片数量（下标 = level） */
  readonly levels: readonly number[];
}

const MIN_RECALC_DIST = 2;
const MIN_RECALC_SEC = 0.25;

export class TerrainStreamer {
  private readonly lod: QuadtreeLod;
  private readonly active = new Map<string, TileDescriptor>();
  private splitKeys: ReadonlySet<string> = new Set();
  private viewDistance = 4096;
  private maxTiles = 64;
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private sinceSelectSec = Number.POSITIVE_INFINITY;
  private levelCounts: number[] = [];

  constructor(
    cfg: TerrainConfig,
    _height: HeightField,
    private readonly bus: EventBus<EventMap>,
  ) {
    this.lod = new QuadtreeLod(cfg, { viewDistance: this.viewDistance });
  }

  /** 由质量档位 / 面板视距调整调用 */
  setLimits(viewDistance: number, maxTiles: number): void {
    this.viewDistance = viewDistance;
    this.maxTiles = maxTiles;
    this.sinceSelectSec = Number.POSITIVE_INFINITY; // 强制下一次 update 重算
  }

  get stats(): StreamerStats {
    return { rendered: this.active.size, levels: this.levelCounts };
  }

  /** 当前激活瓦片（只读） */
  get activeTiles(): ReadonlyMap<string, TileDescriptor> {
    return this.active;
  }

  update(camX: number, camZ: number, dtSec: number): void {
    this.sinceSelectSec += dtSec;
    const dx = camX - this.lastX;
    const dz = camZ - this.lastZ;
    const moved = Math.hypot(dx, dz);
    const needRecalc =
      !Number.isFinite(moved) || moved >= MIN_RECALC_DIST || this.sinceSelectSec >= MIN_RECALC_SEC;
    if (!needRecalc) return;
    this.lastX = camX;
    this.lastZ = camZ;
    this.sinceSelectSec = 0;

    const result = this.lod.select(camX, camZ, {
      viewDistance: this.viewDistance,
      maxTiles: this.maxTiles,
      prevSplitKeys: this.splitKeys,
    });
    this.splitKeys = result.splitKeys;

    const next = new Set<string>();
    for (const t of result.tiles) next.add(t.key);

    // 先卸载不再需要的
    for (const key of [...this.active.keys()]) {
      if (!next.has(key)) {
        this.active.delete(key);
        this.bus.emit('chunk:unloaded', { tileKey: key });
      }
    }
    // 再加载新增的
    for (const t of result.tiles) {
      if (!this.active.has(t.key)) {
        this.active.set(t.key, t);
        this.bus.emit('chunk:loaded', { tile: t });
      }
    }
    this.recountLevels();
  }

  private recountLevels(): void {
    const counts: number[] = [];
    for (const t of this.active.values()) {
      counts[t.level] = (counts[t.level] ?? 0) + 1;
    }
    for (let i = 0; i < counts.length; i++) counts[i] = counts[i] ?? 0;
    this.levelCounts = counts;
  }
}