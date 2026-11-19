import type { RuntimeEngine } from './engine';
import type { FlowRunner } from './flowRunner';
import { RunLogger } from './logger';
import type { RuntimeTask } from './types';

export class TaskWorker {
  constructor(options: {
    engine: RuntimeEngine;
    flowRunner: FlowRunner;
    logger: RunLogger;
    pollIntervalMs?: number;
  }) {
    this.engine = options.engine;
    this.flowRunner = options.flowRunner;
    this.logger = options.logger;
    this.pollIntervalMs = options.pollIntervalMs ?? 300_000;
  }

  private readonly engine: RuntimeEngine;
  private readonly flowRunner: FlowRunner;
  private readonly logger: RunLogger;
  readonly pollIntervalMs: number;

  async runOnce(): Promise<boolean> {
    const task = await this.claim();
    if (!task) return false;
    this.logger.event('task.claim', { taskId: task.id, title: task.title });
    await this.flowRunner.run(task.id);
    const final = await this.engine.getTask(task.id);
    this.logger.event('task.end', {
      taskId: task.id,
      status: final.status,
      failedCount: final.failedCount,
      lastError: final.lastError,
    });
    return true;
  }

  async runUntilIdle(maxTasks = 100): Promise<number> {
    let processed = 0;
    while (processed < maxTasks && await this.runOnce()) {
      processed += 1;
    }
    return processed;
  }

  private async claim(): Promise<RuntimeTask | undefined> {
    const tasks = await this.engine.listTasks();
    return tasks.find((task) => task.status === 'pending');
  }
}
