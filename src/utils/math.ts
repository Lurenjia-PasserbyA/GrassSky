/**
 * 数学小工具。
 * 职责：钳制、插值、指数平滑、smoothstep；热路径不分配对象。
 */

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 与帧率无关的一阶指数平滑：lambda 越大跟得越紧 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** 0..1 的平滑阶跃；e0 > e1 时反向 */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}