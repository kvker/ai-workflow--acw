const { resolve: resolveWorkspacePath } = require('node:path');
const { getAgentConfig, getAgentServiceConfig } = require('../../config/agentConfig');
const { projectPublicAgentSession } = require('./agentSessionSchema');
const { sanitizeWorkspacePaths } = require('./pathVisibility');
const { readSessionFile: readValidatedSessionFile, saveClipboardFile: saveValidatedClipboardFile } = require('./sessionFiles');
const { cloneEventForFork, countUserTurnsFrom, findForkHistoryEndIndex, findTargetUserMessageIndex, isClientVisibleEvent, isForkHistoryEvent, normalizeSearchKeyword, sessionMatchesKeyword } = require('./sessionHistory');
const { prepareSessionCreateInput } = require('./sessionCreation');
const { createSessionOperationQueue } = require('./sessionOperationQueue');
const { assertSessionIsActive } = require('./sessionAvailability');
const { createAgentWorkspaceRebindLifecycle } = require('./workspaceRebindLifecycle');
const { isSupportedSession } = require('./sessionPolicy');
const { projectAgentEvent } = require('./agentEventContract');
const { listSuggestions: listAgentSuggestions } = require('./suggestions');
const { createWorkspaceOperationCoordinator } = require('../workspaceOperationCoordinator');
import {
  toServiceError,
  type AgentEvent,
  type AgentRuntimeGateway,
  type AgentService,
  type AgentSession,
  type OpaqueMetadata,
  type SessionStore,
  type SessionSubscriber,
} from '../../types.js';
import type { WorkspaceOperationCoordinator } from '../workspaceOperationCoordinator.js';
import type { AgentSessionResponse, CreateAgentSessionRequest } from '../../contracts/index.js';

interface AgentServiceOptions {
  runtimeGateway?: AgentRuntimeGateway;
  sessionStore?: SessionStore;
  workspaceOperations?: WorkspaceOperationCoordinator;
}

interface SessionFilter extends OpaqueMetadata {
  keyword?: unknown;
  workspaceId?: unknown;
}

interface EventPageOptions extends OpaqueMetadata {
  after?: unknown;
  before?: unknown;
  limit?: unknown;
}

interface TurnInput extends OpaqueMetadata {
  alias?: unknown;
  interruptRunning?: unknown;
  text?: unknown;
}

interface SessionMetadataInput extends OpaqueMetadata {
  alias?: unknown;
  archived?: unknown;
}

interface SuggestionInput extends OpaqueMetadata {
  sessionId?: unknown;
}

interface AgentServiceWithReset extends AgentService {
  resetSessionOperationQueues(): void;
}

function isAgentRuntimeLogEnabled() {
  return getAgentServiceConfig().runtimeLogEnabled;
}

function logAgentRuntime(...args: unknown[]): void {
  if (!isAgentRuntimeLogEnabled()) {
    return;
  }

  console.log(...args);
}

function createAgentService({
  sessionStore,
  runtimeGateway,
  workspaceOperations: injectedWorkspaceOperations,
}: AgentServiceOptions = {}): AgentServiceWithReset {
  if (!sessionStore || !runtimeGateway) {
    throw new TypeError('创建 Agent service 需要显式提供 session store 和 runtime gateway。');
  }
  const activeRuntimeGateway = runtimeGateway;
  const workspaceOperations = injectedWorkspaceOperations || createWorkspaceOperationCoordinator();
  const {
    appendEvents,
    createSession,
    deleteSession,
    flushSessionPersistence,
    getEvents,
    getEventsPage,
    getSession,
    listSessions,
    subscribeEvents,
    updateSession,
  } = sessionStore;
  const sessionOperationQueue = createSessionOperationQueue();
  const rebindAgentSessions = createAgentWorkspaceRebindLifecycle({
    runtimeGateway: activeRuntimeGateway,
    sessionStore,
    workspaceOperations,
  });

async function createAgentSession(input: CreateAgentSessionRequest): Promise<AgentSessionResponse> {
  const config = getAgentConfig();
  const normalizedInput = await prepareSessionCreateInput(input);
  return workspaceOperations.runActivities([normalizedInput.workspaceId, normalizedInput.workspacePath], async () => {

    const session = createSession({
      alias: normalizedInput.alias,
      workspaceId: normalizedInput.workspaceId,
      workspacePath: normalizedInput.workspacePath,
      cwd: normalizedInput.cwd,
      branch: normalizedInput.branch,
      model: config.defaultModel,
      metadata: normalizedInput.metadata,
      persistDeltas: normalizedInput.persistDeltas,
    });

    await flushSessionPersistence(session.id);
    return toSessionSummary(session);
  });
}

function listAgentSessions(filter: SessionFilter = {}): OpaqueMetadata {
  return {
    sessions: listSessions({
      workspaceId: filter.workspaceId,
    }).filter(isCurrentSupportedSession).map(toSessionSummary),
  };
}

async function searchAgentSessions(filter: SessionFilter = {}): Promise<OpaqueMetadata> {
  const keyword = normalizeSearchKeyword(filter.keyword);

  if (!keyword) {
    return { sessions: [] };
  }

  const candidates = listSessions({
    workspaceId: filter.workspaceId,
  }).filter(isCurrentSupportedSession);
  const matchedSessions: AgentSession[] = [];

  for (const session of candidates) {
    const metadataMatched = sessionMatchesKeyword(session, [], keyword);

    if (metadataMatched || sessionMatchesKeyword(session, await getEvents(session.id), keyword)) {
      matchedSessions.push(session);
    }
  }

  return {
    sessions: matchedSessions
      .sort((left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')))
      .map(toSessionSummary),
  };
}

async function listEvents(sessionId: string, options: EventPageOptions = {}): Promise<OpaqueMetadata> {
  const session = getSessionOrThrow(sessionId);
  const page = await getEventsPage(sessionId, {
    after: options.after,
    before: options.before,
    limit: options.limit || getAgentServiceConfig().sessionEventsPageSize,
  });

  return {
    session: toSessionSummary(session),
    events: page.events
      .filter(isClientVisibleEvent)
      .flatMap((event) => {
        const projected = projectAgentEvent(event);
        return projected ? [projected] : [];
      })
      .map((event) => sanitizeAgentEvent(session, event)),
    pagination: page.pagination,
  };
}

function streamEvents(sessionId: string, onEvent: SessionSubscriber): () => void {
  const session = getSessionOrThrow(sessionId);

  return subscribeEvents(sessionId, (event) => {
    if (!isClientVisibleEvent(event)) {
      return;
    }

    const projectedEvent = projectAgentEvent(event);
    if (projectedEvent) void onEvent(sanitizeAgentEvent(session, projectedEvent));
  });
}

async function startTurn(sessionId: string, input: TurnInput = {}): Promise<OpaqueMetadata> {
  const { interruptRunning, ...turnInput } = input || {};

  return runSessionWorkspaceActivity(sessionId, async () => {
    await runSessionOperation(sessionId, async () => {
    let session = getSessionOrThrow(sessionId);
    assertSessionIsActive(session);

    if (session.status === 'running' || session.activeTurnId) {
      if (interruptRunning) {
        await activeRuntimeGateway.interrupt(session);
      } else {
        const error = new Error('当前会话仍在处理中，暂时不能发起新提问。');
        error.statusCode = 409;
        throw error;
      }
    }

    session = applyDefaultModel(session);
    logAgentRuntime('[agent] start-turn', {
      sessionId: session.id,
      model: session.model,
    });
    await activeRuntimeGateway.startTurn(session, turnInput);
    await flushSessionPersistence(sessionId);
    });

    return listEvents(sessionId);
  });
}

async function forkTurn(sessionId: string, targetTurnId: string, input: TurnInput = {}): Promise<OpaqueMetadata> {
  return runSessionWorkspaceActivity(sessionId, () => (
    runSessionOperation(sessionId, () => forkTurnUnlocked(sessionId, targetTurnId, input))
  ));
}

async function forkTurnUnlocked(sessionId: string, targetTurnId: string, input: TurnInput = {}): Promise<OpaqueMetadata> {
  const sourceSession = getSessionOrThrow(sessionId);
  assertSessionIsActive(sourceSession);
  const text = String(input?.text || '').trim();
  const shouldStartTurn = Boolean(text);

  const sourceSessionRunning = sourceSession.status === 'running' || sourceSession.activeTurnId;

  if (sourceSessionRunning && shouldStartTurn) {
    const error = new Error('当前会话仍在处理中，暂时不能派生会话。');
    error.statusCode = 409;
    throw error;
  }

  const sourceEvents = await getEvents(sessionId);
  const targetIndex = findTargetUserMessageIndex(sourceEvents, targetTurnId);

  if (targetIndex < 0) {
    const error = new Error('未找到要派生的位置。');
    error.statusCode = 404;
    throw error;
  }

  const forkedAt = new Date().toISOString();
  const rollbackTurnCount = countUserTurnsFrom(sourceEvents, targetIndex);
  const historyEndIndex = findForkHistoryEndIndex(sourceEvents, targetIndex, targetTurnId);
  const rollbackTurnCountForFork = shouldStartTurn ? rollbackTurnCount : Math.max(0, rollbackTurnCount - 1);
  const forkedRuntime = await activeRuntimeGateway.forkRuntimeSession(sourceSession, {
    targetTurnId,
  });
  const sourceAlias = sourceSession.alias || '会话';
  const forkState = {
    runtimeSessionId: forkedRuntime.runtimeSessionId,
    alias: input?.alias ? String(input.alias).trim() : sourceAlias,
    forkType: 'conversation_branch',
    forkedAt,
    forkedFromSessionId: sourceSession.id,
    forkedFromTargetTurnId: targetTurnId,
    rollbackTurnCount: rollbackTurnCountForFork,
    forkedWhileSourceRunning: sourceSessionRunning,
  };
  const nextSession = createSession({
    ...forkState,
    workspaceId: sourceSession.workspaceId,
    workspacePath: sourceSession.workspacePath,
    cwd: sourceSession.cwd,
    branch: sourceSession.branch,
    model: sourceSession.model,
    metadata: sourceSession.metadata,
    persistDeltas: sourceSession.persistDeltas,
  });

  appendEvents(nextSession.id, sourceEvents
    .slice(0, historyEndIndex)
    .filter(isForkHistoryEvent)
    .map((event) => sanitizeAgentEvent(sourceSession, cloneEventForFork(event))));
  appendEvents(nextSession.id, [{
    type: 'session.forked',
    role: 'system',
    forkType: 'conversation_branch',
    sourceSessionId: sourceSession.id,
    sourceTurnId: targetTurnId,
    createdAt: forkedAt,
  }]);

  if (shouldStartTurn) {
    try {
      await startTurn(nextSession.id, input);
    } catch (error) {
      const serviceError = toServiceError(error);
      updateSession(nextSession.id, {
        status: 'idle',
        forkStartFailed: true,
        forkStartFailedMessage: serviceError.message,
      });
      await flushSessionPersistence(nextSession.id);
      throw serviceError;
    }
  }
  await flushSessionPersistence(nextSession.id);

  return listEvents(nextSession.id);
}

async function saveClipboardFile(sessionId: string, input: OpaqueMetadata): Promise<OpaqueMetadata> {
  return runSessionWorkspaceActivity(sessionId, async () => {
    const session = getSessionOrThrow(sessionId);
    assertSessionIsActive(session);
    await flushSessionPersistence(sessionId);
    const file = await saveValidatedClipboardFile(session, input);
    await flushSessionPersistence(sessionId);
    return file;
  });
}

async function readSessionFile(sessionId: string, input: OpaqueMetadata = {}) {
  return runSessionWorkspaceActivity(sessionId, () => {
    const session = getSessionOrThrow(sessionId);
    assertSessionIsActive(session);
    return readValidatedSessionFile(session, input);
  });
}

async function interrupt(sessionId: string): Promise<OpaqueMetadata> {
  return runSessionWorkspaceActivity(sessionId, async () => {
    await runSessionOperation(sessionId, async () => {
      const session = getSessionOrThrow(sessionId);
      assertSessionIsActive(session);
      await activeRuntimeGateway.interrupt(session);
      await flushSessionPersistence(sessionId);
    });

    return listEvents(sessionId);
  });
}

async function listSuggestions(input: SuggestionInput = {}): Promise<OpaqueMetadata> {
  const sessionId = String(input.sessionId || '');
  return runSessionWorkspaceActivity(sessionId, () => {
    const session = getSessionOrThrow(sessionId);
    assertSessionIsActive(session);
    return listAgentSuggestions({
      cwd: session.cwd,
      globalSkillRoots: getAgentServiceConfig().globalSkillRoots,
    });
  });
}

async function updateSessionMetadata(
  sessionId: string,
  input: SessionMetadataInput = {},
): Promise<AgentSessionResponse> {
  if ('archived' in (input || {})) {
    return runSessionWorkspaceActivity(sessionId, () => (
      runSessionOperation(sessionId, async () => {
        const session = getSessionOrThrow(sessionId);
        const shouldArchive = Boolean(input.archived);
        if (session.invalidatedAt) assertSessionIsActive(session);

        if (shouldArchive && (session.status === 'running' || session.activeTurnId)) {
          const error = new Error('当前会话仍在处理中，不能归档。');
          error.statusCode = 409;
          throw error;
        }

        const updatedSession = updateSessionArchiveState(session, shouldArchive);
        await flushSessionPersistence(sessionId);
        if (shouldArchive) activeRuntimeGateway.discardRuntime(sessionId);
        return toSessionSummary(updatedSession);
      })
    ));
  }

  getSessionOrThrow(sessionId);

  const alias = String(input?.alias || '').trim();

  if (!alias) {
    const error = new Error('请输入会话名称。');
    error.statusCode = 400;
    throw error;
  }

  const updatedSession = updateSession(sessionId, {
    alias,
  });
  await flushSessionPersistence(sessionId);
  return toSessionSummary(updatedSession);
}

function updateSessionArchiveState(session: AgentSession, archived: boolean): AgentSession {
  return updateSession(session.id, {
    archivedAt: archived ? new Date().toISOString() : undefined,
  });
}

async function deleteAgentSession(sessionId: string): Promise<OpaqueMetadata> {
  return runSessionWorkspaceActivity(sessionId, () => (
    runSessionOperation(sessionId, async () => {
      getSessionOrThrow(sessionId);
      const deletedSession = deleteSession(sessionId);

      await flushSessionPersistence(sessionId);
      activeRuntimeGateway.discardRuntime(sessionId);

      return {
        success: true,
        sessionId: deletedSession.id,
      };
    })
  ));
}

function getSessionOrThrow(sessionId: unknown): AgentSession {
  const session = getSession(typeof sessionId === 'string' ? sessionId : '');

  if (!session || session.deletedAt || !isCurrentSupportedSession(session)) {
    const error = new Error('会话不存在。');
    error.statusCode = 404;
    throw error;
  }

  return session;
}

function applyDefaultModel(session: AgentSession): AgentSession {
  const defaultModel = getAgentConfig().defaultModel;
  if (!defaultModel || session.model === defaultModel) {
    return session;
  }
  return updateSession(session.id, { model: defaultModel });
}

function isCurrentSupportedSession(session: unknown): session is AgentSession {
  return isSupportedSession(session);
}

function runSessionOperation<T>(sessionId: string, operation: () => T | Promise<T>): Promise<T> {
  return sessionOperationQueue.run(sessionId, operation);
}

function runSessionWorkspaceActivity<T>(
  sessionId: string,
  operation: () => T | Promise<T>,
): Promise<T> {
  const session = getSessionOrThrow(sessionId);
  return workspaceOperations.runActivities([
    session.workspaceId,
    resolveWorkspacePath(session.workspacePath),
  ], operation);
}

function resetSessionOperationQueues(): void {
  sessionOperationQueue.reset();
}

function toSessionSummary(session: AgentSession): AgentSessionResponse {
  return projectPublicAgentSession(session);
}

function sanitizeAgentEvent(session: AgentSession, event: AgentEvent | OpaqueMetadata): AgentEvent {
  return sanitizeWorkspacePaths(session, event) as AgentEvent;
}

  return {
    createAgentSession,
    deleteAgentSession,
    forkTurn,
    interrupt,
    listAgentSessions,
    listEvents,
    listSuggestions,
    rebindAgentSessions,
    readSessionFile,
    resetSessionOperationQueues,
    saveClipboardFile,
    searchAgentSessions,
    startTurn,
    streamEvents,
    updateSessionMetadata,
  };
}

module.exports = { createAgentService, isAgentRuntimeLogEnabled };
