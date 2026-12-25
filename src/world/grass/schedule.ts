/**
 * 草地调度器 GrassScheduler（M2）。
 * 职责：以相机为中心，把"圈 × 世界对齐草块"组织成活动集合；缺失的块按由近到远
 *       推入分帧任务队列生成（缓存复用），并把活动块拼成一条连续的实例缓冲供 GrassPass 上传。
 * 规则：
 *   - 仅当相机移动 ≥ rebuildMoveDist 或参数（质量/水位/密度倍率）变化时才重新评估活动集合；
 *   - 圈归属按"相机到块 AABB 的最近距离"判定，已有块享受 boundaryHysteresis 滞回，避免边界抖动；
 *   - 生成任务运行前会复核 key 是否仍活动，避免浪费。
 * 依赖：world/grass/scatter、config、utils/async。
 */
import type { QualityPreset } from '../../config/quality';
import type { GrassConfig } from '../../config/world';
import { TaskQueue } from '../../utils/async';
import { ObjectPool } from '../../core/pool';
import { clamp } from '../../utils/math';
import type { HeightField } from '../terrain/height';
import { GRASS_INSTANCE_STRIDE, scatterGrassBlock, type GrassBuffer } from './scatter';

export interface GrassStats {
  /** 当前实例数（已拼入上传缓冲） */
  readonly instances: number;
  /** 活动块数 */
  readonly blocks: number;
  /** 排队等待生成的块数 */
  readonly pendingBlocks: number;
  /** 已缓存块总数 */
  readonly cachedBlocks: number;
}

interface RingChoice {
  ring: number;
  density: number;
}

export class GrassScheduler {
  private readonly blocks = new Map<string, GrassBuffer>();
  /** M4：草块数据缓冲对象池（淘汰块归还、新块复用，降低 GC 抖动） */
  private readonly bufferPool = new ObjectPool<Float32Array>(() => new Float32Array(0));
  private readonly queue = new TaskQueue();
  private active: string[] = [];
  private readonly activeSet = new Set<string>();
  private merged: Float32Array | null = null;
  private mergedCount = 0;
  private pendingActive = 0;
  private dirty = false;
  private revision = 0;
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  private invalidated = true;
  private waterLevel = -Infinity;
  private shoreMargin = 0.15;
  private userDensityScale = 1;

  constructor(
    private readonly cfg: GrassConfig,
    private readonly height: HeightField,
    private readonly seed: number,
    private quality: QualityPreset,
  ) {}

  /** 每帧调用的分片预算（毫秒）；生成完成后自动重拼缓冲 */
  runSlice(budgetMs: number = this.cfg.buildBudgetMs): void {
    if (this.queue.size > 0) this.queue.runSlice(budgetMs);
    if (this.dirty) this.rebuild();
  }

  /** 当前实例缓冲（Float32Array，步长 GRASS_INSTANCE_STRIDE）；无草时为 null */
  get buffer(): Float32Array | null {
    return this.mergedCount > 0 ? this.merged : null;
  }

  get instanceCount(): number {
    return this.mergedCount;
  }

  /** 缓冲版本号：实例集合或布局变化时递增，GrassPass 据此决定是否重新上传 */
  get revisionId(): number {
    return this.revision;
  }

  get stats(): GrassStats {
    return {
      instances: this.mergedCount,
      blocks: this.active.length,
      pendingBlocks: this.pendingActive,
      cachedBlocks: this.blocks.size,
    };
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    this.invalidate();
  }

  setWaterLevel(waterLevel: number, shoreMargin: number): void {
    if (waterLevel === this.waterLevel && shoreMargin === this.shoreMargin) return;
    this.waterLevel = waterLevel;
    this.shoreMargin = shoreMargin;
    this.invalidate();
  }

  /** 面板草密度倍率（×） */
  setDensityScale(scale: number): void {
    const r = this.cfg.densityScaleRange;
    const v = clamp(scale, r.min, r.max);
    if (v === this.userDensityScale) return;
    this.userDensityScale = v;
    this.invalidate();
  }

  /** 固定步调用：相机移动足够远或参数变化时重算活动块集合 */
  update(camX: number, camZ: number): void {
    const q = this.quality;
    if (!q.grassEnabled || q.grassRadius <= 0) {
      if (this.active.length > 0 || this.mergedCount > 0) {
        this.clearActive();
        this.dirty = true;
        this.invalidated = false;
        this.lastX = camX;
        this.lastZ = camZ;
      }
      return;
    }
    if (!this.invalidated && Math.hypot(camX - this.lastX, camZ - this.lastZ) < this.cfg.rebuildMoveDist) return;
    this.invalidated = false;
    this.lastX = camX;
    this.lastZ = camZ;

    const block = this.cfg.blockSize;
    const radius = q.grassRadius;
    const ix0 = Math.floor((camX - radius) / block);
    const ix1 = Math.floor((camX + radius) / block);
    const iz0 = Math.floor((camZ - radius) / block);
    const iz1 = Math.floor((camZ + radius) / block);
    const candidates: Array<{ key: string; d: number; ring: number; density: number; ix: number; iz: number }> = [];
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const minX = ix * block;
        const minZ = iz * block;
        const dx = Math.max(minX - camX, 0, camX - (minX + block));
        const dz = Math.max(minZ - camZ, 0, camZ - (minZ + block));
        const d = Math.hypot(dx, dz);
        if (d > radius) continue;
        const prevRing = this.prevRingOf(ix, iz);
        const choice = this.pickRing(d, prevRing);
        if (!choice) continue;
        const key = `${choice.ring}|${ix}|${iz}`;
        candidates.push({ key, d, ring: choice.ring, density: choice.density, ix, iz });
      }
    }
    candidates.sort((a, b) => a.d - b.d);

    const nextActive: string[] = [];
    const nextSet = new Set<string>();
    this.pendingKeys.clear();
    // 旧队列里的任务可能已过时（旧圈或已不活动），运行前会复核
    for (const c of candidates) {
      nextActive.push(c.key);
      nextSet.add(c.key);
      if (!this.blocks.has(c.key)) {
        this.pendingKeys.add(c.key);
        this.queue.push(() => this.buildBlock(c.key, c.ix, c.iz, c.density));
      }
    }
    this.pendingActive = this.pendingKeys.size;

    const changed = nextActive.length !== this.active.length || nextActive.some((k, i) => k !== this.active[i]);
    this.active = nextActive;
    this.activeSet.clear();
    for (const k of nextSet) this.activeSet.add(k);
    this.ringByBlock.clear();
    for (const c of candidates) this.ringByBlock.set(`${c.ix}|${c.iz}`, c.ring);
    if (changed) this.dirty = true;
    this.evictCache();
  }

  private readonly pendingKeys = new Set<string>();
  private readonly ringByBlock = new Map<string, number>();

  private prevRingOf(ix: number, iz: number): number | undefined {
    return this.ringByBlock.get(`${ix}|${iz}`);
  }

  /** 依据"相机到块的距离"选择圈；已属于某圈的块在滞回范围内保持原圈 */
  private pickRing(d: number, prevRing: number | undefined): RingChoice | null {
    const rings = this.cfg.rings;
    const radius = this.quality.grassRadius;
    const hyst = this.cfg.boundaryHysteresis;
    if (prevRing !== undefined && prevRing < rings.length) {
      const prevEnd = Math.min(rings[prevRing]!.endRadius, radius);
      if (d <= prevEnd + hyst) return this.ringChoice(prevRing);
    }
    for (let i = 0; i < rings.length; i++) {
      const end = Math.min(rings[i]!.endRadius, radius);
      if (d < end) return this.ringChoice(i);
    }
    return null;
  }

  private ringChoice(ring: number): RingChoice {
    const r = this.cfg.rings[ring]!;
    const density = r.density * this.quality.grassDensityScale * this.userDensityScale;
    return { ring, density };
  }

  private buildBlock(key: string, ix: number, iz: number, density: number): void {
    if (!this.pendingKeys.delete(key)) return; // 已失效或已生成
    if (this.blocks.has(key)) return;
    const scratch = this.bufferPool.acquire();
    const buf = scatterGrassBlock(
      {
        blockIx: ix,
        blockIz: iz,
        density,
        seed: this.seed,
        waterLevel: this.waterLevel,
        shoreMargin: this.shoreMargin,
      },
      this.height,
      this.cfg,
      scratch,
    );
    this.blocks.set(key, buf);
    this.pendingActive = Math.max(0, this.pendingActive - 1);
    // 若生成期间集合已变化，只有仍活动的块才触发重拼
    if (this.activeSet.has(key)) this.dirty = true;
  }

  /** 把活动块拼成一条连续实例缓冲（复用底层数组，容量不足时 1.5× 扩容） */
  private rebuild(): void {
    let total = 0;
    for (const key of this.active) {
      const b = this.blocks.get(key);
      if (b) total += b.count * GRASS_INSTANCE_STRIDE;
    }
    if (total === 0) {
      this.mergedCount = 0;
      this.dirty = false;
      this.revision++;
      return;
    }
    let cap = this.merged ? this.merged.length : 0;
    if (cap < total) {
      cap = Math.ceil(total * 1.5);
      this.merged = new Float32Array(cap);
    }
    const dst = this.merged!;
    let off = 0;
    for (const key of this.active) {
      const b = this.blocks.get(key);
      if (!b) continue;
      const len = b.count * GRASS_INSTANCE_STRIDE;
      dst.set(b.data.subarray(0, len), off);
      off += len;
    }
    this.mergedCount = Math.floor(off / GRASS_INSTANCE_STRIDE);
    this.dirty = false;
    this.revision++;
  }

  private evictCache(): void {
    if (this.blocks.size <= this.cfg.maxCachedBlocks) return;
    for (const key of [...this.blocks.keys()]) {
      if (this.blocks.size <= this.cfg.maxCachedBlocks) break;
      if (!this.activeSet.has(key) && !this.pendingKeys.has(key)) {
        const b = this.blocks.get(key);
        if (b) this.bufferPool.release(b.data);
        this.blocks.delete(key);
      }
    }
  }

  private clearActive(): void {
    this.active = [];
    this.activeSet.clear();
    this.pendingKeys.clear();
    this.ringByBlock.clear();
    this.pendingActive = 0;
    this.queue.clear();
  }

  private invalidate(): void {
    this.invalidated = true;
    this.queue.clear();
    this.pendingKeys.clear();
    this.pendingActive = 0;
  }

  dispose(): void {
    this.clearActive();
    this.blocks.clear();
    this.merged = null;
    this.mergedCount = 0;
  }
}