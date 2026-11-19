const PERSISTED_COMPATIBILITY_FIELD = '__persistedCompatibility';
const PERSISTED_COMPATIBILITY_METADATA_FIELD = '__persistedMetadata';
const PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD = '__persistedMetadataKeys';
const STORED_SESSION_FIELDS = [
  'schemaVersion', 'id', 'workspaceId', 'workspacePath', 'cwd', 'branch', 'persistDeltas',
  'model', 'status', 'activeTurnId', 'alias', 'archivedAt', 'invalidatedAt', 'deletedAt',
  'runtimeSessionId', 'runtimeRecoveredAt',
  'forkType', 'forkedAt', 'forkedFromSessionId', 'forkedFromTargetTurnId',
  'rollbackTurnCount', 'forkedWhileSourceRunning', 'forkStartFailed',
  'forkStartFailedMessage', 'createdAt', 'updatedAt',
];
const PUBLIC_SESSION_FIELDS = [
  'id', 'workspaceId', 'workspacePath', 'branch',
  'model', 'status', 'activeTurnId', 'alias', 'archivedAt', 'createdAt', 'updatedAt',
];
import type { AgentSessionResponse } from '../../contracts/index.js';
import { isRecord, type AgentSession, type OpaqueMetadata } from '../../types.js';

function projectAgentMetadata(metadata: unknown): OpaqueMetadata {
  if (!isRecord(metadata)) return {};
  return Object.fromEntries(Object.entries(metadata)
    .filter(([, value]) => value !== undefined));
}

function projectAgentSession(session: unknown, { includeEvents = true }: { includeEvents?: boolean } = {}): AgentSession | null {
  if (!isRecord(session)) return null;
  const projected = projectFields(session, STORED_SESSION_FIELDS);
  projected.metadata = projectAgentMetadata(session.metadata);
  if (includeEvents) projected.events = Array.isArray(session.events) ? session.events : [];
  if (isRecord(session[PERSISTED_COMPATIBILITY_FIELD])) {
    projected[PERSISTED_COMPATIBILITY_FIELD] = { ...session[PERSISTED_COMPATIBILITY_FIELD] };
  }
  return projected as unknown as AgentSession;
}

function projectPublicAgentSession(session: AgentSession): AgentSessionResponse;
function projectPublicAgentSession(session: unknown): OpaqueMetadata | null;
function projectPublicAgentSession(session: unknown): AgentSessionResponse | OpaqueMetadata | null {
  if (!isRecord(session)) return null;
  const workspacePath = session.workspacePath || session.cwd;
  return {
    ...projectFields({ ...session, workspacePath }, PUBLIC_SESSION_FIELDS),
    metadata: projectAgentMetadata(session.metadata),
  };
}

function projectFields(value: OpaqueMetadata, fields: readonly string[]): OpaqueMetadata {
  return Object.fromEntries(fields
    .filter((key) => value[key] !== undefined)
    .map((key) => [key, value[key]]));
}

export {
  PERSISTED_COMPATIBILITY_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD,
  STORED_SESSION_FIELDS,
  projectAgentMetadata,
  projectAgentSession,
  projectPublicAgentSession,
};
