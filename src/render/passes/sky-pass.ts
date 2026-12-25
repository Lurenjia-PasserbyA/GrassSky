/**
 * 天空渲染 pass（M3）。
 * 职责：挂载一块全屏四边形（clip-space 覆盖，depthTest=false、最先绘制），每帧把相机基向量
 *       （右/上/前 + 半视场角正切 + 宽高比）写入 G.sky* uniform，天空着色器据此为每个像素反推视线方向。
 * 依赖：render/shaders/sky、render/shaders/globals。
 */
import * as THREE from 'three/webgpu';
import { TIME } from '../../config/world';
import type { FrameContext, RendererBackend, RenderPass } from '../backend';
import { G, setSkyLatitude } from '../shaders/globals';
import { createSkyMaterial } from '../shaders/sky';

export class SkyPass implements RenderPass {
  readonly id = 'sky' as const;
  readonly order = -10;

  private mesh: THREE.Mesh | null = null;
  private geometry: THREE.PlaneGeometry | null = null;
  private material: THREE.MeshBasicNodeMaterial | null = null;

  async attach(backend: RendererBackend): Promise<void> {
    setSkyLatitude((TIME.latitudeDeg * Math.PI) / 180);
    this.geometry = new THREE.PlaneGeometry(2, 2);
    this.material = createSkyMaterial();
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    mesh.matrixAutoUpdate = false;
    this.mesh = mesh;
    backend.scene.add(mesh);
  }

  update(frame: FrameContext): void {
    const yaw = frame.camera.yaw;
    const pitch = frame.camera.pitch;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    // 与 PlayerController 相机朝向约定一致：yaw=0 看向 -Z，right = (cosY, 0, -sinY)
    const fx = -sy * cp;
    const fy = sp;
    const fz = -cy * cp;
    const rx = cy;
    const ry = 0;
    const rz = -sy;
    // up = right × fwd
    const ux = ry * fz - rz * fy;
    const uy = rz * fx - rx * fz;
    const uz = rx * fy - ry * fx;
    G.skyFwd.value.set(fx, fy, fz);
    G.skyRight.value.set(rx, ry, rz);
    G.skyUp.value.set(ux, uy, uz);
    G.skyTanHalfFov.value = Math.tan(((frame.fovDeg * Math.PI) / 180) * 0.5);
    G.skyAspect.value = frame.aspect;
    frame.counters.drawCalls += 1;
    frame.counters.triangles += 2;
  }

  dispose(): void {
    if (this.mesh) this.mesh.removeFromParent();
    this.geometry?.dispose();
    this.material?.dispose();
    this.mesh = null;
    this.geometry = null;
    this.material = null;
  }
}