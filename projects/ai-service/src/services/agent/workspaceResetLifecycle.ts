import type {
  AgentRuntimeGateway,
  AgentSession,
  SessionStore,
} from '../../types.js';
import { setPublicErrorCode } from '../../utils/publicError.js';

export function createAgentWorkspaceResetLifecycle(input: {
  runtimeGateway: AgentRuntimeGateway;
  sessionStore: SessionStore;
}) {
  async function invalidateIdleSessions(workspaceId: string): Promise<void> {
    const sessions = input.sessionStore.listSessions({ workspaceId });
    if (sessions.some(isRunning)) {
      const error = new Error('Workspace still has active Agent sessions.');
      error.statusCode = 409;
      throw setPublicErrorCode(error, 'WORKSPACE_RESET_ACTIVE_AGENT');
    }

    const activeSessions = sessions.filter((session) => !session.deletedAt);
    const invalidatedAt = new Date().toISOString();
    const sessionsToInvalidate = activeSessions.filter((session) => !session.invalidatedAt);
    for (const session of sessionsToInvalidate) {
      input.sessionStore.updateSession(session.id, {
        archivedAt: session.archivedAt || invalidatedAt,
        invalidatedAt,
      });
    }
    await Promise.all(activeSessions.map((session) => (
      input.sessionStore.flushSessionPersistence(session.id)
    )));
    for (const session of activeSessions) {
      input.runtimeGateway.discardRuntime(session.id);
    }
  }

  return { invalidateIdleSessions };
}

function isRunning(session: AgentSession): boolean {
  return session.status === 'running' || Boolean(session.activeTurnId);
}
