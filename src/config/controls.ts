/**
 * 控制器与手感配置（A6 头部晃动、A7 两套预设）。
 * 全部手感数值集中于此；运行时可通过调试面板切换预设、开关/缩放晃动。
 */

export interface HeadBobConfig {
  readonly enabled: boolean;
  /** 垂直起伏幅度（米） */
  readonly verticalAmp: number;
  /** 左右摆动幅度（米） */
  readonly lateralAmp: number;
  /** 每移动 1 米增加的步频相位（弧度） */
  readonly frequencyPerMeter: number;
  /** 冲刺时晃动放大倍率 */
  readonly sprintScale: number;
  /** 停步后回中速率（1/s） */
  readonly relaxRate: number;
}

export interface ControlsConfig {
  readonly eyeHeight: number;
  readonly walkSpeed: number;
  readonly moveSpeed: number;
  readonly sprintSpeed: number;
  /** 加速响应速率（1/s，越大越快达到目标速度） */
  readonly groundAccel: number;
  /** 松键后的阻尼（1/s） */
  readonly groundDamping: number;
  /** 空中加速度倍率 0..1 */
  readonly airControl: number;
  readonly jumpHeight: number;
  readonly gravity: number;
  /** 落地时相机下沉量（米，纯视觉缓冲） */
  readonly landingDip: number;
  /** 可行走坡度上限（弧度） */
  readonly maxSlopeRad: number;
  readonly pitchLimitRad: number;
  /** 视角平滑速率（1/s） */
  readonly lookDamping: number;
  /** 鼠标灵敏度 rad/px 基线（运行时可在面板调整倍率） */
  readonly mouseSensitivity: number;
  readonly headBob: HeadBobConfig;
}

export type FeelPresetId = 'relaxed' | 'snappy';
export const DEFAULT_FEEL_PRESET: FeelPresetId = 'relaxed';
export const FEEL_PRESET_LABELS: Readonly<Record<FeelPresetId, string>> = {
  relaxed: '舒缓写实',
  snappy: '轻快利落',
};

const SHARED = {
  eyeHeight: 1.68,
  maxSlopeRad: (40 * Math.PI) / 180,
  pitchLimitRad: (85 * Math.PI) / 180,
  mouseSensitivity: 0.0022,
  headBob: {
    enabled: true,
    verticalAmp: 0.035,
    lateralAmp: 0.02,
    frequencyPerMeter: (2 * Math.PI) / 1.6,
    sprintScale: 1.4,
    relaxRate: 6,
  } satisfies HeadBobConfig,
} as const;

export const FEEL_PRESETS: Readonly<Record<FeelPresetId, ControlsConfig>> = {
  relaxed: {
    ...SHARED,
    walkSpeed: 1.5,
    moveSpeed: 3.2,
    sprintSpeed: 6.0,
    groundAccel: 10,
    groundDamping: 8,
    airControl: 0.25,
    jumpHeight: 1.15,
    gravity: 18,
    landingDip: 0.1,
    lookDamping: 28,
  },
  snappy: {
    ...SHARED,
    walkSpeed: 1.8,
    moveSpeed: 3.8,
    sprintSpeed: 7.0,
    groundAccel: 16,
    groundDamping: 14,
    airControl: 0.35,
    jumpHeight: 0.95,
    gravity: 24,
    landingDip: 0.05,
    lookDamping: 32,
  },
};

/** 按键映射（code 采用 KeyboardEvent.code；WASD 固定，冲刺/慢走可在此改键） */
export const KEYMAP = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  sprint: 'ShiftLeft',
  walk: 'KeyC',
  jump: 'Space',
} as const;

export const SENSITIVITY_RANGE = { min: 0.5, max: 4, step: 0.1 } as const;
export const HEAD_BOB_SCALE_RANGE = { min: 0, max: 2, step: 0.1 } as const;