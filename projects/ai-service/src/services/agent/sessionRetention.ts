import type {
  AgentSession,
  OpaqueMetadata,
  SessionRetentionOptions,
  SessionRetentionResult,
  SessionStore,
  SessionSubscriber,
} from '../../types.js';
import {
  getAgentSessionRetentionConfig,
  type AgentSessionRetentionConfig,
} from '../../config/agentConfig.js';

export interface RetentionSessionMeta {
  id: string;
  workspaceId: string;
  updatedAt: string;
}

export function selectExpiredSessionIds(
  sessions: readonly RetentionSessionMeta[],
  options: {
    retentionDays: number;
    keepPerWorkspace: number;
    nowMs: number;
    isActive?: (sessionId: string) => boolean;
  },
): string[] {
  const cutoff = options.nowMs - options.retentionDays * 24 * 60 * 60 * 1000;
  const keepPerWorkspace = Number.isFinite(options.keepPerWorkspace)
    ? Math.max(0, Math.trunc(options.keepPerWorkspace))
    : 1;
  const groups = new Map<string, RetentionSessionMeta[]>();

  for (const session of sessions) {
    if (!session?.id) continue;
    const key = String(session.workspaceId || '');
    const group = groups.get(key) || [];
    group.push(session);
    groups.set(key, group);
  }

  const expired: string[] = [];
  for (const group of groups.values()) {
    const sorted = [...group].sort((left, right) => (
      String(right.updatedAt || '').localeCompare(String(left.updatedAt || ''))
    ));
    for (const session of sorted.slice(keepPerWorkspace)) {
      if (options.isActive?.(session.id)) continue;
      const updatedAt = Date.parse(session.updatedAt);
      if (Number.isFinite(updatedAt) && updatedAt < cutoff) expired.push(session.id);
    }
  }
  return expired;
}

export function createSessionPruner(deps: {
  sessions: Map<string, AgentSession>;
  subscribers: Map<string, Set<SessionSubscriber>>;
  persistence: {
    readPersistedSessions: () => Promise<unknown[]>;
    deleteSession: (sessionId: string) => PromiseLike<unknown>;
  };
  cleanupLeftovers: () => Promise<void>;
}) {
  function isActive(sessionId: string): boolean {
    const session = deps.sessions.get(sessionId);
    return Boolean(session && (session.status === 'running' || session.activeTurnId));
  }

  async function purgeSession(sessionId: string): Promise<boolean> {
    const session = deps.sessions.get(sessionId);
    if (session && (session.status === 'running' || session.activeTurnId)) {
      const error = new Error('当前会话仍在处理中，不能删除。');
      error.statusCode = 409;
      throw error;
    }
    deps.sessions.delete(sessionId);
    deps.subscribers.delete(sessionId);
    await deps.persistence.deleteSession(sessionId);
    return true;
  }

  async function pruneSessions(options: SessionRetentionOptions): Promise<SessionRetentionResult> {
    if (!options.dryRun) await deps.cleanupLeftovers();
    const persisted = await deps.persistence.readPersistedSessions();
    const metas = persisted
      .map((session) => {
        const record = session as { id?: unknown; workspaceId?: unknown; updatedAt?: unknown; createdAt?: unknown };
        return {
          id: String(record.id || ''),
          workspaceId: String(record.workspaceId || ''),
          updatedAt: typeof record.updatedAt === 'string'
            ? record.updatedAt
            : (typeof record.createdAt === 'string' ? record.createdAt : ''),
        };
      })
      .filter((meta) => meta.id);

    const expiredSessionIds = selectExpiredSessionIds(metas, {
      retentionDays: options.retentionDays,
      keepPerWorkspace: options.keepPerWorkspace,
      nowMs: options.now ? options.now() : Date.now(),
      isActive,
    });

    if (options.dryRun) return { deleted: expiredSessionIds };

    const deleted: string[] = [];
    for (const sessionId of expiredSessionIds) {
      if (isActive(sessionId)) continue;
      deps.sessions.delete(sessionId);
      deps.subscribers.delete(sessionId);
      await deps.persistence.deleteSession(sessionId);
      deleted.push(sessionId);
    }

    return { deleted };
  }

  return { pruneSessions, purgeSession };
}

export interface SessionAdmin {
  cleanup(input?: OpaqueMetadata): Promise<OpaqueMetadata>;
  purge(sessionId: string): Promise<OpaqueMetadata>;
}

export function createSessionAdmin(
  store: Pick<SessionStore, 'pruneSessions' | 'purgeSession'>,
  config: AgentSessionRetentionConfig = getAgentSessionRetentionConfig(),
): SessionAdmin {
  async function cleanup(input: OpaqueMetadata = {}): Promise<OpaqueMetadata> {
    const retentionDays = normalizeInteger(input.retentionDays, config.retentionDays, 0);
    const keepPerWorkspace = normalizeInteger(input.keepPerWorkspace, config.keepPerWorkspace, 0);
    const dryRun = input.dryRun === true;
    const deleted = typeof store.pruneSessions === 'function'
      ? (await store.pruneSessions({ retentionDays, keepPerWorkspace, dryRun })).deleted
      : [];
    return { deleted, retentionDays, keepPerWorkspace, dryRun };
  }

  async function purge(sessionId: string): Promise<OpaqueMetadata> {
    const id = String(sessionId || '').trim();
    if (!id) {
      const error = new Error('缺少会话 ID。');
      error.statusCode = 400;
      throw error;
    }
    if (typeof store.purgeSession === 'function') await store.purgeSession(id);
    return { success: true, sessionId: id };
  }

  return { cleanup, purge };
}

function normalizeInteger(value: unknown, fallback: number, min: number): number {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
}

export interface SessionRetentionLogger {
  warn(message: string, details?: unknown): unknown;
}

export function createSessionRetention(options: {
  store: Pick<SessionStore, 'pruneSessions'>;
  config?: AgentSessionRetentionConfig;
  logger?: SessionRetentionLogger;
}) {
  const config = options.config || getAgentSessionRetentionConfig();
  const logger = options.logger || console;
  let timer: ReturnType<typeof setInterval> | null = null;
  let running = false;

  async function runOnce(): Promise<string[]> {
    if (!config.enabled || typeof options.store.pruneSessions !== 'function' || running) return [];
    running = true;
    try {
      const result = await options.store.pruneSessions({
        retentionDays: config.retentionDays,
        keepPerWorkspace: config.keepPerWorkspace,
      });
      if (result.deleted.length) {
        logger.warn(`Agent 会话回收完成：删除 ${result.deleted.length} 个超过 ${config.retentionDays} 天的空闲会话。`);
      }
      return result.deleted;
    } catch (error) {
      logger.warn('Agent 会话回收失败，已跳过本次。', error);
      return [];
    } finally {
      running = false;
    }
  }

  function start(): void {
    if (timer || !config.enabled) return;
    void runOnce();
    timer = setInterval(() => { void runOnce(); }, config.intervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  function stop(): void {
    if (!timer) return;
    clearInterval(timer);
    timer = null;
  }

  return { runOnce, start, stop };
}
