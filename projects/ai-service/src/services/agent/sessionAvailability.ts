import type { AgentSession, OpaqueMetadata } from '../../types.js';
import { setPublicErrorCode } from '../../utils/publicError.js';

export function assertSessionIsActive(session: AgentSession): void {
  if (session.invalidatedAt) {
    const error = new Error('该会话所属工作区已重建，不能继续操作。');
    error.statusCode = 409;
    setPublicErrorCode(error, 'AGENT_SESSION_WORKSPACE_INVALIDATED');
    throw error;
  }
  if (!session.archivedAt) return;

  const error = new Error('该会话已归档，请先恢复后再操作。');
  error.statusCode = 409;
  setPublicErrorCode(error, 'AGENT_SESSION_ARCHIVED');
  throw error;
}

export function resolveRebindWorkspaceIds(input: OpaqueMetadata): string[] {
  const values = [
    ...(Array.isArray(input.fromWorkspaceIds) ? input.fromWorkspaceIds : []),
    input.toWorkspaceId,
  ];
  return values.map((value) => String(value ?? '')).filter((value) => value.trim());
}
