/**
 * 质量档控制器（M4：手动切换 + 持续慢帧自动降档）。
 * 职责：持有当前 QualityPreset 与视距；apply(id, reason) 把变化应用到流式器/草调度/后端/地形 pass 并广播事件；
 *       onSlow(p95) 在持续慢帧时自动降一档（A8）；用户手动选档后本次会话不再自动降档。
 * 依赖：config/quality、debug/stats 的回调入参（不直接持有 StatsCollector）。
 */
import {
  QUALITY_ORDER,
  QUALITY_PRESETS,
  type QualityId,
  type QualityPreset,
} from '../config/quality';
import type { EventBus, EventMap } from '../core/events';
import type { GrassScheduler } from '../world/grass/schedule';
import type { TerrainStreamer } from '../world/terrain/streamer';
import type { RendererBackend } from '../render/backend';
import type { TerrainPass } from '../render/passes/terrain-pass';
import { createLogger } from '../core/logger';

const log = createLogger('quality');

export const QUALITY_LABELS: Record<QualityId, string> = { low: '低', medium: '中', high: '高', ultra: '超高' };

export interface QualityDeps {
  readonly streamer: TerrainStreamer;
  readonly grassScheduler: GrassScheduler;
  readonly backend: RendererBackend;
  readonly terrainPass: TerrainPass;
  readonly bus: EventBus<EventMap>;
  /** 后端分辨率变化后重算视口 */
  resize(): void;
  /** 档位变化后的外部同步（面板/设置页/日志） */
  onChanged(preset: QualityPreset, reason: 'manual' | 'auto'): void;
}

export class QualityController {
  private preset: QualityPreset;
  private distance: number;
  /** 是否允许自动降档（用户手动选档后置 false，本次会话不再恢复） */
  autoDegradeAllowed = true;

  constructor(initial: QualityPreset, private readonly deps: QualityDeps) {
    this.preset = initial;
    this.distance = initial.terrainViewDistance;
  }

  get quality(): QualityPreset {
    return this.preset;
  }

  get viewDistance(): number {
    return this.distance;
  }

  setViewDistance(m: number): void {
    this.distance = m;
    this.deps.streamer.setLimits(m, this.preset.terrainMaxTiles);
  }

  /** 应用画质档；返回是否发生了变化 */
  apply(id: QualityId, reason: 'manual' | 'auto' = 'manual'): boolean {
    if (id === this.preset.id) return false;
    const from = this.preset.id;
    this.preset = QUALITY_PRESETS[id];
    this.distance = this.preset.terrainViewDistance;
    const d = this.deps;
    d.streamer.setLimits(this.distance, this.preset.terrainMaxTiles);
    d.grassScheduler.setQuality(this.preset);
    d.backend.setQuality(this.preset);
    d.terrainPass.setQuality(this.preset);
    d.resize();
    d.bus.emit('quality:changed', { from, to: id, reason });
    log.info(`质量档位 → ${id}（${reason === 'auto' ? '自动降档' : '手动'}；视距 ${this.distance} m，草半径 ${this.preset.grassRadius} m，上限 ${this.preset.grassMaxInstances} 株）`);
    d.onChanged(this.preset, reason);
    return true;
  }

  /** 持续慢帧回调入口：允许自动降档时降一档 */
  handleSlow(p95Ms: number): void {
    if (!this.autoDegradeAllowed || !this.preset.autoDegrade) return;
    const idx = QUALITY_ORDER.indexOf(this.preset.id);
    if (idx <= 0) {
      log.debug(`持续慢帧（P95 ${p95Ms.toFixed(1)} ms），但已是最低画质档`);
      return;
    }
    const next = QUALITY_ORDER[idx - 1]!;
    log.warn(`持续慢帧（P95 ${p95Ms.toFixed(1)} ms）→ 自动降档 ${this.preset.id} → ${next}`);
    this.apply(next, 'auto');
  }
}