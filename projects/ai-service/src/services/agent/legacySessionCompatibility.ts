const path = require('node:path');
const {
  PERSISTED_COMPATIBILITY_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD,
  STORED_SESSION_FIELDS,
} = require('./agentSessionSchema');
import { isRecord, type OpaqueMetadata } from '../../types.js';
const LEGACY_PERSISTED_FIELD_NAMES = new Set([
  'demandId',
  'ownerUserName',
  'scopeId',
  'scopeType',
]);
const LEGACY_MANAGED_METADATA_FIELDS = [
  'alias',
  'archivedAt',
  'deletedAt',
  'runtimeSessionId',
  'runtimeRecoveredAt',
  'forkType',
  'forkedAt',
  'forkedFromSessionId',
  'forkedFromTargetTurnId',
  'rollbackTurnCount',
  'forkedWhileSourceRunning',
  'forkStartFailed',
  'forkStartFailedMessage',
];
const LEGACY_PRESERVED_METADATA_FIELDS = [
  'deletedByUserName',
  'ownerUserNameUpdatedAt',
  'previousOwnerUserName',
];
const LEGACY_METADATA_FIELDS = new Set([
  ...LEGACY_MANAGED_METADATA_FIELDS,
  ...LEGACY_PRESERVED_METADATA_FIELDS,
]);
const CURRENT_PERSISTED_FIELD_NAMES = new Set([
  ...STORED_SESSION_FIELDS,
  'events',
  'metadata',
  PERSISTED_COMPATIBILITY_FIELD,
  PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD,
]);

function normalizePersistedSession(session: unknown): OpaqueMetadata | null {
  if (!isRecord(session)) return null;
  const legacyDemandId = normalizeText(session.demandId);
  const legacyScopeId = normalizeText(session.scopeId);
  const workspaceId = normalizeOpaqueId(session.workspaceId)
    || (legacyDemandId ? `demand:${legacyDemandId}` : legacyScopeId);
  const workspacePath = normalizePath(session.workspacePath || session.cwd);
  const genericSession = Object.fromEntries(Object.entries(session)
    .filter(([field]) => !LEGACY_PERSISTED_FIELD_NAMES.has(field)
      && field !== PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD));
  const legacyMetadata = isRecord(session.metadata) ? session.metadata : {};
  const shouldMigrateLegacyMetadata = Number(session.schemaVersion || 0) < 2;
  const markedPersistedMetadataFields = new Set(Array.isArray(session[PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD])
    ? session[PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD].filter((field): field is string => typeof field === 'string')
    : []);
  const persistedMetadataFields = shouldMigrateLegacyMetadata
    ? LEGACY_PRESERVED_METADATA_FIELDS
    : [...markedPersistedMetadataFields];
  const managedFields = shouldMigrateLegacyMetadata
    ? Object.fromEntries(LEGACY_MANAGED_METADATA_FIELDS
        .filter((field) => session[field] !== undefined || legacyMetadata[field] !== undefined)
        .map((field) => [field, session[field] ?? legacyMetadata[field]]))
    : {};
  const metadata = shouldMigrateLegacyMetadata
    ? Object.fromEntries(Object.entries(legacyMetadata)
        .filter(([field]) => !LEGACY_METADATA_FIELDS.has(field)))
    : Object.fromEntries(Object.entries(legacyMetadata)
        .filter(([field]) => !markedPersistedMetadataFields.has(field)));
  const persistedCompatibility = isRecord(session[PERSISTED_COMPATIBILITY_FIELD])
    ? session[PERSISTED_COMPATIBILITY_FIELD]
    : Object.fromEntries(Object.entries(session)
        .filter(([field]) => !CURRENT_PERSISTED_FIELD_NAMES.has(field)));
  const persistedMetadataCompatibility = Object.fromEntries(persistedMetadataFields
    .filter((field) => legacyMetadata[field] !== undefined)
    .map((field) => [field, legacyMetadata[field]]));

  return {
    ...genericSession,
    ...managedFields,
    schemaVersion: 2,
    workspaceId,
    workspacePath,
    cwd: workspacePath,
    metadata,
    [PERSISTED_COMPATIBILITY_FIELD]: {
      ...persistedCompatibility,
      ...(Object.keys(persistedMetadataCompatibility).length
        ? { [PERSISTED_COMPATIBILITY_METADATA_FIELD]: persistedMetadataCompatibility }
        : {}),
    },
  };
}

function normalizePath(value: unknown): string {
  const text = normalizeText(value);
  return text ? path.resolve(text) : '';
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeOpaqueId(value: unknown): string {
  const text = String(value ?? '');
  return text.trim() ? text : '';
}

export {
  normalizePersistedSession,
};
