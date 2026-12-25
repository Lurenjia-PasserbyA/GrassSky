/**
 * 用户配置持久化（M5）：localStorage 单键 `grasssky.settings.v1`，带版本号、逐字段校验与范围钳制。
 * 职责：loadSettings / saveSettings / 首次引导标记；任何异常（坏 JSON、越界、存储不可用、配额满）都回退默认值或静默忽略。
 * 约束：纯逻辑，可注入 StorageLike 以便 Node 单测；不触碰 DOM 渲染。
 */
import {
  DEFAULT_FEEL_PRESET,
  FEEL_PRESETS,
  HEAD_BOB_SCALE_RANGE,
  SENSITIVITY_RANGE,
  type FeelPresetId,
} from '../config/controls';
import { DEFAULT_QUALITY, QUALITY_ORDER, TERRAIN_VIEW_DISTANCE_RANGE, type QualityId } from '../config/quality';
import { RENDER } from '../config/render';
import { GRASS, TIME, WIND } from '../config/world';
import { clamp } from '../utils/math';

export const SETTINGS_STORAGE_KEY = 'grasssky.settings.v1';
export const ONBOARDING_STORAGE_KEY = 'grasssky.onboarding.v1';
export const SETTINGS_VERSION = 1;

/** 最小存储接口（浏览器 localStorage 满足；测试可传入内存实现） */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface StoredSettings {
  version: typeof SETTINGS_VERSION;
  quality: QualityId;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  feelPreset: FeelPresetId;
  timeScale: number;
  headBob: { enabled: boolean; scale: number };
  cloudsEnabled: boolean;
  fogEnabled: boolean;
  windScale: number;
  grassDensity: number;
}

export const DEFAULT_SETTINGS: Readonly<StoredSettings> = Object.freeze({
  version: SETTINGS_VERSION,
  quality: DEFAULT_QUALITY,
  fovDeg: RENDER.defaultFovDeg,
  viewDistance: 4096,
  sensitivityScale: 1,
  feelPreset: DEFAULT_FEEL_PRESET,
  timeScale: TIME.scaleDefault,
  headBob: { enabled: FEEL_PRESETS[DEFAULT_FEEL_PRESET].headBob.enabled, scale: 1 },
  cloudsEnabled: true,
  fogEnabled: true,
  windScale: 1,
  grassDensity: 1,
});

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

/** 把任意来源（JSON 解析结果）校验、钳制成合法配置；缺失/非法字段逐项回退默认 */
export function sanitizeSettings(raw: unknown): StoredSettings {
  const d = DEFAULT_SETTINGS;
  if (!isRecord(raw) || raw.version !== SETTINGS_VERSION) return { ...d, headBob: { ...d.headBob } };
  const bob = isRecord(raw.headBob) ? raw.headBob : {};
  return {
    version: SETTINGS_VERSION,
    quality: oneOf<QualityId>(raw.quality, QUALITY_ORDER, d.quality),
    fovDeg: num(raw.fovDeg, d.fovDeg, RENDER.fovMinDeg, RENDER.fovMaxDeg),
    viewDistance: num(raw.viewDistance, d.viewDistance, TERRAIN_VIEW_DISTANCE_RANGE.min, TERRAIN_VIEW_DISTANCE_RANGE.max),
    sensitivityScale: num(raw.sensitivityScale, d.sensitivityScale, SENSITIVITY_RANGE.min, SENSITIVITY_RANGE.max),
    feelPreset: oneOf<FeelPresetId>(raw.feelPreset, ['relaxed', 'snappy'], d.feelPreset),
    timeScale: num(raw.timeScale, d.timeScale, TIME.scaleMin, TIME.scaleMax),
    headBob: {
      enabled: bool(bob.enabled, d.headBob.enabled),
      scale: num(bob.scale, d.headBob.scale, HEAD_BOB_SCALE_RANGE.min, HEAD_BOB_SCALE_RANGE.max),
    },
    cloudsEnabled: bool(raw.cloudsEnabled, d.cloudsEnabled),
    fogEnabled: bool(raw.fogEnabled, d.fogEnabled),
    windScale: num(raw.windScale, d.windScale, WIND.strengthScaleRange.min, WIND.strengthScaleRange.max),
    grassDensity: num(raw.grassDensity, d.grassDensity, GRASS.densityScaleRange.min, GRASS.densityScaleRange.max),
  };
}

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch {
    /* 隐私模式等场景访问 localStorage 会抛错 */
  }
  return null;
}

export function loadSettings(storage?: StorageLike | null): StoredSettings {
  const st = resolveStorage(storage);
  if (!st) return sanitizeSettings(null);
  try {
    const text = st.getItem(SETTINGS_STORAGE_KEY);
    if (!text) return sanitizeSettings(null);
    return sanitizeSettings(JSON.parse(text) as unknown);
  } catch {
    return sanitizeSettings(null);
  }
}

/** 写入配置；存储不可用或配额满时返回 false（不抛错） */
export function saveSettings(settings: StoredSettings, storage?: StorageLike | null): boolean {
  const st = resolveStorage(storage);
  if (!st) return false;
  try {
    st.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}

/** 合并部分字段并钳制（供持久化层在回调里构造完整配置） */
export function withSettings(base: StoredSettings, patch: Partial<StoredSettings>): StoredSettings {
  return sanitizeSettings({ ...base, ...patch, version: SETTINGS_VERSION });
}

export function loadOnboardingSeen(storage?: StorageLike | null): boolean {
  const st = resolveStorage(storage);
  if (!st) return true; // 无法持久化时不反复弹出引导
  try {
    return st.getItem(ONBOARDING_STORAGE_KEY) === 'seen';
  } catch {
    return true;
  }
}

export function markOnboardingSeen(storage?: StorageLike | null): void {
  const st = resolveStorage(storage);
  if (!st) return;
  try {
    st.setItem(ONBOARDING_STORAGE_KEY, 'seen');
  } catch {
    /* 忽略配额/权限错误 */
  }
}