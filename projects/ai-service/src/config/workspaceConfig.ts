const path = require('node:path') as typeof import('node:path');
const { resolveServiceRoot } = require('./serviceRoot') as typeof import('./serviceRoot');

const SERVICE_ROOT_DIR = resolveServiceRoot(__dirname);
const PROJECT_ROOT_DIR = path.resolve(SERVICE_ROOT_DIR, '../..');

function getWorkspaceRoot(): string {
  return getBoundWorkspacePath() || getWorkspacesRoot();
}

function getWorkspacesRoot(): string {
  return resolveConfiguredPath(process.env.WORKSPACES_ROOT_DIR)
    || path.join(PROJECT_ROOT_DIR, 'workspaces');
}

function getBoundWorkspacePath(): string | null {
  return resolveConfiguredPath(process.env.WORKSPACE_ROOT_DIR);
}

function resolveConfiguredPath(value: unknown): string | null {
  const configuredPath = String(value || '').trim();
  if (!configuredPath) return null;
  return path.isAbsolute(configuredPath)
    ? path.resolve(configuredPath)
    : path.resolve(SERVICE_ROOT_DIR, configuredPath);
}

export { getBoundWorkspacePath, getWorkspaceRoot, getWorkspacesRoot };
