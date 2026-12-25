/**
 * 草地渲染 pass（M2）。
 * 职责：维护一块"实例四边形"几何体 + 两条实例属性（位置/形态），当 GrassScheduler 的
 *       缓冲版本号变化时把新实例数据上传 GPU；每帧驱动调度器分片构建并累计渲染计数。
 * 依赖：world/grass/schedule（消费）、render/shaders/grass。
 */
import * as THREE from 'three/webgpu';
import type { QualityPreset } from '../../config/quality';
import { QUALITY_ORDER, QUALITY_PRESETS } from '../../config/quality';
import type { GrassConfig } from '../../config/world';
import type { GrassScheduler } from '../../world/grass/schedule';
import { GRASS_INSTANCE_STRIDE } from '../../world/grass/scatter';
import type { FrameContext, RendererBackend, RenderPass } from '../backend';
import { createGrassMaterial } from '../shaders/grass';
import { G } from '../shaders/globals';

/** 基础草叶四边形：positionLocal.x ∈ [-0.5, 0.5], y ∈ [0, 1] */
const BASE_POSITIONS = new Float32Array([-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0]);
const BASE_INDICES = [0, 2, 1, 1, 2, 3];
/** 每实例属性分量数：aPos(x,y,z,h) + aMeta(w,yaw,phase,tint) */
const ATTR_COMPONENTS = 4;

export class GrassPass implements RenderPass {
  readonly id = 'grass' as const;
  readonly order = 20;

  private readonly capacity: number;
  private geometry: THREE.InstancedBufferGeometry | null = null;
  private material: THREE.MeshBasicNodeMaterial | null = null;
  private mesh: THREE.Mesh | null = null;
  private posAttr: THREE.InstancedBufferAttribute | null = null;
  private metaAttr: THREE.InstancedBufferAttribute | null = null;
  private lastRevision = -1;
  private uploaded = 0;

  constructor(
    private readonly scheduler: GrassScheduler,
    private readonly cfg: GrassConfig,
  ) {
    let maxInstances = 0;
    for (const id of QUALITY_ORDER) maxInstances = Math.max(maxInstances, QUALITY_PRESETS[id].grassMaxInstances);
    this.capacity = Math.max(1024, maxInstances);
  }

  get instanceCount(): number {
    return this.uploaded;
  }

  /** 写入 aPos / aMeta 的实例属性对象（供调试或测试检查） */
  get attributes(): { pos: THREE.InstancedBufferAttribute | null; meta: THREE.InstancedBufferAttribute | null } {
    return { pos: this.posAttr, meta: this.metaAttr };
  }

  async attach(backend: RendererBackend): Promise<void> {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(BASE_POSITIONS, 3));
    geo.setIndex(BASE_INDICES);
    this.posAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * ATTR_COMPONENTS), ATTR_COMPONENTS);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.metaAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * ATTR_COMPONENTS), ATTR_COMPONENTS);
    this.metaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aPos', this.posAttr);
    geo.setAttribute('aMeta', this.metaAttr);
    geo.instanceCount = 0;
    geo.boundingSphere = null;

    this.geometry = geo;
    this.material = createGrassMaterial(this.cfg, this.posAttr, this.metaAttr);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.mesh = mesh;
    backend.scene.add(mesh);
  }

  /** 每帧：先跑调度器时间片，再在版本号变化时上传实例缓冲 */
  update(frame: FrameContext): void {
    this.scheduler.runSlice(this.cfg.buildBudgetMs);
    const rev = this.scheduler.revisionId;
    if (rev !== this.lastRevision) {
      this.lastRevision = rev;
      this.upload();
    }
    // 每帧刷新草的淡出半径（随质量档位/面板变化）
    G.grassRadius.value = frame.quality.grassRadius;
    G.grassFadeStart.value = frame.quality.grassRadius * this.cfg.fadeStartFrac;

    if (this.uploaded > 0) {
      frame.counters.drawCalls += 1;
      frame.counters.triangles += this.uploaded * 2;
      frame.counters.instances += this.uploaded;
      frame.counters.resourceBytes += this.capacity * ATTR_COMPONENTS * 4 * 2;
    }
  }

  setQuality(_q: QualityPreset): void {
    // 草半径/密度由 GrassScheduler 与全局 uniform 处理
  }

  dispose(): void {
    if (this.mesh && this.geometry && this.material) {
      this.mesh.removeFromParent();
      this.geometry.dispose();
      this.material.dispose();
    }
    this.mesh = null;
    this.geometry = null;
    this.material = null;
    this.posAttr = null;
    this.metaAttr = null;
    this.uploaded = 0;
  }

  private upload(): void {
    const count = Math.min(this.scheduler.instanceCount, this.capacity);
    const buf = this.scheduler.buffer;
    if (!buf || count <= 0 || !this.geometry || !this.mesh || !this.posAttr || !this.metaAttr) {
      if (this.geometry) this.geometry.instanceCount = 0;
      if (this.mesh) this.mesh.visible = false;
      this.uploaded = 0;
      return;
    }
    const pos = this.posAttr.array as Float32Array;
    const meta = this.metaAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const s = i * GRASS_INSTANCE_STRIDE;
      const p = i * ATTR_COMPONENTS;
      pos[p] = buf[s]!;
      pos[p + 1] = buf[s + 1]!;
      pos[p + 2] = buf[s + 2]!;
      pos[p + 3] = buf[s + 3]!;
      meta[p] = buf[s + 4]!;
      meta[p + 1] = buf[s + 5]!;
      meta[p + 2] = buf[s + 6]!;
      meta[p + 3] = buf[s + 7]!;
    }
    this.posAttr.clearUpdateRanges();
    this.posAttr.addUpdateRange(0, count * ATTR_COMPONENTS);
    this.posAttr.needsUpdate = true;
    this.metaAttr.clearUpdateRanges();
    this.metaAttr.addUpdateRange(0, count * ATTR_COMPONENTS);
    this.metaAttr.needsUpdate = true;
    this.geometry.instanceCount = count;
    this.mesh.visible = true;
    this.uploaded = count;
  }
}