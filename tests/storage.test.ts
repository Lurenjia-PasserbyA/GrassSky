import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  ONBOARDING_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  SETTINGS_VERSION,
  loadOnboardingSeen,
  loadSettings,
  markOnboardingSeen,
  sanitizeSettings,
  saveSettings,
  withSettings,
  type StorageLike,
} from '../src/core/storage';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (k) => data[k] ?? null,
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

describe('storage · 配置持久化', () => {
  it('空存储返回默认值（版本 1、high 档、FOV 70）', () => {
    const s = loadSettings(memoryStorage());
    expect(s).toEqual(DEFAULT_SETTINGS);
    expect(s.version).toBe(SETTINGS_VERSION);
    expect(s.quality).toBe('high');
  });

  it('保存后读回完全一致（roundtrip）', () => {
    const st = memoryStorage();
    const custom = {
      ...DEFAULT_SETTINGS,
      quality: 'ultra' as const,
      fovDeg: 92,
      viewDistance: 2500,
      sensitivityScale: 1.7,
      feelPreset: 'snappy' as const,
      timeScale: 10,
      headBob: { enabled: false, scale: 0.4 },
      cloudsEnabled: false,
      fogEnabled: false,
      windScale: 1.5,
      grassDensity: 1.3,
    };
    expect(saveSettings(custom, st)).toBe(true);
    expect(loadSettings(st)).toEqual(custom);
    expect(JSON.parse(st.data[SETTINGS_STORAGE_KEY] ?? '').version).toBe(1);
  });

  it('越界数值被钳制到合法范围，不丢弃其余字段', () => {
    const s = sanitizeSettings({
      version: 1,
      quality: 'low',
      fovDeg: 999,
      viewDistance: 5,
      sensitivityScale: -3,
      timeScale: 1e9,
      headBob: { enabled: false, scale: 99 },
      windScale: -1,
      grassDensity: 50,
    });
    expect(s.quality).toBe('low');
    expect(s.fovDeg).toBe(110);
    expect(s.viewDistance).toBe(500);
    expect(s.sensitivityScale).toBe(0.5);
    expect(s.timeScale).toBe(100);
    expect(s.headBob).toEqual({ enabled: false, scale: 2 });
    expect(s.windScale).toBe(0);
    expect(s.grassDensity).toBe(2);
    expect(s.cloudsEnabled).toBe(true); // 缺失字段回退默认
  });

  it('非法枚举与类型逐项回退默认', () => {
    const s = sanitizeSettings({
      version: 1,
      quality: 'potato',
      feelPreset: 'turbo',
      cloudsEnabled: 'yes',
      fogEnabled: 0,
      headBob: 'oops',
      fovDeg: 'wide',
    });
    expect(s.quality).toBe('high');
    expect(s.feelPreset).toBe('relaxed');
    expect(s.cloudsEnabled).toBe(true);
    expect(s.fogEnabled).toBe(true);
    expect(s.headBob).toEqual(DEFAULT_SETTINGS.headBob);
    expect(s.fovDeg).toBe(70);
  });

  it('坏 JSON / 旧版本 / 非对象全部回退默认，不抛错', () => {
    expect(loadSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: '{not json' }))).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: JSON.stringify({ version: 0, quality: 'ultra' }) }))).toEqual(
      DEFAULT_SETTINGS,
    );
    expect(loadSettings(memoryStorage({ [SETTINGS_STORAGE_KEY]: '42' }))).toEqual(DEFAULT_SETTINGS);
  });

  it('存储抛错（隐私模式/配额满）时读取回退默认、写入返回 false', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS, broken)).toBe(false);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS, null)).toBe(false);
  });

  it('withSettings 合并部分字段并再次钳制', () => {
    const s = withSettings(DEFAULT_SETTINGS, { fovDeg: 200, quality: 'medium' });
    expect(s.fovDeg).toBe(110);
    expect(s.quality).toBe('medium');
    expect(s.viewDistance).toBe(DEFAULT_SETTINGS.viewDistance);
  });

  it('首次引导标记：默认未看过，标记后为已看过', () => {
    const st = memoryStorage();
    expect(loadOnboardingSeen(st)).toBe(false);
    markOnboardingSeen(st);
    expect(st.data[ONBOARDING_STORAGE_KEY]).toBe('seen');
    expect(loadOnboardingSeen(st)).toBe(true);
    expect(loadOnboardingSeen(null)).toBe(true); // 无存储时不反复弹窗
  });
});