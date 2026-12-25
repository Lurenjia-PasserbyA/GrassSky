/**
 * 太阳 / 月亮位置求解（纯数学，M3）。
 * 坐标系约定：东 = +X，北 = -Z，南 = +Z，上 = +Y；方位角 A 自北起顺时针（东=90°，南=180°，西=270°）。
 * 公式：
 *   太阳赤纬 δ = 23.44° · sin(2π (dayOfYear - 81) / 365)
 *   时角   H = (hours - 12) · 15°
 *   高度角 sin(el) = sinφ·sinδ + cosφ·cosδ·cosH
 *   方位角 cosA = (sinδ - sin(el)·sinφ) / (cos(el)·cosφ)，上午取 360°-A
 *   方向   dir = (cos(el)·sinA, sin(el), -cos(el)·cosA)
 * 月亮：同一公式，时角加 2π·phase（phase 0 新月 → 与太阳同向；0.5 满月 → 反向），
 *       被照亮比例 = (1 - cos(2π·phase)) / 2；恒星时角 = 2π · hours / 23.9344696。
 */
import { hexToLinearRgb } from '../../utils/color';
import type { Vec3 } from '../../utils/types';

const DEG = Math.PI / 180;
const AXIAL_TILT_DEG = 23.44;
const SIDEREAL_DAY_HOURS = 23.9344696;
const TWO_PI = Math.PI * 2;

export interface Celestial {
  readonly sunDir: Vec3;
  readonly moonDir: Vec3;
  /** 太阳高度角（度）：<0 在地平线下 */
  sunAltitudeDeg: number;
  /** 太阳方位角（度，自北顺时针） */
  sunAzimuthDeg: number;
  moonAltitudeDeg: number;
  moonAzimuthDeg: number;
  /** 月相 0..1（0 新月、0.5 满月） */
  moonPhase: number;
  /** 月亮被照亮比例 0..1 */
  moonIllumination: number;
  /** 恒星旋转角（弧度），随 hours 线性增长 */
  siderealAngle: number;
}

export function createCelestial(): Celestial {
  return {
    sunDir: { x: 0, y: 1, z: 0 },
    moonDir: { x: 0, y: -1, z: 0 },
    sunAltitudeDeg: 90,
    sunAzimuthDeg: 180,
    moonAltitudeDeg: -90,
    moonAzimuthDeg: 0,
    moonPhase: 0.5,
    moonIllumination: 1,
    siderealAngle: 0,
  };
}

interface AltAz {
  altitudeDeg: number;
  azimuthDeg: number;
}

/** 由纬度、赤纬、时角求高度角/方位角与方向向量（写入 outDir） */
function solveBody(latRad: number, declRad: number, hourAngleRad: number, outDir: Vec3, out: AltAz): void {
  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDec = Math.sin(declRad);
  const cosDec = Math.cos(declRad);
  const cosH = Math.cos(hourAngleRad);
  const sinEl = Math.max(-1, Math.min(1, sinLat * sinDec + cosLat * cosDec * cosH));
  const el = Math.asin(sinEl);
  const cosEl = Math.cos(el);
  // 方位角：cosA 公式在极区/天顶附近数值不稳，用 atan2 形式更稳
  const y = -cosDec * Math.sin(hourAngleRad); // 东向分量（H<0 上午 → 东为正）
  const x = sinDec * cosLat - cosDec * sinLat * cosH; // 北向分量
  let az = Math.atan2(y, x);
  if (az < 0) az += TWO_PI;
  out.altitudeDeg = el / DEG;
  out.azimuthDeg = az / DEG;
  // dir = (cos(el)·sinA, sin(el), -cos(el)·cosA) = (东, 上, 南)
  const cosAz = Math.cos(az);
  const sinAz = Math.sin(az);
  outDir.x = cosEl * sinAz;
  outDir.y = sinEl;
  outDir.z = -cosEl * cosAz;
}

export interface SolarParams {
  readonly latitudeDeg: number;
  readonly dayOfYear: number;
  readonly moonPhase: number;
}

/**
 * 求解给定时刻的太阳/月亮/恒星参数（就地写入 out，零分配）。
 * @param hours 一天内时刻（小时，任意实数按 24 取模）
 */
export function computeCelestial(hours: number, p: SolarParams, out: Celestial): Celestial {
  const h = ((hours % 24) + 24) % 24;
  const latRad = p.latitudeDeg * DEG;
  const declSun = AXIAL_TILT_DEG * DEG * Math.sin((TWO_PI * (p.dayOfYear - 81)) / 365);
  const hourAngleSun = ((h - 12) * 15) * DEG;

  const altAz: AltAz = { altitudeDeg: 0, azimuthDeg: 0 };
  solveBody(latRad, declSun, hourAngleSun, out.sunDir, altAz);
  out.sunAltitudeDeg = altAz.altitudeDeg;
  out.sunAzimuthDeg = altAz.azimuthDeg;

  // 月亮：时角加 2π·phase；赤纬随相位做小幅摆动（模拟白道倾角 ±5°，让月亮高度角与太阳略有差异）
  const phase = ((p.moonPhase % 1) + 1) % 1;
  const moonDecl = declSun + 5 * DEG * Math.sin(TWO_PI * phase);
  const hourAngleMoon = hourAngleSun + TWO_PI * phase;
  solveBody(latRad, moonDecl, hourAngleMoon, out.moonDir, altAz);
  out.moonAltitudeDeg = altAz.altitudeDeg;
  out.moonAzimuthDeg = altAz.azimuthDeg;

  out.moonPhase = phase;
  out.moonIllumination = (1 - Math.cos(TWO_PI * phase)) / 2;
  out.siderealAngle = (TWO_PI * h) / SIDEREAL_DAY_HOURS;
  return out;
}

/** 供 TSL 层使用的线性月亮颜色（缓存一次） */
export const MOON_LINEAR = hexToLinearRgb('#a8c0e8');