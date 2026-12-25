/**
 * 渲染后端接口（业务层不感知下层是 WebGPU 还是 WebGL2）。
 * 职责：定义 RendererBackend / RenderPass / FrameContext、后端探测 detectBackend；
 *       createBackend 由 three-backend.ts 实现并在此重导出。
 */
import type { Scene } from 'three';
import type { Environment } from '../world/sky/environment';
import type { QualityPreset } from '../config/quality';
import type { BackendKind, CameraState, FrameCounters } from '../utils/types';

export interface BackendCaps {
  readonly kind: BackendKind;
  /** 仅诊断用；WebKitGTK 下可能被屏蔽，不可用于能力判断 */
  readonly adapterLabel: string;
  readonly maxTextureSize: number;
}

export interface FrameContext {
  /** 插值后的相机姿态（已含眼高、头部晃动、落地缓冲） */
  readonly camera: Readonly<CameraState>;
  readonly fovDeg: number;
  /** 当前视距（米）：相机远平面 = 视距 + farMargin */
  readonly viewDistance: number;
  /** 视口宽高比（宽 / 高） */
  readonly aspect: number;
  /** 当前帧统一环境参数（光照/雾/天空/天气权重） */
  readonly env: Environment;
  /** 逻辑时间累计（秒） */
  readonly elapsedSec: number;
  readonly fixedDtSec: number;
  /** 渲染插值系数 0..1 */
  readonly alpha: number;
  readonly quality: QualityPreset;
  /** 本帧计数累加器：主循环清零，各 pass 在 update 中累加 */
  readonly counters: FrameCounters;
}

export interface RendererBackend {
  readonly caps: BackendCaps;
  readonly scene: Scene;
  init(canvas: HTMLCanvasElement, pref: BackendPreference, quality: QualityPreset): Promise<void>;
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  setQuality(q: QualityPreset): void;
  registerPass(pass: RenderPass): void;
  /** 应用相机姿态并按各 pass 当前提交的场景内容渲染一帧 */
  render(frame: FrameContext): void;
  getStats(): FrameCounters;
  dispose(): void;
}

export interface RenderPass {
  readonly id: 'terrain' | 'grass' | 'water' | 'sky' | 'clouds' | 'post';
  readonly order: number;
  /** 挂载到后端：创建材质、把对象加入 backend.scene、订阅事件等 */
  attach(backend: RendererBackend): Promise<void>;
  /** 每帧在 backend.render 之前调用：构建分帧任务、累加 counters */
  update(frame: FrameContext): void;
  dispose(): void;
}

export type BackendPreference = 'auto' | 'webgpu' | 'webgl2';

interface GpuLike {
  requestAdapter(): Promise<unknown | null>;
}

/**
 * 探测可用的渲染后端：
 * - 'webgl2' → 直接 WebGL2（不尝试 WebGPU）
 * - 'auto' / 'webgpu' → 存在 navigator.gpu 且能拿到 adapter 则 WebGPU，否则回退 WebGL2
 */
export async function detectBackend(pref: BackendPreference): Promise<BackendKind> {
  if (pref === 'webgl2') return 'webgl2';
  if (typeof navigator === 'undefined') return 'webgl2';
  const nav = navigator as unknown as { gpu?: GpuLike };
  if (!nav.gpu) return 'webgl2';
  try {
    const adapter = await nav.gpu.requestAdapter();
    return adapter ? 'webgpu' : 'webgl2';
  } catch {
    return 'webgl2';
  }
}

export { createBackend } from './three-backend';