export type NodeKind = 'work' | 'manual';
export type NodeAction = 'in' | 'do' | 'out';
export type NodeStatus = 'pending' | 'in_progress' | 'completed';
export type WorkflowStatus = 'pending' | 'in_progress' | 'completed' | 'blocked';
export type HandoffResult = 'passed' | 'rejected' | 'needs_human' | 'error';

export interface NodeDefinition {
  id: string;
  title: string;
  kind: NodeKind;
  inSkill?: string;
  doSkill?: string;
  outSkill?: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  nodes: NodeDefinition[];
}

export interface NodeState {
  status: NodeStatus;
  attempts: number;
  lastError?: string;
}

export interface WorkflowState {
  status: WorkflowStatus;
  currentNodeId: string | null;
  currentAction: NodeAction | null;
  blockedReason: string | null;
  nodes: Record<string, NodeState>;
  reworkCounts: Record<string, number>;
  /** 技术失败次数；任意动作成功后清零。 */
  failedCount: number;
  /** 每个节点本轮开始时间，供审查产物新鲜度判断；返工或恢复时更新。 */
  nodeRoundStartedAt: Record<string, string>;
  updatedAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  workflowId: string;
  state: WorkflowState;
  createdAt: string;
  updatedAt: string;
}

export interface Handoff {
  taskId: string;
  nodeId: string;
  action: NodeAction;
  result: HandoffResult;
  summary: string;
  outputs: Record<string, unknown>;
  evidence: string[];
  generatedAt: string;
}

export interface SkillRunInput {
  task: Task;
  node: NodeDefinition;
  action: NodeAction;
  /** 截至当前节点的全部 handoff，供执行器读取上游结果。 */
  handoffs: Handoff[];
}

export interface SkillRunResult {
  result: HandoffResult;
  summary: string;
  outputs?: Record<string, unknown>;
  evidence?: string[];
}
