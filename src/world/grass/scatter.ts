/**
 * 确定性草分布（纯函数，M2）。
 * 职责：为一块世界对齐的方形草块（blockSize×blockSize）按给定密度生成实例数据；
 *       每株 y 直接来自 HeightField.sampleHeight（禁止悬空），陡坡/水下不长草。
 * 实例步长 GRASS_INSTANCE_STRIDE： [x, y(根), z, 高度, 宽度, 偏航, 相位, 色调]
 * 确定性：同一块、同一密度、同一种子永远生成完全相同的缓冲。
 */
import type { GrassConfig } from '../../config/world';
import { createSimplex2D } from '../../utils/noise';
import { hash2 } from '../../utils/rng';
import type { HeightField } from '../terrain/height';

export const GRASS_INSTANCE_STRIDE = 8;

export interface GrassBuffer {
  readonly count: number;
  /** 长度 = count × GRASS_INSTANCE_STRIDE */
  readonly data: Float32Array;
}

export interface ScatterRequest {
  readonly blockIx: number;
  readonly blockIz: number;
  /** 本块采用的密度（株/m²），已含质量档位与面板倍率 */
  readonly density: number;
  /** 种子（与地形种子配合） */
  readonly seed: number;
  /** 水位（米）：y < waterLevel + 岸线余量 的位置不长草；-Infinity 表示不排除 */
  readonly waterLevel: number;
  /** 岸线余量（米） */
  readonly shoreMargin: number;
}

/** 用于高度/色调的大尺度斑块噪声：让草地有高矮与枯荣变化 */
function patchValue(noise: (x: number, y: number) => number, x: number, z: number): number {
  return 0.5 + 0.5 * noise(x / 23, z / 23);
}

export function scatterGrassBlock(req: ScatterRequest, height: HeightField, cfg: GrassConfig, scratch?: Float32Array): GrassBuffer {
  const block = cfg.blockSize;
  const originX = req.blockIx * block;
  const originZ = req.blockIz * block;
  const cell = 1 / Math.sqrt(Math.max(req.density, 1e-6));
  const cells = Math.max(1, Math.round(block / cell));
  const maxCount = cells * cells;
  const need = maxCount * GRASS_INSTANCE_STRIDE;
  // M4：优先复用调度器对象池提供的 scratch 缓冲（长度足够时零分配）
  const out = scratch !== undefined && scratch.length >= need ? scratch : new Float32Array(need);
  const maxSlopeRad = (cfg.maxSlopeDeg * Math.PI) / 180;
  const minY = req.waterLevel + req.shoreMargin;
  const patchNoise = createSimplex2D((req.seed ^ 0x51ed270b) | 0);
  const patchNoise2 = createSimplex2D((req.seed ^ 0x2f8dd4a1) | 0);
  // 每块不同但确定的种子偏移
  const s0 = (req.seed ^ Math.imul(req.blockIx | 0, 73856093) ^ Math.imul(req.blockIz | 0, 19349663)) | 0;

  let count = 0;
  for (let cz = 0; cz < cells; cz++) {
    for (let cx = 0; cx < cells; cx++) {
      // 世界对齐的格子索引（跨块一致，避免密度变化时出现接缝）
      const gx = Math.round((originX + cx * cell) / cell);
      const gz = Math.round((originZ + cz * cell) / cell);
      const rx = hash2(gx, gz, s0);
      const rz = hash2(gx, gz, s0 ^ 0x1b873593);
      const x = originX + (cx + rx) * cell;
      const z = originZ + (cz + rz) * cell;
      const y = height.sampleHeight(x, z);
      if (y < minY) continue;
      if (height.sampleSlope(x, z) > maxSlopeRad) continue;

      const patch = patchValue(patchNoise, x, z);
      const dryness = patchValue(patchNoise2, x, z);
      const hRand = hash2(gx, gz, s0 ^ 0xcc9e2d51);
      const hScale = 0.72 + 0.5 * patch + 0.25 * (hRand - 0.5);
      const bladeH = (cfg.bladeHeightMin + (cfg.bladeHeightMax - cfg.bladeHeightMin) * hRand) * hScale;
      const wRand = hash2(gx, gz, s0 ^ 0x85ebca6b);
      const width = cfg.bladeWidth * (0.8 + 0.5 * wRand) * (0.85 + 0.3 * patch);
      const yaw = hash2(gx, gz, s0 ^ 0xc2b2ae35) * Math.PI * 2;
      const phase = hash2(gx, gz, s0 ^ 0x27d4eb2f) * 6.283185307;
      const tint = Math.min(1, Math.max(0, dryness * 0.65 + (hRand - 0.5) * 0.35));

      const o = count * GRASS_INSTANCE_STRIDE;
      out[o] = x;
      out[o + 1] = y;
      out[o + 2] = z;
      out[o + 3] = bladeH;
      out[o + 4] = width;
      out[o + 5] = yaw;
      out[o + 6] = phase;
      out[o + 7] = tint;
      count++;
    }
  }
  // 复用 scratch 时 data.length 可能大于 count×步长，调用方必须按 count 消费
  const data = out.length === count * GRASS_INSTANCE_STRIDE ? out : out.length > count * GRASS_INSTANCE_STRIDE && scratch === out ? out : out.slice(0, count * GRASS_INSTANCE_STRIDE);
  return { count, data };
}