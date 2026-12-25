/**
 * 地形渲染 pass。
 * 职责：监听 chunk:loaded / chunk:unloaded，把瓦片网格构建摊进分帧时间片（TaskQueue），
 *       为每块瓦片生成 65×65 顶点网格 + 四边裙边（消裂缝），并统计 drawCall / 三角形 / 显存估算。
 * 高度与法线统一来自 HeightField（网格外扩 1 圈采样，法线由网格高度中心差分求得，跨瓦片一致）。
 */
import * as THREE from 'three/webgpu';
import type { EventBus, EventMap } from '../../core/events';
import type { QualityPreset } from '../../config/quality';
import type { TerrainConfig } from '../../config/world';
import { createLogger } from '../../core/logger';
import { TaskQueue } from '../../utils/async';
import type { HeightField } from '../../world/terrain/height';
import type { TileDescriptor } from '../../world/terrain/tiles';
import type { FrameContext, RendererBackend, RenderPass } from '../backend';
import { createTerrainMaterial } from '../shaders/terrain';

const log = createLogger('terrain-pass');

/** 每帧用于构建瓦片的时间片预算（毫秒） */
const BUILD_BUDGET_MS = 3.5;
/** 裙边下压深度 = SKIRT_FACTOR × 顶点间距（足够盖住邻级 LOD 的插值缝隙） */
const SKIRT_FACTOR = 4;

interface BuiltTile {
  readonly mesh: THREE.Mesh;
  readonly bytes: number;
}

export class TerrainPass implements RenderPass {
  readonly id = 'terrain' as const;
  readonly order = 10;

  private scene: THREE.Scene | null = null;
  private material: THREE.MeshBasicNodeMaterial | null = null;
  private readonly group = new THREE.Group();
  private readonly queue = new TaskQueue();
  private readonly pending = new Map<string, TileDescriptor>();
  private readonly built = new Map<string, BuiltTile>();
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly cfg: TerrainConfig,
    private readonly height: HeightField,
    private readonly bus: EventBus<EventMap>,
    _quality: QualityPreset,
  ) {
    this.group.name = 'terrain-tiles';
  }

  get builtCount(): number {
    return this.built.size;
  }

  get pendingCount(): number {
    return this.pending.size;
  }

  async attach(backend: RendererBackend): Promise<void> {
    this.scene = backend.scene;
    this.material = createTerrainMaterial();
    this.scene.add(this.group);
    this.unsubscribers.push(this.bus.on('chunk:loaded', ({ tile }) => this.enqueue(tile)));
    this.unsubscribers.push(this.bus.on('chunk:unloaded', ({ tileKey }) => this.remove(tileKey)));
  }

  setQuality(_q: QualityPreset): void {
    // M1：材质参数固定；视距与瓦片上限由 TerrainStreamer 处理
  }

  update(frame: FrameContext): void {
    this.queue.runSlice(BUILD_BUDGET_MS);
    const trisPerTile = this.cfg.gridN * this.cfg.gridN * 2 + 4 * this.cfg.gridN * 2;
    let drawCalls = 0;
    let bytes = 0;
    for (const b of this.built.values()) {
      drawCalls++;
      bytes += b.bytes;
    }
    frame.counters.drawCalls += drawCalls;
    frame.counters.triangles += drawCalls * trisPerTile;
    frame.counters.resourceBytes += bytes;
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers.length = 0;
    this.queue.clear();
    this.pending.clear();
    for (const b of this.built.values()) {
      this.group.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.built.clear();
    if (this.scene) this.scene.remove(this.group);
    this.material?.dispose();
    this.material = null;
  }

  private enqueue(tile: TileDescriptor): void {
    if (this.built.has(tile.key) || this.pending.has(tile.key)) return;
    this.pending.set(tile.key, tile);
    this.queue.push(() => this.buildTile(tile));
  }

  private remove(tileKey: string): void {
    this.pending.delete(tileKey);
    const b = this.built.get(tileKey);
    if (!b) return;
    this.group.remove(b.mesh);
    b.mesh.geometry.dispose();
    this.built.delete(tileKey);
  }

  /** 同步构建一块瓦片（在时间片任务里调用） */
  private buildTile(tile: TileDescriptor): void {
    if (this.pending.get(tile.key) !== tile) return; // 已卸载/已取消
    this.pending.delete(tile.key);
    if (this.built.has(tile.key) || !this.material) return;

    const n = tile.gridN;
    const w = n + 1; // 每边顶点数
    const pw = w + 2; // 带 1 圈外扩的高度缓存
    const spacing = tile.spacing;
    const skirtDepth = SKIRT_FACTOR * spacing;

    // 1) 采样高度（含外扩 1 圈，用于边界顶点法线）
    const padded = new Float32Array(pw * pw);
    for (let gz = 0; gz < pw; gz++) {
      const wz = tile.originZ + (gz - 1) * spacing;
      for (let gx = 0; gx < pw; gx++) {
        const wx = tile.originX + (gx - 1) * spacing;
        padded[gz * pw + gx] = this.height.sampleHeight(wx, wz);
      }
    }

    // 2) 顶点位置与法线（法线 = 网格上中心差分，跨瓦片一致）
    const skirtCount = 4 * w;
    const vertCount = w * w + skirtCount;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const inv2s = 1 / (2 * spacing);
    for (let vz = 0; vz < w; vz++) {
      for (let vx = 0; vx < w; vx++) {
        const i = vz * w + vx;
        const gx = vx + 1;
        const gz = vz + 1;
        const row = gz * pw;
        const h = padded[row + gx]!;
        positions[i * 3] = vx * spacing;
        positions[i * 3 + 1] = h;
        positions[i * 3 + 2] = vz * spacing;

        const nx = (padded[row + gx - 1]! - padded[row + gx + 1]!) * inv2s;
        const nz = (padded[row - pw + gx]! - padded[row + pw + gx]!) * inv2s;
        const inv = 1 / Math.hypot(nx, 1, nz);
        normals[i * 3] = nx * inv;
        normals[i * 3 + 1] = inv;
        normals[i * 3 + 2] = nz * inv;
      }
    }

    // 3) 裙边顶点：复制四条边顶点并下压 skirtDepth
    const base = w * w;
    const writeSkirt = (edge: number, k: number, vx: number, vz: number): void => {
      const si = base + edge * w + k;
      const gi = vz * w + vx;
      positions[si * 3] = positions[gi * 3]!;
      positions[si * 3 + 1] = positions[gi * 3 + 1]! - skirtDepth;
      positions[si * 3 + 2] = positions[gi * 3 + 2]!;
      normals[si * 3] = normals[gi * 3]!;
      normals[si * 3 + 1] = normals[gi * 3 + 1]!;
      normals[si * 3 + 2] = normals[gi * 3 + 2]!;
    };
    for (let k = 0; k < w; k++) {
      writeSkirt(0, k, k, 0);
      writeSkirt(1, k, k, n);
      writeSkirt(2, k, 0, k);
      writeSkirt(3, k, n, k);
    }

    // 4) 索引（主网格 + 裙边），逆时针朝上
    const indexCount = n * n * 6 + 4 * n * 6;
    const indices = vertCount > 65535 ? new Uint32Array(indexCount) : new Uint16Array(indexCount);
    let ii = 0;
    for (let vz = 0; vz < n; vz++) {
      for (let vx = 0; vx < n; vx++) {
        const a = vz * w + vx;
        const b = a + 1;
        const c = a + w;
        const d = c + 1;
        indices[ii++] = a;
        indices[ii++] = c;
        indices[ii++] = b;
        indices[ii++] = b;
        indices[ii++] = c;
        indices[ii++] = d;
      }
    }
    for (let edge = 0; edge < 4; edge++) {
      const sb = base + edge * w;
      for (let k = 0; k < n; k++) {
        let topA: number;
        let topB: number;
        if (edge === 0) {
          topA = k;
          topB = k + 1;
        } else if (edge === 1) {
          topA = n * w + k;
          topB = n * w + k + 1;
        } else if (edge === 2) {
          topA = k * w;
          topB = (k + 1) * w;
        } else {
          topA = k * w + n;
          topB = (k + 1) * w + n;
        }
        const botA = sb + k;
        const botB = sb + k + 1;
        indices[ii++] = topA;
        indices[ii++] = botA;
        indices[ii++] = topB;
        indices[ii++] = topB;
        indices[ii++] = botA;
        indices[ii++] = botB;
      }
    }

    // 5) 组装几何体与网格
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.position.set(tile.originX, 0, tile.originZ);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.group.add(mesh);

    const bytes = positions.byteLength + normals.byteLength + indices.byteLength;
    this.built.set(tile.key, { mesh, bytes });
    log.debug(`built ${tile.key} (spacing ${spacing}m)`);
  }
}