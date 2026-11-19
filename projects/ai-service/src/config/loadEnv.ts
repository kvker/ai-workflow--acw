const fs = require('node:fs') as typeof import('node:fs');
const path = require('node:path') as typeof import('node:path');
const { resolveServiceRoot } = require('./serviceRoot') as typeof import('./serviceRoot');

const serviceRoot = resolveServiceRoot(__dirname);

function loadEnv(envPath: string | undefined = resolveEnvPath()): void {
  if (!envPath || !fs.existsSync(envPath)) {
    return;
  }

  const content = fs.readFileSync(envPath, 'utf8');

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');

    if (separatorIndex === -1) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    const value = unquoteValue(trimmed.slice(separatorIndex + 1).trim());

    if (key && process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function resolveEnvPath(): string {
  return path.resolve(serviceRoot, '../../.env');
}

function unquoteValue(value: string): string {
  const first = value[0];
  const last = value[value.length - 1];

  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    return value.slice(1, -1);
  }

  return value;
}

export { loadEnv, resolveEnvPath };
