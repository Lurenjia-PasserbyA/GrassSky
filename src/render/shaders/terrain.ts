/**
 * 地形材质（TSL，一套代码兼容 WebGPU / WebGL2）。
 * 职责：坡度着色（草/土/岩混合，岸线附近混入沙地）+ 太阳直射/月光 + 半球环境光 + 指数高度雾。
 * 光照与雾参数全部来自全局 uniform（G），由 Environment 每帧驱动（M2 静态白昼，M3 起随昼夜/天气变化）。
 */
import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalize, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { RENDER } from '../../config/render';
import { hexToLinearRgb, type MutableRgb } from '../../utils/color';
import { applyFog } from './fog';
import { G } from './globals';
import type { TslNode } from './tsl-node';

function vec3Of(c: MutableRgb): TslNode {
  return vec3(c.r, c.g, c.b);
}

export function createTerrainMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  // 用网格自带的法线属性（世界朝向，无旋转）而非 normalWorld：后者在 DoubleSide 背面（裙边内侧）会被翻转导致接缝发黑
  const N = normalize(attribute('normal', 'vec3'));

  const grassCol: TslNode = vec3Of(hexToLinearRgb(RENDER.grassColor));
  const grassDryCol: TslNode = vec3Of(hexToLinearRgb(RENDER.grassDryColor));
  const soilCol: TslNode = vec3Of(hexToLinearRgb(RENDER.soilColor));
  const rockCol: TslNode = vec3Of(hexToLinearRgb(RENDER.rockColor));
  const sandCol: TslNode = vec3Of(hexToLinearRgb(RENDER.sandColor));

  // 大尺度色块变化，避免整片纯色
  const patch = sin(positionWorld.x.mul(0.031)).mul(sin(positionWorld.z.mul(0.027))).mul(0.5).add(0.5);
  const grassMix: TslNode = mix(grassCol, grassDryCol, patch.mul(0.55));

  // 坡度：0 平地 → 1 垂直；平缓处草，中等坡度露土，陡坡为岩石
  const slope = clamp(float(1).sub(N.y), float(0), float(1));
  const soilMix = smoothstep(0.06, 0.24, slope);
  const rockMix = smoothstep(0.24, 0.5, slope);
  let albedo: TslNode = mix(mix(grassMix, soilCol, soilMix), rockCol, rockMix);

  // M3.5：岸线沙地——水位上方窄带内混入沙色（陡坡/岩石处不混）
  // 仅在水位上方窄带与浅水区形成沙地（dy = 地形高度 - 水位）：
  //   dy < -2 m 深水无沙；-2 ~ 0 m 逐渐出现；0 ~ 1.2 m 渐隐回到草地
  const dy = positionWorld.y.sub(G.waterLevel);
  const nearShore = float(1).sub(smoothstep(0.2, 1.2, dy));
  const notDeep = smoothstep(-2.0, -0.2, dy);
  const shoreBand = nearShore.mul(notDeep);
  const shoreMix = clamp(shoreBand.mul(float(1).sub(rockMix)), float(0), float(1));
  albedo = mix(albedo, sandCol, shoreMix.mul(0.85));
  // 水下地形压暗，避免露出水面前形成突兀亮块
  const under = smoothstep(0.0, -1.5, positionWorld.y.sub(G.waterLevel));
  albedo = albedo.mul(float(1).sub(under.mul(0.35)));

  // 光照：太阳直射 + 月光 + 半球环境光（夜间 sunIntensity→0 由月光接管）
  const ndl = clamp(dot(N, G.sunDir), float(0), float(1));
  const moonNdl = clamp(dot(N, G.moonDir), float(0), float(1));
  const direct = G.sunColor.mul(G.sunIntensity).mul(ndl).add(G.moonColor.mul(G.moonIntensity).mul(moonNdl));
  const hemiMix = N.y.mul(0.5).add(0.5);
  const ambient = mix(G.groundAmbient, G.skyAmbient, hemiMix).mul(G.ambientIntensity);
  const lit = albedo.mul(ambient.add(direct));

  mat.colorNode = applyFog(lit);
  return mat;
}