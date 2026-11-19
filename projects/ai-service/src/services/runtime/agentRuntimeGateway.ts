import { getAgentConfig } from '../../config/agentConfig.js';
import { extractRuntimeError, type RuntimeEvent } from './agentEventMapper.js';
import {
  createModelInput,
  createPromptParts,
  createSystemPrompt,
  detectSlashCommand,
} from './agentRuntimePrompt.js';
import { createAgentTurnLifecycle } from './agentTurnLifecycle.js';
import { makeRuntimeId, readRuntimeStatus } from './runtimeValueHelpers.js';
import { createV2CompatClient, startHostedV2Server, toInternalRuntimeEvents } from './agentRuntimeV2.js';
import { isRecord, type AgentEvent, type AgentSession, type OpaqueMetadata } from '../../types.js';
import { setPublicErrorCode } from '../../utils/publicError.js';
import type {
  AgentRuntime,
  HostedRuntime,
  HostedStartOptions,
  PromptSubmissionResult,
  RuntimeGatewayOptions,
  RuntimeGatewayState,
  RuntimeMessage,
  RuntimeStorage,
  RuntimeSubscription,
  SdkRuntime,
} from './runtimeTypes.js';
function createAgentRuntimeGateway(options: RuntimeGatewayOptions = {}) {
  const defaultVariant = String(options.config?.defaultVariant ?? getAgentConfig().defaultVariant).trim();
  let state: RuntimeGatewayState;
  const turnLifecycle = createAgentTurnLifecycle({
    appendEvent,
    isCurrentRuntime: (sessionId, runtime) => state.runtimes.get(sessionId) === runtime,
    unwrapSdkResult,
  });
  state = {
    runtimes: new Map(),
    hostedRuntimePromise: null,
    hostedCleanupHandler: null,
    turnLifecycle,
  };
  const storage = createStorage(options.storage);
  const runtimeFactory = options.runtimeFactory || (() => createSdkRuntime(state, options));
  async function startTurn(session: AgentSession, input: OpaqueMetadata): Promise<AgentSession> {
    const text = String(input?.text || '').trim();

    if (!text) {
      const error = new Error('请输入提问内容。');
      error.statusCode = 400;
      throw error;
    }
    const runtime = await ensureRuntime(state, session, storage, runtimeFactory);
    try {
      await runtime.subscriptionReady;
      if (state.runtimes.get(session.id) !== runtime) {
        const error = new Error('Agent runtime 事件订阅已结束，请重试。');
        error.statusCode = 503;
        throw error;
      }
    } catch (error) {
      discardRuntime(state, session.id, runtime);
      throw normalizeSdkError(error);
    }
    const turnId = makeRuntimeId('turn');
    const platformMessageId = makeRuntimeId('msg');

    state.turnLifecycle.resetTurnRuntime(runtime, turnId, platformMessageId);
    appendEvent(storage, session, { type: 'turn.started', turnId });
    appendEvent(storage, session, {
      type: 'message.completed',
      turnId,
      itemId: platformMessageId,
      role: 'user',
      text,
      textElements: Array.isArray(input.textElements) ? input.textElements : [],
      slashCommand: detectSlashCommand(text),
      isModelVisibleTurn: true,
    });

    const runningSession = storage.updateSession(session.id, {
      activeTurnId: turnId,
      status: 'running',
    });

    try {
      const usesRuntimeGeneratedMessageId = shouldUseRuntimeGeneratedMessageId(runtime);
      const promptResult = await submitPrompt(runtime, session, {
        ...(usesRuntimeGeneratedMessageId ? {} : { messageID: platformMessageId }),
        ...createModelInput(session, runtime.providerId),
        ...(defaultVariant ? { variant: defaultVariant } : {}),
        system: createSystemPrompt(session, runtime),
        parts: createPromptParts(session, input, text),
      }, { usesRuntimeGeneratedMessageId });
      runtime.historyContext = '';

      if (promptResult.synchronous) {
        reconcileSynchronousPromptMessage(runtime, turnId, promptResult.assistantMessage);
        await state.turnLifecycle.completeSuccessfulTurn(runtime, session, storage);
      }

      return storage.getSession(session.id) || runningSession;
    } catch (error) {
      state.turnLifecycle.completeTurnWithError(runtime, session, storage, error);
      invalidateRuntimeIfUnavailable(state, runtime, session, storage, error);
      throw normalizeSdkError(error);
    }
  }

  async function interrupt(session: AgentSession): Promise<AgentSession | null> {
    const runtime = await ensureRuntime(state, session, storage, runtimeFactory);

    await unwrapSdkResult(runtime.client.session.abort({
      path: { id: runtime.sdkSessionId },
      query: { directory: session.cwd },
    }));
    state.turnLifecycle.completeInterruptedTurn(runtime, session, storage);
    return storage.getSession(session.id);
  }

  async function forkRuntimeSession(session: AgentSession, { targetTurnId }: { targetTurnId?: string } = {}): Promise<{ runtimeSessionId: string }> {
    const runtime = await ensureRuntime(state, session, storage, runtimeFactory);
    const messageID = targetTurnId ? runtime.messageIdByTurnId.get(targetTurnId) : undefined;

    if (targetTurnId && !messageID) {
      const error = new Error('该历史节点无法映射到底层消息，无法准确派生会话。');
      error.statusCode = 409;
      setPublicErrorCode(error, 'AGENT_FORK_TARGET_UNAVAILABLE');
      throw error;
    }

    const forked = await unwrapSdkResult<{ id: string }>(runtime.client.session.fork({
      path: { id: runtime.sdkSessionId },
      query: { directory: session.cwd },
      body: messageID ? { messageID } : {},
    }));

    return { runtimeSessionId: forked.id };
  }

  function discardSessionRuntime(sessionId: string): void {
    const runtime = state.runtimes.get(sessionId);
    discardRuntime(state, sessionId, runtime);
  }

  return {
    dispose,
    discardRuntime: discardSessionRuntime,
    forkRuntimeSession,
    interrupt,
    startTurn,
  };

  async function dispose(): Promise<void> {
    const activeRuntimes = [...state.runtimes.values()];
    state.runtimes.clear();
    activeRuntimes.forEach((runtime) => runtime.subscriptionAbortController.abort());
    await Promise.allSettled(activeRuntimes.map((runtime) => runtime.subscriptionTask));
    const hosted = await Promise.resolve(state.hostedRuntimePromise).catch(() => null);
    hosted?.server?.close();
    state.hostedRuntimePromise = null;
    if (state.hostedCleanupHandler) {
      process.removeListener('exit', state.hostedCleanupHandler);
      state.hostedCleanupHandler = null;
    }
  }
}

async function ensureRuntime(
  state: RuntimeGatewayState,
  session: AgentSession,
  storage: RuntimeStorage,
  runtimeFactory: (session: AgentSession) => SdkRuntime | Promise<SdkRuntime>,
): Promise<AgentRuntime> {
  const existing = state.runtimes.get(session.id);

  if (existing) {
    return existing;
  }

  const sdkRuntime = await runtimeFactory(session);
  const storedRuntimeSessionId = session.runtimeSessionId;
  const sdkSession = storedRuntimeSessionId
    ? { id: storedRuntimeSessionId }
    : await unwrapSdkResult<{ id: string }>(sdkRuntime.client.session.create({
        query: { directory: session.cwd },
        body: { title: session.alias || session.title || 'AI Efficiency 会话' },
      }));
  const runtime: AgentRuntime = {
    ...sdkRuntime,
    cwd: session.cwd,
    sdkSessionId: sdkSession.id,
    platformSessionId: session.id,
    turnId: null,
    assistantTextByPartId: new Map<string, string>(),
    reasoningTextByPartId: new Map<string, string>(),
    messageRoleById: new Map<string, string>(),
    messageIdByTurnId: new Map<string, string>(),
    currentUserMessageId: null,
    currentAssistantMessageIds: new Set<string>(),
    pendingPartEventsByMessageId: new Map<string, RuntimeEvent[]>(),
    suppressedLegacyTextPartIds: new Set<string>(),
    streamedTextPartIdsByMessageId: new Map<string, Set<string>>(),
    terminal: false,
    subscriptionAbortController: new AbortController(),
    subscriptionReady: Promise.resolve(),
    historyContext: storedRuntimeSessionId ? '' : await createHistoryContext(storage, session.id),
  };

  state.runtimes.set(session.id, runtime);
  storage.updateSession(session.id, {
    runtimeSessionId: runtime.sdkSessionId,
  });
  hydrateTurnMessageMap(runtime, await storage.getEvents(session.id));
  runtime.subscriptionReady = startEventSubscription(state, runtime, session, storage);
  return runtime;
}

async function createSdkRuntime(state: RuntimeGatewayState, options: RuntimeGatewayOptions): Promise<SdkRuntime> {
  const config = options.config || getAgentConfig();
  const baseUrl = config.runtimeBaseUrl;

  if (baseUrl) {
    const client = await createV2CompatClient({ baseUrl });
    return {
      client,
      managed: false,
      providerId: config.runtimeProviderId,
    };
  }

  if (!state.hostedRuntimePromise) {
    const hostedFactory = options.hostedFactory || createDefaultHostedRuntime;
    state.hostedRuntimePromise = Promise.resolve().then(() => hostedFactory({
      hostname: config.runtimeHostname,
      port: config.runtimePort,
      timeout: config.runtimeStartTimeoutMs,
    }));
  }

  const hostedPromise = state.hostedRuntimePromise;
  let hosted;
  try {
    hosted = await hostedPromise;
  } catch (error) {
    if (state.hostedRuntimePromise === hostedPromise) {
      state.hostedRuntimePromise = null;
    }
    throw error;
  }
  registerHostedProcessCleanup(state, hosted);
  const client = hosted.client || await createV2CompatClient({
    baseUrl: hosted.server?.url,
    username: hosted.username,
    password: hosted.password,
  });
  return {
    client,
    managed: true,
    providerId: config.runtimeProviderId,
    server: hosted.server,
  };
}

async function createDefaultHostedRuntime(options: HostedStartOptions): Promise<HostedRuntime> {
  const handle = await startHostedV2Server(options);
  return {
    server: handle.server,
    username: handle.username,
    password: handle.password,
  };
}

async function startEventSubscription(state: RuntimeGatewayState, runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage): Promise<void> {
  try {
    const subscription = await runtime.client.event.subscribe({
      query: { directory: session.cwd },
      signal: runtime.subscriptionAbortController.signal,
    }) as RuntimeSubscription;
    runtime.subscriptionTask = Promise.allSettled([
      consumeEventSubscription(state, runtime, session, storage, subscription.stream, {
        terminalOnEnd: true,
      }),
    ]);
  } catch (error) {
    throw normalizeSdkError(error);
  }
}

async function consumeEventSubscription(
  state: RuntimeGatewayState,
  runtime: AgentRuntime,
  session: AgentSession,
  storage: RuntimeStorage,
  stream: AsyncIterable<unknown>,
  options: { terminalOnEnd?: boolean } = {},
): Promise<void> {
  let subscriptionError: unknown;
  const terminalOnEnd = options.terminalOnEnd !== false;

  try {
    for await (const event of stream) {
      if (state.runtimes.get(session.id) !== runtime) {
        return;
      }
      for (const internalEvent of toInternalRuntimeEvents(event, runtime)) {
        await state.turnLifecycle.handleRuntimeEvent(runtime, session, storage, internalEvent);
      }
    }
  } catch (error) {
    subscriptionError = error;
  } finally {
    const aborted = runtime.subscriptionAbortController.signal.aborted;
    const isCurrent = state.runtimes.get(session.id) === runtime;

    if (!aborted && isCurrent && terminalOnEnd) {
      if (runtime.turnId && !runtime.terminal) {
        state.turnLifecycle.completeTurnWithError(
          runtime,
          session,
          storage,
          subscriptionError || new Error('Agent runtime 事件订阅意外结束。'),
        );
      }
      discardRuntime(state, session.id, runtime);
    }
  }
}

async function createHistoryContext(storage: RuntimeStorage, sessionId: string): Promise<string> {
  const events = await storage.getEvents(sessionId);
  const messages = events
    .filter((event) => event.type === 'message.completed' && event.text && (event.role === 'user' || event.role === 'assistant'))
    .slice(-24)
    .map((event) => `${event.role === 'user' ? '用户' : '助手'}：${String(event.text).slice(0, 2000)}`);

  return messages.length > 0 ? `以下是当前 Agent 会话的历史摘要，请延续其上下文：\n${messages.join('\n')}` : '';
}

function hydrateTurnMessageMap(runtime: AgentRuntime, events: AgentEvent[]): void {
  for (const event of events || []) {
    if (event.type === 'message.completed' && event.role === 'user' && event.turnId && event.itemId) {
      runtime.messageIdByTurnId.set(event.turnId, event.itemId);
    }
  }
}

function invalidateRuntimeIfUnavailable(state: RuntimeGatewayState, runtime: AgentRuntime, session: AgentSession, storage: RuntimeStorage, error: unknown): void {
  const status = readRuntimeStatus(error);

  if (status !== 404) {
    return;
  }

  discardRuntime(state, session.id, runtime);
  storage.updateSession(session.id, {
    runtimeSessionId: undefined,
    runtimeRecoveredAt: new Date().toISOString(),
  });
}

function discardRuntime(state: RuntimeGatewayState, sessionId: string, runtime?: AgentRuntime): void {
  if (!runtime || state.runtimes.get(sessionId) !== runtime) {
    return;
  }

  runtime.subscriptionAbortController.abort();
  state.runtimes.delete(sessionId);
}

function registerHostedProcessCleanup(state: RuntimeGatewayState, hosted: HostedRuntime): void {
  if (state.hostedCleanupHandler) {
    return;
  }

  state.hostedCleanupHandler = () => hosted?.server?.close();
  process.once('exit', state.hostedCleanupHandler);
}

function createStorage(storage?: RuntimeStorage): RuntimeStorage {
  if (!storage) {
    throw new TypeError('创建 Agent runtime gateway 需要显式提供 session store。');
  }
  return {
    appendEvent: requireStorageMethod(storage, 'appendEvent'),
    getEvents: requireStorageMethod(storage, 'getEvents'),
    getSession: requireStorageMethod(storage, 'getSession'),
    updateSession: requireStorageMethod(storage, 'updateSession'),
  };
}

function requireStorageMethod<K extends keyof RuntimeStorage>(storage: RuntimeStorage, name: K): RuntimeStorage[K] {
  const method = storage[name];
  if (typeof method !== 'function') {
    throw new TypeError(`Agent runtime session store 缺少 ${name} 方法。`);
  }
  return method.bind(storage) as RuntimeStorage[K];
}

function appendEvent(storage: RuntimeStorage, session: AgentSession, event: AgentEvent): AgentEvent {
  return storage.appendEvent(session.id, {
    ...event,
    sessionId: session.id,
  });
}

async function submitPrompt(
  runtime: AgentRuntime,
  session: AgentSession,
  body: OpaqueMetadata,
  options: { usesRuntimeGeneratedMessageId?: boolean } = {},
): Promise<PromptSubmissionResult> {
  const input = {
    path: { id: runtime.sdkSessionId },
    query: { directory: session.cwd },
    body,
  };

  if (options.usesRuntimeGeneratedMessageId && typeof runtime.client.session.promptAsync === 'function') {
    await unwrapSdkResult(runtime.client.session.promptAsync(input));
    return { synchronous: false };
  }

  if (typeof runtime.client.session.prompt === 'function') {
    const assistantMessage = await unwrapSdkResult<RuntimeMessage>(runtime.client.session.prompt(input));
    return { assistantMessage, synchronous: true };
  }

  await unwrapSdkResult(runtime.client.session.promptAsync(input));
  return { synchronous: false };
}

function shouldUseRuntimeGeneratedMessageId(runtime: AgentRuntime): boolean {
  return (runtime.managed === true || runtime.managed === false)
    && typeof runtime.client.session.promptAsync === 'function';
}

function reconcileSynchronousPromptMessage(runtime: AgentRuntime, turnId: string, assistantMessage?: RuntimeMessage): void {
  const assistantId = String(assistantMessage?.info?.id || '').trim();
  const userMessageId = String(assistantMessage?.info?.parentID || '').trim();

  if (userMessageId) {
    runtime.currentUserMessageId = userMessageId;
    runtime.messageIdByTurnId.set(turnId, userMessageId);
    runtime.messageRoleById.set(userMessageId, 'user');
  }

  if (assistantId) {
    runtime.currentAssistantMessageIds.add(assistantId);
    runtime.messageRoleById.set(assistantId, 'assistant');
  }
}

async function unwrapSdkResult<T>(resultPromise: unknown | Promise<unknown>): Promise<T> {
  const result = await resultPromise;

  if (isRecord(result) && result.error) {
    throw result.error;
  }

  return (isRecord(result) && Object.prototype.hasOwnProperty.call(result, 'data') ? result.data : result) as T;
}

function normalizeSdkError(error: unknown): Error {
  const normalized = new Error(extractRuntimeError(error));
  normalized.statusCode = readRuntimeStatus(error) || 502;
  setPublicErrorCode(normalized, 'AGENT_RUNTIME_ERROR');
  return normalized;
}

export { createAgentRuntimeGateway };
