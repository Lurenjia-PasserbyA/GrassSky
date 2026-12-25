/**
 * 地形高度场 —— 唯一高度数据源（渲染网格、草贴地、角色贴地三处共用）。
 * 职责：由种子化噪声叠加得到连续高度函数，并提供法线/坡度。
 * 算法：域扭曲后的多层叠加：
 *   h = base.fbm + hills.fbm + ridge.ridged × mask + detail.noise
 * 纯函数、确定性；单次采样为常数级（约 12 次 simplex）。
 */
import type { TerrainConfig } from '../../config/world';
import { clamp, smoothstep } from '../../utils/math';
import { createSimplex2D, fbm2, ridged2, type Noise2D } from '../../utils/noise';
import type { Vec3 } from '../../utils/types';

export interface HeightField {
  readonly seed: number;
  /** 世界坐标 (x,z) 处地形高度（米） */
  sampleHeight(x: number, z: number): number;
  /** 中心差分法线（步长 0.25 m）；写入 out 或新建对象 */
  sampleNormal(x: number, z: number, out?: Vec3): Vec3;
  /** 坡度角（弧度，0=平地） */
  sampleSlope(x: number, z: number): number;
}

/** 中心差分 / 梯度采样步长（米） */
export const HEIGHT_DIFF_STEP = 0.25;

export function createHeightField(cfg: TerrainConfig): HeightField {
  const s = cfg.seed | 0;
  const nBase = createSimplex2D(s ^ 0x9e3779b9);
  const nHills = createSimplex2D(s ^ 0x85ebca6b);
  const nRidge = createSimplex2D(s ^ 0xc2b2ae35);
  const nMask = createSimplex2D(s ^ 0x27d4eb2f);
  const nDetail = createSimplex2D(s ^ 0x165667b1);
  const nWarp = createSimplex2D(s ^ 0xd3a2646c);

  const warpScale = 1 / cfg.warp.wavelength;
  const baseScale = 1 / cfg.base.wavelength;
  const hillsScale = 1 / cfg.hills.wavelength;
  const ridgeScale = 1 / cfg.ridge.wavelength;
  const maskScale = 1 / cfg.ridge.maskWavelength;
  const detailScale = 1 / cfg.detail.wavelength;

  const sampleHeight = (x: number, z: number): number => {
    const wx = x + cfg.warp.amplitude * nWarp(x * warpScale, z * warpScale);
    const wz = z + cfg.warp.amplitude * nWarp(x * warpScale + 31.7, z * warpScale - 17.3);

    let h = cfg.base.amplitude * fbm2(nBase, wx * baseScale, wz * baseScale, cfg.base.octaves);
    h += cfg.hills.amplitude * fbm2(nHills, wx * hillsScale, wz * hillsScale, cfg.hills.octaves);

    // 山脊区掩码：噪声高频处隆起为山脉，其余保持丘陵
    const mask = smoothstep(0.05, cfg.ridge.maskThreshold, nMask(wx * maskScale, wz * maskScale));
    if (mask > 0) {
      h += cfg.ridge.amplitude * mask * ridged2(nRidge, wx * ridgeScale, wz * ridgeScale, cfg.ridge.octaves);
    }
    h += cfg.detail.amplitude * nDetail(x * detailScale, z * detailScale);
    return h;
  };

  const sampleNormal = (x: number, z: number, out?: Vec3): Vec3 => {
    const e = HEIGHT_DIFF_STEP;
    const hx = sampleHeight(x + e, z) - sampleHeight(x - e, z);
    const hz = sampleHeight(x, z + e) - sampleHeight(x, z - e);
    const nx = -hx;
    const ny = 2 * e;
    const nz = -hz;
    const len = Math.hypot(nx, ny, nz) || 1;
    const target = out ?? { x: 0, y: 0, z: 0 };
    target.x = nx / len;
    target.y = ny / len;
    target.z = nz / len;
    return target;
  };

  const sampleSlope = (x: number, z: number): number => {
    const e = HEIGHT_DIFF_STEP;
    const gx = (sampleHeight(x + e, z) - sampleHeight(x - e, z)) / (2 * e);
    const gz = (sampleHeight(x, z + e) - sampleHeight(x, z - e)) / (2 * e);
    return Math.atan(clamp(Math.hypot(gx, gz), 0, 1e6));
  };

  return { seed: cfg.seed, sampleHeight, sampleNormal, sampleSlope };
}

/** 便利函数：把 noise 类型再导出，便于测试直接构造 */
export type { Noise2D };