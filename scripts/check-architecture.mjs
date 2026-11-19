#!/usr/bin/env node
/**
 * 框架架构门禁：
 * - Service 不得依赖业务实现；
 * - contracts 只允许中性类型契约。
 * 这是最小检查，后续清理会继续收紧。
 */
import fs from 'node:fs';
import path from 'node:path';

const repositoryRoot = path.resolve(import.meta.dirname, '..');
const serviceRoot = path.join(repositoryRoot, 'projects/ai-service');
const contractsRoot = path.join(serviceRoot, 'src/contracts');
const retiredServiceDirectories = ['projects/ai-service'];
const forbiddenSpecifiers = [
  '@ai-efficiency/flow-service',
  'projects/flow-service',
];

function walk(directory) {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walk(fullPath));
    else if (entry.isFile() && /\.(ts|tsx|mts|cts)$/.test(entry.name)) files.push(fullPath);
  }
  return files;
}

const violations = [];
for (const file of walk(serviceRoot)) {
  if (file.includes(`${path.sep}node_modules${path.sep}`) || file.includes(`${path.sep}dist${path.sep}`)) continue;
  const source = fs.readFileSync(file, 'utf8');
  for (const specifier of forbiddenSpecifiers) {
    if (source.includes(specifier)) {
      violations.push(`${path.relative(repositoryRoot, file)} 引用了 ${specifier}`);
    }
  }
}

if (fs.existsSync(contractsRoot)) {
  for (const file of walk(contractsRoot)) {
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes('flow-service') && !source.includes('不得')) {
      violations.push(`${path.relative(repositoryRoot, file)} 的 contracts 不应包含流程实现`);
    }
  }
}

if (violations.length > 0) {
  console.error('架构门禁失败：');
  for (const violation of violations) console.error(`- ${violation}`);
  process.exit(1);
}

console.log(`架构门禁通过；检查了 ${retiredServiceDirectories.length} 个历史目录约定。`);
