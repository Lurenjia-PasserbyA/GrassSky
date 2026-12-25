/**
 * HUD 覆盖层（A9）：中心小准星始终可见；未锁定鼠标时底部显示中文操作提示，锁定后淡出。
 * 职责：纯 DOM，无业务逻辑；由 main 在指针锁状态变化时调用 setPointerLocked。
 */

export interface HudOverlay {
  mount(): void;
  setPointerLocked(locked: boolean): void;
  dispose(): void;
}

const HINT_TEXT =
  '点击画面 开始漫游 · WASD 移动 / 鼠标转向 / Shift 冲刺 / C 慢走 / 空格 跳跃 / F3 调试面板';

export function createHud(): HudOverlay {
  const root = document.createElement('div');
  root.className = 'gs-hud';
  root.hidden = true;

  const crosshair = document.createElement('div');
  crosshair.className = 'gs-crosshair';
  crosshair.setAttribute('aria-hidden', 'true');

  const hint = document.createElement('div');
  hint.className = 'gs-hint';
  hint.textContent = HINT_TEXT;

  root.append(crosshair, hint);

  return {
    mount(): void {
      document.body.appendChild(root);
      root.hidden = false;
    },
    setPointerLocked(locked: boolean): void {
      root.classList.toggle('is-locked', locked);
    },
    dispose(): void {
      root.remove();
    },
  };
}