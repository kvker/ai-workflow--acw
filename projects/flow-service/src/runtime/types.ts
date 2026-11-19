import type { NodeAction, NodeDefinition } from '../domain/types';

export type RuntimeStatus = 'pending' | 'archive' | 'human_needed' | 'archived';

export type RuntimeResult = 'passed' | 'rejected' | 'needs_human' | 'error';

export interface JudgeQuestion {
  type: 'predicate' | 'choice' | 'score';
  name: string;
  instructions: string;
  choices?: string[];
  levels?: string[];
}

export interface RuntimeTask {
  id: string;
  title: string;
  description: string;
  status: RuntimeStatus;
  currentNodeId: string | null;
  currentAction: NodeAction | null;
  failedCount: number;
  lastError: string | null;
  artifacts: Record<string, string>;
  roundStartedAt: Record<string, string>;
}

export interface RuntimeHandoff {
  taskId: string;
  nodeId: string;
  action: NodeAction;
  result: RuntimeResult;
  summary: string;
  outputs: Record<string, unknown>;
  evidence: string[];
  generatedAt: string;
  roundStartedAt: string | null;
}

export interface RuntimeSkillInput {
  task: RuntimeTask;
  node: NodeDefinition;
  action: NodeAction;
  handoffs: RuntimeHandoff[];
}

export interface RuntimeSkillResult {
  result: RuntimeResult;
  summary: string;
  outputs?: Record<string, unknown>;
  evidence?: string[];
}

export interface RuntimeSkillRunner {
  run(input: RuntimeSkillInput): Promise<RuntimeSkillResult>;
}

export interface RuntimeStepResult {
  result: 'advanced' | 'archive' | 'human_needed' | 'retryable_error';
  task: RuntimeTask;
  handoff?: RuntimeHandoff;
}

/** Minimal Cordis context surface used by the runtime plugins. */
export interface CordisPluginContext {
  get(name: string): unknown;
  provide(name: string, value: unknown): void;
  effect(register: () => () => void): void;
}
