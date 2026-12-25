/**
 * 颜色工具（纯函数）。
 * 职责：sRGB 十六进制 → 线性工作空间 RGB（渲染统一用线性值）；以及就地 lerp 工具。
 */
import type { Rgb } from '../config/render';

/** 可写 RGB（用于 Environment 等每帧就地更新的参数块） */
export interface MutableRgb {
  r: number;
  g: number;
  b: number;
}

/** sRGB 单通道 → 线性 */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** '#rrggbb' → 线性 RGB */
export function hexToLinearRgb(hex: string): MutableRgb {
  const v = parseInt(hex.replace('#', ''), 16);
  const r = ((v >> 16) & 255) / 255;
  const g = ((v >> 8) & 255) / 255;
  const b = (v & 255) / 255;
  return { r: srgbToLinear(r), g: srgbToLinear(g), b: srgbToLinear(b) };
}

/** 就地颜色插值：out = lerp(a, b, t) */
export function rgbLerpInto(out: MutableRgb, a: Readonly<Rgb>, b: Readonly<Rgb>, t: number): MutableRgb {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  return out;
}

/** 就地缩放颜色：out = rgb * s */
export function rgbScaleInto(out: MutableRgb, c: Readonly<Rgb>, s: number): MutableRgb {
  out.r = c.r * s;
  out.g = c.g * s;
  out.b = c.b * s;
  return out;
}

/** 将线性 RGB 转回 sRGB 0..255（供调试/测试用） */
export function linearToSrgb255(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}