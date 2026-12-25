/**
 * 渲染常量（M1：固定白昼光照 + 距离/高度雾，M3 起由 Environment 动态驱动）。
 * 颜色均为 sRGB 十六进制；在渲染层会转成线性工作空间。
 */

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export const RENDER = {
  // 相机
  fovMinDeg: 50,
  fovMaxDeg: 110,
  defaultFovDeg: 70,
  near: 0.1,
  /** 远平面 = 视距 + farMargin */
  farMargin: 600,

  // 天空底色（M1 纯色；M3 起由 SkyPass 天空着色器绘制，背景色仅作兜底）
  clearColor: '#9fc3e6',
  // M3 天空基色（sRGB）
  skyDayZenith: '#3f74c4',
  skyDayHorizon: '#b9d8f2',

  // 固定太阳（M1 静态；M3 由时间系统驱动）
  sunDir: { x: 0.42, y: 0.72, z: 0.35 },
  sunColor: '#fff3dc',
  sunIntensity: 1.15,

  // 环境光（半球近似）
  skyAmbient: '#bcd6ff',
  groundAmbient: '#4f5f46',
  ambientIntensity: 0.6,

  // 地形材质色
  grassColor: '#5d8a3a',
  grassDryColor: '#8a9a4a',
  soilColor: '#6f5a3e',
  rockColor: '#8b8a84',
  sandColor: '#c9b489',
  grassDeepColor: '#2f4d1c',

  // 雾（距离 × 高度衰减）
  fogColor: '#b7cfe4',
  fogDensity: 0.00024,
  fogHeightFalloff: 300,
  fogBaseHeight: 0,
  fogMax: 0.94,
} as const;