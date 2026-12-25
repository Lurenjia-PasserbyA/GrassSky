/**
 * 调试面板 · 环境卡片（时间 / 天气 / 水位 / 云与雾开关）。
 * 职责：从 panel.ts 拆出的独立卡片（拟物拉丝金属），避免单文件超过 400 行；
 *       只做 DOM 与回调分发，状态由 main 持有并通过 update(info) 回灌。
 */
import { formatHours } from '../core/time';
import { TIME, WATER, WEATHER, type WeatherId } from '../config/world';
import { buttonGroup, el, infoRow, sliderRow, switchRow, type ButtonGroup } from './widgets';

export interface EnvInit {
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterLevel: number;
  waveScale: number;
  cloudsEnabled: boolean;
  fogEnabled: boolean;
}

export interface EnvInfo {
  hours: number;
  day: number;
  sunAltitudeDeg: number;
  timeScale: number;
  timePaused: boolean;
  weather: WeatherId;
  waterLevel: number;
  waveScale: number;
  waterTiles: number;
  cloudsEnabled: boolean;
  fogEnabled: boolean;
}

export interface EnvHandlers {
  setTimePaused(paused: boolean): void;
  setTimeScale(scale: number): void;
  jumpTime(hours: number): void;
  setWeather(id: WeatherId): void;
  setWaterLevel(level: number): void;
  setWaveScale(scale: number): void;
  setCloudsEnabled(on: boolean): void;
  setFogEnabled(on: boolean): void;
}

export interface EnvPanelHandle {
  update(info: EnvInfo): void;
  setWeather(id: WeatherId): void;
}

function scaleToIdx(scale: number): number {
  let best = 0;
  for (let i = 1; i < TIME.scaleSteps.length; i++) {
    if (Math.abs(TIME.scaleSteps[i]! - scale) < Math.abs(TIME.scaleSteps[best]! - scale)) best = i;
  }
  return best;
}

export function mountEnvPanel(body: HTMLElement, init: EnvInit, handlers: EnvHandlers): EnvPanelHandle {
  const card = el('section', 'gs-card gs-card--metal');
  card.append(el('div', 'gs-card__title', '环境 · 时间 / 天气 / 水'));

  const outTime = infoRow(card, '时刻');
  const outSun = infoRow(card, '太阳高度角');
  const outWater = infoRow(card, '水域瓦片');

  const timeSlider = sliderRow(
    card,
    '跳转时刻',
    { min: 0, max: 24, step: TIME.jumpStepHours, value: 12, format: (v) => formatHours(v) },
    (v) => handlers.jumpTime(v),
  );
  const timeScaleSlider = sliderRow(
    card,
    '时间倍率',
    {
      min: 0,
      max: TIME.scaleSteps.length - 1,
      step: 1,
      value: scaleToIdx(init.timeScale),
      format: (v) => `${TIME.scaleSteps[Math.round(v)]}×`,
    },
    (v) => handlers.setTimeScale(TIME.scaleSteps[Math.round(v)]!),
  );
  const pauseSwitch = switchRow(card, '暂停时间', init.timePaused, (checked) => handlers.setTimePaused(checked));
  const weatherGroup: ButtonGroup<WeatherId> = buttonGroup<WeatherId>(
    card,
    '天气',
    WEATHER.ids.map((id) => ({ id, label: WEATHER.presets[id].label })),
    init.weather,
    (id) => handlers.setWeather(id),
  );
  const waterLevelSlider = sliderRow(
    card,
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
    card,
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
  const cloudSwitch = switchRow(card, '云层', init.cloudsEnabled, (checked) => handlers.setCloudsEnabled(checked));
  const fogSwitch = switchRow(card, '雾', init.fogEnabled, (checked) => handlers.setFogEnabled(checked));

  body.appendChild(card);
  void [timeSlider, timeScaleSlider, waterLevelSlider, waveSlider];

  return {
    setWeather(id: WeatherId): void {
      weatherGroup.setActive(id);
    },
    update(info: EnvInfo): void {
      outTime.textContent = `${formatHours(info.hours)} · 第 ${info.day + 1} 天`;
      outSun.textContent = `${info.sunAltitudeDeg.toFixed(1)}°`;
      outWater.textContent = `${info.waterTiles} 块`;
      timeSlider.sync(info.hours);
      timeScaleSlider.sync(scaleToIdx(info.timeScale));
      waterLevelSlider.sync(info.waterLevel);
      waveSlider.sync(info.waveScale);
      pauseSwitch.checked = info.timePaused;
      cloudSwitch.checked = info.cloudsEnabled;
      fogSwitch.checked = info.fogEnabled;
      weatherGroup.setActive(info.weather);
    },
  };
}