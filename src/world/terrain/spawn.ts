/**
 * 出生点选择（纯函数）。
 * 职责：从原点出发按同心环由近到远搜索，返回第一个坡度不超过上限的位置；
 *       若搜索半径内均无平缓处，则返回全程坡度最小的采样点。确定性、无随机。
 */
import type { HeightField } from './height';

export interface SpawnOptions {
  /** 环形搜索步长（米） */
  readonly searchStep: number;
  /** 最大搜索半径（米） */
  readonly searchRadius: number;
  /** 可接受的坡度上限（度） */
  readonly maxSlopeDeg: number;
}

export interface SpawnPoint {
  readonly x: number;
  readonly z: number;
}

export function findSpawnPoint(height: HeightField, opts: SpawnOptions): SpawnPoint {
  const maxSlopeRad = (opts.maxSlopeDeg * Math.PI) / 180;
  const originSlope = height.sampleSlope(0, 0);
  if (originSlope <= maxSlopeRad) return { x: 0, z: 0 };

  let best: SpawnPoint & { slope: number } = { x: 0, z: 0, slope: originSlope };
  const rings = Math.max(1, Math.round(opts.searchRadius / opts.searchStep));
  for (let ring = 1; ring <= rings; ring++) {
    const r = ring * opts.searchStep;
    const samples = Math.max(8, Math.round((2 * Math.PI * r) / opts.searchStep));
    for (let i = 0; i < samples; i++) {
      const a = (i / samples) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const slope = height.sampleSlope(x, z);
      if (slope <= maxSlopeRad) return { x, z };
      if (slope < best.slope) best = { x, z, slope };
    }
  }
  return { x: best.x, z: best.z };
}
