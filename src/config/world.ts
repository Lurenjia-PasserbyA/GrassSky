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
  /** 出生点需高出水位的余量（米，M3.5 水位 -8 m 时避免开局在水下） */
  minAboveWater: 2.5,
} as const;

// ============================================================================
// M2：草地 + 全局风场
// ============================================================================

/** 草分圈：从上一圈 endRadius 起，到本圈 endRadius 止（米），density 单位为 株/m² */
export interface GrassRing {
  readonly endRadius: number;
  readonly density: number;
}

export interface GrassConfig {
  /** 分圈表（M0 5.3 基线：25 / 10 / 4 / 1.5 株每平米）；最后一圈的 endRadius 为最大半径上限 */
  readonly rings: readonly GrassRing[];
  /** 世界对齐的草块边长（米）：实例按块缓存，跨块拼成一条实例缓冲 */
  readonly blockSize: number;
  /** 相机移动超过该距离（米）才重新评估块与圈的归属 */
  readonly rebuildMoveDist: number;
  /** 圈边界的滞回宽度（米），防止相机在圈边界附近来回时块反复换圈 */
  readonly boundaryHysteresis: number;
  /** 草可生长的最大坡度（度），超过则不长草 */
  readonly maxSlopeDeg: number;
  /** 单株叶宽（米）与高度范围（米） */
  readonly bladeWidth: number;
  readonly bladeHeightMin: number;
  readonly bladeHeightMax: number;
  /** 每帧用于生成草块的时间片预算（毫秒） */
  readonly buildBudgetMs: number;
  /** 淡出起点 = radius × fadeStartFrac，到 radius 处完全淡出 */
  readonly fadeStartFrac: number;
  /** 风摆：最大摆幅（米）、时间角频率（rad/s）、空间相位波长（米） */
  readonly windAmplitude: number;
  readonly windFrequency: number;
  readonly windSpatialWavelength: number;
  /** 强度阵列缓存上限（块），超出后淘汰不在当前视野内的块 */
  readonly maxCachedBlocks: number;
  /** 面板草密度倍率的范围 */
  readonly densityScaleRange: { readonly min: number; readonly max: number; readonly step: number };
}

export const GRASS: GrassConfig = {
  rings: [
    { endRadius: 20, density: 25 },
    { endRadius: 40, density: 10 },
    { endRadius: 70, density: 4 },
    { endRadius: 160, density: 1.5 },
  ],
  blockSize: 8,
  rebuildMoveDist: 4,
  boundaryHysteresis: 1.2,
  maxSlopeDeg: 30,
  bladeWidth: 0.06,
  bladeHeightMin: 0.32,
  bladeHeightMax: 0.62,
  buildBudgetMs: 1.5,
  fadeStartFrac: 0.8,
  windAmplitude: 0.32,
  windFrequency: 2.1,
  windSpatialWavelength: 9,
  maxCachedBlocks: 1600,
  densityScaleRange: { min: 0.2, max: 2, step: 0.1 },
};

export interface WindConfig {
  /** 基础风向（度；0=+X 方向，逆时针为正） */
  readonly baseDirDeg: number;
  /** 基础强度（归一化 0..1） */
  readonly baseStrength: number;
  /** 阵风幅度上限（归一化 0..1） */
  readonly gustAmp: number;
  /** 两个阵风分量的周期（秒） */
  readonly gustPeriodA: number;
  readonly gustPeriodB: number;
  /** 基础风向缓慢摆动的周期（秒）与摆幅（度） */
  readonly turnPeriodSec: number;
  readonly turnRangeDeg: number;
  /** 空间采样：相位波长（米）与强度扰动比例 */
  readonly spatialWavelength: number;
  readonly spatialJitter: number;
  /** 面板风强倍率范围 */
  readonly strengthScaleRange: { readonly min: number; readonly max: number; readonly step: number };
}

export const WIND: WindConfig = {
  baseDirDeg: 45,
  baseStrength: 0.35,
  gustAmp: 0.35,
  gustPeriodA: 3.7,
  gustPeriodB: 8.3,
  turnPeriodSec: 120,
  turnRangeDeg: 20,
  spatialWavelength: 12,
  spatialJitter: 0.15,
  strengthScaleRange: { min: 0, max: 2.5, step: 0.05 },
};

// ============================================================================
// M3.5：水系统（A10）
// ============================================================================
export interface WaterConfig {
  /** 全局水位（米）：地形高度低于该值即为水域 */
  readonly waterLevel: number;
  /** 浅滩 / 深水参考深度（米），用于颜色渐变 */
  readonly shallowDepth: number;
  readonly deepDepth: number;
  /** 波纹强度基线（面板倍率 0..3 相乘） */
  readonly waveStrength: number;
  /** 波纹空间频率（1/米） */
  readonly waveScale: number;
  /** 岸线白沫强度 0..1 */
  readonly shorelineFoam: number;
  /** 水面网格分辨率（每边顶点数，33×33） */
  readonly gridVerts: number;
  /** 涉水判定：水深超过该值开始减速（米） */
  readonly wadeDepth: number;
  /** 涉水时水平速度倍率 */
  readonly wadeSlow: number;
  /** 草排除的水岸余量（米）：y < waterLevel + 该值 不长草 */
  readonly grassShoreMargin: number;
  /** 水域评估采样网格（每边采样点数） */
  readonly evalGrid: number;
  /** 面板水位可调范围（米） */
  readonly levelRange: { readonly min: number; readonly max: number; readonly step: number };
  /** 面板波纹强度倍率范围 */
  readonly strengthScaleRange: { readonly min: number; readonly max: number; readonly step: number };
}

export const WATER: WaterConfig = {
  waterLevel: -8,
  shallowDepth: 0.6,
  deepDepth: 6,
  waveStrength: 1,
  waveScale: 0.12,
  shorelineFoam: 0.5,
  gridVerts: 33,
  wadeDepth: 0.25,
  wadeSlow: 0.75,
  grassShoreMargin: 0.15,
  evalGrid: 9,
  levelRange: { min: -40, max: 12, step: 0.5 },
  strengthScaleRange: { min: 0, max: 3, step: 0.1 },
};


// ============================================================================
// M3：昼夜时间系统 + 天气档位（A3/A4）
// ============================================================================
export interface TimeConfig {
  /** 开局时刻（小时，0..24）：07:00 清晨 */
  readonly startHour: number;
  /** 1× 速度下，一昼夜对应的真实分钟数 */
  readonly dayLengthMinutes: number;
  readonly scaleMin: number;
  readonly scaleMax: number;
  readonly scaleDefault: number;
  /** 观测纬度（度）：北纬 30.5°（成都附近） */
  readonly latitudeDeg: number;
  /** 年积日：春分附近（3 月 21 日，δ≈0°） */
  readonly dayOfYear: number;
  /** 月亮初始相位（0 新月、0.5 满月） */
  readonly moonPhaseStart: number;
  /** 面板跳转时刻滑块步长（小时） */
  readonly jumpStepHours: number;
  /** 面板倍率滑块档位（对数分布） */
  readonly scaleSteps: readonly number[];
}

export const TIME: TimeConfig = {
  startHour: 7,
  dayLengthMinutes: 20,
  scaleMin: 0.1,
  scaleMax: 100,
  scaleDefault: 1,
  latitudeDeg: 30.5,
  dayOfYear: 80,
  moonPhaseStart: 0.5,
  jumpStepHours: 0.25,
  scaleSteps: [0.1, 0.25, 0.5, 1, 2, 5, 10, 20, 50, 100],
};

export type WeatherId = 'clear' | 'mist' | 'overcast';

export interface WeatherPreset {
  readonly id: WeatherId;
  readonly label: string;
  /** 雾密度倍率 */
  readonly fogDensityScale: number;
  /** 太阳直射 / 天空亮度衰减（0..1） */
  readonly sunScale: number;
  /** 云量 0..1 */
  readonly cloudCoverage: number;
  /** 星空可见度 0..1 */
  readonly starVisible: number;
}

export interface WeatherConfig {
  readonly presets: Readonly<Record<WeatherId, WeatherPreset>>;
  readonly ids: readonly WeatherId[];
  /** 默认过渡时长（秒） */
  readonly blendSec: number;
  readonly defaultWeather: WeatherId;
}

export const WEATHER: WeatherConfig = {
  presets: {
    clear: { id: 'clear', label: '晴', fogDensityScale: 1, sunScale: 1, cloudCoverage: 0.22, starVisible: 1 },
    mist: { id: 'mist', label: '薄雾', fogDensityScale: 3.2, sunScale: 0.72, cloudCoverage: 0.45, starVisible: 0.3 },
    overcast: { id: 'overcast', label: '阴', fogDensityScale: 2.4, sunScale: 0.45, cloudCoverage: 0.94, starVisible: 0.08 },
  },
  ids: ['clear', 'mist', 'overcast'],
  blendSec: 3,
  defaultWeather: 'clear',
};
