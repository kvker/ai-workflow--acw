import type { RuntimeEngine } from './engine';
import { RunLogger } from './logger';
import type { RuntimeStepResult } from './types';

export class FlowRunner {
  constructor(
    private readonly engine: RuntimeEngine,
    private readonly logger: RunLogger,
    private readonly maxSteps = 64,
  ) {}

  async run(taskId: string): Promise<RuntimeStepResult> {
    for (let index = 0; index < this.maxSteps; index += 1) {
      const task = await this.engine.getTask(taskId);
      if (task.status === 'archive') return { result: 'archive', task };
      if (task.status === 'human_needed') return { result: 'human_needed', task };
      if (task.status === 'archived') return { result: 'archive', task };

      this.logger.event('node.enter', {
        taskId,
        node: task.currentNodeId,
        action: task.currentAction,
        failedCount: task.failedCount,
      });
      const step = await this.engine.step(taskId);
      if (step.result !== 'advanced') return step;
    }
    throw new Error(`FlowRunner exceeded ${this.maxSteps} steps for ${taskId}`);
  }
}
