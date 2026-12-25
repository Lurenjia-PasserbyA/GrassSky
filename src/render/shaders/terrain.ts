/**
 * 地形材质（TSL，一套代码兼容 WebGPU / WebGL2）。
 * 职责：坡度着色（草/土/岩混合）+ 固定太阳直射 + 半球环境光 + 指数高度雾。
 * 说明：M1 为静态白昼光照（常量来自 config/render.ts）；M3 起改由 Environment 驱动。
 */
import * as THREE from 'three/webgpu';
import { attribute, clamp, dot, float, mix, normalize, positionWorld, sin, smoothstep, vec3 } from 'three/tsl';
import { RENDER } from '../../config/render';
import { applyFog } from './fog';

function linearRgb(hex: string): { r: number; g: number; b: number } {
  const c = new THREE.Color(hex); // 自动从 sRGB 转到线性工作空间
  return { r: c.r, g: c.g, b: c.b };
}

export function createTerrainMaterial(): THREE.MeshBasicNodeMaterial {
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });

  // 用网格自带的法线属性（世界朝向，无旋转）而非 normalWorld：后者在 DoubleSide 背面（裙边内侧）会被翻转导致接缝发黑
  const N = normalize(attribute('normal', 'vec3'));
  const L = normalize(vec3(RENDER.sunDir.x, RENDER.sunDir.y, RENDER.sunDir.z));

  const grass = linearRgb(RENDER.grassColor);
  const grassDry = linearRgb(RENDER.grassDryColor);
  const soil = linearRgb(RENDER.soilColor);
  const rock = linearRgb(RENDER.rockColor);
  const skyAmb = linearRgb(RENDER.skyAmbient);
  const groundAmb = linearRgb(RENDER.groundAmbient);
  const sunCol = linearRgb(RENDER.sunColor);
  const fogCol = linearRgb(RENDER.fogColor);

  // 大尺度色块变化，避免整片纯色
  const patch = sin(positionWorld.x.mul(0.031)).mul(sin(positionWorld.z.mul(0.027))).mul(0.5).add(0.5);
  const grassMix = mix(vec3(grass.r, grass.g, grass.b), vec3(grassDry.r, grassDry.g, grassDry.b), patch.mul(0.55));

  // 坡度：0 平地 → 1 垂直；平缓处草，中等坡度露土，陡坡为岩石
  const slope = clamp(float(1).sub(N.y), float(0), float(1));
  const soilMix = smoothstep(0.06, 0.24, slope);
  const rockMix = smoothstep(0.24, 0.5, slope);
  const albedo = mix(mix(grassMix, vec3(soil.r, soil.g, soil.b), soilMix), vec3(rock.r, rock.g, rock.b), rockMix);

  // 光照：太阳直射 + 半球环境光
  const ndl = clamp(dot(N, L), float(0), float(1));
  const sun = vec3(sunCol.r, sunCol.g, sunCol.b).mul(float(RENDER.sunIntensity)).mul(ndl);
  const hemiMix = N.y.mul(0.5).add(0.5);
  const ambient = mix(vec3(groundAmb.r, groundAmb.g, groundAmb.b), vec3(skyAmb.r, skyAmb.g, skyAmb.b), hemiMix).mul(
    float(RENDER.ambientIntensity),
  );
  const lit = albedo.mul(ambient.add(sun));

  mat.colorNode = applyFog(lit, {
    color: fogCol,
    density: RENDER.fogDensity,
    heightFalloff: RENDER.fogHeightFalloff,
    baseHeight: RENDER.fogBaseHeight,
    max: RENDER.fogMax,
  });
  return mat;
}