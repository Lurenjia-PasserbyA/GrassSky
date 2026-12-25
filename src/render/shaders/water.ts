/**
 * 水面材质（TSL，M3.5）。
 * 职责：按水深渐变（浅青→深蓝）、菲涅尔混入天空色、太阳/月亮高光、风驱动解析波纹法线、
 *       岸线白沫、指数高度雾；透明度随水深平滑淡入，使水面在陆地交界处自然收边（无需 CPU 裁三角形）。
 * 几何：世界坐标网格（position = (x, 水位, z)），顶点属性 aDepth = 水位 - 地形高度；
 *       顶点按局部波高做小幅起伏（深水处起伏大，岸边衰减为 0）；片元用同一波函数解析求法线。
 */
import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  clamp,
  cos,
  dot,
  exp,
  float,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  reflect,
  sin,
  smoothstep,
  varying,
  vec3,
} from 'three/tsl';
import { RENDER } from '../../config/render';
import type { WaterConfig } from '../../config/world';
import { hexToLinearRgb } from '../../utils/color';
import { applyFog } from './fog';
import { G } from './globals';
import type { TslNode } from './tsl-node';

function rgb3(hex: string): TslNode {
  const c = hexToLinearRgb(hex);
  return vec3(c.r, c.g, c.b);
}

export function createWaterMaterial(cfg: WaterConfig): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });

  const aDepth: TslNode = attribute('aDepth', 'float');
  const depthClamped: TslNode = clamp(aDepth, float(0), float(1.5));

  const k: TslNode = float(cfg.waveScale);
  const amp: TslNode = G.waveStrength;
  const t: TslNode = G.time;
  // 风向单位向量（xz）
  const wdx: TslNode = G.windDir.x;
  const wdz: TslNode = G.windDir.y;
  // 次波方向：风向旋转 50°
  const sdx: TslNode = wdx.mul(0.64).sub(wdz.mul(0.77));
  const sdz: TslNode = wdx.mul(0.77).add(wdz.mul(0.64));
  const k2: TslNode = k.mul(2.7);

  const px: TslNode = positionLocal.x;
  const pz: TslNode = positionLocal.z;
  const theta1: TslNode = px.mul(wdx).add(pz.mul(wdz)).mul(k).add(t.mul(1.35));
  const theta2: TslNode = px.mul(sdx).add(pz.mul(sdz)).mul(k2).sub(t.mul(1.9));

  // 顶点起伏：波高 × 风强 × 水深衰减（浅水/岸边不起伏）
  const waveH: TslNode = sin(theta1).mul(0.35).add(sin(theta2).mul(0.2));
  const dyV: TslNode = waveH.mul(amp).mul(float(0.35)).mul(clamp(depthClamped, float(0), float(1)));
  mat.positionNode = vec3(px, positionLocal.y.add(dyV), pz) as unknown as typeof mat.positionNode;

  // —— 片元：属性经 varying 传入 ——
  const vDepth: TslNode = varying(aDepth);
  const vWorld: TslNode = varying(vec3(px, positionLocal.y.add(dyV), pz));
  const depth: TslNode = max(vDepth, float(0));

  // 解析法线：N = normalize(-∂h/∂x, 1, -∂h/∂z)
  const c1: TslNode = cos(theta1).mul(amp).mul(0.35).mul(k);
  const c2: TslNode = cos(theta2).mul(amp).mul(0.2).mul(k2);
  const dhdx: TslNode = c1.mul(wdx).add(c2.mul(sdx));
  const dhdz: TslNode = c1.mul(wdz).add(c2.mul(sdz));
  const N: TslNode = normalize(vec3(dhdx.negate(), float(1), dhdz.negate()));

  // 水深渐变
  const shallowCol: TslNode = rgb3(RENDER.waterShallowColor);
  const deepCol: TslNode = rgb3(RENDER.waterDeepColor);
  const waterCol: TslNode = mix(shallowCol, deepCol, smoothstep(cfg.shallowDepth, cfg.deepDepth, depth));

  // 视角 & 菲涅尔 → 天空反射色
  const viewDir: TslNode = normalize(cameraPosition.sub(vWorld));
  const ndv: TslNode = clamp(dot(N, viewDir), float(0), float(1));
  const fresnel: TslNode = pow(float(1).sub(ndv), float(5)).mul(0.72).add(0.04);
  // 反射方向（关于法线反射视线）→ 天顶/地平线渐变
  const refl: TslNode = reflect(viewDir.negate(), N);
  const horizonT: TslNode = exp(max(refl.y, float(0)).mul(-4.2));
  const skyRefl: TslNode = mix(G.skyZenith, G.skyHorizon, horizonT);
  let col: TslNode = mix(waterCol, skyRefl, clamp(fresnel, float(0), float(0.85)));

  // 光照：太阳/月亮高光（Blinn-Phong，窄高光 + 宽泛光）
  const sunH: TslNode = normalize(G.sunDir.add(viewDir));
  const sunSpec: TslNode = pow(max(dot(N, sunH), float(0)), 240.0).mul(2.6).add(pow(max(dot(N, sunH), float(0)), 24.0).mul(0.16));
  const moonH: TslNode = normalize(G.moonDir.add(viewDir));
  const moonSpec: TslNode = pow(max(dot(N, moonH), float(0)), 200.0).mul(1.8);
  col = col
    .add(G.sunColor.mul(sunSpec).mul(G.sunIntensity).mul(G.sunVisibility))
    .add(G.moonColor.mul(moonSpec).mul(G.moonIntensity));

  // 岸线白沫：浅水带内随波纹闪烁
  const foamWave: TslNode = sin(px.mul(1.3).add(t.mul(2.1))).mul(sin(pz.mul(1.1).sub(t.mul(1.7)))).mul(0.5).add(0.5);
  const foamBand: TslNode = smoothstep(0.38, 0.03, depth);
  const foam: TslNode = clamp(foamBand.mul(foamWave.mul(0.7).add(0.3)).mul(cfg.shorelineFoam).mul(1.6), float(0), float(1));
  col = mix(col, rgb3(RENDER.waterFoamColor), foam.mul(0.85));

  // 透明度：岸边淡入（避免硬切）+ 菲涅尔/白沫增厚
  const alpha: TslNode = clamp(
    smoothstep(0.0, 0.3, depth).mul(float(0.52).add(fresnel.mul(0.35))).add(foam.mul(0.45)),
    float(0),
    float(0.95),
  );
  mat.opacityNode = alpha;
  mat.colorNode = applyFog(col, vWorld);
  return mat;
}
