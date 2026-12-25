/**
 * 调试面板（A8：M1 仅调试面板，F3 切换，默认隐藏；A11：拟物风格）。
 * 职责：纯 DOM + CSS 覆盖层；2Hz 显示性能/世界状态；提供运行时调节控件
 *       （画质档、FOV、视距、鼠标灵敏度、头部晃动开关/幅度、手感预设），通过 handlers 回传主循环。
 * 可折叠成一个小金属铭牌（只显示 FPS）。
 */
import {
  QUALITY_ORDER,
  QUALITY_PRESETS,
  TERRAIN_VIEW_DISTANCE_RANGE,
  type QualityId,
} from '../config/quality';
import { RENDER } from '../config/render';
import {
  FEEL_PRESETS,
  FEEL_PRESET_LABELS,
  HEAD_BOB_SCALE_RANGE,
  SENSITIVITY_RANGE,
  type FeelPresetId,
} from '../config/controls';
import type { BackendKind } from '../utils/types';
import { formatHours } from '../core/time';
import { GRASS, TIME, WATER, WEATHER, WIND, type WeatherId } from '../config/world';
import type { StatsSnapshot } from './stats';
import { buttonGroup, el, infoRow, sliderRow, statCell, switchRow } from './widgets';

export interface PanelHandlers {
  setQuality(id: QualityId): void;
  setFov(deg: number): void;
  setViewDistance(m: number): void;
  setSensitivity(scale: number): void;
  setHeadBob(v: { enabled: boolean; scale: number }): void;
  setFeelPreset(id: FeelPresetId): void;
  /** M2：风强倍率（0 = 无风） */
  setWindScale(scale: number): void;
  /** M2：草密度倍率 */
  setGrassDensity(scale: number): void;
  /** M3：暂停/继续时间流动 */
  setTimePaused(paused: boolean): void;
  /** M3：时间倍率（1× = 一昼夜 TIME.dayLengthMinutes 分钟） */
  setTimeScale(scale: number): void;
  /** M3：跳转到一天内指定时刻（小时） */
  jumpTime(hours: number): void;
  /** M3/M4：切换天气档（带过渡） */
  setWeather(id: WeatherId): void;
  /** M3.5：全局水位（米） */
  setWaterLevel(level: number): void;
  /** M3.5：水面波纹倍率 */
  setWaveScale(scale: number): void;
}

export interface PanelInit {
  quality: QualityId;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  headBob: { enabled: boolean; scale: number };
  feelPreset: FeelPresetId;
  windScale: number;
  grassDensity: number;
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterLevel: number;
  waveScale: number;
}

export interface PanelStateInfo {
  snapshot: StatsSnapshot;
  tilesRendered: number;
  tilesBuilt: number;
  pendingTiles: number;
  levels: readonly number[];
  x: number;
  z: number;
  y: number;
  chunkLabel: string;
  backendKind: BackendKind;
  adapterLabel: string;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  quality: QualityId;
  feelPreset: FeelPresetId;
  headBob: { enabled: boolean; scale: number };
  windScale: number;
  grassDensity: number;
  grassInstances: number;
  grassPending: number;
  hours: number;
  day: number;
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterLevel: number;
  waveScale: number;
  waterTiles: number;
}

export interface DebugPanelHandle {
  readonly visible: boolean;
  toggle(): void;
  setQuality(id: QualityId): void;
  update(info: PanelStateInfo): void;
  dispose(): void;
}

export function createDebugPanel(init: PanelInit, handlers: PanelHandlers): DebugPanelHandle {
  const aside = el('aside', 'gs-panel');
  aside.hidden = true;

  // —— 标题栏（胡桃木） ——
  const bar = el('header', 'gs-panel__bar');
  const title = el('span', 'gs-panel__title', 'GrassSky · 调试面板');
  const plaque = el('span', 'gs-panel__plaque');
  const plaqueFps = el('b', undefined, '—');
  plaque.append(plaqueFps, document.createTextNode(' FPS'));
  const collapseBtn = el('button', 'gs-plaque-btn', '—');
  collapseBtn.type = 'button';
  collapseBtn.title = '折叠 / 展开';
  bar.append(title, plaque, collapseBtn);

  const body = el('div', 'gs-panel__body');

  // —— 卡片 1：性能（胡桃木） ——
  const cardStats = el('section', 'gs-card gs-card--wood');
  const statsGrid = el('div', 'gs-stats');
  const outFps = statCell(statsGrid, '帧率', 'FPS');
  const outAvg = statCell(statsGrid, '平均', 'ms');
  const outP50 = statCell(statsGrid, 'P50', 'ms');
  const outP95 = statCell(statsGrid, 'P95', 'ms');
  const outP99 = statCell(statsGrid, 'P99', 'ms');
  const outTiles = statCell(statsGrid, '瓦片', '块');
  const levelsLine = el('div', 'gs-levels', 'LOD 分布 —');
  cardStats.append(statsGrid, levelsLine);

  // —— 卡片 2：世界状态（拉丝金属） ——
  const cardWorld = el('section', 'gs-card gs-card--metal');
  const outPos = infoRow(cardWorld, '坐标');
  const outChunk = infoRow(cardWorld, '区块 64m');
  const outTime = infoRow(cardWorld, '时刻');
  const outWater = infoRow(cardWorld, '水域瓦片');
  const outGrass = infoRow(cardWorld, '草实例');
  const outBackend = infoRow(cardWorld, '渲染后端');
  const outMem = infoRow(cardWorld, '显存估算');

  // —— 卡片 3：控制（磨砂玻璃） ——
  const cardCtrl = el('section', 'gs-card gs-card--glass');

  const qualityGroup = buttonGroup<QualityId>(
    cardCtrl,
    '画质档位',
    QUALITY_ORDER.map((id) => ({ id, label: QUALITY_PRESETS[id].id === 'low' ? '低' : id === 'medium' ? '中' : id === 'high' ? '高' : '超高' })),
    init.quality,
    (id) => handlers.setQuality(id),
  );

  const fovSlider = sliderRow(
    cardCtrl,
    '视场 FOV',
    { min: RENDER.fovMinDeg, max: RENDER.fovMaxDeg, step: 1, value: init.fovDeg, format: (v) => `${v.toFixed(0)}°` },
    (v) => handlers.setFov(v),
  );

  const viewSlider = sliderRow(
    cardCtrl,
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
    cardCtrl,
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

  const windSlider = sliderRow(
    cardCtrl,
    '风强',
    {
      min: WIND.strengthScaleRange.min,
      max: WIND.strengthScaleRange.max,
      step: WIND.strengthScaleRange.step,
      value: init.windScale,
      format: (v) => `${v.toFixed(2)}×`,
    },
    (v) => handlers.setWindScale(v),
  );

  const grassSlider = sliderRow(
    cardCtrl,
    '草密度',
    {
      min: GRASS.densityScaleRange.min,
      max: GRASS.densityScaleRange.max,
      step: GRASS.densityScaleRange.step,
      value: init.grassDensity,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => handlers.setGrassDensity(v),
  );

  // —— M3.5：水位与波纹 ——
  const waterLevelSlider = sliderRow(
    cardCtrl,
    '水位',
    {
      min: WATER.levelRange.min,
      max: WATER.levelRange.max,
      step: WATER.levelRange.step,
      value: init.waterLevel,
      format: (v) => `${v.toFixed(1)} m`,
    },
    (v) => handlers.setWaterLevel(v),
  );
  const waveSlider = sliderRow(
    cardCtrl,
    '波纹',
    {
      min: WATER.strengthScaleRange.min,
      max: WATER.strengthScaleRange.max,
      step: WATER.strengthScaleRange.step,
      value: init.waveScale,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => handlers.setWaveScale(v),
  );

  // —— M3：时间与天气 ——
  const timeStepIdx = (scale: number): number => {
    let best = 0;
    for (let i = 1; i < TIME.scaleSteps.length; i++) {
      if (Math.abs(TIME.scaleSteps[i]! - scale) < Math.abs(TIME.scaleSteps[best]! - scale)) best = i;
    }
    return best;
  };
  const timeSlider = sliderRow(
    cardCtrl,
    '跳转时刻',
    { min: 0, max: 24, step: TIME.jumpStepHours, value: 12, format: (v) => formatHours(v) },
    (v) => handlers.jumpTime(v),
  );
  const timeScaleSlider = sliderRow(
    cardCtrl,
    '时间倍率',
    {
      min: 0,
      max: TIME.scaleSteps.length - 1,
      step: 1,
      value: timeStepIdx(init.timeScale),
      format: (v) => `${TIME.scaleSteps[Math.round(v)]}×`,
    },
    (v) => handlers.setTimeScale(TIME.scaleSteps[Math.round(v)]!),
  );
  const pauseSwitch = switchRow(cardCtrl, '暂停时间', init.timePaused, (checked) => handlers.setTimePaused(checked));
  const weatherGroup = buttonGroup<WeatherId>(
    cardCtrl,
    '天气',
    WEATHER.ids.map((id) => ({ id, label: WEATHER.presets[id].label })),
    init.weather,
    (id) => handlers.setWeather(id),
  );

  const bobState = { ...init.headBob };
  const bobSwitch = switchRow(cardCtrl, '头部晃动', bobState.enabled, (checked) => {
    bobState.enabled = checked;
    handlers.setHeadBob({ ...bobState });
  });
  const bobSlider = sliderRow(
    cardCtrl,
    '晃动幅度',
    {
      min: HEAD_BOB_SCALE_RANGE.min,
      max: HEAD_BOB_SCALE_RANGE.max,
      step: HEAD_BOB_SCALE_RANGE.step,
      value: bobState.scale,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => {
      bobState.scale = v;
      handlers.setHeadBob({ ...bobState });
    },
  );

  const feelGroup = buttonGroup<FeelPresetId>(
    cardCtrl,
    '手感预设',
    (Object.keys(FEEL_PRESETS) as FeelPresetId[]).map((id) => ({ id, label: FEEL_PRESET_LABELS[id] })),
    init.feelPreset,
    (id) => handlers.setFeelPreset(id),
  );

  body.append(cardStats, cardWorld, cardCtrl);
  aside.append(bar, body);
  document.body.appendChild(aside);

  collapseBtn.addEventListener('click', () => {
    const collapsed = aside.classList.toggle('collapsed');
    collapseBtn.textContent = collapsed ? '▢' : '—';
    collapseBtn.title = collapsed ? '展开' : '折叠为 FPS 铭牌';
  });

  let visible = false;

  return {
    get visible(): boolean {
      return visible;
    },
    toggle(): void {
      visible = !visible;
      aside.hidden = !visible;
    },
    setQuality(id: QualityId): void {
      qualityGroup.setActive(id);
      const preset = QUALITY_PRESETS[id];
      viewSlider.input.value = String(preset.terrainViewDistance);
      viewSlider.out.textContent = `${(preset.terrainViewDistance / 1000).toFixed(1)} km`;
    },
    update(info: PanelStateInfo): void {
      const s = info.snapshot;
      outFps.value.textContent = s.fps.toFixed(0);
      outAvg.value.textContent = s.avgMs.toFixed(1);
      outP50.value.textContent = s.p50Ms.toFixed(1);
      outP95.value.textContent = s.p95Ms.toFixed(1);
      outP99.value.textContent = s.p99Ms.toFixed(1);
      outTiles.value.textContent = `${info.tilesBuilt}/${info.tilesRendered}`;
      plaqueFps.textContent = s.fps.toFixed(0);
      levelsLine.textContent =
        info.levels.length > 0
          ? `LOD 分布  ${info.levels.map((c, lv) => `L${lv}:${c}`).join('  ')}` +
            (info.pendingTiles > 0 ? `  · 构建中 ${info.pendingTiles}` : '')
          : 'LOD 分布 —';
      outPos.textContent = `x ${info.x.toFixed(1)}  y ${info.y.toFixed(1)}  z ${info.z.toFixed(1)}`;
      outChunk.textContent = info.chunkLabel;
      outTime.textContent = `${formatHours(info.hours)} · 第 ${info.day + 1} 天`;
      outWater.textContent = `${info.waterTiles} 块`;
      waterLevelSlider.sync(info.waterLevel);
      waveSlider.sync(info.waveScale);
      timeSlider.sync(info.hours);
      timeScaleSlider.sync(timeStepIdx(info.timeScale));
      pauseSwitch.checked = info.timePaused;
      weatherGroup.setActive(info.weather);
      outGrass.textContent = `${(info.grassInstances / 1000).toFixed(1)}k 株${info.grassPending > 0 ? ` · 待建 ${info.grassPending} 块` : ''}`;
      outBackend.textContent = `${info.backendKind} · ${info.adapterLabel}`;
      outMem.textContent = `${(s.counters.resourceBytes / (1024 * 1024)).toFixed(1)} MB · ${s.counters.drawCalls} draw · ${(s.counters.triangles / 1000).toFixed(0)}k 三角`;

      // 同步外部变化（不打断正在拖动的滑块）
      if (document.activeElement !== viewSlider.input) {
        viewSlider.input.value = String(info.viewDistance);
        viewSlider.out.textContent = `${(info.viewDistance / 1000).toFixed(1)} km`;
      }
      if (document.activeElement !== fovSlider.input) {
        fovSlider.input.value = String(info.fovDeg);
        fovSlider.out.textContent = `${info.fovDeg.toFixed(0)}°`;
      }
      sensSlider.sync(info.sensitivityScale);
      bobSlider.sync(info.headBob.scale);
      windSlider.sync(info.windScale);
      grassSlider.sync(info.grassDensity);
      bobSwitch.checked = info.headBob.enabled;
      bobState.enabled = info.headBob.enabled;
      bobState.scale = info.headBob.scale;
      qualityGroup.setActive(info.quality);
      feelGroup.setActive(info.feelPreset);
    },
    dispose(): void {
      aside.remove();
    },
  };
}