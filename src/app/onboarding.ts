/**
 * 首启引导（M5）：半透明拟物卡片，中文按键说明 + 画质档位选择 + 当前渲染后端提示。
 * 职责：仅首次启动（localStorage 无 `grasssky.onboarding.v1` 标记）或 `?onboarding=1` 时显示；
 *       点击"开始漫游"后回调所选画质、写入已看过标记并移除自身。所有状态由 main 持有。
 */
import { QUALITY_ORDER, type QualityId } from '../config/quality';
import { QUALITY_LABELS } from './quality-controller';
import { buttonGroup, el } from '../debug/widgets';
import { markOnboardingSeen, type StorageLike } from '../core/storage';

export interface OnboardingOptions {
  initialQuality: QualityId;
  backendKind: string;
  adapterLabel: string;
  storage?: StorageLike | null;
  onChoose(quality: QualityId): void;
}

export interface OnboardingHandle {
  dispose(): void;
}

const KEY_GUIDE: ReadonlyArray<readonly [string, string]> = [
  ['W A S D', '移动（方向键同样可用）'],
  ['鼠标', '转向（点击画面后锁定指针）'],
  ['Shift', '冲刺'],
  ['空格', '跳跃'],
  ['Esc', '设置：画质 / 视场 / 视距 / 灵敏度 / 手感 / 时间流速'],
  ['F3', '调试面板：性能、天气、时间、水位、风与草'],
];

export function showOnboarding(opts: OnboardingOptions): OnboardingHandle {
  let selected: QualityId = opts.initialQuality;

  const root = el('div', 'gs-onboarding');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'GrassSky 首次启动引导');
  const card = el('div', 'gs-settings__card gs-onboarding__card');
  root.appendChild(card);

  const head = el('div', 'gs-settings__head');
  head.appendChild(el('div', 'gs-settings__title', '欢迎来到 GrassSky'));
  head.appendChild(el('div', 'gs-settings__sub', '一片可以慢慢走的草海与天空'));
  card.appendChild(head);

  const body = el('div', 'gs-settings__body');
  const guide = el('ul', 'gs-onboarding__keys');
  for (const [key, desc] of KEY_GUIDE) {
    const li = el('li', 'gs-onboarding__key');
    li.appendChild(el('kbd', 'gs-onboarding__kbd', key));
    li.appendChild(el('span', 'gs-onboarding__desc', desc));
    guide.appendChild(li);
  }
  body.appendChild(guide);

  buttonGroup<QualityId>(
    body,
    '初始画质（之后可随时在 Esc 设置里更改，无需重启）',
    QUALITY_ORDER.map((id) => ({ id, label: QUALITY_LABELS[id] })),
    selected,
    (id) => {
      selected = id;
    },
  );

  const env = el('div', 'gs-onboarding__env');
  env.textContent = `当前渲染后端：${opts.backendKind.toUpperCase()} · ${opts.adapterLabel}（WebGPU 不可用时自动回退 WebGL2）`;
  body.appendChild(env);
  card.appendChild(body);

  const foot = el('div', 'gs-settings__foot');
  const start = el('button', 'gs-btn gs-btn--primary', '开始漫游');
  start.type = 'button';
  foot.appendChild(start);
  card.appendChild(foot);

  const close = (): void => {
    markOnboardingSeen(opts.storage);
    root.remove();
    window.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Enter') {
      e.preventDefault();
      onStart();
    }
  };
  const onStart = (): void => {
    const chosen = selected;
    close();
    opts.onChoose(chosen);
  };
  start.addEventListener('click', onStart);
  window.addEventListener('keydown', onKey);

  document.body.appendChild(root);

  return {
    dispose(): void {
      window.removeEventListener('keydown', onKey);
      root.remove();
    },
  };
}