const path = require('node:path');
import type { AgentSession } from '../../types.js';

function toWorkspaceRelativePath(session: AgentSession, targetPath: unknown): string {
  const workspaceRoot = getWorkspaceRoot(session);

  if (!workspaceRoot || !targetPath) {
    return String(targetPath || '');
  }

  const resolvedPath = path.resolve(String(targetPath));

  if (!isPathInsideWorkspace(workspaceRoot, resolvedPath)) {
    return String(targetPath);
  }

  const relativePath = path.relative(workspaceRoot, resolvedPath).replace(/\\/g, '/');

  return relativePath || '.';
}

function resolveWorkspaceVisiblePath(session: AgentSession, requestedPath: unknown): string {
  const rawPath = String(requestedPath || '').trim();

  if (!rawPath) {
    return '';
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(rawPath)) {
    return rawPath;
  }

  const workspaceRoot = getWorkspaceRoot(session);

  if (!workspaceRoot) {
    return rawPath;
  }

  const resolvedPath = path.isAbsolute(rawPath)
    ? path.resolve(rawPath)
    : path.resolve(workspaceRoot, rawPath);

  if (!isPathInsideWorkspace(workspaceRoot, resolvedPath)) {
    const error = new Error('文件路径必须位于当前会话工作区内。');
    error.statusCode = 400;
    throw error;
  }

  return resolvedPath;
}

function sanitizeWorkspacePaths(session: AgentSession, value: unknown, key?: string): unknown {
  if (typeof value === 'string') {
    return sanitizeWorkspacePathString(session, value, key);
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeWorkspacePaths(session, entry, key));
  }

  if (!value || typeof value !== 'object') {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([entryKey, entryValue]) => [
      entryKey,
      sanitizeWorkspacePaths(session, entryValue, entryKey),
    ]),
  );
}

function sanitizeWorkspacePathString(session: AgentSession, text: string, key?: string): string {
  if (isPathLikeKey(key) && isAbsoluteWorkspacePath(session, text)) {
    return toWorkspaceRelativePath(session, text);
  }

  return sanitizeWorkspacePathText(session, text);
}

function sanitizeWorkspacePathText(session: AgentSession, text: string): string {
  const workspaceRoot = getWorkspaceRoot(session);
  const rawText = String(text || '');

  if (!workspaceRoot || !rawText.includes(workspaceRoot)) {
    return rawText;
  }

  return rawText.replace(getWorkspacePathRegex(workspaceRoot), (match) => {
    const relativePath = toWorkspaceRelativePath(session, match);

    return relativePath || '.';
  });
}

function getWorkspaceRoot(session: AgentSession): string {
  return session?.cwd ? path.resolve(session.cwd) : '';
}

function isPathInsideWorkspace(workspaceRoot: string, targetPath: string): boolean {
  return targetPath === workspaceRoot || targetPath.startsWith(`${workspaceRoot}${path.sep}`);
}

function isAbsoluteWorkspacePath(session: AgentSession, targetPath: string): boolean {
  const workspaceRoot = getWorkspaceRoot(session);

  return Boolean(workspaceRoot && path.isAbsolute(targetPath) && isPathInsideWorkspace(workspaceRoot, path.resolve(targetPath)));
}

function isPathLikeKey(key: unknown): boolean {
  return ['path', 'filePath'].includes(String(key || ''));
}

function getWorkspacePathRegex(workspaceRoot: string): RegExp {
  const escapedRoot = escapeRegExp(workspaceRoot);
  const separator = escapeRegExp(path.sep);

  return new RegExp(`${escapedRoot}(?:${separator}[^\\s"'<>\\])}，。；;：:]+)*`, 'g');
}

function escapeRegExp(value: string): string {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export {
  resolveWorkspaceVisiblePath,
  sanitizeWorkspacePaths,
  toWorkspaceRelativePath,
};
