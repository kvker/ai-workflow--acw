import type { ServiceContractMetadata } from './common.js';

export type AgentSessionStatus = 'idle' | 'running';

export interface CreateAgentSessionRequest {
  workspaceId: string;
  workspacePath: string;
  branch?: string;
  alias?: string;
  persistDeltas?: boolean;
  metadata?: ServiceContractMetadata;
}

export interface AgentSessionResponse {
  id: string;
  workspaceId: string;
  workspacePath: string;
  branch?: string;
  status: AgentSessionStatus;
  metadata: ServiceContractMetadata;
  model?: string;
  activeTurnId?: string | null;
  alias?: string;
  archivedAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AgentSessionListResponse {
  sessions: AgentSessionResponse[];
}

export interface AgentEvent extends ServiceContractMetadata {
  type: string;
  id?: string;
  createdAt?: string;
  sessionId?: string;
  turnId?: string | null;
  itemId?: string;
}

export interface AgentEventsPagination extends ServiceContractMetadata {
  after?: string;
  before?: string;
  hasMore?: boolean;
  limit?: number;
  nextAfter?: string;
}

export interface AgentEventsResponse {
  session: AgentSessionResponse;
  events: AgentEvent[];
  pagination?: AgentEventsPagination;
}

export interface StartAgentTurnRequest {
  text: string;
  alias?: string;
  interruptRunning?: boolean;
}
