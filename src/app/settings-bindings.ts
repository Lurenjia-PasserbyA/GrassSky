/**
 * 设置页与主入口之间的绑定胶水（M4/M5）。
 * 职责：把 main 的可变状态读取（read）与写回调（set*）打包成 SettingsPageDeps，
 *       并提供日志下载；避免 main.ts 超出单文件 400 行约定。
 */
import type { FeelPresetId } from '../config/controls';
import type { QualityId } from '../config/quality';
import { downloadLogs } from '../core/logger';
import { mountSettingsPage, type SettingsHandle, type SettingsInit } from '../debug/settings';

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