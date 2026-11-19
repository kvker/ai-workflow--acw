const fs = require('node:fs');
const path = require('node:path');

function getGlobalSkillRoots(configuredRoots: unknown): string[] {
  return uniquePaths(readPathList(configuredRoots)).filter((root) => fs.existsSync(root));
}

function readPathList(value: unknown): string[] {
  return String(value || '')
    .split(/[,\n;]/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => path.resolve(item));
}

function uniquePaths(paths: string[]): string[] {
  return [...new Set(paths.map((item) => path.resolve(item)))];
}

export { getGlobalSkillRoots };
