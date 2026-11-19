const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { resolveServiceRoot } = require('../config/serviceRoot') as typeof import('../config/serviceRoot');
import { isNodeError, isRecord } from '../types.js';

interface GitOptions {
  cwd?: string;
}

interface GitResult {
  stdout: string;
  stderr: string;
}

interface KnowledgeRepositoryState {
  status: 'up-to-date' | 'updated';
  repositoryRoot: string;
  revision: string;
  branch: string;
  previousBranch: string;
  beforeCommit: string;
  afterCommit: string;
}

const execFileAsync = promisify(execFile) as (
  file: string,
  args: string[],
  options: GitOptions & { encoding: 'utf8'; maxBuffer: number; timeout: number },
) => Promise<GitResult>;
function readGitTimeoutMs(): number {
  const configured = Number(process.env.GIT_TIMEOUT_MS);
  return Number.isFinite(configured) && configured > 0 ? configured : 30 * 60_000;
}
const GIT_TIMEOUT_MS = readGitTimeoutMs();
const DEFAULT_KNOWLEDGE_REPOSITORY_BRANCH = 'main';
const DEFAULT_KNOWLEDGE_MIRROR_DIR = 'knowledge';
const SERVICE_ROOT_DIR = resolveServiceRoot(__dirname);
const repositoryLocks = new Map<string, Promise<unknown>>();
const repositoryStatus: { latestCommit: string | null } = { latestCommit: null };

class KnowledgeRepositoryConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'KnowledgeRepositoryConfigError';
    this.statusCode = 400;
  }
}

async function updateKnowledgeRepository(): Promise<KnowledgeRepositoryState> {
  return prepareKnowledgeRepositoryForRead();
}

function prepareKnowledgeRepositoryForRead(): Promise<KnowledgeRepositoryState>;
function prepareKnowledgeRepositoryForRead<T>(
  readTask: (repository: KnowledgeRepositoryState) => T | Promise<T>,
): Promise<T>;
async function prepareKnowledgeRepositoryForRead<T>(
  readTask?: (repository: KnowledgeRepositoryState) => T | Promise<T>,
): Promise<T | KnowledgeRepositoryState> {
  const repositoryRoot = resolveKnowledgeRepositoryRoot();
  const repositoryBranch = resolveKnowledgeRepositoryBranch();
  if (!repositoryRoot) {
    throw new KnowledgeRepositoryConfigError('ALL_REPOS_ROOT_DIR is not configured.');
  }

  return withRepositoryLock(repositoryRoot, async () => {
    const repository = await updateConfiguredBranch(repositoryRoot, repositoryBranch);
    return typeof readTask === 'function' ? readTask(repository) : repository;
  });
}

function getKnowledgeRepositoryStatus() {
  return { latestCommit: repositoryStatus.latestCommit };
}

async function updateConfiguredBranch(
  repositoryRoot: string,
  repositoryBranch: string,
): Promise<KnowledgeRepositoryState> {
  // URL 为知识仓库唯一来源，缺失时优先报配置错误，不触碰文件系统。
  const repositoryUrl = resolveKnowledgeRepositoryUrl();
  if (!await pathExists(repositoryRoot)) {
    await cloneKnowledgeRepository(repositoryRoot);
  }
  await assertDirectory(repositoryRoot, 'all-repos 知识仓库镜像目录无效。');
  await assertGitRepository(repositoryRoot);
  await assertExpectedRemote(repositoryRoot, repositoryUrl);
  await assertValidBranchName(repositoryRoot, repositoryBranch);

  const worktreeStatus = await getGitOutput(['status', '--porcelain', '-uno'], { cwd: repositoryRoot });
  if (worktreeStatus) {
    const error = new Error('Knowledge repository has a dirty worktree; refusing to update it.');
    error.statusCode = 409;
    throw error;
  }

  const beforeCommit = await getGitOutput(['rev-parse', 'HEAD'], { cwd: repositoryRoot });
  const previousBranch = await getGitOutput(['branch', '--show-current'], { cwd: repositoryRoot });
  const remoteBranch = `origin/${repositoryBranch}`;
  await execGit([
    'fetch', 'origin',
    `refs/heads/${repositoryBranch}:refs/remotes/${remoteBranch}`,
  ], { cwd: repositoryRoot });
  if (await localBranchExists(repositoryRoot, repositoryBranch)) {
    await assertBranchCanFastForward(repositoryRoot, repositoryBranch, remoteBranch);
    await execGit(['checkout', repositoryBranch], { cwd: repositoryRoot });
    await execGit(['merge', '--ff-only', remoteBranch], { cwd: repositoryRoot });
  } else {
    await execGit(['checkout', '--track', '-b', repositoryBranch, remoteBranch], { cwd: repositoryRoot });
  }

  const afterCommit = await getGitOutput(['rev-parse', 'HEAD'], { cwd: repositoryRoot });
  const branch = await getGitOutput(['branch', '--show-current'], { cwd: repositoryRoot });
  repositoryStatus.latestCommit = afterCommit;
  return {
    status: beforeCommit === afterCommit ? 'up-to-date' : 'updated',
    repositoryRoot,
    revision: afterCommit,
    branch,
    previousBranch,
    beforeCommit,
    afterCommit,
  };
}

async function assertValidBranchName(repositoryRoot: string, repositoryBranch: string): Promise<void> {
  if (!repositoryBranch || repositoryBranch.startsWith('-')) {
    throw new KnowledgeRepositoryConfigError('KNOWLEDGE_REPOSITORY_BRANCH is invalid.');
  }
  try {
    await execGit(['check-ref-format', '--branch', repositoryBranch], { cwd: repositoryRoot });
  } catch {
    throw new KnowledgeRepositoryConfigError('KNOWLEDGE_REPOSITORY_BRANCH is invalid.');
  }
}

async function localBranchExists(repositoryRoot: string, repositoryBranch: string): Promise<boolean> {
  try {
    await execGit(['show-ref', '--verify', '--quiet', `refs/heads/${repositoryBranch}`], {
      cwd: repositoryRoot,
    });
    return true;
  } catch (error) {
    if (isRecord(error) && error.code === 1) return false;
    throw error;
  }
}

async function assertBranchCanFastForward(
  repositoryRoot: string,
  repositoryBranch: string,
  remoteBranch: string,
): Promise<void> {
  try {
    await execGit(['merge-base', '--is-ancestor', repositoryBranch, remoteBranch], { cwd: repositoryRoot });
  } catch (error) {
    if (isRecord(error) && error.code === 1) {
      const stateError = new Error(
        `Knowledge repository ${repositoryBranch} cannot be fast-forwarded to ${remoteBranch}.`,
      );
      stateError.statusCode = 409;
      throw stateError;
    }
    throw error;
  }
}

function withRepositoryLock<T>(repositoryRoot: string, task: () => T | Promise<T>): Promise<T> {
  const lockKey = path.resolve(repositoryRoot);
  const previous = repositoryLocks.get(lockKey) || Promise.resolve();
  const pending = previous
    .catch(() => undefined)
    .then(task)
    .finally(() => {
      if (repositoryLocks.get(lockKey) === pending) repositoryLocks.delete(lockKey);
    });
  repositoryLocks.set(lockKey, pending);
  return pending;
}

function resolveKnowledgeRepositoryRoot(): string | null {
  const allReposRoot = String(process.env.ALL_REPOS_ROOT_DIR || '').trim();
  if (!allReposRoot) return null;
  const resolvedAllReposRoot = path.isAbsolute(allReposRoot)
    ? path.resolve(allReposRoot)
    : path.resolve(SERVICE_ROOT_DIR, allReposRoot);
  const configuredDir = String(process.env.KNOWLEDGE_REPOSITORY_DIR || '').trim();
  return path.join(resolvedAllReposRoot, configuredDir || DEFAULT_KNOWLEDGE_MIRROR_DIR);
}

function resolveKnowledgeRepositoryUrl(): string {
  const repositoryUrl = String(process.env.KNOWLEDGE_REPOSITORY_URL || '').trim();
  if (!repositoryUrl) {
    throw new KnowledgeRepositoryConfigError('KNOWLEDGE_REPOSITORY_URL is not configured.');
  }
  return repositoryUrl;
}

function resolveKnowledgeRepositoryBranch(): string {
  return String(
    process.env.KNOWLEDGE_REPOSITORY_BRANCH || DEFAULT_KNOWLEDGE_REPOSITORY_BRANCH,
  ).trim();
}

async function assertExpectedRemote(repositoryRoot: string, repositoryUrl: string): Promise<void> {
  let configuredRemote = '';
  try {
    configuredRemote = (await execGit(['config', '--get', 'remote.origin.url'], { cwd: repositoryRoot })).stdout.trim();
  } catch {}
  if (normalizeRemoteUrl(configuredRemote) === normalizeRemoteUrl(repositoryUrl)) return;
  const error = new Error('Knowledge repository remote does not match KNOWLEDGE_REPOSITORY_URL.');
  error.statusCode = 409;
  throw error;
}

function normalizeRemoteUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

async function assertDirectory(targetPath: string, message: string): Promise<void> {
  try {
    if ((await fs.stat(targetPath)).isDirectory()) return;
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
  }
  throw new KnowledgeRepositoryConfigError(message);
}

async function assertGitRepository(repositoryRoot: string): Promise<void> {
  try {
    await fs.access(path.join(repositoryRoot, '.git'));
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
    throw new KnowledgeRepositoryConfigError('all-repos 知识仓库镜像不是 Git 仓库，请人工检修后再试。');
  }
}

async function cloneKnowledgeRepository(repositoryRoot: string): Promise<void> {
  await fs.mkdir(path.dirname(repositoryRoot), { recursive: true });
  try {
    await execGit(['clone', resolveKnowledgeRepositoryUrl(), repositoryRoot]);
    await execGit(['config', 'gc.auto', '0'], { cwd: repositoryRoot });
  } catch (error) {
    await fs.rm(repositoryRoot, { recursive: true, force: true });
    throw error;
  }
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function getGitOutput(args: string[], options: GitOptions = {}): Promise<string> {
  const { stdout } = await execGit(args, options);
  return stdout.trim();
}

async function execGit(args: string[], options: GitOptions = {}): Promise<GitResult> {
  try {
    return await execFileAsync('git', args, {
      ...options,
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: 1024 * 1024 * 10,
    });
  } catch (error) {
    if (isRecord(error) && error.killed && error.signal === 'SIGTERM') {
      const timeoutError = new Error('Git command timed out while updating the knowledge repository.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  }
}

export {
  getKnowledgeRepositoryStatus,
  prepareKnowledgeRepositoryForRead,
  updateKnowledgeRepository,
};
