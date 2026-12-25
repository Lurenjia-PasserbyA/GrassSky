/**
 * 对象池单元测试：复用、重置、初始容量。
 */
import { describe, expect, it } from 'vitest';
import { ObjectPool } from '../src/core/pool';

describe('对象池 pool.ts', () => {
  it('归还后再次取出得到同一对象（复用）', () => {
    let created = 0;
    const pool = new ObjectPool<{ v: number }>(() => {
      created++;
      return { v: 0 };
    });
    const a = pool.acquire();
    expect(created).toBe(1);
    pool.release(a);
    const b = pool.acquire();
    expect(b).toBe(a);
    expect(created).toBe(1);
  });

  it('release 时调用 reset', () => {
    const pool = new ObjectPool<{ n: number }>(
      () => ({ n: 1 }),
      (item) => {
        item.n = 0;
      },
    );
    const a = pool.acquire();
    a.n = 42;
    pool.release(a);
    expect(a.n).toBe(0);
    expect(pool.acquire().n).toBe(0);
  });

  it('initial 预分配对象，idleCount 正确变化', () => {
    let created = 0;
    const pool = new ObjectPool<number>(() => ++created, undefined, 3);
    expect(created).toBe(3);
    expect(pool.idleCount).toBe(3);
    const x = pool.acquire();
    const y = pool.acquire();
    expect(pool.idleCount).toBe(1);
    pool.release(x);
    pool.release(y);
    expect(pool.idleCount).toBe(3);
    expect(created).toBe(3);
  });

  it('空池取出时新建对象', () => {
    let created = 0;
    const pool = new ObjectPool<object>(() => ({ id: created++ }));
    const items = [pool.acquire(), pool.acquire(), pool.acquire()];
    expect(new Set(items).size).toBe(3);
    expect(pool.idleCount).toBe(0);
  });
});