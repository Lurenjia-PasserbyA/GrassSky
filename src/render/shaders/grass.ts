/**
 * 草叶材质（TSL，M2）。
 * 职责：顶点风摆（全局风场 uniform + 每株相位 + 空间相位）、距离缩放淡出、色差与透光、雾。
 * 几何：每个实例是一个"竖直草叶四边形"（positionLocal.x ∈ [-0.5, 0.5]，y ∈ [0, 1]）。
 * 实例属性：
 *   aPos  = (x, y地面, z, 高度)
 *   aMeta = (宽度, 偏航, 相位, 色调)
 * 风摆公式（M0 5.3）：位移 ∝ windStrength × (1+gust) × 高度系数² × [sin(ωt + k·s + phase) + 0.4·sin(2.3ωt + 0.7k·s + 1.7)]
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  cos,
  dot,
  float,
  instancedBufferAttribute,
  max,
  mix,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  sqrt,
  varying,
  vec3,
} from 'three/tsl';
import { RENDER } from '../../config/render';
import type { GrassConfig } from '../../config/world';
import { hexToLinearRgb } from '../../utils/color';
import { applyFog } from './fog';
import { G } from './globals';
import type { TslNode } from './tsl-node';

function rgb3(hex: string): TslNode {
  const c = hexToLinearRgb(hex);
  return vec3(c.r, c.g, c.b);
}

export function createGrassMaterial(
  cfg: GrassConfig,
  posAttr: THREE.InstancedBufferAttribute,
  metaAttr: THREE.InstancedBufferAttribute,
): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  const aPos: TslNode = instancedBufferAttribute(posAttr);
  const aMeta: TslNode = instancedBufferAttribute(metaAttr);
  const sx = positionLocal.x;
  // v 在顶点阶段参与风摆/收窄，在片元阶段参与着色（渐变/透光）：必须经 varying 传递
  const v: TslNode = varying(positionLocal.y);

  const rootX: TslNode = aPos.x;
  const rootY: TslNode = aPos.y;
  const rootZ: TslNode = aPos.z;
  const height: TslNode = aPos.w;
  const width: TslNode = aMeta.x;
  const yaw: TslNode = aMeta.y;
  const phase: TslNode = aMeta.z;
  const tint: TslNode = aMeta.w;

  const windDir: TslNode = G.windDir;
  // 摆幅系数 = 强度 × (1 + 阵风)
  const wind: TslNode = G.windStrength.mul(float(1).add(G.windGust));
  const k: TslNode = float((Math.PI * 2) / cfg.windSpatialWavelength);
  const along: TslNode = rootX.mul(windDir.x).add(rootZ.mul(windDir.y));
  const theta: TslNode = G.time.mul(cfg.windFrequency).add(along.mul(k)).add(phase);
  const sway: TslNode = sin(theta).add(sin(theta.mul(2.3).add(1.7)).mul(0.4));
  const vv: TslNode = v.mul(v);
  const bend: TslNode = sway.mul(wind).mul(cfg.windAmplitude).mul(vv);
  const lean: TslNode = wind.mul(cfg.windAmplitude * 0.45).mul(vv);
  const disp: TslNode = bend.add(lean);

  // 距离淡出：从 fadeStart 到 radius 平滑缩放至 0
  const dx = cameraPosition.x.sub(rootX);
  const dz = cameraPosition.z.sub(rootZ);
  const dist: TslNode = sqrt(dx.mul(dx).add(dz.mul(dz)));
  const fade: TslNode = clamp(float(1).sub(smoothstep(G.grassFadeStart, G.grassRadius, dist)), float(0), float(1));

  // 叶片横向展开：按偏航绕 Y 旋转，叶尖收窄
  const bladeRight: TslNode = vec3(cos(yaw), float(0), sin(yaw));
  const taper: TslNode = float(1).sub(v.mul(0.72));
  const halfW: TslNode = width.mul(sx).mul(taper).mul(fade).add(0.0001);
  const yDroop: TslNode = disp.mul(disp).mul(0.3);
  const posX: TslNode = rootX.add(bladeRight.x.mul(halfW)).add(windDir.x.mul(disp));
  const posZ: TslNode = rootZ.add(bladeRight.z.mul(halfW)).add(windDir.y.mul(disp));
  const posY: TslNode = rootY.add(height.mul(v).mul(fade)).sub(yDroop);
  mat.positionNode = vec3(posX, posY, posZ);
  // 真实世界坐标（含风摆位移）传给雾计算
  const worldPos: TslNode = varying(vec3(posX, posY, posZ));

  // —— 着色 ——
  const deepCol: TslNode = rgb3(RENDER.grassDeepColor);
  const grassCol: TslNode = rgb3(RENDER.grassColor);
  const dryCol: TslNode = rgb3(RENDER.grassDryColor);
  const albedo: TslNode = mix(deepCol, mix(grassCol, dryCol, tint), pow(v, 0.7));

  // 法线：近似朝上，随风摆方向略微倾斜
  const tiltAmt: TslNode = disp.mul(0.6);
  const N: TslNode = normalize(vec3(windDir.x.mul(tiltAmt), float(1), windDir.y.mul(tiltAmt)));
  const ndl: TslNode = clamp(dot(N, G.sunDir), float(0), float(1));
  const moonNdl: TslNode = clamp(dot(N, G.moonDir), float(0), float(1));
  const sun: TslNode = G.sunColor.mul(G.sunIntensity).mul(ndl).mul(0.85).add(
    G.sunColor.mul(G.sunIntensity).mul(pow(v, 2.0)).mul(0.22), // 叶尖透光
  );
  const moon: TslNode = G.moonColor.mul(G.moonIntensity).mul(moonNdl).mul(0.6);
  const hemi: TslNode = mix(G.groundAmbient, G.skyAmbient, float(0.7)).mul(G.ambientIntensity);
  const lit: TslNode = albedo.mul(hemi.add(sun).add(moon));

  // 远处与地面色融合 + 全局雾
  const groundCol: TslNode = rgb3(RENDER.grassColor);
  const faded: TslNode = mix(groundCol, lit, fade);
  mat.colorNode = applyFog(faded, worldPos);

  // 抑制未使用告警（max 在类型层面保留给未来扩展）
  void max;
  return mat;
}