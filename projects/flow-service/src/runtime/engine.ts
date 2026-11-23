import type { NodeAction } from '../domain/types';
import { RunLogger } from './logger';
import { RUNTIME_NODES, RUNTIME_NODE_BY_ID } from './nodes';
import { createFixedTaskStore, type RuntimeTaskStore } from './taskStore';
import type {
  RuntimeHandoff,
  RuntimeSkillRunner,
  RuntimeStepResult,
  RuntimeTask,
} from './types';

export interface CreateRuntimeTaskInput {
  id: string;
  title: string;
  description: string;
}

export interface ResumeInput {
  from?: string | { nodeId: string; action: NodeAction };
  feedback?: string;
}

export class RuntimeEngine {
  readonly handoffs: RuntimeHandoff[] = [];

  constructor(options: {
    skillRunner: RuntimeSkillRunner;
    logger: RunLogger;
    store?: RuntimeTaskStore;
    maxFailedCount?: number;
    now?: () => string;
  }) {
    this.skillRunner = options.skillRunner;
    this.logger = options.logger;
    this.store = options.store ?? createFixedTaskStore();
    this.maxFailedCount = options.maxFailedCount ?? 3;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private readonly skillRunner: RuntimeSkillRunner;
  private readonly logger: RunLogger;
  private readonly store: RuntimeTaskStore;
  readonly maxFailedCount: number;
  private readonly now: () => string;

  async createTask(input: CreateRuntimeTaskInput): Promise<RuntimeTask> {
    const now = this.now();
    const task: RuntimeTask = {
      id: input.id,
      title: input.title,
      description: input.description,
      status: 'pending',
      currentNodeId: 'product',
      currentAction: 'in',
      failedCount: 0,
      lastError: null,
      artifacts: {},
      roundStartedAt: { product: now },
    };
    await this.store.save(task);
    this.logger.event('task.created', { taskId: task.id, title: task.title });
    return task;
  }

  async getTask(taskId: string): Promise<RuntimeTask> {
    const task = await this.store.get(taskId);
    if (!task) throw new Error(`task not found: ${taskId}`);
    return task;
  }

  async listTasks(): Promise<RuntimeTask[]> {
    return this.store.list();
  }

  async step(taskId: string): Promise<RuntimeStepResult> {
    const task = await this.getTask(taskId);
    if (task.status === 'archive') return { result: 'archive', task };
    if (task.status === 'human_needed') return { result: 'human_needed', task };
    if (task.status === 'archived') return { result: 'archive', task };

    const nodeId = task.currentNodeId;
    if (!nodeId) return { result: 'archive', task };
    const node = RUNTIME_NODE_BY_ID.get(nodeId);
    if (!node) throw new Error(`runtime node not found: ${nodeId}`);
    const action = task.currentAction;
    if (!action) throw new Error(`node ${nodeId} has no current action`);

    const now = this.now();
    const input = {
      task,
      node,
      action,
      handoffs: this.handoffs.filter((handoff) => handoff.taskId === taskId),
    };

    let output;
    try {
      output = await this.skillRunner.run(input);
    } catch (error) {
      output = {
        result: 'error' as const,
        summary: error instanceof Error ? error.message : String(error),
      };
    }

    const handoff: RuntimeHandoff = {
      taskId,
      nodeId,
      action,
      result: output.result,
      summary: output.summary,
      outputs: output.outputs ?? {},
      evidence: output.evidence ?? [],
      generatedAt: now,
      roundStartedAt: task.roundStartedAt[nodeId] ?? null,
    };
    this.handoffs.push(handoff);
    this.logger.event('node.result', {
      taskId,
      node: nodeId,
      action,
      result: output.result,
      summary: output.summary,
    });

    const result = this.apply(task, nodeId, action, output.result, output.summary, handoff, now);
    await this.store.save(task);
    return result;
  }

  async resume(taskId: string, input: ResumeInput = {}): Promise<RuntimeTask> {
    const task = await this.getTask(taskId);
    const from = parseFrom(input.from, task);
    const node = RUNTIME_NODE_BY_ID.get(from.nodeId);
    if (!node) throw new Error(`unknown node: ${from.nodeId}`);
    if (!['in', 'do', 'out'].includes(from.action)) {
      throw new Error(`unknown action: ${from.action}`);
    }
    const now = this.now();
    task.status = 'pending';
    task.currentNodeId = from.nodeId;
    task.currentAction = from.action;
    task.failedCount = 0;
    task.lastError = input.feedback ?? null;
    task.roundStartedAt[from.nodeId] = now;
    await this.store.save(task);
    this.logger.event('task.resume', {
      taskId,
      from: `${from.nodeId}/${from.action}`,
      feedback: input.feedback ?? null,
    });
    return task;
  }

  async confirmArchive(taskId: string): Promise<RuntimeTask> {
    const task = await this.getTask(taskId);
    if (task.status !== 'archive') {
      throw new Error(`task ${taskId} is not waiting for archive confirmation`);
    }
    task.status = 'archived';
    await this.store.save(task);
    this.logger.event('task.archived', { taskId });
    return task;
  }

  private apply(
    task: RuntimeTask,
    nodeId: string,
    action: NodeAction,
    result: RuntimeHandoff['result'],
    summary: string,
    handoff: RuntimeHandoff,
    now: string,
  ): RuntimeStepResult {
    if (result === 'passed') {
      if (action === 'in') {
        task.currentAction = 'do';
        return { result: 'advanced', task, handoff };
      }
      if (action === 'do') {
        task.currentAction = 'out';
        return { result: 'advanced', task, handoff };
      }
      const index = RUNTIME_NODES.findIndex((candidate) => candidate.id === nodeId);
      const next = RUNTIME_NODES[index + 1];
      if (!next) {
        task.status = 'archive';
        task.currentNodeId = null;
        task.currentAction = null;
        this.logger.event('task.archive', { taskId: task.id });
        return { result: 'archive', task, handoff };
      }
      task.currentNodeId = next.id;
      task.currentAction = 'in';
      task.roundStartedAt[next.id] = now;
      return { result: 'advanced', task, handoff };
    }

    if (result === 'rejected') {
      task.failedCount += 1;
      task.lastError = summary;
      if (task.failedCount >= this.maxFailedCount) {
        task.status = 'human_needed';
        this.logger.event('human.needed', {
          taskId: task.id,
          reason: 'failure limit reached',
          failedCount: task.failedCount,
          lastError: task.lastError,
        });
        return { result: 'human_needed', task, handoff };
      }
      task.currentAction = action === 'in' ? 'in' : 'do';
      task.roundStartedAt[nodeId] = now;
      return { result: 'advanced', task, handoff };
    }

    if (result === 'needs_human') {
      task.status = 'human_needed';
      task.lastError = summary;
      this.logger.event('human.needed', {
        taskId: task.id,
        reason: summary,
        failedCount: task.failedCount,
        lastError: task.lastError,
      });
      return { result: 'human_needed', task, handoff };
    }

    task.failedCount += 1;
    task.lastError = summary;
    if (task.failedCount >= this.maxFailedCount) {
      task.status = 'human_needed';
      this.logger.event('human.needed', {
        taskId: task.id,
        reason: 'technical failure limit reached',
        failedCount: task.failedCount,
        lastError: task.lastError,
      });
      return { result: 'human_needed', task, handoff };
    }
    return { result: 'retryable_error', task, handoff };
  }
}

function parseFrom(
  from: string | { nodeId: string; action: NodeAction } | undefined,
  task: RuntimeTask,
): { nodeId: string; action: NodeAction } {
  if (!from) {
    if (!task.currentNodeId || !task.currentAction) {
      throw new Error('resume needs a current node/action or an explicit from point');
    }
    return { nodeId: task.currentNodeId, action: task.currentAction };
  }
  if (typeof from === 'string') {
    const [nodeId, action] = from.split('/');
    return { nodeId, action: action as NodeAction };
  }
  return from;
}
