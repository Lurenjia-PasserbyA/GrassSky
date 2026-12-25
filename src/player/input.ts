/**
 * 键鼠输入采集。
 * 职责：键盘状态、Pointer Lock 鼠标视角增量、每 tick 输出 Move 快照与 Look 增量。
 *       支持运行时调整灵敏度（面板调的是倍率，由主循环合成后调用 setSensitivity）。
 */

export interface InputSnapshot {
  forward: number;
  right: number;
  sprint: boolean;
  walk: boolean;
  jump: boolean;
}

export interface LookDelta {
  yawDelta: number;
  pitchDelta: number;
}

export type KeyMap = {
  readonly forward: string;
  readonly back: string;
  readonly left: string;
  readonly right: string;
  readonly sprint: string;
  readonly walk: string;
  readonly jump: string;
};

export class InputSource {
  private readonly keys = new Set<string>();
  private dx = 0;
  private dy = 0;
  private locked = false;
  private jumpQueued = false;
  private canvas: HTMLCanvasElement | null = null;
  private sensitivity: number;
  private readonly moveOut: InputSnapshot = { forward: 0, right: 0, sprint: false, walk: false, jump: false };
  private readonly lookOut: LookDelta = { yawDelta: 0, pitchDelta: 0 };
  private readonly lockListeners = new Set<(locked: boolean) => void>();

  constructor(
    sensitivity: number,
    private readonly keymap: KeyMap,
  ) {
    this.sensitivity = sensitivity;
  }

  get pointerLocked(): boolean {
    return this.locked;
  }

  setSensitivity(radPerPx: number): void {
    this.sensitivity = Math.max(0.0001, radPerPx);
  }

  onPointerLockChange(fn: (locked: boolean) => void): () => void {
    this.lockListeners.add(fn);
    return () => this.lockListeners.delete(fn);
  }

  attach(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    canvas.addEventListener('click', this.onClick);
    document.addEventListener('pointerlockchange', this.onLockChange);
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('blur', this.onBlur);
  }

  detach(): void {
    this.canvas?.removeEventListener('click', this.onClick);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('mousemove', this.onMouseMove);
    window.removeEventListener('blur', this.onBlur);
    this.canvas = null;
  }

  requestPointerLock(): void {
    try {
      const result = this.canvas?.requestPointerLock() as unknown;
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      /* 忽略：浏览器可能拒绝（非用户手势等） */
    }
  }

  /** 固定步消费：鼠标增量换算为 yaw/pitch 增量并清零（右移鼠标 → 向右看，即 yaw 减小） */
  consumeLook(): LookDelta {
    this.lookOut.yawDelta = this.dx * this.sensitivity;
    this.lookOut.pitchDelta = this.dy * this.sensitivity;
    this.dx = 0;
    this.dy = 0;
    return this.lookOut;
  }

  /** 固定步消费：返回当前按键快照（复用同一对象）；跳跃为按下沿触发 */
  consumeMove(): InputSnapshot {
    const k = this.keys;
    const m = this.moveOut;
    m.forward = (k.has(this.keymap.forward) ? 1 : 0) - (k.has(this.keymap.back) ? 1 : 0);
    m.right = (k.has(this.keymap.right) ? 1 : 0) - (k.has(this.keymap.left) ? 1 : 0);
    m.sprint = k.has(this.keymap.sprint);
    m.walk = k.has(this.keymap.walk);
    m.jump = this.jumpQueued;
    this.jumpQueued = false;
    return m;
  }

  private readonly onClick = (): void => {
    if (!this.locked) this.requestPointerLock();
  };

  private readonly onLockChange = (): void => {
    const nowLocked = document.pointerLockElement === this.canvas;
    if (nowLocked === this.locked) return;
    this.locked = nowLocked;
    if (!nowLocked) {
      this.keys.clear();
      this.jumpQueued = false;
      this.dx = 0;
      this.dy = 0;
    }
    for (const fn of this.lockListeners) fn(nowLocked);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Space' && this.locked) e.preventDefault();
    if (e.repeat) return;
    if (e.code === this.keymap.jump && this.locked) {
      this.jumpQueued = true;
      return;
    }
    this.keys.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onMouseMove = (e: MouseEvent): void => {
    if (!this.locked) return;
    this.dx += e.movementX;
    this.dy += e.movementY;
  };

  private readonly onBlur = (): void => {
    this.keys.clear();
  };
}