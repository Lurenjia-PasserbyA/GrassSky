/**
 * 天气系统 WeatherSystem（M3/M4）。
 * 职责：维护 clear/mist/overcast 三档天气的混合权重；setWeather 后在 blendSec 内线性过渡到目标档，
 *       输出总为 1 的三权重（给 Environment 做加权混合），并保留当前"目标档位"。
 * 依赖：config/world（WEATHER）。
 */
import type { WeatherConfig, WeatherId } from '../../config/world';

export interface WeatherWeights {
  clear: number;
  mist: number;
  overcast: number;
}

const WEIGHT_KEYS: readonly WeatherId[] = ['clear', 'mist', 'overcast'];

export class WeatherSystem {
  private readonly w: WeatherWeights = { clear: 1, mist: 0, overcast: 0 };
  private readonly from: WeatherWeights = { clear: 1, mist: 0, overcast: 0 };
  private target: WeatherId;
  private blendElapsed = 0;
  private blendDuration = 0;

  constructor(
    private readonly cfg: WeatherConfig,
    initial: WeatherId = cfg.defaultWeather,
  ) {
    this.target = initial;
    this.w.clear = this.w.mist = this.w.overcast = 0;
    this.w[initial] = 1;
    this.copy(this.from, this.w);
  }

  get current(): WeatherId {
    return this.target;
  }

  get weights(): Readonly<WeatherWeights> {
    return this.w;
  }

  get isBlending(): boolean {
    return this.blendElapsed < this.blendDuration;
  }

  get progress(): number {
    return this.blendDuration <= 0 ? 1 : Math.min(1, this.blendElapsed / this.blendDuration);
  }

  /** 切换目标天气（blendSec 秒内线性过渡；<=0 立即生效） */
  setWeather(id: WeatherId, blendSec: number = this.cfg.blendSec): void {
    if (!this.cfg.ids.includes(id)) return;
    if (id === this.target && !this.isBlending) return;
    this.copy(this.from, this.w);
    this.target = id;
    this.blendElapsed = 0;
    this.blendDuration = Math.max(0, blendSec);
    if (this.blendDuration === 0) this.applyBlend(1);
  }

  /** 每帧（或固定步）调用：推进过渡进度 */
  update(dtSec: number): void {
    if (dtSec <= 0 || this.blendElapsed >= this.blendDuration) return;
    this.blendElapsed = Math.min(this.blendDuration, this.blendElapsed + dtSec);
    this.applyBlend(this.progress);
  }

  private applyBlend(t: number): void {
    for (const k of WEIGHT_KEYS) {
      const to = k === this.target ? 1 : 0;
      this.w[k] = this.from[k] + (to - this.from[k]) * t;
    }
    normalizeWeights(this.w);
  }

  private copy(dst: WeatherWeights, src: Readonly<WeatherWeights>): void {
    dst.clear = src.clear;
    dst.mist = src.mist;
    dst.overcast = src.overcast;
  }
}

/** 把权重归一化为和为 1（全 0 时回退为全 clear） */
export function normalizeWeights(w: WeatherWeights): WeatherWeights {
  const sum = w.clear + w.mist + w.overcast;
  if (sum <= 1e-9) {
    w.clear = 1;
    w.mist = 0;
    w.overcast = 0;
    return w;
  }
  w.clear /= sum;
  w.mist /= sum;
  w.overcast /= sum;
  return w;
}