const fs = require('node:fs/promises');
const path = require('node:path');
const {
  ensureRepositoryMirror,
  mirrorBranchExists,
  readMirrorBranchCommit,
  syncMirrorRemoteRefs,
} = require('./repositoryMirrorService');
const { pullRebaseWithAbort } = require('./gitRebaseRecovery');
import type {
  RepositoriesPrepareStatus,
  RepositoryPrepareMode,
  RepositoryPrepareResult,
  RepositoryPrepareSpec,
  RepositoryPrepareStatus,
} from '../contracts/index.js';
import { isRecord, type OpaqueMetadata } from '../types.js';
import {
  assertCleanWorktree,
  assertExpectedRemote,
  execGit,
  listChangedFiles,
  localBranchExists,
  pathExists,
  readGitRevision,
} from './repositoryGit.js';
import { listBranchChangedFiles, reconcileRepository, refreshDefaultBase } from './repositoryReconcileService.js';

type RepositorySpecInput = OpaqueMetadata & {
  [Key in keyof RepositoryPrepareSpec]?: unknown;
};

interface RepositoryResultDraft extends OpaqueMetadata {
  id?: string;
  directoryName?: string;
  branchName: string;
  repositoryUrl: string;
  metadata?: OpaqueMetadata;
  localPath?: string;
  status?: RepositoryPrepareStatus;
  reason?: string;
  beforeRevision?: string;
  afterRevision?: string;
  changedFiles?: string[];
  sourceBranchName?: string;
  carriedChanges?: boolean;
  abandonedChanges?: boolean;
  discardedPaths?: string[];
}

interface RepositoryLocation {
  branchName: string;
  localPath: string;
}

interface CloneRepositoryInput extends RepositoryLocation {
  repositoryUrl: string;
}

interface CloneRepositorySource extends CloneRepositoryInput {
  directoryName: string;
}

async function prepareRepositories({
  baseDir,
  mode,
  repositories,
}: {
  baseDir?: unknown;
  mode?: unknown;
  repositories?: unknown;
}) {
  const prepareMode = resolvePrepareMode(mode);
  const repositorySpecs = Array.isArray(repositories) ? repositories : [];
  const repositoriesRoot = resolveRequiredBaseDir(baseDir);
  const results: RepositoryPrepareResult[] = [];
  await fs.mkdir(repositoriesRoot, { recursive: true });

  for (const repository of repositorySpecs) {
    results.push(await prepareRepository({ baseDir: repositoriesRoot, mode: prepareMode, repository }));
  }

  const failedCount = results.filter((repository) => repository.status === 'failed').length;
  const completedCount = results.filter((repository) => (
    typeof repository.status === 'string' && ['cloned', 'updated', 'reused', 'migrated'].includes(repository.status)
  )).length;
  const status: RepositoriesPrepareStatus = failedCount > 0
    ? 'partial'
    : completedCount > 0 ? 'completed' : 'skipped';
  return {
    status,
    baseDir: repositoriesRoot,
    repositories: results,
  };
}

function resolvePrepareMode(value: unknown): RepositoryPrepareMode {
  if (value === undefined || value === 'prepare') return 'prepare';
  if (value === 'reuse' || value === 'reconcile') return value;
  const error = new Error('mode must be prepare, reuse or reconcile.');
  error.statusCode = 400;
  throw error;
}

async function prepareRepository({ baseDir, mode, repository }: {
  baseDir: string;
  mode: RepositoryPrepareMode;
  repository: unknown;
}): Promise<RepositoryPrepareResult> {
  const spec: RepositorySpecInput = isRecord(repository) ? repository : {};
  const repositoryUrl = normalizeText(spec.repositoryUrl);
  const branchName = normalizeText(spec.branchName);
  const sourceBranchName = normalizeText(spec.sourceBranchName);
  const id = normalizeText(spec.id);
  const directoryName = normalizeText(spec.directoryName || id);
  let result: RepositoryResultDraft = {
    ...(id ? { id } : {}),
    ...(directoryName ? { directoryName } : {}),
    branchName,
    repositoryUrl,
    ...(sourceBranchName ? { sourceBranchName } : {}),
    ...(isRecord(spec.metadata) ? { metadata: spec.metadata } : {}),
  };

  try {
    if (!repositoryUrl) return { ...result, status: 'skipped', reason: 'repositoryUrl is missing.' };
    if (!branchName) return { ...result, status: 'skipped', reason: 'branchName is missing.' };
    if (!directoryName) return { ...result, status: 'skipped', reason: 'directoryName or id is missing.' };

    const repositoryKey = sanitizeRepositoryDirectoryName(directoryName);
    const localPath = path.join(baseDir, repositoryKey);
    result = { ...result, localPath };

    if (mode === 'reuse') {
      await assertPreparedRepository({ branchName, localPath, repositoryUrl });
      return { ...result, status: 'reused' };
    }

    if (!await pathExists(localPath)) {
      await cloneRepository({ branchName, directoryName, localPath, repositoryUrl });
      return {
        ...result,
        status: 'cloned',
        branchChangedFiles: await readBranchChangedFiles(localPath),
      };
    }

    await assertGitRepository(localPath);
    await assertExpectedRemote(localPath, repositoryUrl);
    if (mode === 'reconcile') {
      const reconciled = await reconcileRepository({ branchName, localPath, sourceBranchName });
      return { ...result, ...reconciled };
    }
    await assertCleanWorktree(localPath);
    const beforeRevision = await readGitRevision(localPath);
    await updateRepository({ branchName, localPath });
    const afterRevision = await readGitRevision(localPath);
    return {
      ...result,
      status: 'updated',
      beforeRevision,
      afterRevision,
      changedFiles: beforeRevision === afterRevision
        ? []
        : await listChangedFiles(localPath, beforeRevision, afterRevision),
    };
  } catch (error) {
    return {
      ...result,
      status: 'failed',
      reason: formatRepositoryPrepareError(error, branchName),
    };
  }
}

async function readBranchChangedFiles(localPath: string): Promise<string[]> {
  const baseRef = await refreshDefaultBase(localPath);
  return baseRef ? await listBranchChangedFiles(localPath, baseRef) : [];
}

async function assertPreparedRepository({ branchName, localPath, repositoryUrl }: CloneRepositoryInput): Promise<void> {
  if (!await pathExists(localPath)) {
    const error = new Error('Local repository has not been prepared.');
    error.statusCode = 409;
    throw error;
  }
  await assertGitRepository(localPath);
  await assertExpectedRemote(localPath, repositoryUrl);
  const { stdout } = await execGit(['branch', '--show-current'], { cwd: localPath });
  if (stdout.trim() === branchName) return;
  const error = new Error('Local repository branch does not match branchName.');
  error.statusCode = 409;
  throw error;
}

async function cloneRepository({ branchName, directoryName, localPath, repositoryUrl }: CloneRepositorySource): Promise<void> {
  try {
    const mirrorDir = await ensureRepositoryMirror(repositoryUrl, sanitizeRepositoryDirectoryName(directoryName));
    if (!await mirrorBranchExists(mirrorDir, branchName)) {
      throw new Error(`远端分支不存在：${branchName || '未知分支'}。`);
    }
    const branchCommit = await readMirrorBranchCommit(mirrorDir, branchName);
    await execGit(['clone', '--local', '--no-checkout', mirrorDir, localPath]);
    await execGit(['remote', 'set-url', 'origin', repositoryUrl], { cwd: localPath });
    await syncMirrorRemoteRefs(localPath, mirrorDir);
    if (branchName === 'main') {
      await execGit(['checkout', '-B', 'main', branchCommit], { cwd: localPath });
      await execGit(['branch', '--set-upstream-to=origin/main', 'main'], { cwd: localPath });
    } else {
      // --no-checkout clone 的本地默认分支可能正好等于 branchName（如 master），用 -B 覆盖而不是新建。
      await execGit(['checkout', '-B', branchName, branchCommit], { cwd: localPath });
    }
  } catch (error) {
    await fs.rm(localPath, { recursive: true, force: true });
    throw error;
  }
}

async function updateRepository({ branchName, localPath }: RepositoryLocation): Promise<void> {
  await execGit(['fetch', 'origin', `+refs/heads/${branchName}:refs/remotes/origin/${branchName}`], { cwd: localPath });
  if (await localBranchExists({ branchName, localPath })) {
    await execGit(['checkout', branchName], { cwd: localPath });
  } else {
    await execGit(['checkout', '-b', branchName, `origin/${branchName}`], { cwd: localPath });
  }
  await pullRebaseWithAbort(execGit, branchName, localPath);
}

async function assertGitRepository(localPath: string): Promise<void> {
  if (await pathExists(path.join(localPath, '.git'))) return;
  const error = new Error('Local path exists but is not a git repository.');
  error.statusCode = 409;
  throw error;
}

function resolveRequiredBaseDir(baseDir: unknown): string {
  const configuredDir = normalizeText(baseDir);
  if (configuredDir) return path.resolve(configuredDir);
  const error = new Error('Repositories baseDir is required.');
  error.statusCode = 500;
  throw error;
}

function sanitizeRepositoryDirectoryName(value: unknown): string {
  const segment = normalizeText(value)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return segment || 'repository';
}

function formatRepositoryPrepareError(error: unknown, branchName: string): string {
  const message = error instanceof Error ? error.message : String(error || '');
  if (message.includes("couldn't find remote ref") || message.includes('Remote branch') && message.includes('not found')) {
    return `远端分支不存在：${branchName || '未知分支'}。`;
  }
  if (message.includes('Local repository has uncommitted changes.')) {
    return '本地仓库存在未提交变更，无法自动更新。';
  }
  if (message.includes('Local repository has not been prepared.')) {
    return '本地仓库尚未准备，无法恢复自动流程。';
  }
  if (message.includes('Local repository branch does not match branchName.')) {
    return `本地仓库当前分支与目标分支不一致：${branchName || '未知分支'}。`;
  }
  if (message.includes('Local path exists but is not a git repository.')) {
    return '本地目录已存在但不是 Git 仓库。';
  }
  const gitDetail = isRecord(error) && typeof error.stderr === 'string'
    ? error.stderr.split('\n').map((line) => line.trim()).find((line) => (
      /rejected|pre-receive|permission denied|failed to push/i.test(line)
    ))
    : '';
  if (gitDetail) return gitDetail;
  return message.split('\n').find(Boolean) || 'Unknown repository preparation error.';
}

function normalizeText(value: unknown): string {
  return String(value ?? '').trim();
}

export { prepareRepositories, sanitizeRepositoryDirectoryName };
