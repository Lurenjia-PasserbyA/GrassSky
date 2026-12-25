/**
 * 跨层共享的纯数据类型。
 * 职责：只放类型，无任何运行时依赖；core / render / world / player / debug 均可引用。
 */

/** 渲染后端种类（A1：前期 WebGPURenderer 自动双路，后期可换原生多后端） */
export type BackendKind = 'webgpu' | 'webgl2';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 相机姿态：位置为眼睛的世界坐标；yaw=0 朝 -Z，pitch 向上为正 */
export interface CameraState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** 一帧的渲染计数：由各 pass 在 update 中累加，backend / 主循环只读 */
export interface FrameCounters {
  drawCalls: number;
  triangles: number;
  instances: number;
  resourceBytes: number;
}