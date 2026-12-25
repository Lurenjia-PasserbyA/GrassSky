/**
 * 统一环境参数块 Environment（纯数据）。
 * 职责：太阳/月亮方向与颜色强度、天空天顶/地平线色、半球环境光、雾参数、夜晚权重、天气权重。
 *       所有渲染 pass 只读这一份参数，保证"天空、光照、雾、水色"一致。
 * M2：由 RENDER 常量填充静态白昼；M3 起由 evaluateEnvironment(celestial, weather) 按时间求解。
 */
import { RENDER } from '../../config/render';
import { WEATHER } from '../../config/world';
import { hexToLinearRgb, type MutableRgb } from '../../utils/color';
import type { Vec3 } from '../../utils/types';
import type { Celestial } from './solar';

/** 天气权重（与 WeatherSystem.weights 结构一致，避免循环依赖只做结构类型） */
export interface WeatherWeightTriple {
  readonly clear: number;
  readonly mist: number;
  readonly overcast: number;
}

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

// ============================================================================
// M3：按 太阳高度角 × 天气权重 求解环境（替代 M2 静态白昼）
// ============================================================================

const _dayZenith = hexToLinearRgb(RENDER.skyDayZenith);
const _dayHorizon = hexToLinearRgb(RENDER.skyDayHorizon);
const _duskZenith = hexToLinearRgb(RENDER.skyDuskZenith);
const _duskHorizon = hexToLinearRgb(RENDER.skyDuskHorizon);
const _nightZenith = hexToLinearRgb(RENDER.skyNightZenith);
const _nightHorizon = hexToLinearRgb(RENDER.skyNightHorizon);
const _sunHigh = hexToLinearRgb(RENDER.sunColor);
const _sunLow = hexToLinearRgb(RENDER.sunLowColor);
const _moon = hexToLinearRgb(RENDER.moonColor);
const _fogDay = hexToLinearRgb(RENDER.fogColor);
const _fogNight = hexToLinearRgb(RENDER.fogNightColor);
const _skyAmbDay = hexToLinearRgb(RENDER.skyAmbient);
const _skyAmbNight = hexToLinearRgb(RENDER.skyAmbientNight);
const _gndAmbDay = hexToLinearRgb(RENDER.groundAmbient);
const _gndAmbNight = hexToLinearRgb(RENDER.groundAmbientNight);

function sstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function lerp3(out: MutableRgb, a: Readonly<Rgb>, b: Readonly<Rgb>, t: number): void {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
}

/** 临时色块（模块级复用，避免每帧分配） */
const _tmpA: MutableRgb = { r: 0, g: 0, b: 0 };
const _tmpB: MutableRgb = { r: 0, g: 0, b: 0 };

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** 将颜色按 desat（0..1）向自身亮度灰化并整体乘 scale（阴天去饱和变暗） */
function grayOut(c: MutableRgb, desat: number, scale: number): void {
  const luma = c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
  c.r = (c.r + (luma - c.r) * desat) * scale;
  c.g = (c.g + (luma - c.g) * desat) * scale;
  c.b = (c.b + (luma - c.b) * desat) * scale;
}

/**
 * 由天体位置 + 天气权重求解整帧环境（就地写 out，零分配）。
 * 太阳高度角权重：夜 nightW（alt<-14° 全夜）→ 晨昏 duskW（|alt|<12°）→ 昼 dayW（alt>10° 全昼）。
 */
export function evaluateEnvironment(cel: Readonly<Celestial>, w: Readonly<WeatherWeightTriple>, out: Environment): Environment {
  const alt = cel.sunAltitudeDeg;
  const dayW = sstep(-4, 10, alt);
  const duskW = Math.max(0, 1 - Math.abs(alt) / 12);
  const nightW = 1 - sstep(-14, -3, alt);

  const pc = WEATHER.presets.clear;
  const pm = WEATHER.presets.mist;
  const po = WEATHER.presets.overcast;
  const cloud = w.clear * pc.cloudCoverage + w.mist * pm.cloudCoverage + w.overcast * po.cloudCoverage;
  const sunScale = w.clear * pc.sunScale + w.mist * pm.sunScale + w.overcast * po.sunScale;
  const fogScale = w.clear * pc.fogDensityScale + w.mist * pm.fogDensityScale + w.overcast * po.fogDensityScale;
  const starVis = w.clear * pc.starVisible + w.mist * pm.starVisible + w.overcast * po.starVisible;

  // —— 方向 ——
  out.sunDir.x = cel.sunDir.x;
  out.sunDir.y = cel.sunDir.y;
  out.sunDir.z = cel.sunDir.z;
  out.moonDir.x = cel.moonDir.x;
  out.moonDir.y = cel.moonDir.y;
  out.moonDir.z = cel.moonDir.z;

  // —— 天空色：夜 ↔ 昼，再叠加晨昏暖色，最后按天气去饱和压暗 ——
  lerp3(out.skyZenith, _nightZenith, _dayZenith, dayW);
  lerp3(_tmpA, out.skyZenith, _duskZenith, duskW * 0.55);
  const skyDim = 0.55 + 0.45 * sunScale;
  const desat = (1 - sunScale) * 0.55;
  out.skyZenith.r = _tmpA.r * skyDim;
  out.skyZenith.g = _tmpA.g * skyDim;
  out.skyZenith.b = _tmpA.b * skyDim;
  grayOut(out.skyZenith, desat, 1);

  lerp3(out.skyHorizon, _nightHorizon, _dayHorizon, dayW);
  lerp3(_tmpA, out.skyHorizon, _duskHorizon, duskW * 0.8);
  out.skyHorizon.r = _tmpA.r * skyDim;
  out.skyHorizon.g = _tmpA.g * skyDim;
  out.skyHorizon.b = _tmpA.b * skyDim;
  grayOut(out.skyHorizon, desat * 0.85, 1);

  // —— 太阳 ——
  lerp3(out.sunColor, _sunLow, _sunHigh, sstep(0, 22, alt));
  out.sunIntensity = RENDER.sunIntensity * sstep(-3, 5, alt) * sunScale;
  out.sunVisibility = sstep(-5, 1.5, alt) * sunScale;

  // —— 月亮 ——
  out.moonColor.r = _moon.r;
  out.moonColor.g = _moon.g;
  out.moonColor.b = _moon.b;
  const moonUp = sstep(-2, 8, cel.moonAltitudeDeg);
  out.moonIntensity = RENDER.moonIntensityMax * nightW * cel.moonIllumination * moonUp * (0.55 + 0.45 * starVis);

  // —— 环境光 ——
  lerp3(out.skyAmbient, _skyAmbNight, _skyAmbDay, dayW);
  grayOut(out.skyAmbient, desat * 0.6, 0.6 + 0.4 * sunScale);
  lerp3(out.groundAmbient, _gndAmbNight, _gndAmbDay, dayW);
  grayOut(out.groundAmbient, desat * 0.4, 0.65 + 0.35 * sunScale);
  out.ambientIntensity = RENDER.ambientIntensity * (0.2 + 0.8 * dayW) * (0.55 + 0.45 * sunScale) + 0.35 * out.moonIntensity;

  // —— 雾 ——
  lerp3(_tmpB, _fogNight, _fogDay, dayW);
  lerp3(out.fogColor, _tmpB, out.skyHorizon, 0.5);
  grayOut(out.fogColor, desat * 0.7, 1);
  out.fogDensity = RENDER.fogDensity * fogScale * (1 + 0.25 * nightW);
  out.fogHeightFalloff = RENDER.fogHeightFalloff;
  out.fogBaseHeight = RENDER.fogBaseHeight;
  out.fogMax = RENDER.fogMax;

  // —— 权重与夜天特征 ——
  out.nightWeight = nightW;
  out.cloudCoverage = cloud;
  out.weatherClear = w.clear;
  out.weatherMist = w.mist;
  out.weatherOvercast = w.overcast;
  out.starBrightness = nightW * starVis;
  out.nightSkyIntensity = nightW * (w.clear * 1 + w.mist * 0.15 + w.overcast * 0.03);
  return out;
}