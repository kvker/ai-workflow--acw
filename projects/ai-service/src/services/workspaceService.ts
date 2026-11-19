const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const {
  getBoundWorkspacePath,
  getWorkspacesRoot,
} = require('../config/workspaceConfig');
const {
  assertWritablePathInsideRoot,
  encodeOpaquePathSegment,
  isPathInside,
} = require('./localPathService');
const {
  ensureRepositoryMirror,
  mirrorBranchExists,
} = require('./repositoryMirrorService');
const {
  WorkspaceExistsError,
  cloneWorkspaceFromMirror,
} = require('./workspaceMirrorProvisioning');
const { pullRebaseWithAbort } = require('./gitRebaseRecovery');
import { isNodeError, isRecord, type OpaqueMetadata, type WorkspaceDeleteResult, type WorkspaceDescriptor } from '../types.js';
import { deleteWorkspace as executeWorkspaceDelete, type WorkspaceDeleteLifecycle } from './workspaceDeleteService.js';
import { resetWorkspace as executeWorkspaceReset } from './workspaceResetService.js';

interface WorkspaceInput extends OpaqueMetadata {
  id?: unknown;
  workspaceId?: unknown;
  workspacePath?: unknown;
  branch?: unknown;
  branchName?: unknown;
  requirementKey?: unknown;
}

interface WorkspaceResetLifecycle {
  beforeDestructiveReset?(workspaceId: string): Promise<void>;
  withWorkspaceReset?<T>(workspaceId: string, action: () => Promise<T>): Promise<T>;
}

interface WorkspaceLocation {
  isBound: boolean;
  workspaceFolder: string;
  workspacePath: string;
}

interface WorkspaceBranchInput {
  branchName: string;
  workspacePath: string;
}

interface GitOptions {
  cwd?: string;
}

interface GitResult {
  stdout: string;
  stderr: string;
}

interface WorkspaceSyncSummary {
  beforeRevision: string;
  afterRevision: string;
  updated: boolean;
  changedFiles: string[];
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
const workspaceLocks = new Map<string, Promise<unknown>>();

class WorkspaceConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkspaceConfigError';
    this.statusCode = 500;
  }
}

async function ensureWorkspace(input: WorkspaceInput): Promise<WorkspaceDescriptor> {
  const workspaceId = normalizeRequiredOpaqueId(input?.workspaceId ?? input?.id, 'workspaceId is required.');
  const branchName = normalizeText(input?.branchName || input?.branch)
    || createDefaultBranchName(workspaceId);
  const workspace = await resolveWorkspaceLocation({ ...input, workspaceId });

  if (workspace.isBound) {
    return withWorkspaceLock(workspace.workspacePath, async () => {
      await assertGitWorkspace(workspace.workspacePath);
      return createWorkspaceResult({
        branchName,
        workspaceFolder: workspace.workspaceFolder,
        workspaceId,
        workspacePath: workspace.workspacePath,
      });
    });
  }

  return withWorkspaceLock(workspace.workspacePath, () => ensureWorkspaceUnlocked({
    branchName,
    requirementKey: normalizeText(input?.requirementKey),
    workspaceFolder: workspace.workspaceFolder,
    workspaceId,
    workspacePath: workspace.workspacePath,
  }));
}

async function inspectWorkspace(input: { workspaceId: unknown }): Promise<WorkspaceDescriptor> {
  const workspaceId = normalizeRequiredOpaqueId(input.workspaceId, 'workspaceId is required.');
  const boundWorkspacePath = getBoundWorkspacePath();
  const workspaceFolder = boundWorkspacePath
    ? path.basename(boundWorkspacePath)
    : createWorkspaceFolder({ workspaceId });
  const workspacePath = boundWorkspacePath || path.join(getWorkspacesRoot(), workspaceFolder);
  if (!await pathExists(workspacePath)) {
    const error = new Error('Workspace folder does not exist.');
    error.statusCode = 404;
    throw error;
  }
  await assertGitWorkspace(workspacePath);
  const { stdout } = await execGit(['branch', '--show-current'], { cwd: workspacePath });
  const branchName = normalizeText(stdout);
  if (!branchName) {
    const error = new Error('Workspace is not on a local branch.');
    error.statusCode = 409;
    throw error;
  }
  return createWorkspaceResult({ branchName, workspaceFolder, workspaceId, workspacePath });
}

async function syncWorkspace(input: { workspaceId: unknown; branchName?: unknown; requirementKey?: unknown }): Promise<{
  workspace: WorkspaceDescriptor;
  sync: WorkspaceSyncSummary;
}> {
  const workspaceId = normalizeRequiredOpaqueId(input.workspaceId, 'workspaceId is required.');
  const branchName = normalizeText(input.branchName) || createDefaultBranchName(workspaceId);
  const location = await resolveWorkspaceLocation({ workspaceId, branchName });
  return withWorkspaceLock(location.workspacePath, async () => {
    const existingWorkspace = await pathExists(location.workspacePath);
    if (!existingWorkspace && !await remoteBranchExists(branchName)) {
      const error = new Error('Workspace remote branch does not exist.');
      error.statusCode = 409;
      throw error;
    }
    const workspace = existingWorkspace
      ? createWorkspaceResult({ ...location, branchName, workspaceId })
      : await ensureWorkspaceUnlocked({
        branchName,
        requirementKey: normalizeText(input.requirementKey),
        workspaceFolder: location.workspaceFolder,
        workspaceId,
        workspacePath: location.workspacePath,
      });
    await assertGitWorkspace(workspace.workspacePath);
    await assertCleanWorkspace(workspace.workspacePath);
    if (!await localBranchExists({ branchName, workspacePath: workspace.workspacePath })
      && !await remoteBranchExists(branchName)) {
      const error = new Error('Workspace remote branch does not exist.');
      error.statusCode = 409;
      throw error;
    }
    await ensureWorkspaceBranch({ branchName, workspacePath: workspace.workspacePath });
    const beforeRevision = await readGitRevision(workspace.workspacePath);
    await execGit(['fetch', 'origin', `+refs/heads/${branchName}:refs/remotes/origin/${branchName}`], {
      cwd: workspace.workspacePath,
    });
    await pullRebaseWithAbort(execGit, branchName, workspace.workspacePath);
    const afterRevision = await readGitRevision(workspace.workspacePath);
    const changedFiles = beforeRevision === afterRevision
      ? []
      : await listChangedFiles(workspace.workspacePath, beforeRevision, afterRevision);
    return {
      workspace: { ...workspace, branchName },
      sync: { beforeRevision, afterRevision, updated: beforeRevision !== afterRevision, changedFiles },
    };
  });
}

async function resetWorkspace(input: {
  workspaceId: unknown;
  branchName?: unknown;
  requirementKey?: unknown;
  resetToken?: unknown;
}, lifecycle: WorkspaceResetLifecycle = {}): Promise<WorkspaceDescriptor> {
  return executeWorkspaceReset(input, {
    assertGitWorkspace,
    getCurrentBranch,
    beforeDestructiveReset: lifecycle.beforeDestructiveReset || (async () => undefined),
    createDefaultBranchName,
    ensureWorkspaceUnlocked,
    normalizeWorkspaceId: normalizeRequiredOpaqueId,
    resolveWorkspaceLocation,
    withWorkspaceLock,
    withWorkspaceReset: lifecycle.withWorkspaceReset || (async (_workspaceId, action) => action()),
  });
}

async function deleteWorkspace(input: { workspaceId: unknown }, lifecycle: WorkspaceDeleteLifecycle = {}): Promise<WorkspaceDeleteResult> {
  return executeWorkspaceDelete(input, {
    assertGitWorkspace,
    beforeDestructiveDelete: lifecycle.beforeDestructiveDelete || (async () => undefined),
    normalizeWorkspaceId: normalizeRequiredOpaqueId,
    resolveWorkspaceLocation,
    withWorkspaceLock,
    withWorkspaceDelete: lifecycle.withWorkspaceDelete || (async (_workspaceId, action) => action()),
  });
}

async function ensureWorkspaceUnlocked({ branchName, workspaceFolder, workspaceId, workspacePath }: WorkspaceDescriptor & { requirementKey?: string }): Promise<WorkspaceDescriptor> {
  await fs.mkdir(path.dirname(workspacePath), { recursive: true });

  if (await pathExists(workspacePath)) {
    await ensureWorkspaceBranch({ branchName, workspacePath });
  } else {
    await cloneWorkspaceFromMirror({
      branchName,
      templateUrl: getTemplateRepositoryUrl(),
      workspacePath,
    });
  }

  return createWorkspaceResult({ branchName, workspaceFolder, workspaceId, workspacePath });
}

async function getCurrentBranch(workspacePath: string): Promise<string> {
  const { stdout } = await execGit(['branch', '--show-current'], { cwd: workspacePath });
  return stdout.trim();
}

function createWorkspaceResult({ branchName, workspaceFolder, workspaceId, workspacePath }: WorkspaceDescriptor): WorkspaceDescriptor {
  return { branchName, workspaceFolder, workspaceId, workspacePath };
}

function withWorkspaceLock<T>(lockKey: string, task: () => Promise<T>): Promise<T> {
  const current = workspaceLocks.get(lockKey);
  let pending!: Promise<T>;
  pending = (current
    ? current.catch(() => undefined)
    : Promise.resolve(undefined))
    .then(task)
    .finally(() => {
      if (workspaceLocks.get(lockKey) === pending) workspaceLocks.delete(lockKey);
    });
  workspaceLocks.set(lockKey, pending);
  return pending;
}

async function resolveWorkspaceLocation(input: WorkspaceInput): Promise<WorkspaceLocation> {
  const workspaceId = normalizeRequiredOpaqueId(input?.workspaceId ?? input?.id, 'workspaceId is required.');
  const requestedWorkspacePath = normalizeText(input?.workspacePath);
  if (requestedWorkspacePath) {
    const workspacePath = path.resolve(requestedWorkspacePath);
    const workspaceRoot = resolveAllowedWorkspaceRoot(workspacePath);
    if (!workspaceRoot) throwInvalidWorkspacePath();
    await fs.mkdir(workspaceRoot, { recursive: true });
    await assertWritablePathInsideRoot(workspaceRoot, workspacePath, 'workspacePath');
    return {
      isBound: false,
      workspaceFolder: resolveWorkspaceFolder(workspaceRoot, workspacePath),
      workspacePath,
    };
  }

  const boundWorkspacePath = getBoundWorkspacePath();
  if (boundWorkspacePath) {
    return {
      isBound: true,
      workspaceFolder: path.basename(boundWorkspacePath),
      workspacePath: boundWorkspacePath,
    };
  }

  const workspaceFolder = createWorkspaceFolder({ workspaceId });
  return {
    isBound: false,
    workspaceFolder,
    workspacePath: path.join(getWorkspacesRoot(), workspaceFolder),
  };
}

function resolveAllowedWorkspaceRoot(workspacePath: string): string | null {
  return getAllowedWorkspaceRoots().find((rootPath) => isPathInside(rootPath, workspacePath)) || null;
}

function getAllowedWorkspaceRoots(): string[] {
  return [...new Set([
    getBoundWorkspacePath(),
    getWorkspacesRoot(),
  ].filter((rootPath): rootPath is string => Boolean(rootPath)).map((rootPath) => path.resolve(rootPath)))];
}

function resolveWorkspaceFolder(workspaceRoot: string, workspacePath: string): string {
  return path.relative(workspaceRoot, workspacePath) || path.basename(workspacePath);
}

function createWorkspaceFolder({ workspaceId }: { workspaceId: string }): string {
  return encodeOpaquePathSegment(workspaceId);
}

function createDefaultBranchName(workspaceId: string): string {
  const encodedId = encodeOpaquePathSegment(workspaceId);
  return encodedId.startsWith('~')
    ? `opaque-workspace/${encodedId.slice(1)}`
    : `workspace-${encodedId}`;
}

function throwInvalidWorkspacePath(): never {
  const error = new Error('workspacePath must be inside an allowed workspace root.');
  error.statusCode = 400;
  throw error;
}

async function ensureWorkspaceBranch({ branchName, workspacePath }: WorkspaceBranchInput): Promise<void> {
  await assertGitWorkspace(workspacePath);

  if (await localBranchExists({ branchName, workspacePath })) {
    await execGit(['checkout', branchName], { cwd: workspacePath });
    return;
  }

  if (await remoteBranchExists(branchName)) {
    await execGit(['fetch', 'origin', `${branchName}:${branchName}`], { cwd: workspacePath });
    await execGit(['checkout', branchName], { cwd: workspacePath });
    return;
  }

  if (!await localBranchExists({ branchName: 'main', workspacePath })) {
    await execGit(['fetch', 'origin', 'main:main'], { cwd: workspacePath });
  }
  await execGit(['checkout', 'main'], { cwd: workspacePath });
  await execGit(['checkout', '-b', branchName], { cwd: workspacePath });
  await execGit(['branch', '-D', 'main'], { cwd: workspacePath });
}

async function assertGitWorkspace(workspacePath: string): Promise<void> {
  try {
    const stats = await fs.stat(workspacePath);
    if (!stats.isDirectory()) throw new Error('Workspace path is not a directory.');
    const { stdout } = await execGit(['rev-parse', '--show-toplevel'], { cwd: workspacePath });
    const [realWorkspacePath, realGitRoot] = await Promise.all([
      fs.realpath(workspacePath),
      fs.realpath(stdout.trim()),
    ]);
    if (realWorkspacePath === realGitRoot) return;
  } catch {
    // 统一转换为可供工作区准备和会话创建复用的领域错误。
  }
  const error = new Error('Workspace folder exists but is not a git repository.');
  error.statusCode = 409;
  throw error;
}

async function assertCleanWorkspace(workspacePath: string): Promise<void> {
  const { stdout } = await execGit(['status', '--porcelain'], { cwd: workspacePath });
  if (!stdout.trim()) return;
  const error = new Error('Workspace has uncommitted changes and cannot be synchronized.');
  error.statusCode = 409;
  throw error;
}

async function readGitRevision(workspacePath: string): Promise<string> {
  const { stdout } = await execGit(['rev-parse', 'HEAD'], { cwd: workspacePath });
  const revision = stdout.trim();
  if (!/^[a-f0-9]{40,64}$/i.test(revision)) {
    const error = new Error('Workspace Git revision is invalid.');
    error.statusCode = 502;
    throw error;
  }
  return revision;
}

async function listChangedFiles(workspacePath: string, beforeRevision: string, afterRevision: string): Promise<string[]> {
  const { stdout } = await execGit(['diff', '--name-only', `${beforeRevision}..${afterRevision}`], { cwd: workspacePath });
  return stdout.split('\n').map((file) => file.trim()).filter(Boolean);
}

async function localBranchExists({ branchName, workspacePath }: WorkspaceBranchInput): Promise<boolean> {
  try {
    await execGit(['rev-parse', '--verify', branchName], { cwd: workspacePath });
    return true;
  } catch {
    return false;
  }
}

async function remoteBranchExists(branchName: string): Promise<boolean> {
  const mirrorDir = await ensureRepositoryMirror(getTemplateRepositoryUrl(), 'workspace-template');
  return mirrorBranchExists(mirrorDir, branchName);
}

function getTemplateRepositoryUrl(): string {
  const repositoryUrl = String(process.env.TEMPLATE_REPO_URL || '').trim();
  if (repositoryUrl) return repositoryUrl;
  throw new WorkspaceConfigError('TEMPLATE_REPO_URL is not configured.');
}

async function getWorkspaceRepositoryUrl(workspacePath: string): Promise<string> {
  try {
    const { stdout } = await execGit(['config', '--get', 'remote.origin.url'], { cwd: workspacePath });
    return stdout.trim() || getTemplateRepositoryUrl();
  } catch {
    return getTemplateRepositoryUrl();
  }
}

async function requireWorkspaceRepositoryUrl(workspacePath: string): Promise<string> {
  try {
    const { stdout } = await execGit(['config', '--get', 'remote.origin.url'], { cwd: workspacePath });
    const repositoryUrl = stdout.trim();
    if (repositoryUrl) return repositoryUrl;
  } catch {
    // 统一转换为工作区检查失败，避免用模板仓库地址伪造任务仓库。
  }
  const error = new Error('Workspace remote.origin.url is missing.');
  error.statusCode = 409;
  throw error;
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
      const timeoutError = new Error('Git command timed out while preparing workspace.');
      timeoutError.statusCode = 504;
      throw timeoutError;
    }
    throw error;
  }
}
function normalizeText(value: unknown): string {
  return String(value ?? '').trim();
}

function normalizeRequiredOpaqueId(value: unknown, message: string): string {
  const text = String(value ?? '');
  if (text.trim()) return text;
  const error = new Error(message);
  error.statusCode = 400;
  throw error;
}

export {
  WorkspaceConfigError,
  WorkspaceExistsError,
  assertGitWorkspace,
  createDefaultBranchName,
  createWorkspaceFolder,
  deleteWorkspace,
  ensureWorkspace,
  getWorkspaceRepositoryUrl,
  inspectWorkspace,
  resetWorkspace,
  syncWorkspace,
  requireWorkspaceRepositoryUrl,
  resolveWorkspaceLocation,
};
