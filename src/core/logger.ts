/**
 * 结构化日志。
 * 职责：分级（debug/info/warn/error）+ 模块标签 + 时间戳；内置环形缓冲供调试面板订阅。
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  readonly timeMs: number;
  readonly level: LogLevel;
  readonly module: string;
  readonly message: string;
}

const CAPACITY = 400;
const ring: LogEntry[] = [];
let ringHead = 0;
const subscribers = new Set<(e: LogEntry) => void>();

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function push(entry: LogEntry): void {
  if (ring.length < CAPACITY) ring.push(entry);
  else {
    ring[ringHead] = entry;
    ringHead = (ringHead + 1) % CAPACITY;
  }
  for (const fn of subscribers) fn(entry);
}

export interface Logger {
  debug(message: string, data?: unknown): void;
  info(message: string, data?: unknown): void;
  warn(message: string, data?: unknown): void;
  error(message: string, data?: unknown): void;
}

export function createLogger(module: string): Logger {
  const log = (level: LogLevel, message: string, data?: unknown): void => {
    const entry: LogEntry = { timeMs: nowMs(), level, module, message };
    push(entry);
    const prefix = `[GrassSky][${module}]`;
    const args: unknown[] = data === undefined ? [`%s ${message}`, prefix] : [`%s ${message}`, prefix, data];
    if (level === 'error') console.error(...args);
    else if (level === 'warn') console.warn(...args);
    else if (level === 'debug') console.debug(...args);
    else console.info(...args);
  };
  return {
    debug: (m, d) => log('debug', m, d),
    info: (m, d) => log('info', m, d),
    warn: (m, d) => log('warn', m, d),
    error: (m, d) => log('error', m, d),
  };
}

/** 订阅新日志（调试面板用）；返回取消订阅函数 */
export function subscribeLog(fn: (e: LogEntry) => void): () => void {
  subscribers.add(fn);
  return () => subscribers.delete(fn);
}

/** 只读获取最近的日志（按时间顺序） */
export function recentLogs(limit = 50): LogEntry[] {
  const count = Math.min(limit, ring.length);
  if (count === 0) return [];
  const out: LogEntry[] = [];
  const wrapped = ring.length >= CAPACITY;
  for (let i = 0; i < count; i++) {
    const idx = wrapped ? (ringHead - count + i + CAPACITY) % CAPACITY : ring.length - count + i;
    const e = ring[idx];
    if (e) out.push(e);
  }
  return out;
}