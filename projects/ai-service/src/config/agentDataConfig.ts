const path = require('node:path') as typeof import('node:path');
const { resolveServiceRoot } = require('./serviceRoot') as typeof import('./serviceRoot');

const SERVICE_ROOT_DIR = resolveServiceRoot(__dirname);
const DEFAULT_DATA_ROOT = path.join(SERVICE_ROOT_DIR, 'data');

interface AgentDataOptions {
  dataRoot?: string;
}

function getAgentDataRoot(options: AgentDataOptions = {}): string {
  const configuredRoot = String(options.dataRoot || process.env.AI_SERVICE_DATA_ROOT_DIR || '').trim();
  if (!configuredRoot) return DEFAULT_DATA_ROOT;
  return path.isAbsolute(configuredRoot)
    ? path.resolve(configuredRoot)
    : path.resolve(SERVICE_ROOT_DIR, configuredRoot);
}

function getAgentStorageRoots(options: AgentDataOptions = {}) {
  const dataRoot = getAgentDataRoot(options);
  return {
    dataRoot,
    sessionsRoot: path.join(dataRoot, 'agent', 'sessions'),
  };
}

export { getAgentDataRoot, getAgentStorageRoots };
