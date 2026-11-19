import type { AgentEvent, AgentSession, AgentSessionPatch, OpaqueMetadata } from '../../types.js';
import type { RuntimeEvent, RuntimeMessageInfo } from './agentEventMapper.js';

export interface RuntimeMessagePart extends OpaqueMetadata {
  text?: unknown;
  type?: string;
}

export interface RuntimeMessage extends OpaqueMetadata {
  info?: RuntimeMessageInfo;
  parts?: RuntimeMessagePart[];
}

export interface RuntimeSessionStatus extends OpaqueMetadata {
  type?: string;
}

export interface RuntimeSubscription {
  stream: AsyncIterable<unknown>;
}

export type RuntimeMethod = (input: OpaqueMetadata) => unknown | Promise<unknown>;

export interface RuntimeSessionClient {
  abort: RuntimeMethod;
  create: RuntimeMethod;
  fork: RuntimeMethod;
  messages: RuntimeMethod;
  prompt?: RuntimeMethod;
  promptAsync: RuntimeMethod;
  status: RuntimeMethod;
}

export interface RuntimeClient {
  event: {
    subscribe: RuntimeMethod;
  };
  session: RuntimeSessionClient;
}

export interface RuntimeV2Client {
  v2?: {
    event?: {
      subscribe?: RuntimeMethod;
    };
  };
}

export interface RuntimeServer {
  close(): unknown;
  url?: string;
}

export interface HostedRuntime {
  client?: RuntimeClient;
  password?: string;
  server?: RuntimeServer;
  username?: string;
}

export interface SdkRuntime {
  client: RuntimeClient;
  managed?: boolean;
  providerId?: string;
  server?: RuntimeServer;
  v2Client?: RuntimeV2Client | null;
}

export interface AgentRuntime extends SdkRuntime {
  assistantTextByPartId: Map<string, string>;
  currentAssistantMessageIds: Set<string>;
  currentUserMessageId: string | null;
  cwd: string;
  historyContext: string;
  messageIdByTurnId: Map<string, string>;
  messageRoleById: Map<string, string>;
  pendingPartEventsByMessageId: Map<string, RuntimeEvent[]>;
  platformSessionId: string;
  reasoningTextByPartId: Map<string, string>;
  sdkSessionId: string;
  sessionStatus?: string;
  streamedTextPartIdsByMessageId: Map<string, Set<string>>;
  subscriptionAbortController: AbortController;
  subscriptionReady: Promise<void>;
  subscriptionTask?: Promise<PromiseSettledResult<unknown>[]>;
  suppressedLegacyTextPartIds: Set<string>;
  terminal: boolean;
  turnId: string | null;
}

export interface RuntimeStorage {
  appendEvent(sessionId: string, event: AgentEvent): AgentEvent;
  getEvents(sessionId: string): Promise<AgentEvent[]>;
  getSession(sessionId: string): AgentSession | null;
  updateSession(sessionId: string, patch: AgentSessionPatch): AgentSession;
}

export type AppendRuntimeEvent = (
  storage: RuntimeStorage,
  session: AgentSession,
  event: AgentEvent,
) => AgentEvent;

export type UnwrapSdkResult = <T>(result: unknown | Promise<unknown>) => Promise<T>;

export interface AgentTurnLifecycle {
  completeInterruptedTurn(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage): void;
  completeSuccessfulTurn(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage): Promise<void>;
  completeTurnWithError(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, error: unknown): void;
  handleRuntimeEvent(runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, event: RuntimeEvent): Promise<void>;
  resetTurnRuntime(runtime: AgentRuntime, turnId: string, messageId: string): void;
}

export interface RuntimeGatewayState {
  hostedCleanupHandler: (() => void) | null;
  hostedRuntimePromise: Promise<HostedRuntime> | null;
  runtimes: Map<string, AgentRuntime>;
  turnLifecycle: AgentTurnLifecycle;
}

export interface RuntimeConfig {
  defaultVariant?: string;
  runtimeBaseUrl: string;
  runtimeHostname: string;
  runtimePort: number;
  runtimeProviderId: string;
  runtimeStartTimeoutMs: number;
}

export interface HostedStartOptions {
  hostname: string;
  port: number;
  timeout: number;
}

export interface RuntimeGatewayOptions {
  config?: RuntimeConfig;
  hostedFactory?: (options: HostedStartOptions) => HostedRuntime | Promise<HostedRuntime>;
  runtimeFactory?: (session: AgentSession) => SdkRuntime | Promise<SdkRuntime>;
  storage?: RuntimeStorage;
}

export interface TurnLifecycleDependencies {
  appendEvent: AppendRuntimeEvent;
  isCurrentRuntime(sessionId: string, runtime: AgentRuntime): boolean;
  unwrapSdkResult: UnwrapSdkResult;
}

export interface PromptSubmissionResult {
  assistantMessage?: RuntimeMessage;
  synchronous: boolean;
}
