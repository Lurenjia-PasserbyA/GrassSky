/**
 * 全局 TSL uniform（跨材质共享的单例）。
 * 职责：把 Environment / Wind / 时间 / 水位等每帧变化量同步到各着色器共用的 uniform 节点；
 *       所有材质（地形、草、水、天空）只读这一份，保证光照、雾、风的全局一致。
 * 约束：只在 render 层修改；不引入业务状态。
 */
import { Vector2, Vector3 } from 'three/webgpu';
import { uniform } from 'three/tsl';
import type { Environment } from '../../world/sky/environment';
import type { WindState } from '../../world/weather/wind';

export const G = {
  /** 逻辑时间累计（秒），用于风摆/波纹/闪烁动画 */
  time: uniform(0),
  sunDir: uniform(new Vector3(0.42, 0.72, 0.35)),
  sunColor: uniform(new Vector3(1, 1, 1)),
  sunIntensity: uniform(1.15),
  moonDir: uniform(new Vector3(0, -1, 0)),
  moonColor: uniform(new Vector3(0.6, 0.7, 0.9)),
  moonIntensity: uniform(0),
  skyZenith: uniform(new Vector3(0.05, 0.16, 0.55)),
  skyHorizon: uniform(new Vector3(0.5, 0.7, 0.9)),
  skyAmbient: uniform(new Vector3(1, 1, 1)),
  groundAmbient: uniform(new Vector3(0.2, 0.2, 0.2)),
  ambientIntensity: uniform(0.6),
  fogColor: uniform(new Vector3(0.7, 0.8, 0.9)),
  fogDensity: uniform(0.00024),
  fogHeightFalloff: uniform(300),
  fogBaseHeight: uniform(0),
  fogMax: uniform(0.94),
  /** 风向（单位向量 xz）与强度 / 阵风 */
  windDir: uniform(new Vector2(0.707, 0.707)),
  windStrength: uniform(0.35),
  windGust: uniform(0),
  /** 夜晚权重、星空亮度、夜天特征强度、云量、太阳直射可见度 */
  nightWeight: uniform(0),
  starBrightness: uniform(0),
  nightSkyIntensity: uniform(0),
  cloudCoverage: uniform(0.25),
  sunVisibility: uniform(1),
  /** 当前水深基准（米）与水面时间相位 */
  waterLevel: uniform(-8),
  /** 水面波纹振幅（米）：WATER.waveStrength × 面板倍率 */
  waveStrength: uniform(1),
  /** 草的淡出半径与淡出起点（米） */
  grassRadius: uniform(130),
  grassFadeStart: uniform(104),
  /** 天球旋转角（弧度）与月亮被照亮比例（0..1） */
  siderealAngle: uniform(0),
  moonIllumination: uniform(1),
  /** 天极方向（北天极 P = (0, sin lat, -cos lat)）与银河带法线 */
  pole: uniform(new Vector3(0, 0.5075, -0.8616)),
  galaxyNormal: uniform(new Vector3(0.46, 0.34, -0.82).normalize()),
  /** 月相缺口偏移方向（垂直于月亮方向） */
  moonPerp: uniform(new Vector3(1, 0, 0)),
  /** 天空 pass 每帧写入的相机基向量与投影参数（用于从像素反推视线方向） */
  skyRight: uniform(new Vector3(1, 0, 0)),
  skyUp: uniform(new Vector3(0, 1, 0)),
  skyFwd: uniform(new Vector3(0, 0, -1)),
  skyTanHalfFov: uniform(0.7),
  skyAspect: uniform(1.6),
};

export interface GlobalsFrameInput {
  readonly elapsedSec: number;
  readonly env: Readonly<Environment>;
  readonly wind: Readonly<WindState>;
  readonly grassRadius: number;
  readonly waterLevel: number;
  /** 波纹倍率（面板） */
  readonly waveScale: number;
  readonly siderealAngle: number;
  readonly moonIllumination: number;
}

/** 每帧渲染前调用一次：把 CPU 侧状态写入共享 uniform（零分配） */
export function syncGlobals(i: GlobalsFrameInput): void {
  const e = i.env;
  G.time.value = i.elapsedSec;
  G.sunDir.value.set(e.sunDir.x, e.sunDir.y, e.sunDir.z);
  G.sunColor.value.set(e.sunColor.r, e.sunColor.g, e.sunColor.b);
  G.sunIntensity.value = e.sunIntensity;
  G.moonDir.value.set(e.moonDir.x, e.moonDir.y, e.moonDir.z);
  G.moonColor.value.set(e.moonColor.r, e.moonColor.g, e.moonColor.b);
  G.moonIntensity.value = e.moonIntensity;
  G.skyZenith.value.set(e.skyZenith.r, e.skyZenith.g, e.skyZenith.b);
  G.skyHorizon.value.set(e.skyHorizon.r, e.skyHorizon.g, e.skyHorizon.b);
  G.skyAmbient.value.set(e.skyAmbient.r, e.skyAmbient.g, e.skyAmbient.b);
  G.groundAmbient.value.set(e.groundAmbient.r, e.groundAmbient.g, e.groundAmbient.b);
  G.ambientIntensity.value = e.ambientIntensity;
  G.fogColor.value.set(e.fogColor.r, e.fogColor.g, e.fogColor.b);
  G.fogDensity.value = e.fogDensity;
  G.fogHeightFalloff.value = e.fogHeightFalloff;
  G.fogBaseHeight.value = e.fogBaseHeight;
  G.fogMax.value = e.fogMax;
  G.windDir.value.set(Math.cos(i.wind.dirRad), Math.sin(i.wind.dirRad));
  G.windStrength.value = i.wind.strength;
  G.windGust.value = i.wind.gust;
  G.nightWeight.value = e.nightWeight;
  G.starBrightness.value = e.starBrightness;
  G.nightSkyIntensity.value = e.nightSkyIntensity;
  G.cloudCoverage.value = e.cloudCoverage;
  G.sunVisibility.value = e.sunVisibility;
  G.waterLevel.value = i.waterLevel;
  G.waveStrength.value = i.waveScale;
  G.grassRadius.value = i.grassRadius;
  G.grassFadeStart.value = i.grassRadius * 0.8;
  G.siderealAngle.value = i.siderealAngle;
  G.moonIllumination.value = i.moonIllumination;
  // 月亮圆盘相位缺口方向：cross(moonDir, up)，月亮接近天顶时退回 +X
  const mx = e.moonDir.x;
  const my = e.moonDir.y;
  const mz = e.moonDir.z;
  let px = mz; // cross((mx,my,mz),(0,1,0)) = (mz*1 - 0, 0 - 0, 0 - mx) = (mz, 0, -mx)
  let pz = -mx;
  const pl = Math.hypot(px, pz);
  if (pl < 1e-4) {
    px = 1;
    pz = 0;
  } else {
    px /= pl;
    pz /= pl;
  }
  G.moonPerp.value.set(px, 0, pz);
  void my;
}

/** 设置天极方向（纬度，弧度）：由主入口/天空 pass 初始化时调用一次 */
export function setSkyLatitude(latRad: number): void {
  G.pole.value.set(0, Math.sin(latRad), -Math.cos(latRad));
}