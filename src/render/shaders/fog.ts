/**
 * TSL 公共雾函数（读取全局 uniform G 中的雾参数）。
 * 职责：指数高度雾 —— 光学厚度 = 距离 × 密度 × exp(-max(y - base, 0) / falloff)，
 *       amount = 1 - exp(-光学厚度)，把已着色颜色混合到雾色。地形/草/水共用，保证雾感一致。
 */
import { cameraPosition, clamp, exp, float, length, max, mix, positionWorld } from 'three/tsl';
import { G } from './globals';
import type { TslNode } from './tsl-node';

export function applyFog(litColor: TslNode, worldPos?: TslNode): TslNode {
  // worldPos 缺省用 positionWorld（地形等无顶点位移的网格）；草等自定义 positionNode 的材质需传入
  // 由 vertex 端 varying 出来的真实世界坐标，否则 positionWorld 仍停留在未位移的局部位置
  const wp: TslNode = worldPos ?? positionWorld;
  const dist = length(cameraPosition.sub(wp));
  const heightAbove = max(wp.y.sub(G.fogBaseHeight), float(0));
  const altitudeFactor = exp(float(0).sub(heightAbove.div(G.fogHeightFalloff)));
  const optical = dist.mul(G.fogDensity).mul(altitudeFactor);
  const amount = clamp(float(1).sub(exp(float(0).sub(optical))), float(0), G.fogMax);
  return mix(litColor, G.fogColor, amount);
}