import { describe, expect, it } from 'vitest';
import { RENDER } from '../src/config/render';
import { TIME, WEATHER } from '../src/config/world';
import { computeCelestial, createCelestial } from '../src/world/sky/solar';
import { createEnvironment, evaluateEnvironment } from '../src/world/sky/environment';
import { normalizeWeights, WeatherSystem } from '../src/world/weather/weather';

const celestialParams = { latitudeDeg: TIME.latitudeDeg, dayOfYear: TIME.dayOfYear, moonPhase: 0.5 };
const clearW = { clear: 1, mist: 0, overcast: 0 };
const mistW = { clear: 0, mist: 1, overcast: 0 };
const overcastW = { clear: 0, mist: 0, overcast: 1 };

function envAt(hours: number, w = clearW, moonPhase = 0.5) {
  const cel = computeCelestial(hours, { ...celestialParams, moonPhase }, createCelestial());
  return evaluateEnvironment(cel, w, createEnvironment());
}

describe('evaluateEnvironment（M3 环境求解）', () => {
  it('正午晴天：全昼、太阳强、无星空、环境光足', () => {
    const e = envAt(12);
    expect(e.nightWeight).toBeCloseTo(0, 3);
    expect(e.sunIntensity).toBeGreaterThan(RENDER.sunIntensity * 0.85);
    expect(e.sunVisibility).toBeGreaterThan(0.9);
    expect(e.starBrightness).toBeCloseTo(0, 4);
    expect(e.ambientIntensity).toBeGreaterThan(RENDER.ambientIntensity * 0.5);
    expect(e.cloudCoverage).toBeCloseTo(WEATHER.presets.clear.cloudCoverage, 6);
  });

  it('午夜晴天：全夜、太阳熄灭、月光与星空开启', () => {
    const e = envAt(0);
    expect(e.nightWeight).toBeCloseTo(1, 3);
    expect(e.sunIntensity).toBeCloseTo(0, 6);
    expect(e.moonIntensity).toBeGreaterThan(0.1);
    expect(e.starBrightness).toBeGreaterThan(0.8);
    expect(e.nightSkyIntensity).toBeGreaterThan(0.8);
    expect(e.fogDensity).toBeGreaterThan(RENDER.fogDensity);
  });

  it('正午 vs 午夜：天顶/地平线/雾色出现昼夜差异（夜间更暗）', () => {
    const day = envAt(12);
    const night = envAt(0);
    const lum = (c: { r: number; g: number; b: number }) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;
    expect(lum(day.skyZenith)).toBeGreaterThan(lum(night.skyZenith) * 3);
    expect(lum(day.skyHorizon)).toBeGreaterThan(lum(night.skyHorizon) * 3);
    expect(lum(day.fogColor)).toBeGreaterThan(lum(night.fogColor) * 2);
    expect(day.sunDir.y).toBeGreaterThan(0.7);
    expect(night.moonDir.y).toBeGreaterThan(0.7); // 满月午夜高悬
  });

  it('晨昏：地平线偏暖（红 > 蓝）；日出前后 nightWeight 处于昼夜之间', () => {
    const e = envAt(6);
    expect(e.skyHorizon.r).toBeGreaterThan(e.skyHorizon.b);
    const pre = envAt(5.5); // 太阳在地平线下几度
    expect(pre.nightWeight).toBeGreaterThan(0.05);
    expect(pre.nightWeight).toBeLessThan(0.995);
    const noon = envAt(12);
    expect(noon.nightWeight).toBeLessThan(0.001);
  });

  it('天气：薄雾放大雾密度，阴天压低太阳并抬高云量', () => {
    const clear = envAt(12, clearW);
    const mist = envAt(12, mistW);
    const over = envAt(12, overcastW);
    expect(mist.fogDensity).toBeCloseTo(clear.fogDensity * WEATHER.presets.mist.fogDensityScale, 6);
    expect(over.sunIntensity).toBeCloseTo(clear.sunIntensity * WEATHER.presets.overcast.sunScale, 6);
    expect(over.cloudCoverage).toBeCloseTo(WEATHER.presets.overcast.cloudCoverage, 6);
    expect(over.sunVisibility).toBeLessThan(clear.sunVisibility);
    expect(over.ambientIntensity).toBeLessThan(clear.ambientIntensity);
    // 星空只在夜里才可见：午夜阴天 < 午夜晴天
    const nightClear = envAt(0, clearW);
    const nightOvercast = envAt(0, overcastW);
    expect(nightOvercast.starBrightness).toBeLessThan(nightClear.starBrightness);
    expect(nightOvercast.cloudCoverage).toBeCloseTo(WEATHER.presets.overcast.cloudCoverage, 6);
  });

  it('新月时月光为 0', () => {
    const e = envAt(0, clearW, 0);
    expect(e.moonIntensity).toBeCloseTo(0, 6);
  });
});

describe('WeatherSystem（M4 天气过渡）', () => {
  it('初始权重落在默认档，和为 1', () => {
    const w = new WeatherSystem(WEATHER, 'clear');
    expect(w.current).toBe('clear');
    expect(w.weights.clear).toBe(1);
    expect(w.isBlending).toBe(false);
  });

  it('setWeather 后按 blendSec 线性过渡并最终到达目标', () => {
    const w = new WeatherSystem(WEATHER, 'clear');
    w.setWeather('overcast', 4);
    expect(w.isBlending).toBe(true);
    w.update(2);
    expect(w.weights.overcast).toBeCloseTo(0.5, 5);
    expect(w.weights.clear).toBeCloseTo(0.5, 5);
    w.update(2);
    expect(w.isBlending).toBe(false);
    expect(w.weights.overcast).toBe(1);
    expect(w.weights.clear).toBe(0);
    expect(w.current).toBe('overcast');
  });

  it('过渡中途再次切换：从当前权重平滑转向新目标，不会跳变', () => {
    const w = new WeatherSystem(WEATHER, 'clear');
    w.setWeather('overcast', 4);
    w.update(2); // 0.5 clear / 0.5 overcast
    w.setWeather('mist', 2);
    w.update(1);
    expect(w.weights.mist).toBeCloseTo(0.5, 5);
    expect(w.weights.clear).toBeCloseTo(0.25, 5);
    expect(w.weights.overcast).toBeCloseTo(0.25, 5);
    const sum = w.weights.clear + w.weights.mist + w.weights.overcast;
    expect(sum).toBeCloseTo(1, 6);
  });

  it('normalizeWeights 对全零权重回退为 clear', () => {
    const r = normalizeWeights({ clear: 0, mist: 0, overcast: 0 });
    expect(r).toEqual({ clear: 1, mist: 0, overcast: 0 });
  });
});