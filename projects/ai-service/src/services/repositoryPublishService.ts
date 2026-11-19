const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { sanitizeRepositoryDirectoryName } = require('./repositoryService');
import type {
  RepositoriesPublishStatus,
  RepositoryPrepareSpec,
  RepositoryPublishResult,
  RepositoryPublishStatus,
} from '../contracts/index.js';
import { isNodeError, isRecord, type OpaqueMetadata } from '../types.js';

type RepositorySpecInput = OpaqueMetadata & {
  [Key in keyof RepositoryPrepareSpec]?: unknown;
};

interface GitResult {
  stdout: string;
  stderr: string;
}

interface GitOptions {
  cwd?: string;
}

interface PublishRepositoryInput {
  baseDir: string;
  commitMessage: string;
  repository: unknown;
}

interface RepositoryPublishDraft extends OpaqueMetadata {
  id?: string;
  directoryName?: string;
  branchName: string;
  repositoryUrl: string;
  metadata?: OpaqueMetadata;
  localPath?: string;
  commitSha?: string;
  changed: boolean;
  changedFiles: string[];
  status?: RepositoryPublishStatus;
  reason?: string;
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

async function publishRepositories({
  baseDir,
  commitMessage,
  repositories,
}: {
  baseDir?: unknown;
  commitMessage?: unknown;
  repositories?: unknown;
}) {
  const repositoriesRoot = resolveRequiredBaseDir(baseDir);
  const message = resolveCommitMessage(commitMessage);
  const repositorySpecs = Array.isArray(repositories) ? repositories : [];
  const results: RepositoryPublishResult[] = [];

  for (const repository of repositorySpecs) {
    results.push(await publishRepository({
      baseDir: repositoriesRoot,
      commitMessage: message,
      repository,
    }));
  }

  const failedCount = results.filter((repository) => repository.status === 'failed').length;
  const completedCount = results.filter((repository) => (
    repository.status === 'published' || repository.status === 'synchronized'
  )).length;
  const status: RepositoriesPublishStatus = failedCount > 0
    ? 'partial'
    : completedCount > 0 ? 'completed' : 'skipped';
  return { status, baseDir: repositoriesRoot, repositories: results };
}

async function publishRepository({
  baseDir,
  commitMessage,
  repository,
}: PublishRepositoryInput): Promise<RepositoryPublishResult> {
  const spec: RepositorySpecInput = isRecord(repository) ? repository : {};
  const repositoryUrl = normalizeText(spec.repositoryUrl);
  const branchName = normalizeText(spec.branchName);
  const id = normalizeText(spec.id);
  const directoryName = normalizeText(spec.directoryName || id);
  let result: RepositoryPublishDraft = {
    ...(id ? { id } : {}),
    ...(directoryName ? { directoryName } : {}),
    branchName,
    repositoryUrl,
    ...(isRecord(spec.metadata) ? { metadata: spec.metadata } : {}),
    changed: false,
    changedFiles: [],
  };

  try {
    if (!repositoryUrl) throw invalidRepository('repositoryUrl is missing.');
    if (!branchName) throw invalidRepository('branchName is missing.');
    if (!directoryName) throw invalidRepository('directoryName or id is missing.');

    const localPath = path.join(baseDir, sanitizeRepositoryDirectoryName(directoryName));
    result = { ...result, localPath };
    await assertGitRepository(localPath);
    await assertExpectedRemote(localPath, repositoryUrl);
    await assertExpectedBranch(localPath, branchName);

    const changed = Boolean((await execGit(['status', '--porcelain'], { cwd: localPath })).stdout.trim());
    result = { ...result, changed, changedFiles: [] };
    let changedFiles: string[] = [];
    if (changed) {
      await execGit(['add', '--all'], { cwd: localPath });
      changedFiles = parseGitNameOnly((await execGit(
        ['diff', '--cached', '--name-only', '-z'], { cwd: localPath },
      )).stdout);
      if (!changedFiles.length) throw invalidRepository('Local changes could not be staged.');
      result = { ...result, changedFiles };
      await execGit(['commit', '-m', commitMessage], { cwd: localPath });
    }
    changedFiles = await listUnpushedChangedFiles(localPath, branchName);
    result = { ...result, changed, changedFiles };

    await execGit(['push', 'origin', `HEAD:refs/heads/${branchName}`], { cwd: localPath });
    await assertCleanWorktree(localPath);
    const commitSha = (await execGit(['rev-parse', 'HEAD'], { cwd: localPath })).stdout.trim();
    await assertRemoteCommit(localPath, branchName, commitSha);
    return {
      ...result,
      changed,
      commitSha,
      status: changed ? 'published' : 'synchronized',
    };
  } catch (error) {
    return { ...result, status: 'failed', reason: formatPublishError(error, branchName) };
  }
}

async function assertGitRepository(localPath: string) {
  if (await pathExists(path.join(localPath, '.git'))) return;
  throw invalidRepository('Local path is not a Git repository.');
}

async function assertExpectedRemote(localPath: string, repositoryUrl: string) {
  const remoteUrl = (await execGit(['config', '--get', 'remote.origin.url'], { cwd: localPath })).stdout.trim();
  if (remoteUrl === repositoryUrl) return;
  throw invalidRepository('Local repository remote does not match repositoryUrl.');
}

async function assertExpectedBranch(localPath: string, branchName: string) {
  const currentBranch = (await execGit(['branch', '--show-current'], { cwd: localPath })).stdout.trim();
  if (currentBranch === branchName) return;
  throw invalidRepository('Local repository branch does not match branchName.');
}

async function listUnpushedChangedFiles(localPath: string, branchName: string): Promise<string[]> {
  const remoteSha = await readRemoteCommit(localPath, branchName);
  const output = remoteSha
    ? (await execGit(['diff', '--name-only', '-z', `${remoteSha}...HEAD`], { cwd: localPath })).stdout
    : (await execGit(['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', '-z', 'HEAD'], { cwd: localPath })).stdout;
  return parseGitNameOnly(output);
}

async function readRemoteCommit(localPath: string, branchName: string): Promise<string> {
  const output = (await execGit([
    'ls-remote', '--heads', 'origin', `refs/heads/${branchName}`,
  ], { cwd: localPath })).stdout.trim();
  return output.split(/\s+/)[0] || '';
}

function parseGitNameOnly(output: string): string[] {
  return output.split('\0').filter((file) => file.length > 0);
}

async function assertCleanWorktree(localPath: string) {
  const status = (await execGit(['status', '--porcelain'], { cwd: localPath })).stdout.trim();
  if (!status) return;
  throw invalidRepository('Local repository still has uncommitted changes after publish.');
}

async function assertRemoteCommit(localPath: string, branchName: string, commitSha: string) {
  const output = (await execGit([
    'ls-remote', '--heads', 'origin', `refs/heads/${branchName}`,
  ], { cwd: localPath })).stdout.trim();
  const remoteSha = output.split(/\s+/)[0] || '';
  if (remoteSha === commitSha) return;
  throw invalidRepository('Remote branch does not match local HEAD after push.');
}

function resolveRequiredBaseDir(baseDir: unknown) {
  const configuredDir = normalizeText(baseDir);
  if (configuredDir) return path.resolve(configuredDir);
  const error = new Error('Repositories baseDir is required.');
  error.statusCode = 500;
  throw error;
}

function resolveCommitMessage(value: unknown) {
  const message = normalizeText(value);
  if (message && message.length <= 200 && !/[\r\n]/.test(message)) return message;
  const error = new Error('commitMessage must be a single line between 1 and 200 characters.');
  error.statusCode = 400;
  throw error;
}

async function pathExists(targetPath: string) {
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
      const timeoutError = new Error('Git command timed out while publishing repository.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  }
}

function invalidRepository(message: string) {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
}

function formatPublishError(error: unknown, branchName: string) {
  const message = error instanceof Error ? error.message : String(error || '');
  if (message.includes('Local repository branch does not match branchName.')) {
    return `本地仓库当前分支与目标分支不一致：${branchName || '未知分支'}。`;
  }
  if (message.includes('Local repository remote does not match repositoryUrl.')) {
    return '本地仓库远端地址与目标仓库不一致。';
  }
  if (message.includes('Local path is not a Git repository.')) {
    return '本地目录不存在或不是 Git 仓库。';
  }
  if (message.includes('Remote branch does not match local HEAD after push.')) {
    return '推送后远端分支与本地提交不一致。';
  }
  const gitDetail = isRecord(error) && typeof error.stderr === 'string'
    ? error.stderr.split('\n').map((line) => line.trim()).find((line) => (
      /rejected|pre-receive|permission denied|failed to push/i.test(line)
    ))
    : '';
  if (gitDetail) return gitDetail;
  return message.split('\n').find(Boolean) || 'Unknown repository publish error.';
}

function normalizeText(value: unknown) {
  return String(value ?? '').trim();
}

interface PublishWorkspaceInput {
  workspacePath: string;
  branchName: string;
  commitMessage: string;
  repositoryUrl?: string;
}

interface WorkspacePublishResult {
  branchName: string;
  commitSha?: string;
  changed: boolean;
  changedFiles: string[];
  status: RepositoryPublishStatus;
  reason?: string;
}

function resolveWorkspaceCommitMessage(value: unknown): string {
  const message = normalizeText(value).replace(/[\r\n]+/g, ' ').trim();
  return message ? message.slice(0, 200) : 'chore: 工作区产物归档';
}

async function publishWorkspace({
  workspacePath,
  branchName,
  commitMessage,
  repositoryUrl,
}: PublishWorkspaceInput): Promise<WorkspacePublishResult> {
  const resolvedCommitMessage = resolveWorkspaceCommitMessage(commitMessage);
  let result: WorkspacePublishResult = {
    branchName,
    changed: false,
    changedFiles: [],
    status: 'synchronized',
  };
  try {
    await assertGitRepository(workspacePath);
    const targetRemote = repositoryUrl || String(process.env.TEMPLATE_REPO_URL || '').trim();
    if (!targetRemote) {
      const error = new Error('Workspace repositoryUrl is not configured.');
      error.statusCode = 500;
      throw error;
    }
    const currentRemote = (await execGit(['config', '--get', 'remote.origin.url'], { cwd: workspacePath })).stdout.trim();
    if (currentRemote !== targetRemote) {
      await execGit(['remote', 'set-url', 'origin', targetRemote], { cwd: workspacePath });
    }
    const currentBranch = (await execGit(['branch', '--show-current'], { cwd: workspacePath })).stdout.trim();
    if (currentBranch !== branchName) {
      const error = new Error('Local repository branch does not match branchName.');
      error.statusCode = 409;
      throw error;
    }

    const changed = Boolean((await execGit(['status', '--porcelain'], { cwd: workspacePath })).stdout.trim());
    result = { ...result, changed };
    let changedFiles: string[] = [];
    if (changed) {
      await execGit(['add', '--all'], { cwd: workspacePath });
      changedFiles = parseGitNameOnly((await execGit(
        ['diff', '--cached', '--name-only', '-z'], { cwd: workspacePath },
      )).stdout);
      if (!changedFiles.length) throw invalidRepository('Local changes could not be staged.');
      result = { ...result, changedFiles };
      await execGit(['commit', '-m', resolvedCommitMessage], { cwd: workspacePath });
    }
    changedFiles = await listUnpushedChangedFiles(workspacePath, branchName);
    result = { ...result, changed, changedFiles };

    await execGit(['push', 'origin', `HEAD:refs/heads/${branchName}`], { cwd: workspacePath });
    await assertCleanWorktree(workspacePath);
    const commitSha = (await execGit(['rev-parse', 'HEAD'], { cwd: workspacePath })).stdout.trim();
    await assertRemoteCommit(workspacePath, branchName, commitSha);
    return { ...result, commitSha, status: changed ? 'published' : 'synchronized' };
  } catch (error) {
    return { ...result, status: 'failed', reason: formatPublishError(error, branchName) };
  }
}

export { publishRepositories, publishWorkspace };
