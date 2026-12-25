/**
 * 通用对象池。
 * 职责：复用频繁创建/销毁的对象（缓冲包装、临时描述等），避免 GC 抖动。
 */

export class ObjectPool<T> {
  private readonly idle: T[] = [];

  constructor(
    private readonly factory: () => T,
    private readonly reset: (item: T) => void = () => undefined,
    initial = 0,
  ) {
    for (let i = 0; i < initial; i++) this.idle.push(this.factory());
  }

  /** 取出一个已复用或新建的对象 */
  acquire(): T {
    const item = this.idle.pop();
    return item ?? this.factory();
  }

  /** 归还对象（会先 reset） */
  release(item: T): void {
    this.reset(item);
    this.idle.push(item);
  }

  get idleCount(): number {
    return this.idle.length;
  }
}