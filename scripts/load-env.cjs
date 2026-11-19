/**
 * 读取根 .env 并解析 PM2 日志目录。
 * 只服务部署配置，不修改 process.env，避免污染服务进程。
 */
const fs = require('node:fs');
const path = require('node:path');

const DEFAULT_LOG_DIR = '/opt/ai-efficiency';

function readEnvFile(envPath) {
  const result = {};
  let content = '';
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {
    return result;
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
    if (key) result[key] = value;
  }
  return result;
}

function resolveLogDirectory(processEnv = process.env, fileEnv = {}) {
  return String(processEnv.AI_EFFICIENCY_LOG_DIR || fileEnv.AI_EFFICIENCY_LOG_DIR || DEFAULT_LOG_DIR).trim()
    || DEFAULT_LOG_DIR;
}

module.exports = {
  DEFAULT_LOG_DIR,
  readEnvFile,
  resolveLogDirectory,
  resolveLogPath: (fileName, processEnv, fileEnv) => path.join(resolveLogDirectory(processEnv, fileEnv), fileName),
};
