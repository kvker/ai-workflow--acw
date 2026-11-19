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
const SERVICE_ROOT_DIR = resolveServiceRoot(__dirname);
const mirrorLocks = new Map<string, Promise<unknown>>();

class MirrorConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MirrorConfigError';
    this.statusCode = 500;
  }
}

function getAllReposRoot(): string {
  const configuredRoot = String(process.env.ALL_REPOS_ROOT_DIR || '').trim();
  if (!configuredRoot) throw new MirrorConfigError('ALL_REPOS_ROOT_DIR is not configured.');
  return path.isAbsolute(configuredRoot)
    ? path.resolve(configuredRoot)
    : path.resolve(SERVICE_ROOT_DIR, configuredRoot);
}

/**
 * 确保仓库镜像可用并返回镜像本地路径。
 *
 * 镜像目录不存在时从 repositoryUrl 完整克隆；已存在时先校验可用性，再 fetch 全部分支与标签保持最新。
 * 任何失败都会直接抛错由调用方上报，绝不降级使用旧镜像或改道网络克隆；镜像损坏需人工检修后重建。
 */
async function ensureRepositoryMirror(repositoryUrl: string, mirrorKey: string): Promise<string> {
  const mirrorDir = path.join(getAllReposRoot(), mirrorKey);
  return withMirrorLock(mirrorDir, async () => {
    await fs.mkdir(path.dirname(mirrorDir), { recursive: true });
    if (await pathExists(mirrorDir)) {
      await assertUsableMirror(mirrorDir);
       await assertExpectedMirrorRemote(mirrorDir, repositoryUrl);
      await fetchMirror(mirrorDir);
    } else {
      await cloneMirror(repositoryUrl, mirrorDir);
    }
    await ensureGitIdentityConfig(mirrorDir);
    return mirrorDir;
  });
}

async function cloneMirror(repositoryUrl: string, mirrorDir: string): Promise<void> {
  try {
    await execGit(['clone', repositoryUrl, mirrorDir]);
    await execGit(['config', 'gc.auto', '0'], { cwd: mirrorDir });
  } catch (error) {
    await fs.rm(mirrorDir, { recursive: true, force: true });
    throw error;
  }
}

/**
 * 把根 .env 配置的 Git 署名写入仓库本地配置，保证服务进程外的手工提交/合并默认沿用同一身份。
 * 进程内提交由 GIT_AUTHOR_* / GIT_COMMITTER_* 环境变量生效；配置缺失或写入失败不阻断镜像准备。
 */
async function ensureGitIdentityConfig(repoDir: string): Promise<void> {
  const name = String(process.env.GIT_AUTHOR_NAME || '').trim();
  const email = String(process.env.GIT_AUTHOR_EMAIL || '').trim();
  if (!name || !email) return;
  try {
    await execGit(['config', 'user.name', name], { cwd: repoDir });
    await execGit(['config', 'user.email', email], { cwd: repoDir });
  } catch {
    // 署名写入仅影响本地手工提交默认值，失败不阻断镜像准备。
  }
}

async function assertExpectedMirrorRemote(mirrorDir: string, repositoryUrl: string): Promise<void> {
  let configuredRemote = '';
  try {
    configuredRemote = (await execGit(['config', '--get', 'remote.origin.url'], { cwd: mirrorDir })).stdout.trim();
  } catch {}
  if (normalizeRemoteUrl(configuredRemote) === normalizeRemoteUrl(repositoryUrl)) return;
  const error = new Error('Repository mirror remote does not match repositoryUrl.');
  error.statusCode = 409;
  throw error;
}

function normalizeRemoteUrl(value: string): string {
  return value.trim().replace(/\/+$/, '');
}

async function fetchMirror(mirrorDir: string): Promise<void> {
  try {
    await execGit([
      'fetch', '--prune', '--prune-tags', 'origin',
      '+refs/heads/*:refs/remotes/origin/*',
      '+refs/tags/*:refs/tags/*',
    ], { cwd: mirrorDir });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error || '');
    const mirrorError = new Error(
      `仓库镜像更新失败：${detail}（镜像目录：${mirrorDir}）。请检查远端连接并检修 all-repos 镜像。`,
    );
    mirrorError.statusCode = 502;
    throw mirrorError;
  }
}

async function assertUsableMirror(mirrorDir: string): Promise<void> {
  try {
    await fs.access(path.join(mirrorDir, '.git'));
  } catch (error) {
    if (!isNodeError(error) || error.code !== 'ENOENT') throw error;
    const mirrorError = new Error(
      `镜像目录不可用：${mirrorDir} 不是 Git 仓库。请人工检修 all-repos，删除该镜像目录后由系统重建。`,
    );
    mirrorError.statusCode = 502;
    throw mirrorError;
  }
}

interface CloneFromMirrorInput {
  branchName: string;
  fromMain: boolean;
  mirrorDir: string;
  repositoryUrl: string;
  workspacePath: string;
}

async function cloneFromMirror({ branchName, fromMain, mirrorDir, repositoryUrl, workspacePath }: CloneFromMirrorInput): Promise<void> {
  try {
    await execGit(['clone', '--local', '--no-checkout', mirrorDir, workspacePath]);
    await execGit(['remote', 'set-url', 'origin', repositoryUrl], { cwd: workspacePath });
    await syncMirrorRemoteRefs(workspacePath, mirrorDir);
    if (fromMain) {
      await execGit(['checkout', '-b', branchName, await readMirrorBranchCommit(mirrorDir, 'main')], { cwd: workspacePath });
      await execGit(['branch', '-D', 'main'], { cwd: workspacePath });
    } else if (branchName === 'main') {
      await execGit(['checkout', '-B', 'main', await readMirrorBranchCommit(mirrorDir, 'main')], { cwd: workspacePath });
      await execGit(['branch', '--set-upstream-to=origin/main', 'main'], { cwd: workspacePath });
    } else {
      // 克隆出的默认分支可能正好等于目标分支（如 master），用 -B 覆盖避免 branch already exists。
      await execGit(['checkout', '-B', branchName, await readMirrorBranchCommit(mirrorDir, branchName)], { cwd: workspacePath });
    }
    await ensureGitIdentityConfig(workspacePath);
  } catch (error) {
    await fs.rm(workspacePath, { recursive: true, force: true });
    throw error;
  }
}

/**
 * 把镜像记录的远端全部分支引用回填到目标工作区。
 *
 * 从镜像 clone 时，clone 只会按默认 refspec 映射镜像自身的本地分支（一般只有 main），
 * 镜像通过 fetch 维护的 refs/remotes/origin/* 全量分支不会随之带到工作区。
 * 这里以镜像为唯一来源同步回填，保证工作区具备镜像中全部远端分支，全程不访问网络。
 */
async function syncMirrorRemoteRefs(workspacePath: string, mirrorDir: string): Promise<void> {
  await execGit([
    'fetch',
    '--no-write-fetch-head',
    mirrorDir,
    '+refs/remotes/origin/*:refs/remotes/origin/*',
  ], { cwd: workspacePath });
}

async function readMirrorBranchCommit(mirrorDir: string, branchName: string): Promise<string> {
  const { stdout } = await execGit(['rev-parse', `refs/remotes/origin/${branchName}`], { cwd: mirrorDir });
  return stdout.trim();
}

async function mirrorBranchExists(mirrorDir: string, branchName: string): Promise<boolean> {
  try {
    await execGit(['show-ref', '--verify', '--quiet', `refs/remotes/origin/${branchName}`], { cwd: mirrorDir });
    return true;
  } catch (error) {
    if (isRecord(error) && error.code === 1) return false;
    throw error;
  }
}

/** 与 ensureRepositoryMirror 共用同一把镜像锁，供外部初始化流程串行访问镜像。 */
function withRepositoryMirrorLock<T>(mirrorKey: string, task: () => Promise<T>): Promise<T> {
  return withMirrorLock(path.join(getAllReposRoot(), mirrorKey), task);
}

function withMirrorLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const current = mirrorLocks.get(lockKey);
  let pending!: Promise<T>;
  pending = (current
    ? current.catch(() => undefined)
    : Promise.resolve(undefined))
    .then(task)
    .finally(() => {
      if (mirrorLocks.get(lockKey) === pending) mirrorLocks.delete(lockKey);
    });
  mirrorLocks.set(lockKey, pending);
  return pending;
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
      const timeoutError = new Error('Git command timed out while updating the repository mirror.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  }
}

export {
  cloneFromMirror,
  ensureGitIdentityConfig,
  ensureRepositoryMirror,
  getAllReposRoot,
  mirrorBranchExists,
  readMirrorBranchCommit,
  syncMirrorRemoteRefs,
  withRepositoryMirrorLock,
};
