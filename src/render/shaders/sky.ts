/**
 * 天空材质（TSL，M3 星空 / M4 云层）。
 * 职责：全屏四边形（clip-space 覆盖），按像素反推视线方向 ray，依次合成：
 *   1) 天顶→地平线渐变（下方半球渐暗）
 *   2) 太阳圆盘 + 两层光晕、月亮圆盘（带月相缺口）+ 月晕
 *   3) 星空：绕北天极旋转 3 层哈希星点（大小/密度/闪烁不同）+ 地平消光
 *   4) 银河带：沿银道法线的指数带 × 分形噪声
 *   5) 云层（M4）：高度平面求交 + 分形噪声，随风平移，云量由天气权重驱动，星空被云遮挡
 * 约束：不透明、不写深度、最先绘制（renderOrder 最低）；所有输入来自 G uniform。
 */
import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  clamp,
  cos,
  cross,
  dot,
  exp,
  float,
  floor,
  fract,
  max,
  mix,
  mx_fractal_noise_float,
  normalize,
  positionLocal,
  pow,
  sin,
  smoothstep,
  step,
  varying,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { G } from './globals';
import type { TslNode } from './tsl-node';

/** 单层星点：方向落在立方格子内，按格心哈希决定"是否有星"与亮度，返回 0..1 强度 */
function starLayer(dir: TslNode, scale: number, density: number, twinkleRate: number, twinklePhase: number): TslNode {
  const p: TslNode = dir.mul(scale);
  const cell: TslNode = floor(p);
  const f: TslNode = fract(p).sub(0.5);
  const h1 = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const h2 = fract(sin(dot(cell, vec3(39.3468, 11.135, 83.155))).mul(24634.6345));
  const present: TslNode = step(float(1 - density), h1);
  const d2: TslNode = f.x.mul(f.x).add(f.y.mul(f.y)).add(f.z.mul(f.z));
  const core: TslNode = smoothstep(0.02, 0.0, d2);
  const tw: TslNode = float(0.72).add(sin(G.time.mul(twinkleRate).add(h2.mul(50.0)).add(twinklePhase)).mul(0.28));
  return core.mul(present).mul(float(0.35).add(h2.mul(0.65))).mul(tw);
}

export function createSkyMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ depthTest: false, depthWrite: false });
  mat.vertexNode = vec4(positionLocal.x, positionLocal.y, 1.0, 1.0) as unknown as typeof mat.vertexNode;

  // 由顶点插值得到的 NDC（-1..1）→ 视线方向（与 screenUV 朝向无关，不依赖后端约定）
  const ndc: TslNode = varying(vec2(positionLocal.x, positionLocal.y));
  const tanH: TslNode = G.skyTanHalfFov;
  const ray: TslNode = normalize(
    G.skyFwd.add(G.skyRight.mul(ndc.x.mul(G.skyAspect).mul(tanH))).add(G.skyUp.mul(ndc.y.mul(tanH))),
  );
  const up: TslNode = ray.y;

  // —— 1) 天空渐变 ——
  const horizonT = exp(max(up, float(0)).mul(-4.2));
  let sky: TslNode = mix(G.skyZenith, G.skyHorizon, horizonT);
  // 地平线下方：向雾色/暗地面过渡
  const below = smoothstep(0.0, -0.25, up);
  sky = mix(sky, mix(G.skyHorizon, G.skyHorizon.mul(0.35), 0.6), below);

  // —— 2) 太阳 ——
  const sd = dot(ray, G.sunDir);
  const sunDisc = smoothstep(0.99955, 0.99982, sd);
  const sunHalo = pow(max(sd, float(0)), 160.0).mul(0.55).add(pow(max(sd, float(0)), 14.0).mul(0.16));
  const sunTerm = G.sunColor.mul(sunDisc.mul(7.0).add(sunHalo)).mul(G.sunVisibility).mul(G.sunIntensity.mul(0.85).add(0.15));

  // —— 3) 月亮（仅夜间，且在地平线上） ——
  const md = dot(ray, G.moonDir);
  const moonDisc = smoothstep(0.99955, 0.99982, md);
  const moonVis = smoothstep(-0.02, 0.06, G.moonDir.y).mul(G.nightWeight);
  // 月相缺口：被"影子圆"遮住的区域变暗（新月附近几乎全暗，满月无缺口）
  const crescent = float(1).sub(smoothstep(0.35, 0.5, G.moonIllumination));
  const shiftAmt = crescent.mul(float(1).sub(G.moonIllumination.mul(2.0))).mul(0.045);
  const shiftDir: TslNode = normalize(G.moonDir.add(G.moonPerp.mul(shiftAmt)));
  const shadowDisc = smoothstep(0.9996, 0.99985, dot(ray, shiftDir)).mul(crescent);
  const moonLit = moonDisc.mul(float(1).sub(shadowDisc.mul(0.92))).mul(float(0.45).add(G.moonIllumination.mul(0.55)));
  const moonHalo = pow(max(md, float(0)), 90.0).mul(0.22);
  const moonTerm = G.moonColor.mul(moonLit.mul(2.4).add(moonHalo)).mul(moonVis);

  // —— 4) 星空（绕天极旋转） ——
  const ang: TslNode = G.siderealAngle;
  const ca: TslNode = cos(ang);
  const sa: TslNode = sin(ang);
  const rot: TslNode = ray.mul(ca).add(cross(G.pole, ray).mul(sa)).add(G.pole.mul(dot(G.pole, ray).mul(float(1).sub(ca))));
  const stars: TslNode = starLayer(rot, 95.0, 0.09, 1.7, 0.0)
    .mul(1.0)
    .add(starLayer(rot, 160.0, 0.06, 2.6, 1.3).mul(0.62))
    .add(starLayer(rot, 260.0, 0.04, 3.9, 2.1).mul(0.38));
  const horizonFade = smoothstep(-0.02, 0.28, up);
  const starColor = vec3(0.86, 0.9, 1.0);
  const starTerm = starColor.mul(stars).mul(G.starBrightness).mul(horizonFade);

  // —— 5) 银河带 ——
  const gd: TslNode = dot(rot, G.galaxyNormal);
  const band = exp(gd.mul(gd).div(0.05).mul(-1.0));
  const mn1 = mx_fractal_noise_float(rot.mul(4.0), 4, 2.0, 0.5);
  const mn2 = mx_fractal_noise_float(rot.mul(9.0).add(vec3(3.1, 7.7, 1.3)), 3, 2.0, 0.5);
  const dust = smoothstep(-0.35, 0.45, mn2);
  const mw = band.mul(smoothstep(-0.5, 0.55, mn1)).mul(float(1).sub(dust.mul(0.65)));
  const mwTerm = vec3(0.52, 0.6, 0.86).mul(mw).mul(0.3).mul(G.nightSkyIntensity).mul(horizonFade).mul(1.15);

  // —— 6) 云层（M4）：高度平面求交 + 分形噪声，受风平移 ——
  const cloudH = 1400.0;
  const tPlane = float(cloudH).sub(cameraPosition.y).div(max(up, 0.03));
  const wx: TslNode = G.windDir.x;
  const wz: TslNode = G.windDir.y;
  const driftSpd = G.time.mul(G.windStrength.mul(1.0).add(0.25)).mul(26.0);
  const cx: TslNode = cameraPosition.x.add(ray.x.mul(tPlane)).add(wx.mul(driftSpd));
  const cz: TslNode = cameraPosition.z.add(ray.z.mul(tPlane)).add(wz.mul(driftSpd));
  const cn = mx_fractal_noise_float(vec3(cx.mul(0.00055), float(0.3), cz.mul(0.00055)), 5, 2.0, 0.52);
  const cn2 = mx_fractal_noise_float(vec3(cx.mul(0.0017).add(11.3), float(1.7), cz.mul(0.0017).add(5.1)), 3, 2.0, 0.5);
  const cover = G.cloudCoverage;
  const cloudField = cn.mul(0.72).add(cn2.mul(0.28)).mul(0.5).add(0.5);
  const cloudRaw = smoothstep(float(1.0).sub(cover).mul(0.92), float(1.0).sub(cover).mul(0.92).add(0.28), cloudField);
  const cloudMask = cloudRaw.mul(smoothstep(0.0, 0.12, up));
  const dayLum = clamp(G.sunDir.y.mul(1.4).add(0.25), float(0), float(1));
  const cloudBright = mix(vec3(0.07, 0.085, 0.12), vec3(0.95, 0.95, 0.97), dayLum).add(
    G.sunColor.mul(pow(max(sd, float(0)), 6.0).mul(0.35)).mul(G.sunVisibility),
  );
  const cloudColor = cloudBright.mul(float(0.78).add(cloudField.mul(0.35)));

  // —— 合成 ——
  let col: TslNode = sky.add(sunTerm).add(moonTerm);
  col = col.add(starTerm.mul(float(1).sub(cloudMask))).add(mwTerm.mul(float(1).sub(cloudMask)));
  col = mix(col, cloudColor, cloudMask.mul(0.94));
  mat.colorNode = col;
  return mat;
}