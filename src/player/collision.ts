/**
 * 水平移动碰撞：简化胶囊 vs 高度场（M1 只用高度场采样）。
 * 职责：resolveHorizontalMove —— 目标点可走则直接走；目标点坡度过陡时：
 *       ① 若在下降（目标坡度小于当前坡度）允许通过；② 否则尝试沿等高线滑动；③ 仍不可行则阻挡。
 * 纯函数，可在 Node 中单测。
 */
import type { ControlsConfig } from '../config/controls';
import type { HeightField } from '../world/terrain/height';

export interface MoveResult {
  /** 解算后的位置 */
  readonly x: number;
  readonly z: number;
  /** 是否完全被阻挡（无法前进） */
  readonly blocked: boolean;
  /** 目标点坡度（弧度） */
  readonly slopeRad: number;
}

const GRAD_EPS = 0.5;

export function resolveHorizontalMove(
  x: number,
  z: number,
  dx: number,
  dz: number,
  height: HeightField,
  cfg: ControlsConfig,
): MoveResult {
  const slopeCur = height.sampleSlope(x, z);
  if (dx === 0 && dz === 0) return { x, z, blocked: false, slopeRad: slopeCur };

  const tx = x + dx;
  const tz = z + dz;
  const slopeT = height.sampleSlope(tx, tz);
  if (slopeT <= cfg.maxSlopeRad || slopeT < slopeCur) {
    return { x: tx, z: tz, blocked: false, slopeRad: slopeT };
  }

  // 梯度 → 等高线单位方向（⊥ 梯度）
  const gx = (height.sampleHeight(tx + GRAD_EPS, tz) - height.sampleHeight(tx - GRAD_EPS, tz)) / (2 * GRAD_EPS);
  const gz = (height.sampleHeight(tx, tz + GRAD_EPS) - height.sampleHeight(tx, tz - GRAD_EPS)) / (2 * GRAD_EPS);
  const gLen = Math.hypot(gx, gz);
  if (gLen < 1e-6) return { x: tx, z: tz, blocked: false, slopeRad: slopeT };

  const cx = -gz / gLen;
  const cz = gx / gLen;
  const along = dx * cx + dz * cz;
  const sx = x + cx * along;
  const sz = z + cz * along;
  const movedDist = Math.hypot(sx - x, sz - z);
  const slopeS = height.sampleSlope(sx, sz);
  if (movedDist > 1e-4 && slopeS <= cfg.maxSlopeRad) {
    return { x: sx, z: sz, blocked: false, slopeRad: slopeS };
  }
  return { x, z, blocked: true, slopeRad: slopeT };
}