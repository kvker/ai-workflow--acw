import { randomUUID } from 'node:crypto';
import type {
  Handoff,
  HandoffResult,
  NodeAction,
  NodeDefinition,
  SkillRunResult,
  Task,
  WorkflowDefinition,
  WorkflowState,
} from '../domain/types';
import { findNode, nextNode } from '../domain/defaultWorkflow';
import type { TaskStore } from '../store/taskStore';
import type { SkillRunner } from '../skills/skillRunner';
import type { HandoffStore } from '../skills/handoffStore';

export interface WorkflowEngineOptions {
  definition: WorkflowDefinition;
  store: TaskStore;
  skillRunner: SkillRunner;
  handoffStore: HandoffStore;
  now?: () => Date;
  maxRework?: number;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
}

export interface SubmitHandoffInput {
  nodeId?: string;
  action?: NodeAction;
  result: HandoffResult;
  summary: string;
  outputs?: Record<string, unknown>;
  evidence?: string[];
}

export class WorkflowEngine {
  private readonly definition: WorkflowDefinition;
  private readonly store: TaskStore;
  private readonly skillRunner: SkillRunner;
  private readonly handoffStore: HandoffStore;
  private readonly now: () => Date;
  private readonly maxRework: number;

  constructor(options: WorkflowEngineOptions) {
    this.definition = options.definition;
    this.store = options.store;
    this.skillRunner = options.skillRunner;
    this.handoffStore = options.handoffStore;
    this.now = options.now || (() => new Date());
    this.maxRework = options.maxRework ?? 3;
  }

  async createTask(input: CreateTaskInput): Promise<Task> {
    const title = String(input.title || '').trim();
    if (!title) throw httpError('title is required.', 400, 'TASK_TITLE_REQUIRED');
    const timestamp = this.now().toISOString();
    const nodes: WorkflowState['nodes'] = {};
    for (const node of this.definition.nodes) {
      nodes[node.id] = { status: 'pending', attempts: 0 };
    }
    const task: Task = {
      id: `task-${randomUUID()}`,
      title,
      description: String(input.description || '').trim(),
      workflowId: this.definition.id,
      state: {
        status: 'pending',
        currentNodeId: null,
        currentAction: null,
        blockedReason: null,
        nodes,
        reworkCounts: {},
        failedCount: 0,
        nodeRoundStartedAt: {},
        updatedAt: timestamp,
      },
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.store.save(task);
    return task;
  }

  async getTask(taskId: string): Promise<Task> {
    const task = await this.store.get(taskId);
    if (!task) throw httpError('task not found.', 404, 'TASK_NOT_FOUND');
    return task;
  }

  async listTasks(): Promise<Task[]> {
    return this.store.list();
  }

  async start(taskId: string): Promise<Task> {
    const task = await this.getTask(taskId);
    if (task.state.status !== 'pending') {
      throw httpError('task is not pending.', 409, 'TASK_NOT_PENDING');
    }
    const first = this.definition.nodes[0];
    if (!first) throw httpError('workflow has no nodes.', 500, 'WORKFLOW_EMPTY');
    const next = cloneTask(task);
    next.state.status = 'in_progress';
    next.state.currentNodeId = first.id;
    next.state.currentAction = first.kind === 'manual' ? null : 'in';
    next.state.nodes[first.id] = { status: 'in_progress', attempts: 0 };
    next.state.nodeRoundStartedAt[first.id] = this.now().toISOString();
    await this.touch(next);
    return next;
  }

  async run(taskId: string): Promise<{ task: Task; handoff: Handoff }> {
    const task = await this.getTask(taskId);
    const node = this.currentNode(task);
    const action = task.state.currentAction;
    if (task.state.status !== 'in_progress') {
      throw httpError('task has no runnable action.', 409, 'TASK_NOT_RUNNABLE');
    }
    if (node.kind === 'manual') {
      throw httpError('manual node must be completed explicitly.', 409, 'MANUAL_NODE_REQUIRES_COMPLETE');
    }
    if (!action) {
      throw httpError('task has no runnable action.', 409, 'TASK_NOT_RUNNABLE');
    }

    const working = cloneTask(task);
    working.state.nodes[node.id] = {
      ...working.state.nodes[node.id],
      status: 'in_progress',
      attempts: (working.state.nodes[node.id]?.attempts || 0) + 1,
    };
    const handoffs = await this.handoffStore.list(task.id);
    let result: SkillRunResult;
    try {
      result = await this.skillRunner.run({ task: working, node, action, handoffs });
    } catch (error) {
      working.state.failedCount += 1;
      working.state.status = 'blocked';
      working.state.blockedReason = error instanceof Error ? error.message : String(error);
      working.state.nodes[node.id] = {
        ...working.state.nodes[node.id],
        status: 'in_progress',
        lastError: working.state.blockedReason,
      };
      await this.touch(working);
      throw error;
    }

    const handoff = this.toHandoff(task, node, action, result);
    await this.handoffStore.save(handoff);
    const updated = await this.applyHandoff(working, handoff);
    return { task: updated, handoff };
  }

  async submitHandoff(taskId: string, input: SubmitHandoffInput): Promise<{ task: Task; handoff: Handoff }> {
    const task = await this.getTask(taskId);
    const node = this.currentNode(task);
    const action = task.state.currentAction;
    if (task.state.status !== 'in_progress' || !action) {
      throw httpError('task has no active handoff.', 409, 'TASK_NOT_RUNNABLE');
    }
    if (input.nodeId && input.nodeId !== node.id) {
      throw httpError('handoff node does not match current node.', 409, 'HANDOFF_NODE_MISMATCH');
    }
    if (input.action && input.action !== action) {
      throw httpError('handoff action does not match current action.', 409, 'HANDOFF_ACTION_MISMATCH');
    }
    const handoff: Handoff = {
      taskId,
      nodeId: node.id,
      action,
      result: input.result,
      summary: String(input.summary || '').trim(),
      outputs: input.outputs || {},
      evidence: input.evidence || [],
      generatedAt: this.now().toISOString(),
    };
    const working = cloneTask(task);
    working.state.nodes[node.id] = {
      ...working.state.nodes[node.id],
      status: 'in_progress',
      attempts: (working.state.nodes[node.id]?.attempts || 0) + 1,
    };
    await this.handoffStore.save(handoff);
    const updated = await this.applyHandoff(working, handoff);
    return { task: updated, handoff };
  }

  async completeManual(taskId: string): Promise<Task> {
    const task = await this.getTask(taskId);
    const node = this.currentNode(task);
    if (node.kind !== 'manual') {
      throw httpError('current node is not a manual node.', 409, 'NODE_NOT_MANUAL');
    }
    if (task.state.status !== 'in_progress') {
      throw httpError('task is not in progress.', 409, 'TASK_NOT_RUNNABLE');
    }
    const next = cloneTask(task);
    next.state.nodes[node.id] = {
      status: 'completed',
      attempts: (next.state.nodes[node.id]?.attempts || 0) + 1,
    };
    this.advanceToNextNode(next, node);
    await this.touch(next);
    return next;
  }

  async resume(taskId: string): Promise<Task> {
    const task = await this.getTask(taskId);
    if (task.state.status !== 'blocked') {
      throw httpError('task is not blocked.', 409, 'TASK_NOT_BLOCKED');
    }
    const node = this.currentNode(task);
    const next = cloneTask(task);
    next.state.status = 'in_progress';
    next.state.blockedReason = null;
    next.state.currentAction = node.kind === 'manual' ? null : (next.state.currentAction || 'do');
    next.state.nodeRoundStartedAt[node.id] = this.now().toISOString();
    next.state.nodes[node.id] = {
      status: 'in_progress',
      attempts: next.state.nodes[node.id]?.attempts || 0,
    };
    await this.touch(next);
    return next;
  }

  async listHandoffs(taskId: string): Promise<Handoff[]> {
    await this.getTask(taskId);
    return this.handoffStore.list(taskId);
  }

  private currentNode(task: Task): NodeDefinition {
    const nodeId = task.state.currentNodeId;
    const node = nodeId ? findNode(this.definition, nodeId) : undefined;
    if (!node) throw httpError('current node not found.', 500, 'WORKFLOW_NODE_MISSING');
    return node;
  }

  private toHandoff(task: Task, node: NodeDefinition, action: NodeAction, result: SkillRunResult): Handoff {
    return {
      taskId: task.id,
      nodeId: node.id,
      action,
      result: result.result,
      summary: result.summary,
      outputs: result.outputs || {},
      evidence: result.evidence || [],
      generatedAt: this.now().toISOString(),
    };
  }

  private async applyHandoff(task: Task, handoff: Handoff): Promise<Task> {
    const node = this.currentNode(task);
    if (handoff.nodeId !== node.id || handoff.action !== task.state.currentAction) {
      throw httpError('handoff does not match current node/action.', 409, 'HANDOFF_MISMATCH');
    }
    const next = cloneTask(task);

    if (handoff.result === 'passed') {
      next.state.failedCount = 0;
      next.state.nodes[node.id] = {
        status: 'in_progress',
        attempts: next.state.nodes[node.id]?.attempts || 0,
      };
      if (handoff.action === 'in') {
        next.state.currentAction = 'do';
      } else if (handoff.action === 'do') {
        next.state.currentAction = 'out';
      } else {
        next.state.nodes[node.id] = {
          status: 'completed',
          attempts: next.state.nodes[node.id]?.attempts || 0,
        };
        this.advanceToNextNode(next, node);
      }
      await this.touch(next);
      return next;
    }

    if (handoff.result === 'rejected') {
      const count = (next.state.reworkCounts[node.id] || 0) + 1;
      next.state.reworkCounts[node.id] = count;
      next.state.nodes[node.id] = {
        status: 'in_progress',
        attempts: next.state.nodes[node.id]?.attempts || 0,
        lastError: handoff.summary,
      };
      if (count > this.maxRework) {
        next.state.status = 'blocked';
        next.state.blockedReason = `node ${node.id} exceeded max rework (${this.maxRework}).`;
      } else {
        next.state.currentAction = handoff.action === 'in' ? 'in' : 'do';
        next.state.nodeRoundStartedAt[node.id] = this.now().toISOString();
      }
      await this.touch(next);
      return next;
    }

    if (handoff.result === 'error') next.state.failedCount += 1;
    next.state.status = 'blocked';
    next.state.blockedReason = handoff.summary || `${node.id}/${handoff.action} ${handoff.result}`;
    next.state.nodes[node.id] = {
      status: 'in_progress',
      attempts: next.state.nodes[node.id]?.attempts || 0,
      lastError: handoff.summary,
    };
    await this.touch(next);
    return next;
  }

  private advanceToNextNode(task: Task, node: NodeDefinition): void {
    const following = nextNode(this.definition, node.id);
    if (!following) {
      task.state.status = 'completed';
      task.state.currentNodeId = null;
      task.state.currentAction = null;
      return;
    }
    task.state.currentNodeId = following.id;
    task.state.currentAction = following.kind === 'manual' ? null : 'in';
    task.state.nodes[following.id] = { status: 'in_progress', attempts: 0 };
    task.state.nodeRoundStartedAt[following.id] = this.now().toISOString();
  }

  private async touch(task: Task): Promise<void> {
    const timestamp = this.now().toISOString();
    task.updatedAt = timestamp;
    task.state.updatedAt = timestamp;
    await this.store.save(task);
  }
}

function cloneTask(task: Task): Task {
  return structuredClone(task);
}

function httpError(message: string, statusCode: number, code: string): Error {
  const error = new Error(message);
  (error as Error & { statusCode?: number; code?: string }).statusCode = statusCode;
  (error as Error & { statusCode?: number; code?: string }).code = code;
  return error;
}
