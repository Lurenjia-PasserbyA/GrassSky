/**
 * 第一人称控制器。
 * 职责：加速度/阻尼水平运动、跳跃与落地缓冲、贴地跟随高度场、坡度阻挡、视角平滑（A6 头部晃动）。
 * 逻辑以固定步长（1/60 s）推进；渲染用 alpha 在上/当前 tick 之间插值（getCameraState）。
 */
import { FEEL_PRESETS, type ControlsConfig, type FeelPresetId } from '../config/controls';
import { clamp, damp, lerp } from '../utils/math';
import type { CameraState } from '../utils/types';
import type { HeightField } from '../world/terrain/height';
import { resolveHorizontalMove } from './collision';
import type { InputSnapshot, LookDelta } from './input';

export interface PlayerState {
  x: number;
  z: number;
  /** 脚底高度（贴地时 = sampleHeight） */
  y: number;
  vx: number;
  vz: number;
  vy: number;
  yaw: number;
  pitch: number;
  grounded: boolean;
  sprinting: boolean;
  moving: boolean;
  /** 落地缓冲下沉量（米） */
  landOffset: number;
}

/** 走出陡坎转为下落的高度差阈值（米） */
const STEP_DOWN_THRESHOLD = 0.45;

export class PlayerController {
  private readonly st: PlayerState;
  private cfg: ControlsConfig;
  private presetId: FeelPresetId;
  private targetYaw = 0;
  private targetPitch: number;
  private prevX = 0;
  private prevZ = 0;
  private prevY = 0;
  private prevYaw = 0;
  private prevPitch = 0;
  private bobPhase = 0;
  private bobAmp = 0;
  private headBobEnabled: boolean;
  private headBobScale = 1;

  constructor(
    presetId: FeelPresetId,
    private readonly height: HeightField,
    startX = 0,
    startZ = 0,
  ) {
    this.presetId = presetId;
    this.cfg = FEEL_PRESETS[presetId];
    this.headBobEnabled = this.cfg.headBob.enabled;
    const y = height.sampleHeight(startX, startZ);
    this.st = {
      x: startX,
      z: startZ,
      y,
      vx: 0,
      vz: 0,
      vy: 0,
      yaw: 0,
      pitch: -0.04,
      grounded: true,
      sprinting: false,
      moving: false,
      landOffset: 0,
    };
    this.targetPitch = this.st.pitch;
    this.prevX = startX;
    this.prevZ = startZ;
    this.prevY = y;
  }

  get state(): Readonly<PlayerState> {
    return this.st;
  }

  get feelPreset(): FeelPresetId {
    return this.presetId;
  }

  /** A7：运行时切换手感预设（不重建控制器） */
  setFeelPreset(id: FeelPresetId): void {
    if (id === this.presetId) return;
    this.presetId = id;
    this.cfg = FEEL_PRESETS[id];
  }

  /** A6：开关/缩放头部晃动（仅影响相机表现） */
  setHeadBob(v: { enabled: boolean; scale: number }): void {
    this.headBobEnabled = v.enabled;
    this.headBobScale = clamp(v.scale, 0, 2);
  }

  teleport(x: number, z: number): void {
    const s = this.st;
    const y = this.height.sampleHeight(x, z);
    s.x = x;
    s.z = z;
    s.y = y;
    s.vx = 0;
    s.vz = 0;
    s.vy = 0;
    s.grounded = true;
    s.landOffset = 0;
    this.prevX = x;
    this.prevZ = z;
    this.prevY = y;
    this.prevYaw = s.yaw;
    this.prevPitch = s.pitch;
  }

  /** 涉水交互参数（M3.5，由主循环注入；null = 不启用） */
  private water: { level: number; wadeDepth: number; slow: number } | null = null;

  /** 设置水位与涉水减速参数（level 变化时由主循环重新调用） */
  setWaterInteraction(level: number, wadeDepth: number, slow: number): void {
    this.water = { level, wadeDepth, slow };
  }

  fixedUpdate(dtSec: number, move: InputSnapshot, look: LookDelta): void {
    const s = this.st;
    const cfg = this.cfg;

    // 记录上一 tick 状态用于渲染插值
    this.prevX = s.x;
    this.prevZ = s.z;
    this.prevY = s.y;
    this.prevYaw = s.yaw;
    this.prevPitch = s.pitch;

    // —— 视角 ——
    this.targetYaw -= look.yawDelta;
    this.targetPitch = clamp(this.targetPitch - look.pitchDelta, -cfg.pitchLimitRad, cfg.pitchLimitRad);
    s.yaw = damp(s.yaw, this.targetYaw, cfg.lookDamping, dtSec);
    s.pitch = damp(s.pitch, this.targetPitch, cfg.lookDamping, dtSec);

    // —— 水平移动 ——
    let mf = move.forward;
    let mr = move.right;
    const mLen = Math.hypot(mf, mr);
    if (mLen > 1) {
      mf /= mLen;
      mr /= mLen;
    }
    const hasInput = mLen > 1e-3;
    let speed = move.walk ? cfg.walkSpeed : move.sprint ? cfg.sprintSpeed : cfg.moveSpeed;
    // M3.5：涉水减速 —— 脚下地形低于 (水位 - 涉水判定深度) 时水平速度 × wadeSlow
    if (this.water !== null) {
      if (this.height.sampleHeight(s.x, s.z) < this.water.level - this.water.wadeDepth) speed *= this.water.slow;
    }
    const sinY = Math.sin(s.yaw);
    const cosY = Math.cos(s.yaw);
    // yaw=0 朝 -Z：forward = (-sinY, -cosY)，right = (cosY, -sinY)
    const targetVx = (mf * -sinY + mr * cosY) * speed;
    const targetVz = (mf * -cosY + mr * -sinY) * speed;
    const lambda = (hasInput ? cfg.groundAccel : cfg.groundDamping) * (s.grounded ? 1 : cfg.airControl);
    s.vx = damp(s.vx, targetVx, lambda, dtSec);
    s.vz = damp(s.vz, targetVz, lambda, dtSec);
    s.sprinting = move.sprint && !move.walk && hasInput;

    const res = resolveHorizontalMove(s.x, s.z, s.vx * dtSec, s.vz * dtSec, this.height, cfg);
    if (res.blocked) {
      s.vx *= 0.2;
      s.vz *= 0.2;
    }
    s.x = res.x;
    s.z = res.z;

    // —— 垂直：贴地 / 跳跃 / 下落 ——
    const groundY = this.height.sampleHeight(s.x, s.z);
    if (s.grounded) {
      if (move.jump) {
        s.vy = Math.sqrt(2 * cfg.gravity * cfg.jumpHeight);
        s.grounded = false;
        s.y += s.vy * dtSec;
      } else if (groundY < s.y - STEP_DOWN_THRESHOLD) {
        s.grounded = false;
        s.vy = 0;
      } else {
        s.y = groundY;
        s.vy = 0;
      }
    } else {
      s.vy -= cfg.gravity * dtSec;
      s.y += s.vy * dtSec;
      if (s.y <= groundY) {
        const impact = Math.max(0, -s.vy);
        s.y = groundY;
        s.vy = 0;
        s.grounded = true;
        s.landOffset = Math.min(cfg.landingDip * 1.6, s.landOffset + impact * cfg.landingDip * 0.2);
      }
    }

    // 落地缓冲回弹
    s.landOffset = damp(s.landOffset, 0, 12, dtSec);
    if (s.landOffset < 0.0005) s.landOffset = 0;

    // —— 头部晃动相位（A6）——
    const hSpeed = Math.hypot(s.vx, s.vz);
    s.moving = hSpeed > 0.15;
    const bob = cfg.headBob;
    if (this.headBobEnabled && s.grounded && s.moving) {
      this.bobPhase += hSpeed * dtSec * bob.frequencyPerMeter;
      const speedRatio = clamp(hSpeed / cfg.moveSpeed, 0.35, 1.6);
      const targetAmp = speedRatio * (s.sprinting ? bob.sprintScale : 1) * this.headBobScale;
      this.bobAmp = damp(this.bobAmp, targetAmp, bob.relaxRate, dtSec);
    } else {
      this.bobAmp = damp(this.bobAmp, 0, bob.relaxRate, dtSec);
      if (this.bobAmp < 0.001) this.bobAmp = 0;
    }
  }

  /** 渲染相机：在上/当前 tick 状态之间按 alpha 插值，并叠加眼高、头部晃动与落地缓冲（写入 out，无分配） */
  getCameraState(alpha: number, out: CameraState): CameraState {
    const s = this.st;
    const x = lerp(this.prevX, s.x, alpha);
    const z = lerp(this.prevZ, s.z, alpha);
    const y = lerp(this.prevY, s.y, alpha);
    const yaw = lerp(this.prevYaw, s.yaw, alpha);
    const pitch = lerp(this.prevPitch, s.pitch, alpha);

    let lateral = 0;
    let vertical = 0;
    if (this.headBobEnabled && this.bobAmp > 0.0005) {
      const bob = this.cfg.headBob;
      vertical = Math.sin(this.bobPhase * 2) * bob.verticalAmp * this.bobAmp;
      lateral = Math.cos(this.bobPhase) * bob.lateralAmp * this.bobAmp;
    }
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    out.x = x + rightX * lateral;
    out.z = z + rightZ * lateral;
    out.y = y + this.cfg.eyeHeight + vertical - s.landOffset;
    out.yaw = yaw;
    out.pitch = pitch;
    return out;
  }
}