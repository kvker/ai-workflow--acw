import { resolve as normalizeWorkspacePath } from 'node:path';
import type {
  AgentRuntimeGateway,
  OpaqueMetadata,
  SessionStore,
} from '../../types.js';
import type { WorkspaceOperationCoordinator } from '../workspaceOperationCoordinator.js';
import { resolveRebindWorkspaceIds } from './sessionAvailability.js';

export function createAgentWorkspaceRebindLifecycle(input: {
  runtimeGateway: AgentRuntimeGateway;
  sessionStore: SessionStore;
  workspaceOperations: WorkspaceOperationCoordinator;
}) {
  const pendingRetries = new Map<string, string[]>();

  return async function rebindAgentSessions(request: OpaqueMetadata = {}): Promise<OpaqueMetadata> {
    const retryKey = createRetryKey(request);
    const retrySessionIds = pendingRetries.get(retryKey) || [];
    const rebindInput = retrySessionIds.length
      ? { ...request, retrySessionIds }
      : request;

    const gateKeys = [...resolveRebindWorkspaceIds(request)];
    const workspacePath = String(request.workspacePath || '').trim();
    if (workspacePath) gateKeys.push(normalizeWorkspacePath(workspacePath));

    return input.workspaceOperations.runActivities(gateKeys, async () => {
      const result = input.sessionStore.rebindWorkspaceSessions(rebindInput);
      if (result.migratedSessionIds.length) {
        pendingRetries.set(retryKey, result.migratedSessionIds);
      }
      result.migratedSessionIds.forEach((sessionId) => input.runtimeGateway.discardRuntime(sessionId));
      try {
        await Promise.all(result.migratedSessionIds.map((sessionId) => (
          input.sessionStore.flushSessionPersistence(sessionId)
        )));
      } catch (error) {
        throw error;
      }
      pendingRetries.delete(retryKey);
      return result;
    });
  };
}

function createRetryKey(input: OpaqueMetadata): string {
  const fromWorkspaceIds = Array.isArray(input.fromWorkspaceIds)
    ? input.fromWorkspaceIds.map((value) => String(value ?? '')).sort()
    : [];
  return JSON.stringify({
    fromWorkspaceIds,
    toWorkspaceId: String(input.toWorkspaceId ?? ''),
    workspacePath: String(input.workspacePath ?? '').trim()
      ? normalizeWorkspacePath(String(input.workspacePath))
      : '',
  });
}
