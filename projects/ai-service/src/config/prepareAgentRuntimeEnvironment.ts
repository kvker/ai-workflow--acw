const path = require('node:path') as typeof import('node:path');
const { resolveServiceRoot } = require('./serviceRoot') as typeof import('./serviceRoot');

interface RuntimeEnvironmentOptions {
  env?: NodeJS.ProcessEnv;
  serviceRoot?: string;
}

function prepareAgentRuntimeEnvironment({
  env = process.env,
  serviceRoot = resolveServiceRoot(__dirname),
}: RuntimeEnvironmentOptions = {}): string {
  const configuredBinDir = String(env.OPENCODE_BIN_DIR || '').trim();
  const binDir = configuredBinDir
    ? path.resolve(configuredBinDir)
    : path.join(serviceRoot, 'node_modules', '.bin');
  const currentPath = String(env.PATH || '');
  const pathEntries = currentPath.split(path.delimiter).filter(Boolean);

  if (!pathEntries.includes(binDir)) {
    env.PATH = [binDir, currentPath].filter(Boolean).join(path.delimiter);
  }

  const configuredConfig = String(env.OPENCODE_CONFIG || '').trim();
  env.OPENCODE_CONFIG = configuredConfig
    ? path.resolve(serviceRoot, configuredConfig)
    : path.join(serviceRoot, 'agent.runtime.json');

  return env.PATH || '';
}

export { prepareAgentRuntimeEnvironment };
