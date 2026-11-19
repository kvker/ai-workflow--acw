import fs from 'node:fs';
import path from 'node:path';

/**
 * 从根目录加载 .env。查找方式：FLOW_ENV_PATH 显式指定，否则从当前目录向上找
 * pnpm-workspace.yaml，读取其所在目录的 .env。
 * 只补充缺失变量，不覆盖进程环境。
 */
export function loadRootEnv(env: NodeJS.ProcessEnv = process.env): void {
  const explicit = String(env.FLOW_ENV_PATH || '').trim();
  const envPath = explicit || path.join(findRepositoryRoot(), '.env');
  let content = '';
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    return;
  }
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const normalized = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
    const separator = normalized.indexOf('=');
    if (separator <= 0) continue;
    const key = normalized.slice(0, separator).trim();
    let value = normalized.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && env[key] === undefined) env[key] = value;
  }
}

function findRepositoryRoot(): string {
  let current = process.cwd();
  for (let depth = 0; depth < 6; depth += 1) {
    if (fs.existsSync(path.join(current, 'pnpm-workspace.yaml'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return process.cwd();
}
