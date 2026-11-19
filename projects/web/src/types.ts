export type NodeKind = 'work' | 'manual'
export type NodeAction = 'in' | 'do' | 'out'
export type NodeStatus = 'pending' | 'in_progress' | 'completed'
export type WorkflowStatus = 'pending' | 'in_progress' | 'completed' | 'blocked'
export type HandoffResult = 'passed' | 'rejected' | 'needs_human' | 'error'

export interface NodeDefinition {
  id: string
  title: string
  kind: NodeKind
  inSkill?: string
  doSkill?: string
  outSkill?: string
}

export interface WorkflowDefinition {
  id: string
  name: string
  nodes: NodeDefinition[]
}

export interface NodeState {
  status: NodeStatus
  attempts: number
  lastError?: string
}

export interface WorkflowState {
  status: WorkflowStatus
  currentNodeId: string | null
  currentAction: NodeAction | null
  blockedReason: string | null
  nodes: Record<string, NodeState>
  reworkCounts: Record<string, number>
  failedCount: number
  nodeRoundStartedAt: Record<string, string>
  updatedAt: string
}

export interface Task {
  id: string
  title: string
  description: string
  workflowId: string
  state: WorkflowState
  createdAt: string
  updatedAt: string
}

export interface Handoff {
  taskId: string
  nodeId: string
  action: NodeAction
  result: HandoffResult
  summary: string
  outputs: Record<string, unknown>
  evidence: string[]
  generatedAt: string
}
