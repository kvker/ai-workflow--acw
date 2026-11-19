import type { Router } from 'express';
import type { AgentSessionResponse, CreateAgentSessionRequest } from './contracts/index.js';

export type OpaqueMetadata = Record<string, unknown>;

export interface ServiceError extends Error {
  cleanupErrors?: unknown[];
  code?: string;
  codeZh?: string;
  statusCode?: number;
  upstream?: unknown;
}

declare global {
  interface Error {
    cleanupErrors?: unknown[];
    code?: string;
    codeZh?: string;
    statusCode?: number;
    upstream?: unknown;
  }

}

export interface AgentEvent extends OpaqueMetadata {
  type: string;
  id?: string;
  sessionId?: string;
  createdAt?: string;
  turnId?: string | null;
  itemId?: string;
  role?: string;
  text?: string;
  message?: string;
  title?: string;
  status?: string;
  path?: string;
}

export interface AgentSession extends OpaqueMetadata {
  id: string;
  workspaceId: string;
  workspacePath: string;
  cwd: string;
  branch: string;
  status: string;
  events: AgentEvent[];
  metadata: OpaqueMetadata;
  persistDeltas?: boolean;
  schemaVersion?: number;
  model?: string;
  activeTurnId?: string | null;
  alias?: string;
  title?: string;
  archivedAt?: string;
  invalidatedAt?: string;
  deletedAt?: string;
  runtimeSessionId?: string;
  runtimeRecoveredAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface AgentSessionInput extends OpaqueMetadata {
  workspaceId: string;
  workspacePath: string;
  cwd: string;
  branch?: string;
  model?: string;
  alias?: string;
  persistDeltas?: boolean;
  metadata?: OpaqueMetadata;
}

export interface AgentSessionPatch extends OpaqueMetadata {
  metadata?: OpaqueMetadata;
}

export type SessionSubscriber = (event: AgentEvent) => unknown | Promise<unknown>;

export interface EventPage {
  events: AgentEvent[];
  pagination: OpaqueMetadata;
}

export interface SessionStore {
  appendEvent(sessionId: string, event: AgentEvent): AgentEvent;
  appendEvents(sessionId: string, events: AgentEvent[]): AgentEvent[];
  createSession(input: AgentSessionInput): AgentSession;
  deleteSession(sessionId: string): AgentSession;
  dispose(): Promise<void>;
  flushSessionPersistence(sessionId: string): Promise<void>;
  getEvents(sessionId: string): Promise<AgentEvent[]>;
  getEventsPage(sessionId: string, options?: OpaqueMetadata): Promise<EventPage>;
  getSession(sessionId: string): AgentSession | null;
  hydrateSessions(options?: OpaqueMetadata): Promise<number>;
  listSessions(filter?: OpaqueMetadata): AgentSession[];
  rebindWorkspaceSessions(input?: OpaqueMetadata): {
    migratedSessionIds: string[];
    workspaceId: string;
  };
  pruneSessions?(options: SessionRetentionOptions): Promise<SessionRetentionResult>;
  purgeSession?(sessionId: string): Promise<boolean>;
  resetSessionStore(): void;
  setSubscriberErrorReporter(reporter?: SubscriberErrorReporter): () => void;
  subscribeEvents(sessionId: string, subscriber: SessionSubscriber): () => void;
  updateSession(sessionId: string, patch: AgentSessionPatch): AgentSession;
}

export interface SessionRetentionOptions {
  retentionDays: number;
  keepPerWorkspace: number;
  now?: () => number;
  dryRun?: boolean;
}

export interface SessionRetentionResult {
  deleted: string[];
}

export type SubscriberErrorReporter = (
  error: unknown,
  context: { event: AgentEvent; sessionId: string; subscriber: SessionSubscriber },
) => void;

export interface WorkspaceDescriptor {
  workspaceId: string;
  workspacePath: string;
  workspaceFolder: string;
  branchName: string;
}

export interface WorkspaceDeleteResult {
  deleted: boolean;
  workspaceId: string;
  workspacePath: string;
}

export interface AgentRuntimeGateway {
  dispose(): Promise<void>;
  discardRuntime(sessionId: string): void;
  forkRuntimeSession(
    session: AgentSession,
    input?: { targetTurnId?: string },
  ): Promise<{ runtimeSessionId: string }>;
  interrupt(session: AgentSession): Promise<AgentSession | null>;
  startTurn(session: AgentSession, input: OpaqueMetadata): Promise<AgentSession>;
}

export interface AgentService {
  createAgentSession(input: CreateAgentSessionRequest): Promise<AgentSessionResponse>;
  deleteAgentSession(sessionId: string): Promise<OpaqueMetadata>;
  forkTurn(sessionId: string, turnId: string, input?: OpaqueMetadata): Promise<OpaqueMetadata>;
  interrupt(sessionId: string): Promise<OpaqueMetadata>;
  listAgentSessions(filter?: OpaqueMetadata): OpaqueMetadata;
  listEvents(sessionId: string, options?: OpaqueMetadata): Promise<OpaqueMetadata>;
  listSuggestions(input?: OpaqueMetadata): Promise<OpaqueMetadata>;
  readSessionFile(sessionId: string, input?: OpaqueMetadata): Promise<{
    name: string;
    path: string;
    size: number;
    type: string;
    content: Buffer;
  }>;
  rebindAgentSessions(input?: OpaqueMetadata): Promise<OpaqueMetadata>;
  saveClipboardFile(sessionId: string, input: OpaqueMetadata): Promise<OpaqueMetadata>;
  searchAgentSessions(filter?: OpaqueMetadata): Promise<OpaqueMetadata>;
  startTurn(sessionId: string, input?: OpaqueMetadata): Promise<OpaqueMetadata>;
  streamEvents(sessionId: string, onEvent: SessionSubscriber): () => void;
  updateSessionMetadata(sessionId: string, patch?: OpaqueMetadata): Promise<AgentSessionResponse>;
}

export interface AgentModule {
  agentService: AgentService;
  dispose(): Promise<void>;
  hydrateSessions(options?: OpaqueMetadata): Promise<number>;
  router: Router;
  runtimeGateway: AgentRuntimeGateway;
  sessionStore: SessionStore;
  deleteWorkspace(input: OpaqueMetadata): Promise<WorkspaceDeleteResult>;
  resetWorkspace(input: OpaqueMetadata): Promise<WorkspaceDescriptor>;
  workspaceActivity<T>(workspaceId: string, operation: () => T | Promise<T>): Promise<T>;
}

export function isRecord(value: unknown): value is OpaqueMetadata {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function toServiceError(error: unknown): ServiceError {
  return error instanceof Error ? error : new Error(String(error));
}

export function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error;
}
