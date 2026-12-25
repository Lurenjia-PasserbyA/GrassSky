/**
 * 轻量类型化事件总线。
 * 职责：模块间解耦通信（chunk 生命周期、质量档变化、后端就绪、日志等）。
 * 依赖：仅类型引用 config / utils / world（type-only，无运行时循环依赖）。
 */
import type { QualityId } from '../config/quality';
import type { BackendKind } from '../utils/types';
import type { TileDescriptor } from '../world/terrain/tiles';
import type { LogEntry } from './logger';

export interface EventMap {
  'chunk:loaded': { tile: TileDescriptor };
  'chunk:unloaded': { tileKey: string };
  'grass:built': { tileKey: string; instances: number };
  'water:built': { tileKey: string };
  'time:changed': { hours: number };
  'weather:changed': { to: string };
  'quality:changed': { from: QualityId; to: QualityId; reason: 'manual' | 'auto' };
  'backend:ready': { kind: BackendKind };
  'log': LogEntry;
}

export type EventHandler<P> = (payload: P) => void;

export class EventBus<M extends object = EventMap> {
  private readonly listeners = new Map<keyof M, Set<EventHandler<never>>>();

  /** 订阅事件，返回取消订阅函数 */
  on<K extends keyof M>(type: K, fn: EventHandler<M[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn as EventHandler<never>);
    return () => {
      set.delete(fn as EventHandler<never>);
    };
  }

  emit<K extends keyof M>(type: K, payload: M[K]): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const fn of set) (fn as EventHandler<M[K]>)(payload);
  }
}