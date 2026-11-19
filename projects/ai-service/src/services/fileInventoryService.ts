const fs = require('node:fs/promises');
const path = require('node:path');
const {
  assertExistingPathInsideRoot,
  pathExists,
  resolveRelativePath,
  throwPathError,
} = require('./localPathService');
import { isNodeError } from '../types.js';

async function listDirectoryInventory(rootPath: string, { roots }: { roots?: unknown } = {}) {
  await assertDirectory(rootPath, 'Inventory root does not exist.');
  if (roots !== undefined && !Array.isArray(roots)) throwPathError('roots must be an array.');
  if (Array.isArray(roots) && roots.some((root) => typeof root !== 'string')) {
    throwPathError('roots entries must be strings.');
  }
  const requestedRoots = Array.isArray(roots) && roots.length > 0 ? roots : [''];
  const directories = new Set<string>();

  for (const requestedRoot of requestedRoots) {
    const { relativePath, resolvedPath } = resolveRelativePath(rootPath, requestedRoot, {
      allowRoot: true,
      label: 'roots entry',
    });
    if (!await pathExists(resolvedPath)) continue;

    const realPath = await assertExistingPathInsideRoot(rootPath, resolvedPath, 'roots entry');
    await assertDirectory(realPath, 'roots entry must point to a directory.');
    if (relativePath) directories.add(relativePath);
    await collectDirectories(rootPath, realPath, directories);
  }

  return { directories: [...directories].sort((left, right) => left.localeCompare(right)) };
}

async function collectDirectories(rootPath: string, currentPath: string, directories: Set<string>): Promise<void> {
  const entries = await fs.readdir(currentPath, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const childPath = path.join(currentPath, entry.name);
    const realChildPath = await assertExistingPathInsideRoot(rootPath, childPath, 'directory');
    directories.add(path.relative(await fs.realpath(rootPath), realChildPath).split(path.sep).join('/'));
    await collectDirectories(rootPath, realChildPath, directories);
  }
}

async function assertDirectory(targetPath: string, message: string): Promise<void> {
  try {
    if ((await fs.stat(targetPath)).isDirectory()) return;
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
  }
  throwPathError(message);
}

export { listDirectoryInventory };
