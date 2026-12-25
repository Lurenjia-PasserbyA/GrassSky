/**
 * 调试面板（A8：M1 仅调试面板，F3 切换，默认隐藏；A11：拟物风格）。
 * 职责：纯 DOM + CSS 覆盖层；2Hz 显示性能/世界状态；提供运行时调节控件
 *       （画质档、FOV、视距、鼠标灵敏度、头部晃动开关/幅度、手感预设），通过 handlers 回传主循环。
 * 可折叠成一个小金属铭牌（只显示 FPS）。
 */
import {
  QUALITY_ORDER,
  QUALITY_PRESETS,
  TERRAIN_VIEW_DISTANCE_RANGE,
  type QualityId,
} from '../config/quality';
import { RENDER } from '../config/render';
import {
  FEEL_PRESETS,
  FEEL_PRESET_LABELS,
  HEAD_BOB_SCALE_RANGE,
  SENSITIVITY_RANGE,
  type FeelPresetId,
} from '../config/controls';
import type { BackendKind } from '../utils/types';
import type { StatsSnapshot } from './stats';

export interface PanelHandlers {
  setQuality(id: QualityId): void;
  setFov(deg: number): void;
  setViewDistance(m: number): void;
  setSensitivity(scale: number): void;
  setHeadBob(v: { enabled: boolean; scale: number }): void;
  setFeelPreset(id: FeelPresetId): void;
}

export interface PanelInit {
  quality: QualityId;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  headBob: { enabled: boolean; scale: number };
  feelPreset: FeelPresetId;
}

export interface PanelStateInfo {
  snapshot: StatsSnapshot;
  tilesRendered: number;
  tilesBuilt: number;
  pendingTiles: number;
  levels: readonly number[];
  x: number;
  z: number;
  y: number;
  chunkLabel: string;
  backendKind: BackendKind;
  adapterLabel: string;
  fovDeg: number;
  viewDistance: number;
  sensitivityScale: number;
  quality: QualityId;
  feelPreset: FeelPresetId;
  headBob: { enabled: boolean; scale: number };
}

export interface DebugPanelHandle {
  readonly visible: boolean;
  toggle(): void;
  setQuality(id: QualityId): void;
  update(info: PanelStateInfo): void;
  dispose(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

interface StatCell {
  value: HTMLElement;
}

function statCell(parent: HTMLElement, label: string, unit: string): StatCell {
  const cell = el('div', 'gs-stat');
  const l = el('label', 'gs-stat__label', label);
  const row = el('div', 'gs-stat__row');
  const value = el('output', 'gs-stat__value', '—');
  const u = el('i', 'gs-stat__unit', unit);
  row.append(value, u);
  cell.append(l, row);
  parent.appendChild(cell);
  return { value };
}

function infoRow(parent: HTMLElement, label: string): HTMLElement {
  const row = el('div', 'gs-info');
  const k = el('span', 'gs-info__key', label);
  const v = el('span', 'gs-info__val', '—');
  row.append(k, v);
  parent.appendChild(row);
  return v;
}

interface SliderOpts {
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
}

function sliderRow(
  parent: HTMLElement,
  label: string,
  opts: SliderOpts,
  onInput: (v: number) => void,
): { input: HTMLInputElement; out: HTMLElement } {
  const row = el('div', 'gs-row');
  const head = el('div', 'gs-row__head');
  const name = el('span', 'gs-row__name', label);
  const out = el('output', 'gs-row__value', opts.format(opts.value));
  head.append(name, out);
  const wrap = el('div', 'gs-slider-wrap');
  const input = el('input', 'gs-slider');
  input.type = 'range';
  input.min = String(opts.min);
  input.max = String(opts.max);
  input.step = String(opts.step);
  input.value = String(opts.value);
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = opts.format(v);
    onInput(v);
  });
  wrap.append(input);
  row.append(head, wrap);
  parent.appendChild(row);
  return { input, out };
}

function switchRow(
  parent: HTMLElement,
  label: string,
  checked: boolean,
  onChange: (checked: boolean) => void,
): HTMLInputElement {
  const row = el('label', 'gs-row gs-row--switch');
  const name = el('span', 'gs-row__name', label);
  const input = el('input', 'gs-switch');
  input.type = 'checkbox';
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked));
  const track = el('i', 'gs-switch__track');
  row.append(name, input, track);
  parent.appendChild(row);
  return input;
}

interface ButtonGroup<T extends string> {
  setActive(id: T): void;
}

function buttonGroup<T extends string>(
  parent: HTMLElement,
  label: string,
  items: ReadonlyArray<{ id: T; label: string }>,
  active: T,
  onPick: (id: T) => void,
): ButtonGroup<T> {
  const row = el('div', 'gs-row gs-row--stack');
  const head = el('div', 'gs-row__head');
  head.append(el('span', 'gs-row__name', label));
  row.append(head);
  const group = el('div', 'gs-buttons');
  const btns = new Map<T, HTMLButtonElement>();
  for (const it of items) {
    const b = el('button', 'gs-mbtn', it.label);
    b.type = 'button';
    if (it.id === active) b.classList.add('is-active');
    b.addEventListener('click', () => {
      for (const [id, btn] of btns) btn.classList.toggle('is-active', id === it.id);
      onPick(it.id);
    });
    btns.set(it.id, b);
    group.append(b);
  }
  row.append(group);
  parent.appendChild(row);
  return {
    setActive(id: T): void {
      for (const [k, btn] of btns) btn.classList.toggle('is-active', k === id);
    },
  };
}

export function createDebugPanel(init: PanelInit, handlers: PanelHandlers): DebugPanelHandle {
  const aside = el('aside', 'gs-panel');
  aside.hidden = true;

  // —— 标题栏（胡桃木） ——
  const bar = el('header', 'gs-panel__bar');
  const title = el('span', 'gs-panel__title', 'GrassSky · 调试面板');
  const plaque = el('span', 'gs-panel__plaque');
  const plaqueFps = el('b', undefined, '—');
  plaque.append(plaqueFps, document.createTextNode(' FPS'));
  const collapseBtn = el('button', 'gs-plaque-btn', '—');
  collapseBtn.type = 'button';
  collapseBtn.title = '折叠 / 展开';
  bar.append(title, plaque, collapseBtn);

  const body = el('div', 'gs-panel__body');

  // —— 卡片 1：性能（胡桃木） ——
  const cardStats = el('section', 'gs-card gs-card--wood');
  const statsGrid = el('div', 'gs-stats');
  const outFps = statCell(statsGrid, '帧率', 'FPS');
  const outAvg = statCell(statsGrid, '平均', 'ms');
  const outP50 = statCell(statsGrid, 'P50', 'ms');
  const outP95 = statCell(statsGrid, 'P95', 'ms');
  const outP99 = statCell(statsGrid, 'P99', 'ms');
  const outTiles = statCell(statsGrid, '瓦片', '块');
  const levelsLine = el('div', 'gs-levels', 'LOD 分布 —');
  cardStats.append(statsGrid, levelsLine);

  // —— 卡片 2：世界状态（拉丝金属） ——
  const cardWorld = el('section', 'gs-card gs-card--metal');
  const outPos = infoRow(cardWorld, '坐标');
  const outChunk = infoRow(cardWorld, '区块 64m');
  const outBackend = infoRow(cardWorld, '渲染后端');
  const outMem = infoRow(cardWorld, '显存估算');

  // —— 卡片 3：控制（磨砂玻璃） ——
  const cardCtrl = el('section', 'gs-card gs-card--glass');

  const qualityGroup = buttonGroup<QualityId>(
    cardCtrl,
    '画质档位',
    QUALITY_ORDER.map((id) => ({ id, label: QUALITY_PRESETS[id].id === 'low' ? '低' : id === 'medium' ? '中' : id === 'high' ? '高' : '超高' })),
    init.quality,
    (id) => handlers.setQuality(id),
  );

  const fovSlider = sliderRow(
    cardCtrl,
    '视场 FOV',
    { min: RENDER.fovMinDeg, max: RENDER.fovMaxDeg, step: 1, value: init.fovDeg, format: (v) => `${v.toFixed(0)}°` },
    (v) => handlers.setFov(v),
  );

  const viewSlider = sliderRow(
    cardCtrl,
    '视距',
    {
      min: TERRAIN_VIEW_DISTANCE_RANGE.min,
      max: TERRAIN_VIEW_DISTANCE_RANGE.max,
      step: TERRAIN_VIEW_DISTANCE_RANGE.step,
      value: init.viewDistance,
      format: (v) => `${(v / 1000).toFixed(1)} km`,
    },
    (v) => handlers.setViewDistance(v),
  );

  const sensSlider = sliderRow(
    cardCtrl,
    '鼠标灵敏度',
    {
      min: SENSITIVITY_RANGE.min,
      max: SENSITIVITY_RANGE.max,
      step: SENSITIVITY_RANGE.step,
      value: init.sensitivityScale,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => handlers.setSensitivity(v),
  );

  const bobState = { ...init.headBob };
  const bobSwitch = switchRow(cardCtrl, '头部晃动', bobState.enabled, (checked) => {
    bobState.enabled = checked;
    handlers.setHeadBob({ ...bobState });
  });
  const bobSlider = sliderRow(
    cardCtrl,
    '晃动幅度',
    {
      min: HEAD_BOB_SCALE_RANGE.min,
      max: HEAD_BOB_SCALE_RANGE.max,
      step: HEAD_BOB_SCALE_RANGE.step,
      value: bobState.scale,
      format: (v) => `${v.toFixed(1)}×`,
    },
    (v) => {
      bobState.scale = v;
      handlers.setHeadBob({ ...bobState });
    },
  );

  const feelGroup = buttonGroup<FeelPresetId>(
    cardCtrl,
    '手感预设',
    (Object.keys(FEEL_PRESETS) as FeelPresetId[]).map((id) => ({ id, label: FEEL_PRESET_LABELS[id] })),
    init.feelPreset,
    (id) => handlers.setFeelPreset(id),
  );

  body.append(cardStats, cardWorld, cardCtrl);
  aside.append(bar, body);
  document.body.appendChild(aside);

  collapseBtn.addEventListener('click', () => {
    const collapsed = aside.classList.toggle('collapsed');
    collapseBtn.textContent = collapsed ? '▢' : '—';
    collapseBtn.title = collapsed ? '展开' : '折叠为 FPS 铭牌';
  });

  let visible = false;

  return {
    get visible(): boolean {
      return visible;
    },
    toggle(): void {
      visible = !visible;
      aside.hidden = !visible;
    },
    setQuality(id: QualityId): void {
      qualityGroup.setActive(id);
      const preset = QUALITY_PRESETS[id];
      viewSlider.input.value = String(preset.terrainViewDistance);
      viewSlider.out.textContent = `${(preset.terrainViewDistance / 1000).toFixed(1)} km`;
    },
    update(info: PanelStateInfo): void {
      const s = info.snapshot;
      outFps.value.textContent = s.fps.toFixed(0);
      outAvg.value.textContent = s.avgMs.toFixed(1);
      outP50.value.textContent = s.p50Ms.toFixed(1);
      outP95.value.textContent = s.p95Ms.toFixed(1);
      outP99.value.textContent = s.p99Ms.toFixed(1);
      outTiles.value.textContent = `${info.tilesBuilt}/${info.tilesRendered}`;
      plaqueFps.textContent = s.fps.toFixed(0);
      levelsLine.textContent =
        info.levels.length > 0
          ? `LOD 分布  ${info.levels.map((c, lv) => `L${lv}:${c}`).join('  ')}` +
            (info.pendingTiles > 0 ? `  · 构建中 ${info.pendingTiles}` : '')
          : 'LOD 分布 —';
      outPos.textContent = `x ${info.x.toFixed(1)}  y ${info.y.toFixed(1)}  z ${info.z.toFixed(1)}`;
      outChunk.textContent = info.chunkLabel;
      outBackend.textContent = `${info.backendKind} · ${info.adapterLabel}`;
      outMem.textContent = `${(s.counters.resourceBytes / (1024 * 1024)).toFixed(1)} MB · ${s.counters.drawCalls} draw · ${(s.counters.triangles / 1000).toFixed(0)}k 三角`;

      // 同步外部变化（不打断正在拖动的滑块）
      if (document.activeElement !== viewSlider.input) {
        viewSlider.input.value = String(info.viewDistance);
        viewSlider.out.textContent = `${(info.viewDistance / 1000).toFixed(1)} km`;
      }
      if (document.activeElement !== fovSlider.input) {
        fovSlider.input.value = String(info.fovDeg);
        fovSlider.out.textContent = `${info.fovDeg.toFixed(0)}°`;
      }
      if (document.activeElement !== sensSlider.input) {
        sensSlider.input.value = String(info.sensitivityScale);
        sensSlider.out.textContent = `${info.sensitivityScale.toFixed(1)}×`;
      }
      if (document.activeElement !== bobSlider.input) {
        bobSlider.input.value = String(info.headBob.scale);
        bobSlider.out.textContent = `${info.headBob.scale.toFixed(1)}×`;
      }
      bobSwitch.checked = info.headBob.enabled;
      bobState.enabled = info.headBob.enabled;
      bobState.scale = info.headBob.scale;
      qualityGroup.setActive(info.quality);
      feelGroup.setActive(info.feelPreset);
    },
    dispose(): void {
      aside.remove();
    },
  };
}