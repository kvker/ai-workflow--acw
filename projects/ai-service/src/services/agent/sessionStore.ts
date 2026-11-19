import crypto from 'node:crypto';
import path from 'node:path';
import {
  appendSessionEvents,
  cleanupSessionStorageLeftovers,
  deleteSessionDirectory,
  readSessionEvents,
  readPersistedSessions,
  writeSessionMeta,
} from './sessionFileStorage.js';
import { createSessionPruner } from './sessionRetention.js';
import { projectAgentEvent } from './agentEventContract.js';
import { projectAgentMetadata, projectAgentSession } from './agentSessionSchema.js';
import { normalizePersistedSession } from './legacySessionCompatibility.js';
import { createSessionPersistenceTracker } from './sessionPersistenceTracker.js';
import { getEventCursor, paginateHistoryEvents } from './sessionHistoryPagination.js';
import { isSupportedSession } from './sessionPolicy.js';
import type {
  AgentEvent,
  AgentSession,
  AgentSessionInput,
  AgentSessionPatch,
  OpaqueMetadata,
  SessionStore,
  SessionSubscriber,
  SubscriberErrorReporter,
} from '../../types.js';

interface SessionPersistence {
  appendSessionEvents(sessionId: string, events: AgentEvent[]): PromiseLike<unknown>;
  deleteSession(sessionId: string): PromiseLike<unknown>;
  readSessionEvents(sessionId: string): Promise<AgentEvent[]>;
  readPersistedSessions(): Promise<unknown[]>;
  writeSessionMeta(session: AgentSession): PromiseLike<unknown>;
}

interface SessionStoreOptions extends Partial<SessionPersistence> {
  workspaceRoots?: string[];
}

interface HydrateOptions extends OpaqueMetadata {
  readPersistedSessions?: () => Promise<unknown[]>;
  workspaceRoots?: string[];
}

function createSessionStore(options: SessionStoreOptions = {}): SessionStore {
const defaultWorkspaceRoots = options.workspaceRoots;
const persistence: SessionPersistence = {
  appendSessionEvents: options.appendSessionEvents || appendSessionEvents,
  deleteSession: options.deleteSession || deleteSessionDirectory,
  readSessionEvents: options.readSessionEvents || readSessionEvents,
  readPersistedSessions: options.readPersistedSessions || readPersistedSessions,
  writeSessionMeta: options.writeSessionMeta || writeSessionMeta,
};
const sessions = new Map<string, AgentSession>();
const subscribers = new Map<string, Set<SessionSubscriber>>();
const persistenceTracker = createSessionPersistenceTracker();
let activeWorkspaceRoots: string[] | undefined = defaultWorkspaceRoots;
let subscriberErrorReporter: SubscriberErrorReporter = defaultSubscriberErrorReporter;
const sessionPruner = createSessionPruner({ sessions, subscribers, persistence, cleanupLeftovers: cleanupSessionStorageLeftovers });

async function hydrateSessions(hydrateOptions: HydrateOptions = {}): Promise<number> {
  const loadPersistedSessions = hydrateOptions.readPersistedSessions || persistence.readPersistedSessions;
  activeWorkspaceRoots = Array.isArray(hydrateOptions.workspaceRoots)
    ? hydrateOptions.workspaceRoots
    : defaultWorkspaceRoots;
  const persistedSessions = await loadPersistedSessions();
  const projectedSessions = persistedSessions
    .map(normalizePersistedSession)
    .map((session) => projectAgentSession(session))
    .filter((session): session is AgentSession => Boolean(session?.id));

  sessions.clear();

  for (const projectedSession of projectedSessions) {
    if (!isSupportedSession(projectedSession, { workspaceRoots: activeWorkspaceRoots })) {
      continue;
    }
    sessions.set(projectedSession.id, {
      ...projectedSession,
      activeTurnId: undefined,
      status: 'idle',
      events: Array.isArray(projectedSession.events) ? projectedSession.events : [],
    });
  }

  return sessions.size;
}

function createSession(input: AgentSessionInput): AgentSession {
  const now = new Date().toISOString();
  const normalizedInput = input || {};
  if (!isCurrentSupportedSession(normalizedInput)) {
    const error = new Error('仅允许保存受支持的 Agent 会话。');
    error.statusCode = 400;
    throw error;
  }

  const session = projectAgentSession({
    ...normalizedInput,
    schemaVersion: 2,
    id: makeId('session'),
    workspaceId: normalizedInput.workspaceId,
    workspacePath: normalizedInput.workspacePath || normalizedInput.cwd,
    cwd: normalizedInput.workspacePath || normalizedInput.cwd,
    branch: normalizedInput.branch || '',
    model: normalizedInput.model,
    status: 'idle',
    events: [],
    createdAt: now,
    updatedAt: now,
    metadata: projectAgentMetadata(normalizedInput.metadata),
  });
  if (!session) throw new TypeError('Agent 会话投影失败。');
  const startedEvent = createEvent({
    type: 'session.started',
    sessionId: session.id,
  });

  session.events.push(startedEvent);
  session.updatedAt = startedEvent.createdAt;
  sessions.set(session.id, session);

  queuePersistence(session.id, persistence.writeSessionMeta(session), '保存 Agent 会话元数据失败。');
  queuePersistence(session.id, persistence.appendSessionEvents(session.id, [startedEvent]), '保存 Agent 会话事件失败。');

  return session;
}

const DELTA_EVENT_TYPES = new Set(['message.delta', 'reasoning.delta']);

function isDeltaEvent(event: { type?: unknown }): boolean {
  return typeof event.type === 'string' && DELTA_EVENT_TYPES.has(event.type);
}

function appendEvents(sessionId: string, events: AgentEvent[]): AgentEvent[] {
  const session = requireSession(sessionId);
  const normalizedEvents = Array.isArray(events) ? events : [];
  const retainedEvents = session.persistDeltas === false
    ? normalizedEvents.filter((event) => !isDeltaEvent(event))
    : normalizedEvents;
  const appendedEvents = retainedEvents
    .map(projectAgentEvent)
    .filter((event): event is AgentEvent => Boolean(event))
    .map(createEvent);

  if (!appendedEvents.length) {
    return [];
  }

  session.events.push(...appendedEvents);
  session.updatedAt = appendedEvents[appendedEvents.length - 1].createdAt;

  for (const event of appendedEvents) {
    publishEvent(sessionId, event);
  }

  queuePersistence(sessionId, persistence.appendSessionEvents(sessionId, appendedEvents), '保存 Agent 会话事件失败。');

  return appendedEvents;
}

function getSession(sessionId: string): AgentSession | null {
  const session = sessions.get(sessionId);
  return session && isCurrentSupportedSession(session) ? session : null;
}

function listSessions(filter: OpaqueMetadata = {}): AgentSession[] {
  return Array.from(sessions.values()).filter((session) => {
    if (!isCurrentSupportedSession(session)) {
      return false;
    }

    const deleted = Boolean(session.deletedAt);

    if (filter.deletedOnly && !deleted) {
      return false;
    }

    if (!filter.includeDeleted && deleted) {
      return false;
    }

    if (filter.workspaceId && session.workspaceId !== filter.workspaceId) {
      return false;
    }

    return true;
  });
}

function updateSession(sessionId: string, patch: AgentSessionPatch): AgentSession {
  const session = requireSession(sessionId);
  const normalizedPatch = {
    ...(patch || {}),
    ...(Object.prototype.hasOwnProperty.call(patch || {}, 'metadata')
      ? { metadata: projectAgentMetadata(patch.metadata) }
      : {}),
  };
  const nextSession = { ...session, ...normalizedPatch };

  if (!isCurrentSupportedSession(nextSession)) {
    const error = new Error('仅允许保存受支持的 Agent 会话。');
    error.statusCode = 400;
    throw error;
  }

  Object.assign(session, normalizedPatch, { updatedAt: new Date().toISOString() });
  queuePersistence(sessionId, persistence.writeSessionMeta(session), '保存 Agent 会话元数据失败。');

  return session;
}

function rebindWorkspaceSessions(input: OpaqueMetadata = {}): {
  migratedSessionIds: string[];
  workspaceId: string;
} {
  const fromWorkspaceIds = new Set((Array.isArray(input.fromWorkspaceIds) ? input.fromWorkspaceIds : [])
    .map(normalizeOpaqueId)
    .filter(Boolean));
  const toWorkspaceId = normalizeOpaqueId(input.toWorkspaceId);
  const workspacePath = normalizePath(input.workspacePath);
  const retrySessionIds = new Set((Array.isArray(input.retrySessionIds) ? input.retrySessionIds : [])
    .map((sessionId) => String(sessionId ?? '').trim())
    .filter(Boolean));

  if (!fromWorkspaceIds.size || !toWorkspaceId || !workspacePath) {
    const error = new Error('fromWorkspaceIds、toWorkspaceId 和 workspacePath 均不能为空。');
    error.statusCode = 400;
    throw error;
  }

  const matchedSessions = [...sessions.values()].filter((session) => (
    normalizePath(session.workspacePath || session.cwd) === workspacePath
    && !session.invalidatedAt
    && (
      (session.workspaceId !== toWorkspaceId && fromWorkspaceIds.has(session.workspaceId))
      || (retrySessionIds.has(session.id) && session.workspaceId === toWorkspaceId)
    )
  ));
  if (matchedSessions.some((session) => session.status === 'running' || session.activeTurnId)) {
    const error = new Error('运行中的会话不能迁移工作区。');
    error.statusCode = 409;
    throw error;
  }

  const migratedSessionIds: string[] = [];
  for (const session of matchedSessions) {
    Object.assign(session, {
      workspaceId: toWorkspaceId,
      workspacePath,
      cwd: workspacePath,
      updatedAt: new Date().toISOString(),
    });
    migratedSessionIds.push(session.id);
    queuePersistence(session.id, persistence.writeSessionMeta(session), '保存 Agent 会话元数据失败。');
  }

  return { migratedSessionIds, workspaceId: toWorkspaceId };
}

function deleteSession(sessionId: string): AgentSession {
  const session = requireSession(sessionId);

  if (session.status === 'running' || session.activeTurnId) {
    const error = new Error('当前会话仍在处理中，不能删除。');
    error.statusCode = 409;
    throw error;
  }

  Object.assign(session, {
    deletedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  subscribers.delete(sessionId);
  queuePersistence(sessionId, persistence.writeSessionMeta(session), '保存 Agent 会话元数据失败。');

  return session;
}

function appendEvent(sessionId: string, event: AgentEvent): AgentEvent {
  const session = requireSession(sessionId);
  const projectedEvent = projectAgentEvent(event);
  if (!projectedEvent) {
    throw new TypeError('不能写入未知 Agent 事件。');
  }
  const eventWithMeta = createEvent(projectedEvent);
  if (session.persistDeltas === false && isDeltaEvent(eventWithMeta)) {
    return eventWithMeta;
  }

  session.events.push(eventWithMeta);
  session.updatedAt = eventWithMeta.createdAt;
  publishEvent(sessionId, eventWithMeta);
  queuePersistence(sessionId, persistence.appendSessionEvents(sessionId, [eventWithMeta]), '保存 Agent 会话事件失败。');

  return eventWithMeta;
}

async function getEvents(sessionId: string): Promise<AgentEvent[]> {
  const session = requireSession(sessionId);
  const persistedEvents = await persistence.readSessionEvents(sessionId);

  if (!session.events.length) {
    return persistedEvents;
  }

  const seenEventIds = new Set(persistedEvents.map(getEventCursor).filter(Boolean));
  const runtimeEvents = session.events.filter((event) => !seenEventIds.has(getEventCursor(event)));

  return [...persistedEvents, ...runtimeEvents];
}

async function getEventsPage(sessionId: string, options: OpaqueMetadata = {}) {
  requireSession(sessionId);
  const events = await getEvents(sessionId);
  return paginateHistoryEvents(events, options);
}

function subscribeEvents(sessionId: string, subscriber: SessionSubscriber): () => void {
  requireSession(sessionId);

  const sessionSubscribers = subscribers.get(sessionId) || new Set();
  sessionSubscribers.add(subscriber);
  subscribers.set(sessionId, sessionSubscribers);

  return () => {
    sessionSubscribers.delete(subscriber);

    if (!sessionSubscribers.size) {
      subscribers.delete(sessionId);
    }
  };
}

function requireSession(sessionId: string): AgentSession {
  const session = getSession(sessionId);

  if (!session) {
    const error = new Error('会话不存在。');
    error.statusCode = 404;
    throw error;
  }

  return session;
}

function createEvent(event: AgentEvent): AgentEvent {
  return {
    id: makeId('event'),
    createdAt: new Date().toISOString(),
    ...event,
  };
}

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

function publishEvent(sessionId: string, event: AgentEvent): void {
  const sessionSubscribers = subscribers.get(sessionId);

  if (!sessionSubscribers) {
    return;
  }

  for (const subscriber of sessionSubscribers) {
    try {
      Promise.resolve(subscriber(event)).catch((error) => {
        reportSubscriberError(error, sessionId, event, subscriber);
      });
    } catch (error) {
      reportSubscriberError(error, sessionId, event, subscriber);
    }
  }
}

function reportSubscriberError(
  error: unknown,
  sessionId: string,
  event: AgentEvent,
  subscriber: SessionSubscriber,
): void {
  try {
    subscriberErrorReporter(error, { event, sessionId, subscriber });
  } catch (reporterError) {
    defaultSubscriberErrorReporter(reporterError, { event, sessionId, subscriber });
  }
}

function defaultSubscriberErrorReporter(
  error: unknown,
  context: { event: AgentEvent; sessionId: string; subscriber: SessionSubscriber },
): void {
  console.error('Agent 会话事件订阅者处理失败。', { error, sessionId: context.sessionId });
}

function setSubscriberErrorReporter(reporter?: SubscriberErrorReporter): () => void {
  const previousReporter = subscriberErrorReporter;
  subscriberErrorReporter = typeof reporter === 'function' ? reporter : defaultSubscriberErrorReporter;
  return () => {
    subscriberErrorReporter = previousReporter;
  };
}

function resetSessionStore(): void {
  sessions.clear();
  subscribers.clear();
  persistenceTracker.reset();
  activeWorkspaceRoots = defaultWorkspaceRoots;
  subscriberErrorReporter = defaultSubscriberErrorReporter;
}

async function dispose(): Promise<void> {
  const results = await Promise.allSettled(Array.from(sessions.keys(), (sessionId) => (
    flushSessionPersistence(sessionId)
  )));
  resetSessionStore();
  const errors = results.filter((result) => result.status === 'rejected').map((result) => result.reason);

  if (errors.length) {
    const [firstError, ...cleanupErrors] = errors;
    if (cleanupErrors.length && firstError instanceof Error) firstError.cleanupErrors = cleanupErrors;
    throw firstError;
  }
}

function queuePersistence(sessionId: string, promise: PromiseLike<unknown>, message: string): void {
  persistenceTracker.queue(sessionId, promise, message);
}

function flushSessionPersistence(sessionId: string): Promise<void> {
  return persistenceTracker.flush(sessionId);
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeOpaqueId(value: unknown): string {
  const text = String(value ?? '');
  return text.trim() ? text : '';
}

function normalizePath(value: unknown): string {
  const text = normalizeText(value);
  return text ? path.resolve(text) : '';
}

function isCurrentSupportedSession(session: unknown): session is AgentSession {
  return isSupportedSession(session, { workspaceRoots: activeWorkspaceRoots });
}

return {
  appendEvent,
  appendEvents,
  createSession,
  deleteSession,
  dispose,
  flushSessionPersistence,
  getEvents,
  getEventsPage,
  getSession,
  hydrateSessions,
  listSessions,
  pruneSessions: sessionPruner.pruneSessions,
  purgeSession: sessionPruner.purgeSession,
  rebindWorkspaceSessions,
  resetSessionStore,
  setSubscriberErrorReporter,
  subscribeEvents,
  updateSession,
};
}

export { createSessionStore };
