const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  assertExistingPathInsideRoot,
  assertWritablePathInsideRoot,
  pathExists,
  resolveRelativePath,
  throwPathError,
} = require('./localPathService');
import { isNodeError, isRecord } from '../types.js';

interface ResolvedRelativePath {
  relativePath: string;
  resolvedPath: string;
}

interface DirectoryCleanup extends ResolvedRelativePath {
  kind: 'directory';
  preserveFileNames: Set<string>;
}

interface PathsCleanup {
  kind: 'paths';
  targets: ResolvedRelativePath[];
}

type CleanupPlan = DirectoryCleanup | PathsCleanup;

interface CopyPlan {
  label: string;
  optional: boolean;
  requestedSourcePaths: string[];
  sourcePaths: ResolvedRelativePath[];
  targetPath: string;
  resolvedTargetPath: string;
  type: 'directory' | 'file';
}

interface CopyResult {
  label?: string;
  sourcePath: string;
  targetPath: string;
}

async function executeFileSyncPlan({ knowledgeRoot, workspacePath, cleanups, copies }: {
  knowledgeRoot: string;
  workspacePath: string;
  cleanups?: unknown;
  copies?: unknown;
}) {
  await assertDirectory(knowledgeRoot, 'Knowledge root does not exist.');
  await assertDirectory(workspacePath, 'Workspace does not exist.');

  const cleanupPlan = await prepareCleanupPlan(workspacePath, cleanups);
  const copyPlan = await prepareCopyPlan(knowledgeRoot, workspacePath, copies);
  const missing = copyPlan
    .filter(isRequiredCopyUnavailable)
    .map(toPlanResult);

  if (missing.length > 0) {
    return {
      status: 'partial',
      copied: [],
      missing,
    };
  }

  const copied: CopyResult[] = [];
  const mutationPaths = collectMutationPaths(cleanupPlan, copyPlan);
  const backup = await createMutationBackup(mutationPaths);
  const createdDirectories = new Set<string>();

  try {
    for (const cleanup of cleanupPlan) await executeCleanup(cleanup, createdDirectories);
    for (const copy of copyPlan) {
      if (copy.sourcePaths.length === 0) continue;
      await executeCopy(copy, copied, createdDirectories);
    }
  } catch (error) {
    await restoreMutationBackup(backup);
    await removeCreatedDirectories(createdDirectories);
    throw error;
  } finally {
    await fs.rm(backup.root, { recursive: true, force: true });
  }

  const completed = cleanupPlan.length > 0 || copied.length > 0;
  return {
    status: completed ? 'completed' : 'skipped',
    copied,
    missing,
  };
}

async function removeCreatedDirectories(createdDirectories: Set<string>): Promise<void> {
  for (const targetPath of [...createdDirectories].sort((left, right) => right.length - left.length)) {
    try {
      await fs.rmdir(targetPath);
    } catch (error) {
      if (!isNodeError(error) || !['ENOTEMPTY', 'EEXIST', 'ENOENT'].includes(error.code || '')) throw error;
    }
  }
}

function collectMutationPaths(
  cleanupPlan: CleanupPlan[],
  copyPlan: CopyPlan[],
): string[] {
  const paths = [
    ...cleanupPlan.flatMap((cleanup) => cleanup.kind === 'paths'
      ? cleanup.targets.map((target) => target.resolvedPath)
      : [cleanup.resolvedPath]),
    ...copyPlan.map((copy) => copy.resolvedTargetPath),
  ];
  return [...new Set(paths)];
}

async function createMutationBackup(targetPaths: string[]) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'knowledge-sync-backup-'));
  const entries = [];
  for (const [index, targetPath] of targetPaths.entries()) {
    const backupPath = path.join(root, String(index));
    try {
      const stats = await fs.lstat(targetPath);
      if (stats.isSymbolicLink()) {
        await fs.symlink(await fs.readlink(targetPath), backupPath);
      } else {
        await fs.cp(targetPath, backupPath, { recursive: true, dereference: false });
      }
      entries.push({ targetPath, backupPath, exists: true });
    } catch (error) {
      if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
      entries.push({ targetPath, backupPath, exists: false });
    }
  }
  return { root, entries };
}

async function restoreMutationBackup(backup: {
  root: string;
  entries: Array<{ targetPath: string; backupPath: string; exists: boolean }>;
}): Promise<void> {
  for (const entry of [...backup.entries].sort((left, right) => right.targetPath.length - left.targetPath.length)) {
    try {
      await fs.rm(entry.targetPath, { recursive: true, force: true });
    } catch (error) {
      if (!isNodeError(error) || !['ENOENT', 'ENOTDIR'].includes(error.code || '')) throw error;
    }
  }
  for (const entry of [...backup.entries]
    .filter((item) => item.exists)
    .sort((left, right) => left.targetPath.length - right.targetPath.length)) {
    const stats = await fs.lstat(entry.backupPath);
    if (stats.isSymbolicLink()) {
      await fs.symlink(await fs.readlink(entry.backupPath), entry.targetPath);
    } else {
      await fs.cp(entry.backupPath, entry.targetPath, { recursive: true, dereference: false });
    }
  }
}

function isRequiredCopyUnavailable(copy: CopyPlan): boolean {
  if (copy.optional) return false;
  if (copy.type === 'file') return copy.sourcePaths.length === 0;
  return copy.sourcePaths.length !== copy.requestedSourcePaths.length;
}

async function prepareCleanupPlan(workspacePath: string, cleanups: unknown): Promise<CleanupPlan[]> {
  if (cleanups !== undefined && !Array.isArray(cleanups)) throwPathError('cleanups must be an array.');
  const plan: CleanupPlan[] = [];
  const cleanupEntries = Array.isArray(cleanups) ? cleanups : [];

  for (const cleanup of cleanupEntries) {
    if (!isRecord(cleanup)) throwPathError('cleanup entry must be an object.');
    const hasTargetDirectory = Object.hasOwn(cleanup, 'targetDirectory');
    const hasTargetPaths = Object.hasOwn(cleanup, 'targetPaths');
    if (hasTargetDirectory === hasTargetPaths) {
      throwPathError('cleanup entry must provide either targetDirectory or targetPaths.');
    }

    if (hasTargetDirectory) {
      if (typeof cleanup.targetDirectory !== 'string') throwPathError('targetDirectory must be a string.');
      const target = resolveRelativePath(workspacePath, cleanup.targetDirectory, {
        label: 'targetDirectory',
      });
      await assertWritablePathInsideRoot(workspacePath, target.resolvedPath, 'targetDirectory');
      plan.push({
        kind: 'directory',
        preserveFileNames: normalizePreservedFileNames(cleanup.preserveFileNames),
        ...target,
      });
      continue;
    }

    const targetPaths = cleanup.targetPaths;
    if (!Array.isArray(targetPaths)) throwPathError('targetPaths must be an array.');
    if (targetPaths.some((targetPath: unknown) => typeof targetPath !== 'string')) {
      throwPathError('targetPaths entries must be strings.');
    }
    const targets: ResolvedRelativePath[] = [];
    for (const targetPath of targetPaths) {
      const target = resolveRelativePath(workspacePath, targetPath, { label: 'targetPaths entry' });
      await assertWritablePathInsideRoot(workspacePath, target.resolvedPath, 'targetPaths entry');
      targets.push(target);
    }
    plan.push({ kind: 'paths', targets });
  }
  return plan;
}

async function prepareCopyPlan(knowledgeRoot: string, workspacePath: string, copies: unknown): Promise<CopyPlan[]> {
  if (copies !== undefined && !Array.isArray(copies)) throwPathError('copies must be an array.');
  const plan: CopyPlan[] = [];
  const copyEntries = Array.isArray(copies) ? copies : [];

  for (const copy of copyEntries) {
    if (!isRecord(copy) || !Array.isArray(copy.sourcePaths) || copy.sourcePaths.length === 0) {
      throwPathError('copy entry requires a non-empty sourcePaths array.');
    }
    if (copy.sourcePaths.some((sourcePath: unknown) => typeof sourcePath !== 'string')) {
      throwPathError('sourcePaths entries must be strings.');
    }
    if (typeof copy.targetPath !== 'string') throwPathError('targetPath must be a string.');
    const rawType = copy.type === undefined ? 'directory' : String(copy.type);
    if (rawType !== 'directory' && rawType !== 'file') throwPathError('copy type must be directory or file.');
    const type: CopyPlan['type'] = rawType === 'file' ? 'file' : 'directory';

    const target = resolveRelativePath(workspacePath, copy.targetPath, { label: 'targetPath' });
    await assertWritablePathInsideRoot(workspacePath, target.resolvedPath, 'targetPath');
    const sourcePaths: ResolvedRelativePath[] = [];
    const requestedSourcePaths: string[] = [];

    for (const sourcePath of copy.sourcePaths) {
      const source = resolveRelativePath(knowledgeRoot, sourcePath, { label: 'sourcePaths entry' });
      requestedSourcePaths.push(source.relativePath);
      if (!await pathExists(source.resolvedPath)) continue;

      const realSourcePath = await assertExistingPathInsideRoot(
        knowledgeRoot,
        source.resolvedPath,
        'sourcePaths entry',
      );
      if (!await matchesType(realSourcePath, type)) continue;
      sourcePaths.push({ ...source, resolvedPath: realSourcePath });
      if (type === 'file') break;
    }

    plan.push({
      label: normalizeLabel(copy.label),
      optional: Boolean(copy.optional),
      requestedSourcePaths,
      sourcePaths,
      targetPath: target.relativePath,
      resolvedTargetPath: target.resolvedPath,
      type: type as CopyPlan['type'],
    });
  }
  return plan;
}

async function executeCleanup(cleanup: CleanupPlan, createdDirectories: Set<string>): Promise<void> {
  if (cleanup.kind === 'paths') {
    for (const target of cleanup.targets) {
      await fs.rm(target.resolvedPath, { recursive: true, force: true });
    }
    return;
  }

  if (!await pathExists(cleanup.resolvedPath)) {
    await fs.mkdir(cleanup.resolvedPath, { recursive: true });
    createdDirectories.add(cleanup.resolvedPath);
    return;
  }
  const entries = await fs.readdir(cleanup.resolvedPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && cleanup.preserveFileNames.has(entry.name)) continue;
    await fs.rm(path.join(cleanup.resolvedPath, entry.name), { recursive: true, force: true });
  }
}

async function executeCopy(copy: CopyPlan, copied: CopyResult[], createdDirectories: Set<string>): Promise<void> {
  if (copy.type === 'file') {
    const [source] = copy.sourcePaths;
    await ensureDirectory(path.dirname(copy.resolvedTargetPath), createdDirectories);
    await fs.rm(copy.resolvedTargetPath, { recursive: true, force: true });
    await fs.copyFile(source.resolvedPath, copy.resolvedTargetPath);
    copied.push(toCopiedResult(copy, source.relativePath));
    return;
  }

  await ensureDirectory(copy.resolvedTargetPath, createdDirectories);
  for (const source of copy.sourcePaths) {
    await copyDirectoryContents(source.resolvedPath, copy.resolvedTargetPath, createdDirectories);
    copied.push(toCopiedResult(copy, source.relativePath));
  }
}

async function copyDirectoryContents(sourcePath: string, targetPath: string, createdDirectories: Set<string>): Promise<void> {
  const entries = await fs.readdir(sourcePath, { withFileTypes: true });
  for (const entry of entries) {
    const sourceEntryPath = path.join(sourcePath, entry.name);
    const targetEntryPath = path.join(targetPath, entry.name);
    if (entry.isDirectory()) {
      if (await pathExists(targetEntryPath) && !await isStoredDirectory(targetEntryPath)) {
        await fs.rm(targetEntryPath, { recursive: true, force: true });
      }
      await ensureDirectory(targetEntryPath, createdDirectories);
      await copyDirectoryContents(sourceEntryPath, targetEntryPath, createdDirectories);
      continue;
    }
    await fs.rm(targetEntryPath, { recursive: true, force: true });
    await fs.cp(sourceEntryPath, targetEntryPath, { recursive: true });
  }
}

async function ensureDirectory(targetPath: string, createdDirectories: Set<string>): Promise<void> {
  const missing: string[] = [];
  let current = targetPath;
  while (true) {
    try {
      if ((await fs.lstat(current)).isDirectory()) break;
      break;
    } catch (error) {
      if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
      missing.push(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  await fs.mkdir(targetPath, { recursive: true });
  for (const directory of missing) createdDirectories.add(directory);
}

async function isStoredDirectory(targetPath: string): Promise<boolean> {
  return (await fs.lstat(targetPath)).isDirectory();
}

function normalizePreservedFileNames(value: unknown): Set<string> {
  if (value === undefined) return new Set();
  if (!Array.isArray(value)) throwPathError('preserveFileNames must be an array.');
  const fileNames = Array.isArray(value) ? value : [];
  if (fileNames.some((fileName: unknown) => typeof fileName !== 'string')) {
    throwPathError('preserveFileNames entries must be strings.');
  }
  const names = fileNames.map((fileName: unknown) => String(fileName || '').trim());
  if (names.some((fileName) => !fileName || path.basename(fileName) !== fileName)) {
    throwPathError('preserveFileNames entries must be file names.');
  }
  return new Set(names);
}

function toCopiedResult(copy: CopyPlan, sourcePath: string): CopyResult {
  return {
    ...(copy.label ? { label: copy.label } : {}),
    sourcePath,
    targetPath: copy.targetPath,
  };
}

function toPlanResult(copy: CopyPlan) {
  return {
    ...(copy.label ? { label: copy.label } : {}),
    sourcePaths: copy.requestedSourcePaths,
    targetPath: copy.targetPath,
    type: copy.type,
  };
}

async function matchesType(targetPath: string, type: CopyPlan['type']): Promise<boolean> {
  const stats = await fs.stat(targetPath);
  return type === 'file' ? stats.isFile() : stats.isDirectory();
}

async function assertDirectory(targetPath: string, message: string): Promise<void> {
  try {
    if ((await fs.stat(targetPath)).isDirectory()) return;
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
  }
  throwPathError(message);
}

function normalizeLabel(value: unknown): string {
  return String(value || '').trim();
}

export { executeFileSyncPlan };
