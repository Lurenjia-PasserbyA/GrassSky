/**
 * 水面渲染 pass（M3.5）。
 * 职责：监听 chunk:loaded / chunk:unloaded，为包含水域的地形瓦片构建局部 33×33 世界坐标网格
 *       （顶点 y = 水位，属性 aDepth = 水位 - 地形高度）；共享一份水面材质；
 *       提供水位/波纹倍率运行时调整（改水位会重建全部网格）。
 * 约束：水面为半透明（depthWrite=false，renderOrder 15，在草之前绘制）；岸线收边交给着色器透明度。
 */
import * as THREE from 'three/webgpu';
import type { WaterConfig } from '../../config/world';
import type { EventBus, EventMap } from '../../core/events';
import type { HeightField } from '../../world/terrain/height';
import type { TileDescriptor } from '../../world/terrain/tiles';
import { evaluateWaterTile } from '../../world/water/water';
import type { FrameContext, RendererBackend, RenderPass } from '../backend';
import { createWaterMaterial } from '../shaders/water';

export class WaterPass implements RenderPass {
  readonly id = 'water' as const;
  readonly order = 15;

  private backend: RendererBackend | null = null;
  private material: THREE.MeshBasicNodeMaterial | null = null;
  private readonly meshes = new Map<string, THREE.Mesh>();
  private readonly tiles = new Map<string, TileDescriptor>();
  private readonly unsubs: Array<() => void> = [];
  private waterLevel: number;
  private trianglesPerTile = 0;

  constructor(
    private readonly cfg: WaterConfig,
    private readonly height: HeightField,
    bus: EventBus<EventMap>,
  ) {
    this.waterLevel = cfg.waterLevel;
    this.unsubs.push(bus.on('chunk:loaded', ({ tile }) => this.onTileLoaded(tile)));
    this.unsubs.push(bus.on('chunk:unloaded', ({ tileKey }) => this.onTileUnloaded(tileKey)));
  }

  get stats(): { tiles: number; triangles: number } {
    return { tiles: this.meshes.size, triangles: this.meshes.size * this.trianglesPerTile };
  }

  async attach(backend: RendererBackend): Promise<void> {
    this.backend = backend;
    this.material = createWaterMaterial(this.cfg);
  }

  /** 运行时调整水位（米）：更新全部水面网格 */
  setWaterLevel(level: number): void {
    if (level === this.waterLevel) return;
    this.waterLevel = level;
    this.rebuildAll();
  }

  update(frame: FrameContext): void {
    const count = this.meshes.size;
    if (count > 0) {
      frame.counters.drawCalls += count;
      frame.counters.triangles += count * this.trianglesPerTile;
    }
  }

  dispose(): void {
    for (const un of this.unsubs) un();
    this.unsubs.length = 0;
    for (const mesh of this.meshes.values()) this.disposeMesh(mesh);
    this.meshes.clear();
    this.tiles.clear();
    this.material?.dispose();
    this.material = null;
  }

  private onTileLoaded(tile: TileDescriptor): void {
    const prev = this.tiles.get(tile.key);
    if (prev !== undefined) this.removeMesh(tile.key);
    this.tiles.set(tile.key, tile);
    this.rebuildTile(tile);
  }

  private onTileUnloaded(tileKey: string): void {
    this.tiles.delete(tileKey);
    this.removeMesh(tileKey);
  }

  private rebuildAll(): void {
    for (const mesh of this.meshes.values()) this.disposeMesh(mesh);
    this.meshes.clear();
    for (const tile of this.tiles.values()) this.rebuildTile(tile);
  }

  private rebuildTile(tile: TileDescriptor): void {
    if (!this.backend || !this.material) return;
    const info = evaluateWaterTile(tile, this.height, { waterLevel: this.waterLevel, evalGrid: this.cfg.evalGrid });
    if (!info) return;
    const { geometry, triangles } = this.buildGeometry(tile);
    this.trianglesPerTile = triangles;
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    mesh.matrixAutoUpdate = false;
    this.meshes.set(tile.key, mesh);
    this.backend.scene.add(mesh);
  }

  private buildGeometry(tile: TileDescriptor): { geometry: THREE.BufferGeometry; triangles: number } {
    const n = Math.max(2, this.cfg.gridVerts);
    const step = tile.size / (n - 1);
    const vertCount = n * n;
    const positions = new Float32Array(vertCount * 3);
    const depths = new Float32Array(vertCount);
    const level = this.waterLevel;
    let p = 0;
    for (let j = 0; j < n; j++) {
      const z = tile.originZ + j * step;
      for (let i = 0; i < n; i++) {
        const x = tile.originX + i * step;
        positions[p] = x;
        positions[p + 1] = level;
        positions[p + 2] = z;
        depths[j * n + i] = level - this.height.sampleHeight(x, z);
        p += 3;
      }
    }
    const triCount = (n - 1) * (n - 1) * 2;
    const indices = vertCount > 65535 ? new Uint32Array(triCount * 3) : new Uint16Array(triCount * 3);
    let q = 0;
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        const b = a + 1;
        const c = a + n;
        const d = c + 1;
        indices[q++] = a;
        indices[q++] = c;
        indices[q++] = b;
        indices[q++] = b;
        indices[q++] = c;
        indices[q++] = d;
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aDepth', new THREE.BufferAttribute(depths, 1));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    return { geometry, triangles: triCount };
  }

  private removeMesh(tileKey: string): void {
    const mesh = this.meshes.get(tileKey);
    if (!mesh) return;
    this.disposeMesh(mesh);
    this.meshes.delete(tileKey);
  }

  private disposeMesh(mesh: THREE.Mesh): void {
    mesh.removeFromParent();
    mesh.geometry.dispose();
  }
}
