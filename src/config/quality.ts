/**
 * 质量档位（A5：默认高端，画面/感受优先；A4：低档用于老硬件回退）。
 * 草 / 云 / 天空 LUT 字段在 M2–M4 生效，M1 只有地形相关字段生效。
 */

export type QualityId = 'low' | 'medium' | 'high' | 'ultra';

export interface QualityPreset {
  readonly id: QualityId;
  /** devicePixelRatio 上限 */
  readonly pixelRatioCap: number;
  /** 渲染分辨率缩放（老硬件回退可 < 1；M1 默认 1） */
  readonly renderScale: number;
  readonly antialias: boolean;
  /** 地形视距（米），运行时可在 500–6000 间调整 */
  readonly terrainViewDistance: number;
  /** 同屏瓦片上限 */
  readonly terrainMaxTiles: number;
  readonly grassEnabled: boolean;
  readonly grassRadius: number;
  readonly grassMaxInstances: number;
  readonly grassDensityScale: number;
  readonly cloudLayer: boolean;
  readonly skyLut: boolean;
  readonly autoDegrade: boolean;
}

export const TERRAIN_VIEW_DISTANCE_RANGE = { min: 500, max: 6000, step: 100 } as const;

export const QUALITY_PRESETS: Readonly<Record<QualityId, QualityPreset>> = {
  low: {
    id: 'low',
    pixelRatioCap: 1,
    renderScale: 0.85,
    antialias: false,
    terrainViewDistance: 1800,
    terrainMaxTiles: 48,
    grassEnabled: false,
    grassRadius: 0,
    grassMaxInstances: 0,
    grassDensityScale: 0,
    cloudLayer: false,
    skyLut: false,
    autoDegrade: true,
  },
  medium: {
    id: 'medium',
    pixelRatioCap: 1,
    renderScale: 1,
    antialias: false,
    terrainViewDistance: 2800,
    terrainMaxTiles: 48,
    grassEnabled: true,
    grassRadius: 100,
    grassMaxInstances: 150000,
    grassDensityScale: 1,
    cloudLayer: true,
    skyLut: false,
    autoDegrade: true,
  },
  high: {
    id: 'high',
    pixelRatioCap: 1.5,
    renderScale: 1,
    antialias: true,
    terrainViewDistance: 4096,
    terrainMaxTiles: 64,
    grassEnabled: true,
    grassRadius: 130,
    grassMaxInstances: 300000,
    grassDensityScale: 1.1,
    cloudLayer: true,
    skyLut: false,
    autoDegrade: true,
  },
  ultra: {
    id: 'ultra',
    pixelRatioCap: 2,
    renderScale: 1,
    antialias: true,
    terrainViewDistance: 5200,
    terrainMaxTiles: 64,
    grassEnabled: true,
    grassRadius: 160,
    grassMaxInstances: 450000,
    grassDensityScale: 1.4,
    cloudLayer: true,
    skyLut: true,
    autoDegrade: true,
  },
};

export const QUALITY_ORDER: readonly QualityId[] = ['low', 'medium', 'high', 'ultra'];

/** A5：画面优先，默认高档 */
export const DEFAULT_QUALITY: QualityId = 'high';

/** M4：自动降档阈值（M0 5.6）：P95 帧时间连续超过阈值 windowMs 毫秒 → 降一档 */
export const AUTO_DEGRADE = {
  /** 持续慢帧窗口（毫秒） */
  windowMs: 2000,
  /** P95 帧时间阈值（毫秒，等效 50 FPS） */
  p95ThresholdMs: 20,
  /** 两次自动降档的最小间隔（毫秒） */
  cooldownMs: 5000,
} as const;
