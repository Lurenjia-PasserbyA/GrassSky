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
  '点击画面 开始漫游 · WASD 移动 / 鼠标转向 / Shift 冲刺 / C 慢走 / 空格 跳跃 / F3 调试面板 / Esc 设置';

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

/** 屏幕下方临时提示条（软件渲染检测、自动降档等） */
export function showToast(text: string, ms = 6000): void {
  const box = document.createElement('div');
  box.className = 'gs-toast';
  box.textContent = text;
  document.body.appendChild(box);
  window.setTimeout(() => box.remove(), ms);
}


/** 检测到软件渲染（SwiftShader / llvmpipe 等）时延迟弹出提示条 */
export function hintIfSoftwareRenderer(adapterLabel: string, kind: string): boolean {
  if (!/swiftshader|llvmpipe|software|basic render/i.test(adapterLabel)) return false;
  window.setTimeout(() => {
    showToast(`检测到软件渲染（${kind} · ${adapterLabel}）：帧率会很低，持续慢帧时会自动降档；建议使用带 GPU 的浏览器`, 9000);
  }, 600);
  return true;
}
