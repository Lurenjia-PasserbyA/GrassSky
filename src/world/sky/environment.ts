/**
 * 统一环境参数块 Environment（纯数据）。
 * 职责：太阳/月亮方向与颜色强度、天空天顶/地平线色、半球环境光、雾参数、夜晚权重、天气权重。
 *       所有渲染 pass 只读这一份参数，保证"天空、光照、雾、水色"一致。
 * M2：由 RENDER 常量填充静态白昼；M3 起由 evaluateEnvironment(celestial, weather) 按时间求解。
 */
import { RENDER } from '../../config/render';
import { hexToLinearRgb, type MutableRgb } from '../../utils/color';
import type { Vec3 } from '../../utils/types';

export interface Environment {
  readonly sunDir: Vec3;
  readonly moonDir: Vec3;
  readonly sunColor: MutableRgb;
  sunIntensity: number;
  readonly moonColor: MutableRgb;
  moonIntensity: number;
  readonly skyZenith: MutableRgb;
  readonly skyHorizon: MutableRgb;
  readonly skyAmbient: MutableRgb;
  readonly groundAmbient: MutableRgb;
  ambientIntensity: number;
  readonly fogColor: MutableRgb;
  fogDensity: number;
  fogHeightFalloff: number;
  fogBaseHeight: number;
  fogMax: number;
  /** 0=白天 1=深夜（星空/月光权重） */
  nightWeight: number;
  /** 太阳直射可见度（夜间 0；阴天/薄雾衰减） */
  sunVisibility: number;
  /** 云量 0..1 */
  cloudCoverage: number;
  /** 天气权重（三档归一化之和 = 1） */
  weatherClear: number;
  weatherMist: number;
  weatherOvercast: number;
  /** 星空亮度倍率（含天气衰减） */
  starBrightness: number;
  /** 银河流星等夜天特征强度 0..1 */
  nightSkyIntensity: number;
}

/** 创建全零环境块，随后由填充函数写入 */
export function createEnvironment(): Environment {
  return {
    sunDir: { x: 0, y: 1, z: 0 },
    moonDir: { x: 0, y: -1, z: 0 },
    sunColor: { r: 1, g: 1, b: 1 },
    sunIntensity: 1,
    moonColor: { r: 0.6, g: 0.7, b: 0.9 },
    moonIntensity: 0,
    skyZenith: { r: 0.2, g: 0.4, b: 0.8 },
    skyHorizon: { r: 0.6, g: 0.75, b: 0.9 },
    skyAmbient: { r: 0.5, g: 0.65, b: 1 },
    groundAmbient: { r: 0.1, g: 0.14, b: 0.08 },
    ambientIntensity: 0.6,
    fogColor: { r: 0.5, g: 0.65, b: 0.8 },
    fogDensity: 0.00024,
    fogHeightFalloff: 300,
    fogBaseHeight: 0,
    fogMax: 0.94,
    nightWeight: 0,
    sunVisibility: 1,
    cloudCoverage: 0.25,
    weatherClear: 1,
    weatherMist: 0,
    weatherOvercast: 0,
    starBrightness: 0,
    nightSkyIntensity: 0,
  };
}

/** M2：用 RENDER 里的静态白昼常量填充环境（M3 会被 evaluateEnvironment 取代） */
export function writeStaticDayEnvironment(out: Environment): Environment {
  const sun = hexToLinearRgb(RENDER.sunColor);
  const sky = hexToLinearRgb(RENDER.skyAmbient);
  const ground = hexToLinearRgb(RENDER.groundAmbient);
  const fog = hexToLinearRgb(RENDER.fogColor);
  const len = Math.hypot(RENDER.sunDir.x, RENDER.sunDir.y, RENDER.sunDir.z) || 1;
  out.sunDir.x = RENDER.sunDir.x / len;
  out.sunDir.y = RENDER.sunDir.y / len;
  out.sunDir.z = RENDER.sunDir.z / len;
  out.sunColor.r = sun.r;
  out.sunColor.g = sun.g;
  out.sunColor.b = sun.b;
  out.sunIntensity = RENDER.sunIntensity;
  out.skyAmbient.r = sky.r;
  out.skyAmbient.g = sky.g;
  out.skyAmbient.b = sky.b;
  out.groundAmbient.r = ground.r;
  out.groundAmbient.g = ground.g;
  out.groundAmbient.b = ground.b;
  out.ambientIntensity = RENDER.ambientIntensity;
  out.fogColor.r = fog.r;
  out.fogColor.g = fog.g;
  out.fogColor.b = fog.b;
  out.fogDensity = RENDER.fogDensity;
  out.fogHeightFalloff = RENDER.fogHeightFalloff;
  out.fogBaseHeight = RENDER.fogBaseHeight;
  out.fogMax = RENDER.fogMax;
  out.nightWeight = 0;
  out.sunVisibility = 1;
  out.moonIntensity = 0;
  out.cloudCoverage = 0.25;
  out.weatherClear = 1;
  out.weatherMist = 0;
  out.weatherOvercast = 0;
  out.starBrightness = 0;
  out.nightSkyIntensity = 0;
  // 静态白昼的天空色（M3 起由太阳高度角求解）
  const zenith = hexToLinearRgb(RENDER.skyDayZenith);
  out.skyZenith.r = zenith.r;
  out.skyZenith.g = zenith.g;
  out.skyZenith.b = zenith.b;
  const horizon = hexToLinearRgb(RENDER.skyDayHorizon);
  out.skyHorizon.r = horizon.r;
  out.skyHorizon.g = horizon.g;
  out.skyHorizon.b = horizon.b;
  return out;
}