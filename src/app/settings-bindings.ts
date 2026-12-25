/**
 * 设置页与主入口之间的绑定胶水（M4/M5）。
 * 职责：把 main 的可变状态读取（read）与写回调（set*）打包成 SettingsPageDeps，
 *       并提供日志下载；避免 main.ts 超出单文件 400 行约定。
 */
import type { FeelPresetId } from '../config/controls';
import type { QualityId } from '../config/quality';
import { downloadLogs } from '../core/logger';
import { saveSettings, type StoredSettings } from '../core/storage';
import { mountSettingsPage, type SettingsHandle, type SettingsInit } from '../debug/settings';
import { showOnboarding, type OnboardingHandle } from './onboarding';

export interface AppSettingsDeps {
  read(): SettingsInit;
  onOpen(): void;
  setQuality(id: QualityId): void;
  setFov(deg: number): void;
  setViewDistance(m: number): void;
  setSensitivity(scale: number): void;
  setFeelPreset(id: FeelPresetId): void;
  setTimeScale(scale: number): void;
  setHeadBob(v: { enabled: boolean; scale: number }): void;
  setCloudsEnabled(on: boolean): void;
  setFogEnabled(on: boolean): void;
}

export function mountAppSettings(deps: AppSettingsDeps): SettingsHandle {
  return mountSettingsPage({
    init: deps.read,
    onOpen: deps.onOpen,
    setQuality: deps.setQuality,
    setFov: deps.setFov,
    setViewDistance: deps.setViewDistance,
    setSensitivity: deps.setSensitivity,
    setFeelPreset: deps.setFeelPreset,
    setTimeScale: deps.setTimeScale,
    setHeadBob: deps.setHeadBob,
    setCloudsEnabled: deps.setCloudsEnabled,
    setFogEnabled: deps.setFogEnabled,
    exportLogs: () => downloadLogs(),
  });
}

/** 防抖持久化：读取最新运行态 → saveSettings（默认 250ms 合并连续拖动；immediate 用于卸载前强制落盘） */
export function createPersister(read: () => StoredSettings, delayMs = 250): (immediate?: boolean) => void {
  let timer = 0;
  const write = (): void => {
    timer = 0;
    saveSettings(read());
  };
  return (immediate = false): void => {
    if (timer) window.clearTimeout(timer);
    if (immediate) write();
    else timer = window.setTimeout(write, delayMs);
  };
}

export interface FirstRunDeps {
  initialQuality: QualityId;
  backendKind: string;
  adapterLabel: string;
  onChoose(id: QualityId): void;
}

/** 首次启动（或 ?onboarding=1）显示引导；返回句柄便于卸载时清理 */
export function maybeShowFirstRun(force: boolean, deps: FirstRunDeps): OnboardingHandle | null {
  if (!force) return null;
  return showOnboarding({ ...deps, initialQuality: deps.initialQuality });
}