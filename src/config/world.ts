/**
 * 世界与地形配置（M1 只用到 terrain；其余分组在 M2–M4 逐步启用）。
 * 所有数值集中于此，禁止散落在实现文件中。
 */

export interface TerrainConfig {
  readonly seed: number;
  /** 四叉树根瓦片边长（米） */
  readonly rootSize: number;
  /** 最细瓦片边长（米） */
  readonly minTileSize: number;
  /** 每瓦片网格单元数；顶点数为 gridN + 1 */
  readonly gridN: number;
  /** 相机到瓦片 AABB 距离 < splitFactor × 瓦片边长 时细分 */
  readonly splitFactor: number;
  /** 已细分的节点退出阈值倍率（滞回，防 LOD 抖动） */
  readonly leaveHysteresis: number;
  /** 基础起伏（低频、大振幅） */
  readonly base: { readonly wavelength: number; readonly amplitude: number; readonly octaves: number };
  /** 丘陵（中频） */
  readonly hills: { readonly wavelength: number; readonly amplitude: number; readonly octaves: number };
  /** 山脊（ridged，叠加低频掩码） */
  readonly ridge: {
    readonly wavelength: number;
    readonly amplitude: number;
    readonly octaves: number;
    readonly maskWavelength: number;
    readonly maskThreshold: number;
  };
  /** 细节微起伏 */
  readonly detail: { readonly wavelength: number; readonly amplitude: number };
  /** 域扭曲：让地形走向自然、避免规则感 */
  readonly warp: { readonly wavelength: number; readonly amplitude: number };
}

export const WORLD = {
  terrain: {
    seed: 20261219,
    rootSize: 4096,
    minTileSize: 64,
    gridN: 64,
    splitFactor: 0.35,
    leaveHysteresis: 1.15,
    base: { wavelength: 2048, amplitude: 180, octaves: 3 },
    hills: { wavelength: 512, amplitude: 40, octaves: 3 },
    ridge: { wavelength: 1600, amplitude: 260, octaves: 3, maskWavelength: 2200, maskThreshold: 0.65 },
    detail: { wavelength: 64, amplitude: 1.2 },
    warp: { wavelength: 3000, amplitude: 160 },
  } satisfies TerrainConfig,
} as const;
/** 出生点搜索（M1：在原点附近螺旋查找平缓地面，避免开局站在陡坡上） */
export const SPAWN = {
  /** 环形搜索步长（米） */
  searchStep: 24,
  /** 最大搜索半径（米） */
  searchRadius: 1200,
  /** 可接受的坡度上限（度） */
  maxSlopeDeg: 15,
} as const;
