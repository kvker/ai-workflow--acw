const path = require('node:path');
const {
  getBoundWorkspacePath,
  getWorkspacesRoot,
} = require('../../config/workspaceConfig');
import type { CreateAgentSessionRequest } from '../../contracts/index.js';
import { isRecord, type AgentSession, type AgentSessionInput, type OpaqueMetadata } from '../../types.js';

const CREATE_FIELD_NAMES = new Set<keyof CreateAgentSessionRequest>([
  'alias',
  'branch',
  'metadata',
  'persistDeltas',
  'workspaceId',
  'workspacePath',
]);

interface WorkspacePolicyOptions extends OpaqueMetadata {
  workspaceRoots?: string[];
  workspaceRoot?: string;
}

function assertWorkspaceSessionCreateInput(input: unknown = {}, options: WorkspacePolicyOptions = {}): AgentSessionInput {
  if (!isRecord(input) || Object.keys(input).some((field) => (
    !CREATE_FIELD_NAMES.has(field as keyof CreateAgentSessionRequest)
  ))) {
    throwInvalidWorkspaceSession();
  }
  if (input.persistDeltas !== undefined && typeof input.persistDeltas !== 'boolean') {
    throwInvalidWorkspaceSession();
  }

  const workspaceId = normalizeOpaqueId(input.workspaceId);
  const workspacePath = normalizePath(input.workspacePath);
  const normalized = {
    alias: normalizeText(input.alias),
    branch: normalizeText(input.branch),
    metadata: isRecord(input.metadata) ? input.metadata : {},
    persistDeltas: input.persistDeltas === false ? false : undefined,
    workspaceId,
    workspacePath,
    cwd: workspacePath,
  };

  if (!isWorkspaceSession(normalized, options)) throwInvalidWorkspaceSession();
  return normalized;
}

function isWorkspaceSession(session: unknown, options: WorkspacePolicyOptions = {}): session is AgentSession {
  if (!isRecord(session)) return false;
  const workspaceId = normalizeOpaqueId(session.workspaceId);
  const workspacePath = normalizePath(session.workspacePath || session.cwd);
  const roots = resolveWorkspaceRoots(options);

  return Boolean(workspaceId)
    && Boolean(workspacePath)
    && roots.some((root) => isPathInsideRoot(workspacePath, root))
    && !normalizeText(session.agentId);
}

function resolveWorkspaceRoots(options: WorkspacePolicyOptions = {}): string[] {
  const configuredRoots = Array.isArray(options.workspaceRoots)
    ? options.workspaceRoots
    : options.workspaceRoot
      ? [options.workspaceRoot]
      : [getBoundWorkspacePath(), getWorkspacesRoot()];
  return [...new Set(configuredRoots.map(normalizePath).filter(Boolean))];
}

function isPathInsideRoot(targetPath: unknown, rootPath: unknown): boolean {
  const target = normalizePath(targetPath);
  const root = normalizePath(rootPath);
  return Boolean(target && root) && (target === root || target.startsWith(`${root}${path.sep}`));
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

function throwInvalidWorkspaceSession(): never {
  const error = new Error('工作区会话参数无效。');
  error.statusCode = 400;
  throw error;
}

export {
  assertWorkspaceSessionCreateInput,
  isPathInsideRoot,
  isWorkspaceSession,
  resolveWorkspaceRoots,
};
