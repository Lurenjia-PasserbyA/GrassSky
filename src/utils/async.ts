/**
 * 异步/分帧小工具。
 * 职责：TaskQueue —— 把重任务（如瓦片网格构建）摊到多帧执行，每帧只花给定时间片。
 */

const defaultNow = (): number =>
  typeof performance !== 'undefined' ? performance.now() : Date.now();

export class TaskQueue {
  private tasks: Array<() => void> = [];

  push(task: () => void): void {
    this.tasks.push(task);
  }

  get size(): number {
    return this.tasks.length;
  }

  /**
   * 执行一个时间片：至少执行 1 个任务，之后直到累计耗时达到 budgetMs 或队列为空。
   * @returns 本片执行的任务数
   */
  runSlice(budgetMs: number, now: () => number = defaultNow): number {
    let done = 0;
    const start = now();
    while (this.tasks.length > 0) {
      if (done > 0 && now() - start >= budgetMs) break;
      const task = this.tasks.shift()!;
      task();
      done++;
    }
    return done;
  }

  clear(): void {
    this.tasks.length = 0;
  }
}