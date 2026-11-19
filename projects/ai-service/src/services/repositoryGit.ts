const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { promisify } = require('node:util');
import { isNodeError, isRecord } from '../types.js';

interface RepositoryLocation {
  branchName: string;
  localPath: string;
}

export interface GitOptions {
  cwd?: string;
  maxBuffer?: number;
}

export interface GitResult {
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
const DEFAULT_GIT_MAX_BUFFER = 10 * 1024 * 1024;
export const GIT_DIFF_MAX_BUFFER = 100 * 1024 * 1024;

export async function execGit(args: string[], options: GitOptions = {}): Promise<GitResult> {
  try {
    return await execFileAsync('git', args, {
      ...(options.cwd ? { cwd: options.cwd } : {}),
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: options.maxBuffer || DEFAULT_GIT_MAX_BUFFER,
    });
  } catch (error) {
    if (isRecord(error) && error.killed && error.signal === 'SIGTERM') {
      const timeoutError = new Error('Git command timed out while preparing repository.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  }
}

export async function execGitAllowFailure(
  args: string[],
  options: GitOptions = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const result = await execGit(args, options);
    return { code: 0, ...result };
  } catch (error) {
    if (isRecord(error)) {
      return {
        code: typeof error.code === 'number' ? error.code : 1,
        stdout: typeof error.stdout === 'string' ? error.stdout : '',
        stderr: typeof error.stderr === 'string' ? error.stderr : '',
      };
    }
    return { code: 1, stdout: '', stderr: String(error || '') };
  }
}

export async function assertCleanWorktree(localPath: string): Promise<void> {
  const { stdout } = await execGit(['status', '--porcelain'], { cwd: localPath });
  if (!stdout.trim()) return;
  const error = new Error('Local repository has uncommitted changes.');
  error.statusCode = 409;
  throw error;
}

export async function readGitRevision(localPath: string): Promise<string> {
  const { stdout } = await execGit(['rev-parse', 'HEAD'], { cwd: localPath });
  const revision = stdout.trim();
  if (!/^[a-f0-9]{40,64}$/i.test(revision)) {
    const error = new Error('Local repository Git revision is invalid.');
    error.statusCode = 502;
    throw error;
  }
  return revision;
}

export async function listChangedFiles(
  localPath: string,
  beforeRevision: string,
  afterRevision: string,
): Promise<string[]> {
  const { stdout } = await execGit(['diff', '--name-only', `${beforeRevision}..${afterRevision}`], { cwd: localPath });
  return stdout.split('\n').map((file) => file.trim()).filter(Boolean);
}

export async function assertExpectedRemote(localPath: string, repositoryUrl: string): Promise<void> {
  const { stdout } = await execGit(['config', '--get', 'remote.origin.url'], { cwd: localPath });
  if (stdout.trim() === repositoryUrl) return;
  const error = new Error('Local repository remote does not match repositoryUrl.');
  error.statusCode = 409;
  throw error;
}

export async function localBranchExists({ branchName, localPath }: RepositoryLocation): Promise<boolean> {
  try {
    await execGit(['rev-parse', '--verify', `refs/heads/${branchName}`], { cwd: localPath });
    return true;
  } catch {
    return false;
  }
}

export function invalidRepository(message: string) {
  const error = new Error(message);
  error.statusCode = 409;
  return error;
}

export async function assertRemoteCommit(localPath: string, branchName: string, commitSha: string): Promise<void> {
  const output = (await execGit([
    'ls-remote', '--heads', 'origin', `refs/heads/${branchName}`,
  ], { cwd: localPath })).stdout.trim();
  const remoteSha = output.split(/\s+/)[0] || '';
  if (remoteSha === commitSha) return;
  throw invalidRepository('Remote branch does not match local HEAD after push.');
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return false;
    throw error;
  }
}
