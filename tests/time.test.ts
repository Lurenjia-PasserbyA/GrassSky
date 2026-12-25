import { describe, expect, it } from 'vitest';
import { TIME } from '../src/config/world';
import { formatHours, TimeSystem } from '../src/core/time';

describe('TimeSystem（M3 时间）', () => {
  it('初始为配置时刻且速率按 1× 一昼夜 = dayLengthMinutes', () => {
    const t = new TimeSystem({ ...TIME });
    expect(t.state.hours).toBeCloseTo(TIME.startHour, 6);
    // 1× 下推进一昼夜对应秒数 → 回到同一时刻
    const oneDaySec = TIME.dayLengthMinutes * 60;
    t.update(oneDaySec);
    expect(t.state.hours).toBeCloseTo(TIME.startHour, 4);
    expect(t.state.day).toBe(1);
  });

  it('推进 1 小时对应的秒数后 hours 增加 1', () => {
    const t = new TimeSystem({ ...TIME });
    const hourSec = (TIME.dayLengthMinutes * 60) / 24;
    t.update(hourSec);
    expect(t.state.hours).toBeCloseTo(TIME.startHour + 1, 4);
  });

  it('跨午夜时包裹并累加天数；往回跳为负时回绕到前一天', () => {
    const t = new TimeSystem({ ...TIME });
    t.jumpTo(23.5);
    const hourSec = (TIME.dayLengthMinutes * 60) / 24;
    t.update(hourSec); // 23.5 → 24.5 → 0.5，day+1
    expect(t.state.hours).toBeCloseTo(0.5, 4);
    expect(t.state.day).toBe(1);
    t.jumpTo(-2); // 绝对跳转到 -2 点 → 回绕到前一天 22:00
    expect(t.state.hours).toBeCloseTo(22, 4);
    expect(t.state.day).toBe(0);
  });

  it('暂停时不推进，恢复后继续', () => {
    const t = new TimeSystem({ ...TIME });
    t.pause();
    t.update(1000);
    expect(t.state.hours).toBeCloseTo(TIME.startHour, 6);
    t.resume();
    t.update((TIME.dayLengthMinutes * 60) / 24);
    expect(t.state.hours).toBeCloseTo(TIME.startHour + 1, 4);
  });

  it('倍率被钳制在 [scaleMin, scaleMax] 并按比例加速', () => {
    const t = new TimeSystem({ ...TIME });
    t.setScale(TIME.scaleMax * 10);
    expect(t.state.scale).toBe(TIME.scaleMax);
    t.setScale(TIME.scaleMin / 10);
    expect(t.state.scale).toBe(TIME.scaleMin);
    t.setScale(2);
    const hourSec = (TIME.dayLengthMinutes * 60) / 24;
    t.update(hourSec / 2);
    expect(t.state.hours).toBeCloseTo(TIME.startHour + 1, 4);
  });

  it('formatHours 输出 HH:MM', () => {
    expect(formatHours(7)).toBe('07:00');
    expect(formatHours(23.999)).toBe('23:59');
    expect(formatHours(24.5)).toBe('00:30');
    expect(formatHours(6.25)).toBe('06:15');
  });
});