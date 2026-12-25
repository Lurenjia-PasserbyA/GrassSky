/**
 * 全局风场 WindSystem（A10）。
 * 职责：基础风向缓慢摆动 + 多频阵风（有界），并提供位置相关采样 sample(x, z)，
 *       供草（摆动）、云（平移）、水面（波纹）统一消费。纯数学、确定性、无分配。
 */
import type { WindConfig } from '../../config/world';
import { clamp } from '../../utils/math';
import { mulberry32 } from '../../utils/rng';

export interface WindState {
  /** 风向（弧度）：风"吹向"的方向，dirX=cos(dirRad), dirZ=sin(dirRad) */
  dirRad: number;
  /** 全局强度（归一化 0..1） */
  strength: number;
  /** 阵风强度（0..gustAmp） */
  gust: number;
}

export interface WindSample {
  dirX: number;
  dirZ: number;
  strength: number;
  gust: number;
}

const TWO_PI = Math.PI * 2;

export class WindSystem {
  private readonly baseDirRad: number;
  private readonly phaseA: number;
  private readonly phaseB: number;
  private readonly phaseDir: number;
  private strengthScale = 1;
  private readonly st: WindState = { dirRad: 0, strength: 0, gust: 0 };

  constructor(
    private readonly cfg: WindConfig,
    seed = 1,
  ) {
    const rng = mulberry32(seed);
    this.phaseA = rng() * TWO_PI;
    this.phaseB = rng() * TWO_PI;
    this.phaseDir = rng() * TWO_PI;
    this.baseDirRad = (cfg.baseDirDeg * Math.PI) / 180;
    this.update(0);
  }

  get state(): Readonly<WindState> {
    return this.st;
  }

  /** 面板风强倍率（0 = 无风） */
  setStrengthScale(scale: number): void {
    this.strengthScale = clamp(scale, 0, 5);
    this.refreshStrength();
  }

  /** 每 tick 调用：更新时间相关分量 */
  update(elapsedSec: number): void {
    const cfg = this.cfg;
    const turn = (cfg.turnRangeDeg * Math.PI) / 180;
    this.st.dirRad = this.baseDirRad + turn * Math.sin((TWO_PI * elapsedSec) / cfg.turnPeriodSec + this.phaseDir);
    const gA = 0.5 + 0.3 * Math.sin((TWO_PI * elapsedSec) / cfg.gustPeriodA + this.phaseA);
    const gB = 0.2 * Math.sin((TWO_PI * elapsedSec) / cfg.gustPeriodB + this.phaseB);
    this.st.gust = clamp(cfg.gustAmp * (gA + gB), 0, 1);
    this.refreshStrength();
  }

  /**
   * 位置相关采样：在全局风态上叠加空间相位（沿风向的波动）与 ±jitter 强度扰动，
   * 使整片草/水面不同步摆动。无分配写入 out。
   */
  sample(worldX: number, worldZ: number, out: WindSample): WindSample {
    const dir = this.st.dirRad;
    const c = Math.cos(dir);
    const s = Math.sin(dir);
    const along = worldX * c + worldZ * s;
    const k = TWO_PI / this.cfg.spatialWavelength;
    const wave = Math.sin(along * k) * 0.6 + Math.sin(along * k * 0.37 + 1.3) * 0.4;
    // 风向的微小空间偏转（±0.15 rad）
    const skew = 0.15 * Math.sin(along * k * 0.5 + 0.7) * this.cfg.spatialJitter;
    const ca = Math.cos(skew);
    const sa = Math.sin(skew);
    out.dirX = c * ca - s * sa;
    out.dirZ = s * ca + c * sa;
    out.strength = clamp(this.st.strength * (1 + this.cfg.spatialJitter * wave), 0, 2);
    out.gust = this.st.gust;
    return out;
  }

  private refreshStrength(): void {
    this.st.strength = clamp(this.cfg.baseStrength * this.strengthScale, 0, 1);
  }
}