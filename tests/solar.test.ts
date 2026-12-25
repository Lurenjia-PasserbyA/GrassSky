import { describe, expect, it } from 'vitest';
import { TIME } from '../src/config/world';
import { computeCelestial, createCelestial } from '../src/world/sky/solar';

const params = { latitudeDeg: TIME.latitudeDeg, dayOfYear: TIME.dayOfYear, moonPhase: 0.5 };

describe('computeCelestial（M3 太阳/月亮位置）', () => {
  it('春分附近正午：太阳高度角 ≈ 90° - 纬度 ≈ 59.5°', () => {
    const c = computeCelestial(12, params, createCelestial());
    expect(c.sunAltitudeDeg).toBeCloseTo(90 - TIME.latitudeDeg, 0);
    // 正午太阳在南方：z > 0，且高度分量接近 1
    expect(c.sunDir.z).toBeGreaterThan(0.4);
    expect(c.sunDir.y).toBeGreaterThan(0.8);
    expect(Math.hypot(c.sunDir.x, c.sunDir.y, c.sunDir.z)).toBeCloseTo(1, 6);
  });

  it('春分日出 ≈ 06:00（方位东）、日落 ≈ 18:00（方位西）', () => {
    const am = computeCelestial(6, params, createCelestial());
    const pm = computeCelestial(18, params, createCelestial());
    expect(Math.abs(am.sunAltitudeDeg)).toBeLessThan(1.5);
    expect(Math.abs(pm.sunAltitudeDeg)).toBeLessThan(1.5);
    expect(am.sunDir.x).toBeGreaterThan(0.9); // 东 = +X
    expect(pm.sunDir.x).toBeLessThan(-0.9);
  });

  it('上午在东、下午在西，午夜太阳在地平线下', () => {
    const morning = computeCelestial(9, params, createCelestial());
    const afternoon = computeCelestial(15, params, createCelestial());
    const midnight = computeCelestial(0, params, createCelestial());
    expect(morning.sunDir.x).toBeGreaterThan(0.3);
    expect(afternoon.sunDir.x).toBeLessThan(-0.3);
    expect(midnight.sunAltitudeDeg).toBeLessThan(-30);
  });

  it('满月相位 0.5：月亮方向与太阳近似相反、被照亮 1；新月相位 0：同向、被照亮 0', () => {
    const full = computeCelestial(12, { ...params, moonPhase: 0.5 }, createCelestial());
    const dotFull = full.sunDir.x * full.moonDir.x + full.sunDir.y * full.moonDir.y + full.sunDir.z * full.moonDir.z;
    expect(dotFull).toBeLessThan(-0.8);
    expect(full.moonIllumination).toBeGreaterThan(0.99);

    const nw = computeCelestial(12, { ...params, moonPhase: 0 }, createCelestial());
    const dotNew = nw.sunDir.x * nw.moonDir.x + nw.sunDir.y * nw.moonDir.y + nw.sunDir.z * nw.moonDir.z;
    expect(dotNew).toBeGreaterThan(0.85);
    expect(nw.moonIllumination).toBeLessThan(0.01);
  });

  it('恒星旋转角随 hours 线性增长（约 23.934h 一周）', () => {
    const a = computeCelestial(8, params, createCelestial());
    const b = computeCelestial(10, params, createCelestial());
    const d = b.siderealAngle - a.siderealAngle;
    expect(d).toBeCloseTo((Math.PI * 2 * 2) / 23.9344696, 6);
    expect(a.siderealAngle).toBeGreaterThan(0);
  });

  it('hours 按 24 取模：25 点与 1 点一致', () => {
    const a = computeCelestial(1, params, createCelestial());
    const b = computeCelestial(25, params, createCelestial());
    expect(a.sunAltitudeDeg).toBeCloseTo(b.sunAltitudeDeg, 6);
    expect(a.sunDir.x).toBeCloseTo(b.sunDir.x, 6);
  });
});