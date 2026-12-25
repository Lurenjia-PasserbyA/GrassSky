/**
 * 基于 Three.js WebGPURenderer 的渲染后端（A1：前期 WebGPURenderer + TSL，后期可换原生多后端）。
 * 职责：初始化 WebGPURenderer（WebGPU 或强制 WebGL2）、管理相机/尺寸/像素比、收集帧计数。
 */
import * as THREE from 'three/webgpu';
import { RENDER } from '../config/render';
import type { QualityPreset } from '../config/quality';
import { createLogger } from '../core/logger';
import type { BackendKind, FrameCounters } from '../utils/types';
import { detectBackend, type BackendCaps, type BackendPreference, type FrameContext, type RendererBackend, type RenderPass } from './backend';

const log = createLogger('render');

function readAdapterLabel(kind: BackendKind, canvas: HTMLCanvasElement): string {
  if (kind === 'webgpu') return 'WebGPU';
  try {
    const gl = canvas.getContext('webgl2');
    if (!gl) return 'WebGL2';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) return String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
    return String(gl.getParameter(gl.RENDERER));
  } catch {
    return 'WebGL2';
  }
}

function readMaxTextureSize(kind: BackendKind, canvas: HTMLCanvasElement): number {
  if (kind !== 'webgl2') return 0;
  try {
    const gl = canvas.getContext('webgl2');
    return gl ? Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) : 0;
  } catch {
    return 0;
  }
}

export class ThreeBackend implements RendererBackend {
  readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGPURenderer | null = null;
  private readonly passes: RenderPass[] = [];
  private quality: QualityPreset | null = null;
  private width = 1;
  private height = 1;
  private dpr = 1;
  private capsValue: BackendCaps = { kind: 'webgl2', adapterLabel: 'uninitialized', maxTextureSize: 0 };
  private counters: FrameCounters = { drawCalls: 0, triangles: 0, instances: 0, resourceBytes: 0 };

  constructor() {
    this.camera = new THREE.PerspectiveCamera(RENDER.defaultFovDeg, 1, RENDER.near, 5200 + RENDER.farMargin);
  }

  get caps(): BackendCaps {
    return this.capsValue;
  }

  async init(canvas: HTMLCanvasElement, pref: BackendPreference, quality: QualityPreset): Promise<void> {
    this.quality = quality;
    const kind = await detectBackend(pref);
    if (pref === 'webgpu' && kind !== 'webgpu') {
      log.warn('请求了 WebGPU 但不可用，已回退 WebGL2');
    }

    const renderer = new THREE.WebGPURenderer({
      canvas,
      antialias: quality.antialias,
      alpha: false,
      forceWebGL: kind === 'webgl2',
      powerPreference: 'high-performance',
    });
    await renderer.init();

    // init() 之后 backend 才是最终后端，用它校正真实种类
    const flags = renderer.backend as unknown as { isWebGPUBackend?: boolean; isWebGLBackend?: boolean };
    const actualKind: BackendKind = flags.isWebGPUBackend === true ? 'webgpu' : 'webgl2';
    this.renderer = renderer;
    this.capsValue = {
      kind: actualKind,
      adapterLabel: readAdapterLabel(actualKind, canvas),
      maxTextureSize: readMaxTextureSize(actualKind, canvas),
    };
    if (pref !== 'auto' && pref !== actualKind) {
      log.warn(`请求的后端 ${pref} 不可用，实际使用 ${actualKind}`);
    }

    this.scene.background = new THREE.Color(RENDER.clearColor);
    log.info(`WebGPURenderer ready: ${actualKind} / ${this.capsValue.adapterLabel}`);
    this.applySize();
  }

  resize(cssWidth: number, cssHeight: number, dpr: number): void {
    this.width = Math.max(1, cssWidth);
    this.height = Math.max(1, cssHeight);
    this.dpr = Math.max(0.5, dpr);
    this.applySize();
  }

  setQuality(q: QualityPreset): void {
    this.quality = q;
    this.applySize();
  }

  registerPass(pass: RenderPass): void {
    this.passes.push(pass);
  }

  render(frame: FrameContext): void {
    const r = this.renderer;
    if (!r) return;
    const cam = this.camera;
    cam.fov = frame.fovDeg;
    cam.near = RENDER.near;
    cam.far = frame.viewDistance + RENDER.farMargin;
    cam.position.set(frame.camera.x, frame.camera.y, frame.camera.z);
    cam.rotation.set(frame.camera.pitch, frame.camera.yaw, 0, 'YXZ');
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    r.render(this.scene, cam);
    this.counters = {
      drawCalls: frame.counters.drawCalls,
      triangles: frame.counters.triangles,
      instances: frame.counters.instances,
      resourceBytes: frame.counters.resourceBytes,
    };
  }

  getStats(): FrameCounters {
    return this.counters;
  }

  dispose(): void {
    for (const p of this.passes) p.dispose();
    this.passes.length = 0;
    this.renderer?.dispose();
    this.renderer = null;
  }

  private applySize(): void {
    const r = this.renderer;
    const q = this.quality;
    if (!r || !q) return;
    const ratio = Math.min(this.dpr, q.pixelRatioCap) * q.renderScale;
    r.setPixelRatio(ratio);
    r.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }
}

/** 创建并初始化后端（探测 → 构造 WebGPURenderer → await init） */
export async function createBackend(
  canvas: HTMLCanvasElement,
  pref: BackendPreference,
  quality: QualityPreset,
): Promise<RendererBackend> {
  const backend = new ThreeBackend();
  await backend.init(canvas, pref, quality);
  return backend;
}