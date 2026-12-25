/**
 * 调试面板 / 设置页共用的拟物控件原语（纯 DOM）。
 * 职责：el / statCell / infoRow / sliderRow / switchRow / buttonGroup 等小积木；
 *       样式全部在 panel.css 中按类名定义，不写内联样式。
 */

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export interface StatCell {
  value: HTMLElement;
}

export function statCell(parent: HTMLElement, label: string, unit: string): StatCell {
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

export function infoRow(parent: HTMLElement, label: string): HTMLElement {
  const row = el('div', 'gs-info');
  const k = el('span', 'gs-info__key', label);
  const v = el('span', 'gs-info__val', '—');
  row.append(k, v);
  parent.appendChild(row);
  return v;
}

export interface SliderOpts {
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
}

export interface SliderHandle {
  input: HTMLInputElement;
  out: HTMLElement;
  /** 外部状态同步（不打断正在拖动的滑块） */
  sync(value: number): void;
}

export function sliderRow(
  parent: HTMLElement,
  label: string,
  opts: SliderOpts,
  onInput: (v: number) => void,
): SliderHandle {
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
  return {
    input,
    out,
    sync(value: number): void {
      if (document.activeElement === input) return;
      input.value = String(value);
      out.textContent = opts.format(value);
    },
  };
}

export function switchRow(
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

export interface ButtonGroup<T extends string> {
  setActive(id: T): void;
}

export function buttonGroup<T extends string>(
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