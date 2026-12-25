/**
 * 设置页（M4，Esc 呼出）：拟物半透明卡片覆盖层。
 * 职责：继续游戏 / 画质 / FOV / 视距 / 灵敏度 / 时间流速 / 手感预设 / 云层 / 雾 / 导出日志；
 *       打开时通过回调让主入口释放指针锁定并切换鼠标可用状态；关闭后恢复漫游。
 * 约束：仅 DOM 与回调分发，所有状态由 main 持有；不直接读写存储（M5 由 main 接 storage）。
 */
import {
  FEEL_PRESET_LABELS,
  FEEL_PRESETS,
  SENSITIVITY_RANGE,
  type FeelPresetId,
} from '../config/controls';
import {
  QUALITY_ORDER,
  QUALITY_PRESETS,
  TERRAIN_VIEW_DISTANCE_RANGE,
  type QualityId,
} from '../config/quality';
import { RENDER } from '../config/render';
import { TIME } from '../config/world';
import { buttonGroup, el, sliderRow, switchRow } from './widgets';

export interface SettingsInit {
  quality: QualityId;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  feelPreset: FeelPresetId;
  timeScale: number;
  headBob: { enabled: boolean; scale: number };
  cloudsEnabled: boolean;
  fogEnabled: boolean;
}

export interface SettingsHandlers {
  onOpen(): void;
  onClose(): void;
  setQuality(id: QualityId): void;
  setFov(deg: number): void;
  setViewDistance(m: number): void;
  setSensitivity(scale: number): void;
  setFeelPreset(id: FeelPresetId): void;
  setTimeScale(scale: number): void;
  setHeadBob(v: { enabled: boolean; scale: number }): void;
  setCloudsEnabled(on: boolean): void;
  setFogEnabled(on: boolean): void;
  exportLogs(): void;
}

export interface SettingsHandle {
  readonly isOpen: boolean;
  open(): void;
  close(): void;
  toggle(): void;
  /** 外部状态变化后同步控件（例如面板里改了画质） */
  sync(partial: Partial<SettingsInit>): void;
  dispose(): void;
}

const QUALITY_LABELS: Record<QualityId, string> = { low: '低', medium: '中', high: '高', ultra: '超高' };

function scaleIdx(scale: number): number {
  let best = 0;
  for (let i = 1; i < TIME.scaleSteps.length; i++) {
    if (Math.abs(TIME.scaleSteps[i]! - scale) < Math.abs(TIME.scaleSteps[best]! - scale)) best = i;
  }
  return best;
}

export function createSettings(init: SettingsInit, handlers: SettingsHandlers): SettingsHandle {
  const overlay = el('div', 'gs-settings');
  overlay.hidden = true;
  const card = el('section', 'gs-settings__card gs-card gs-card--glass');
  const header = el('header', 'gs-settings__head');
  header.append(el('h2', 'gs-settings__title', 'GrassSky · 设置'));
  header.append(el('span', 'gs-settings__sub', 'Esc 返回漫游'));
  const scroll = el('div', 'gs-settings__body');

  const qualityGroup = buttonGroup<QualityId>(
    scroll,
    '画质档位',
    QUALITY_ORDER.map((id) => ({ id, label: QUALITY_LABELS[id] })),
    init.quality,
    (id) => handlers.setQuality(id),
  );
  const fovSlider = sliderRow(
    scroll,
    '视场 FOV',
    { min: RENDER.fovMinDeg, max: RENDER.fovMaxDeg, step: 1, value: init.fovDeg, format: (v) => `${v.toFixed(0)}°` },
    (v) => handlers.setFov(v),
  );
  const viewSlider = sliderRow(
    scroll,
    '视距',
    {
      min: TERRAIN_VIEW_DISTANCE_RANGE.min,
      max: TERRAIN_VIEW_DISTANCE_RANGE.max,
      step: TERRAIN_VIEW_DISTANCE_RANGE.step,
      value: init.viewDistance,
      format: (v) => `${(v / 1000).toFixed(1)} km`,
    },
    (v) => handlers.setViewDistance(v),
  );
  const sensSlider = sliderRow(
    scroll,
    '鼠标灵敏度',
    {
      min: SENSITIVITY_RANGE.min,
      max: SENSITIVITY_RANGE.max,
      step: SENSITIVITY_RANGE.step,
      value: init.sensitivityScale,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => handlers.setSensitivity(v),
  );
  const timeSlider = sliderRow(
    scroll,
    '时间流速',
    {
      min: 0,
      max: TIME.scaleSteps.length - 1,
      step: 1,
      value: scaleIdx(init.timeScale),
      format: (v) => `${TIME.scaleSteps[Math.round(v)]}×`,
    },
    (v) => handlers.setTimeScale(TIME.scaleSteps[Math.round(v)]!),
  );
  const feelGroup = buttonGroup<FeelPresetId>(
    scroll,
    '手感预设',
    (Object.keys(FEEL_PRESETS) as FeelPresetId[]).map((id) => ({ id, label: FEEL_PRESET_LABELS[id] })),
    init.feelPreset,
    (id) => handlers.setFeelPreset(id),
  );
  const bobState = { ...init.headBob };
  const bobSwitch = switchRow(scroll, '头部晃动', bobState.enabled, (checked) => {
    bobState.enabled = checked;
    handlers.setHeadBob({ ...bobState });
  });
  const cloudSwitch = switchRow(scroll, '云层', init.cloudsEnabled, (c) => handlers.setCloudsEnabled(c));
  const fogSwitch = switchRow(scroll, '雾', init.fogEnabled, (c) => handlers.setFogEnabled(c));

  const footer = el('footer', 'gs-settings__foot');
  const exportBtn = el('button', 'gs-btn', '导出日志');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => handlers.exportLogs());
  const resumeBtn = el('button', 'gs-btn gs-btn--primary', '继续漫游');
  resumeBtn.type = 'button';
  resumeBtn.addEventListener('click', () => close());
  footer.append(exportBtn, resumeBtn);

  card.append(header, scroll, footer);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  let openState = false;

  function open(): void {
    if (openState) return;
    openState = true;
    overlay.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    handlers.onOpen();
  }
  function close(): void {
    if (!openState) return;
    openState = false;
    overlay.hidden = true;
    handlers.onClose();
  }

  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape') return;
    e.preventDefault();
    if (openState) close();
    else open();
  };
  window.addEventListener('keydown', onKey);

  return {
    get isOpen(): boolean {
      return openState;
    },
    open,
    close,
    toggle(): void {
      if (openState) close();
      else open();
    },
    sync(partial: Partial<SettingsInit>): void {
      if (partial.quality !== undefined) {
        qualityGroup.setActive(partial.quality);
        const preset = QUALITY_PRESETS[partial.quality];
        viewSlider.sync(preset.terrainViewDistance);
      }
      if (partial.fovDeg !== undefined) fovSlider.sync(partial.fovDeg);
      if (partial.viewDistance !== undefined) viewSlider.sync(partial.viewDistance);
      if (partial.sensitivityScale !== undefined) sensSlider.sync(partial.sensitivityScale);
      if (partial.timeScale !== undefined) timeSlider.sync(scaleIdx(partial.timeScale));
      if (partial.feelPreset !== undefined) feelGroup.setActive(partial.feelPreset);
      if (partial.headBob !== undefined) {
        bobState.enabled = partial.headBob.enabled;
        bobSwitch.checked = partial.headBob.enabled;
      }
      if (partial.cloudsEnabled !== undefined) cloudSwitch.checked = partial.cloudsEnabled;
      if (partial.fogEnabled !== undefined) fogSwitch.checked = partial.fogEnabled;
    },
    dispose(): void {
      window.removeEventListener('keydown', onKey);
      overlay.remove();
    },
  };
}
/** 设置页装配参数（把 main 里的变量读写收敛成短回调，避免主入口过长） */
export interface SettingsPageDeps {
  init(): SettingsInit;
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
  exportLogs(): void;
}

export function mountSettingsPage(deps: SettingsPageDeps): SettingsHandle {
  let settings: SettingsHandle | null = null;
  const handle = createSettings(deps.init(), {
    onOpen: deps.onOpen,
    onClose: () => undefined,
    setQuality: (id) => {
      deps.setQuality(id);
      settings?.sync({ quality: id });
    },
    setFov: (deg) => {
      deps.setFov(deg);
      settings?.sync({ fovDeg: deg });
    },
    setViewDistance: (m) => {
      deps.setViewDistance(m);
      settings?.sync({ viewDistance: m });
    },
    setSensitivity: (scale) => {
      deps.setSensitivity(scale);
      settings?.sync({ sensitivityScale: scale });
    },
    setFeelPreset: (id) => {
      deps.setFeelPreset(id);
      settings?.sync({ feelPreset: id });
    },
    setTimeScale: (scale) => {
      deps.setTimeScale(scale);
      settings?.sync({ timeScale: scale });
    },
    setHeadBob: (v) => {
      deps.setHeadBob(v);
      settings?.sync({ headBob: v });
    },
    setCloudsEnabled: (on) => {
      deps.setCloudsEnabled(on);
      settings?.sync({ cloudsEnabled: on });
    },
    setFogEnabled: (on) => {
      deps.setFogEnabled(on);
      settings?.sync({ fogEnabled: on });
    },
    exportLogs: deps.exportLogs,
  });
  settings = handle;
  return handle;
}
