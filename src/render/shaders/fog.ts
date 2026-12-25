/**
 * TSL 公共雾函数。
 * 职责：指数高度雾 —— 光学厚度 = 距离 × 密度 × exp(-max(y - base, 0) / falloff)，
 *       amount = 1 - exp(-光学厚度)，把已着色颜色混合到雾色。地形/草/水（M2/M3.5）共用。
 */
import type { Node } from 'three/webgpu';
import { cameraPosition, clamp, exp, float, length, max, mix, positionWorld, vec3 } from 'three/tsl';
import type { Rgb } from '../../config/render';

export interface FogParams {
  readonly color: Rgb;
  readonly density: number;
  readonly heightFalloff: number;
  readonly baseHeight: number;
  /** 雾的最大占比（0..1） */
  readonly max: number;
}

type TslColor = Node<'vec3'>;

export function applyFog(litColor: TslColor, fog: FogParams): TslColor {
  const dist = length(cameraPosition.sub(positionWorld));
  const heightAbove = max(positionWorld.y.sub(float(fog.baseHeight)), float(0));
  const altitudeFactor = exp(float(0).sub(heightAbove.div(float(fog.heightFalloff))));
  const optical = dist.mul(float(fog.density)).mul(altitudeFactor);
  const amount = clamp(float(1).sub(exp(float(0).sub(optical))), float(0), float(fog.max));
  return mix(litColor, vec3(fog.color.r, fog.color.g, fog.color.b), amount);
}