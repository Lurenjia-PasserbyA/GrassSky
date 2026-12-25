/**
 * 时间系统 TimeSystem（M3）。
 * 职责：维护"一天内时刻"（小时，0..24 循环）、累计天数、流速倍率与暂停状态；
 *       支持固定步长推进、暂停/恢复、设置流速（0.1×..100×）、直接跳转到指定时刻。
 * 规则：1× 速度下，一昼夜 = dayLengthMinutes 真实分钟；hours 始终落在 [0, 24)。
 * 依赖：仅 config（TimeConfig）。
 */
import { clamp } from '../utils/math';

export interface TimeState {
  /** 0..24（小时，含小数） */
  hours: number;
  /** 自开局以来经过的整天数 */
  day: number;
  paused: boolean;
  /** 流速倍率（0.1..100） */
  scale: number;
  /** 1× 时一昼夜的真实分钟数 */
  dayLengthMinutes: number;
}

export class TimeSystem {
  private readonly st: TimeState;

  constructor(private readonly cfg: { dayLengthMinutes: number; scaleMin: number; scaleMax: number; startHour: number; scaleDefault: number }) {
    this.st = {
      hours: this.wrapHour(cfg.startHour),
      day: 0,
      paused: false,
      scale: clamp(cfg.scaleDefault, cfg.scaleMin, cfg.scaleMax),
      dayLengthMinutes: cfg.dayLengthMinutes,
    };
  }

  get state(): Readonly<TimeState> {
    return this.st;
  }

  /** 固定步推进（dtSec 为游戏秒；暂停时不推进） */
  update(dtSec: number): void {
    if (this.st.paused || dtSec <= 0) return;
    const hoursPerSec = (24 / (this.st.dayLengthMinutes * 60)) * this.st.scale;
    this.advance(this.st.hours + dtSec * hoursPerSec);
  }

  pause(): void {
    this.st.paused = true;
  }

  resume(): void {
    this.st.paused = false;
  }

  togglePause(): void {
    this.st.paused = !this.st.paused;
  }

  setScale(scale: number): void {
    this.st.scale = clamp(scale, this.cfg.scaleMin, this.cfg.scaleMax);
  }

  /** 跳转到一天内指定时刻（小时，任意实数会被包裹到 [0,24)）；不改变暂停状态 */
  jumpTo(hours: number): void {
    this.advance(hours);
  }

  private advance(nextHours: number): void {
    let h = nextHours;
    let d = this.st.day;
    while (h >= 24) {
      h -= 24;
      d++;
    }
    while (h < 0) {
      h += 24;
      d--;
    }
    this.st.hours = h;
    this.st.day = d;
  }

  private wrapHour(h: number): number {
    return ((h % 24) + 24) % 24;
  }
}

/** 把小时格式化为 "HH:MM"（24 小时制，分钟向下取整） */
export function formatHours(hours: number): string {
  const total = Math.floor(((hours % 24) + 24) % 24 * 60 + 1e-6);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}