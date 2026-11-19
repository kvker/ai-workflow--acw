const fs = require('node:fs/promises');
const path = require('node:path');
import type { RepositoryPrepareStatus } from '../contracts/index.js';
import {
  GIT_DIFF_MAX_BUFFER,
  assertCleanWorktree,
  assertRemoteCommit,
  execGit,
  execGitAllowFailure,
  invalidRepository,
  listChangedFiles,
  localBranchExists,
  pathExists,
  readGitRevision,
} from './repositoryGit.js';

const MIGRATION_COMMIT_MESSAGE = 'chore: 迁移任务已有改动到重建分支';

export interface ReconcileResult {
  status: RepositoryPrepareStatus;
  sourceBranchName?: string;
  beforeRevision?: string;
  afterRevision?: string;
  changedFiles?: string[];
  carriedChanges?: boolean;
  abandonedChanges?: boolean;
  discardedPaths?: string[];
  branchChangedFiles?: string[];
}

/**
 * 把工作区旧分支上的改动迁移到重建后的目标分支。
 *
 * 目标分支（通常由外部平台基于默认分支重新创建）是只读基线：
 * - 只把旧分支的净改动以补丁方式追加到目标分支；
 * - 冲突的 hunk 直接舍弃，不覆盖目标分支内容；
 * - 不 reset、不 force push；合并后目标分支原 tip 必须是新 HEAD 的祖先。
 */
async function reconcileRepository({ branchName, localPath, sourceBranchName }: {
  branchName: string;
  localPath: string;
  sourceBranchName: string;
}): Promise<ReconcileResult> {
  const currentBranch = (await execGit(['branch', '--show-current'], { cwd: localPath })).stdout.trim();
  if (currentBranch === branchName) {
    let baseRef = await resolveDefaultBaseRef(localPath);
    let branchChangedFiles = baseRef ? await listBranchChangedFiles(localPath, baseRef) : [];
    if (branchChangedFiles.length) {
      await syncReusedBranch(localPath, branchName);
      // origin/main 可能落后于外部平台新建计划分支的基线；同步后再取一次默认基线，避免把其他任务的 main 提交算成本任务改动。
      baseRef = await refreshDefaultBase(localPath);
      branchChangedFiles = baseRef ? await listBranchChangedFiles(localPath, baseRef) : [];
    }
    return { status: 'reused', branchChangedFiles };
  }

  await assertNoGitOperationInProgress(localPath);

  const source = sourceBranchName || currentBranch;
  if (!source) throw invalidRepository('待迁移分支未知，无法自动迁移工作区改动。');

  let sourceRef = await resolveBranchRef(localPath, source);
  if (!sourceRef) {
    await tryFetchBranch(localPath, source);
    sourceRef = await resolveBranchRef(localPath, source);
  }
  if (!sourceRef) throw invalidRepository(`本地不存在待迁移分支：${source}。`);

  const dirty = Boolean((await execGit(['status', '--porcelain'], { cwd: localPath })).stdout.trim());
  if (dirty && currentBranch !== source) {
    throw invalidRepository('当前工作区分支与待迁移分支不一致，无法自动迁移未提交改动。');
  }
  if (dirty) {
    await execGit(['add', '--all'], { cwd: localPath });
    const staged = (await execGit(['diff', '--cached', '--name-only', '-z'], { cwd: localPath })).stdout;
    if (staged) await execGit(['commit', '-m', MIGRATION_COMMIT_MESSAGE], { cwd: localPath });
  }

  await tryFetchBranch(localPath, branchName);
  const targetRef = await resolveRemoteBranchRef(localPath, branchName);
  const baseRef = targetRef || await resolveDefaultBaseRef(localPath);
  if (!baseRef) throw invalidRepository('无法确定目标分支基线。');

  const patch = await createMigrationPatch(localPath, baseRef, sourceRef);
  let beforeRevision = '';
  let targetCheckedOut = false;
  try {
    if (targetRef) {
      await execGit(['checkout', '-B', branchName, targetRef], { cwd: localPath });
    } else {
      await execGit(['checkout', '-B', branchName, baseRef], { cwd: localPath });
    }
    targetCheckedOut = true;
    await assertCleanWorktree(localPath);
    beforeRevision = await readGitRevision(localPath);
    return await applyMigrationPatch({
      branchName,
      localPath,
      patch,
      source,
      sourceRef,
      beforeRevision,
    });
  } catch (error) {
    if (targetCheckedOut) {
      await restoreWorkspaceAfterFailedMigration({ localPath, source, sourceRef, beforeRevision });
    }
    throw error;
  }
}

async function applyMigrationPatch({
  branchName,
  localPath,
  patch,
  source,
  sourceRef,
  beforeRevision,
}: {
  branchName: string;
  localPath: string;
  patch: string;
  source: string;
  sourceRef: string;
  beforeRevision: string;
}): Promise<ReconcileResult> {
  let discardedPaths: string[] = [];
  let alreadyApplied = false;
  const preexistingRejected = new Set(await listRejectedPaths(localPath));
  if (patch.trim()) {
    const patchPath = path.join(localPath, '.git', `ai-branch-migration-${process.pid}-${Date.now()}.patch`);
    try {
      await fs.writeFile(patchPath, patch, 'utf8');
      const reverseCheck = await execGitAllowFailure(
        ['apply', '--binary', '--reverse', '--check', patchPath],
        { cwd: localPath },
      );
      if (reverseCheck.code === 0) {
        alreadyApplied = true;
      } else {
        const applied = await execGitAllowFailure(
          ['apply', '--binary', '--reject', '--whitespace=nowarn', patchPath],
          { cwd: localPath },
        );
        const rejectedPaths = (await listRejectedPaths(localPath))
          .filter((rejectedPath) => !preexistingRejected.has(rejectedPath));
        discardedPaths = await filterAlreadyPresentPaths(localPath, rejectedPaths, sourceRef);
        if (applied.code !== 0 && rejectedPaths.length === 0) {
          throw invalidRepository(`迁移补丁无法应用：${firstLine(applied.stderr) || '未知原因'}`);
        }
        alreadyApplied = rejectedPaths.length > 0 && discardedPaths.length === 0;
        await removeRejectedFiles(localPath, rejectedPaths);
      }
      const remainingRejected = (await listRejectedPaths(localPath))
        .filter((rejectedPath) => !preexistingRejected.has(rejectedPath));
      if (remainingRejected.length > 0) {
        throw invalidRepository('迁移后仍存在未清理的 .rej 文件。');
      }
    } finally {
      await fs.rm(patchPath, { force: true });
    }
  }

  await execGit(['add', '--all'], { cwd: localPath });
  const staged = (await execGit(['diff', '--cached', '--name-only', '-z'], { cwd: localPath })).stdout;
  if (staged) await execGit(['commit', '-m', MIGRATION_COMMIT_MESSAGE], { cwd: localPath });

  const afterRevision = await readGitRevision(localPath);
  const changedFiles = beforeRevision === afterRevision
    ? []
    : await listChangedFiles(localPath, beforeRevision, afterRevision);
  await assertTargetBaseAncestor(localPath, beforeRevision, afterRevision);
  await execGit(['push', 'origin', `HEAD:refs/heads/${branchName}`], { cwd: localPath });
  await assertCleanWorktree(localPath);
  await assertRemoteCommit(localPath, branchName, afterRevision);

  const sourceHadChanges = Boolean(patch.trim());
  const branchBaseRef = await refreshDefaultBase(localPath);
  const branchChangedFiles = branchBaseRef
    ? await listBranchChangedFiles(localPath, branchBaseRef)
    : changedFiles;
  return {
    status: 'migrated',
    sourceBranchName: source,
    beforeRevision,
    afterRevision,
    changedFiles,
    carriedChanges: changedFiles.length > 0,
    abandonedChanges: sourceHadChanges && !alreadyApplied && changedFiles.length === 0,
    discardedPaths,
    branchChangedFiles,
  };
}

async function restoreWorkspaceAfterFailedMigration({
  localPath,
  source,
  sourceRef,
  beforeRevision,
}: {
  localPath: string;
  source: string;
  sourceRef: string;
  beforeRevision: string;
}): Promise<void> {
  try {
    if (beforeRevision) await execGit(['reset', '--hard', beforeRevision], { cwd: localPath });
    if (await localBranchExists({ branchName: source, localPath })) {
      await execGit(['checkout', '--force', source], { cwd: localPath });
    } else {
      await execGit(['checkout', '--force', '-B', source, sourceRef], { cwd: localPath });
    }
  } catch {
    // 恢复失败保留现场，交由上层阻断和人工处理。
  }
}

async function assertTargetBaseAncestor(
  localPath: string,
  beforeRevision: string,
  afterRevision: string,
): Promise<void> {
  try {
    await execGit(['merge-base', '--is-ancestor', beforeRevision, afterRevision], { cwd: localPath });
  } catch {
    throw invalidRepository('迁移后目标分支基线不再是 HEAD 的祖先。');
  }
}

async function refreshDefaultBase(localPath: string): Promise<string> {
  const baseRef = await resolveDefaultBaseRef(localPath);
  const prefix = 'refs/remotes/origin/';
  if (!baseRef.startsWith(prefix)) return baseRef;
  const branchName = baseRef.slice(prefix.length);
  if (!branchName) return baseRef;
  await tryFetchBranch(localPath, branchName);
  return await resolveDefaultBaseRef(localPath);
}

async function syncReusedBranch(localPath: string, branchName: string): Promise<void> {
  await tryFetchBranch(localPath, branchName);
  const remoteRef = await resolveRemoteBranchRef(localPath, branchName);
  const localSha = await readGitRevision(localPath);
  if (!remoteRef) {
    await execGit(['push', 'origin', `HEAD:refs/heads/${branchName}`], { cwd: localPath });
    await assertRemoteCommit(localPath, branchName, localSha);
    return;
  }
  const remoteSha = (await execGit(['rev-parse', remoteRef], { cwd: localPath })).stdout.trim();
  if (remoteSha === localSha) return;
  if (await isAncestor(localPath, remoteSha, localSha)) {
    await execGit(['push', 'origin', `HEAD:refs/heads/${branchName}`], { cwd: localPath });
    await assertRemoteCommit(localPath, branchName, localSha);
    return;
  }
  if (await isAncestor(localPath, localSha, remoteSha)) {
    await assertCleanWorktree(localPath);
    await execGit(['merge', '--ff-only', remoteRef], { cwd: localPath });
    return;
  }
  throw invalidRepository('本地分支与远端目标分支已分叉，无法自动同步。');
}

async function isAncestor(localPath: string, ancestor: string, descendant: string): Promise<boolean> {
  try {
    await execGit(['merge-base', '--is-ancestor', ancestor, descendant], { cwd: localPath });
    return true;
  } catch {
    return false;
  }
}

async function assertNoGitOperationInProgress(localPath: string): Promise<void> {
  const markers = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply'];
  for (const marker of markers) {
    if (await pathExists(path.join(localPath, '.git', marker))) {
      throw invalidRepository('工作区存在进行中的 Git 操作，无法自动迁移。');
    }
  }
  const unmerged = (await execGit(['diff', '--name-only', '--diff-filter=U', '-z'], { cwd: localPath })).stdout;
  if (unmerged) throw invalidRepository('工作区存在未解决的合并冲突，无法自动迁移。');
}

async function resolveBranchRef(localPath: string, branchName: string): Promise<string> {
  if (await localBranchExists({ branchName, localPath })) return `refs/heads/${branchName}`;
  if (await remoteBranchExists(localPath, branchName)) return `refs/remotes/origin/${branchName}`;
  return '';
}

async function resolveRemoteBranchRef(localPath: string, branchName: string): Promise<string> {
  return await remoteBranchExists(localPath, branchName) ? `refs/remotes/origin/${branchName}` : '';
}

async function resolveDefaultBaseRef(localPath: string): Promise<string> {
  try {
    const head = (await execGit(['symbolic-ref', 'refs/remotes/origin/HEAD'], { cwd: localPath })).stdout.trim();
    if (head) return head;
  } catch {}
  for (const branchName of ['main', 'master']) {
    if (await remoteBranchExists(localPath, branchName)) return `refs/remotes/origin/${branchName}`;
  }
  return '';
}

async function remoteBranchExists(localPath: string, branchName: string): Promise<boolean> {
  try {
    await execGit(['rev-parse', '--verify', `refs/remotes/origin/${branchName}`], { cwd: localPath });
    return true;
  } catch {
    return false;
  }
}

async function tryFetchBranch(localPath: string, branchName: string): Promise<void> {
  try {
    await execGit([
      'fetch', 'origin', `+refs/heads/${branchName}:refs/remotes/origin/${branchName}`,
    ], { cwd: localPath });
  } catch {
    // 远端分支可能已随发布计划删除；保留本地分支作为迁移来源。
  }
}

async function createMigrationPatch(localPath: string, baseRef: string, sourceRef: string): Promise<string> {
  let mergeBase = '';
  try {
    mergeBase = (await execGit(['merge-base', baseRef, sourceRef], { cwd: localPath })).stdout.trim();
  } catch {}
  if (!mergeBase) {
    // 无共同基线时以空树为基线，把旧分支全部内容视为新增；与目标分支冲突的部分会被 apply 拒绝。
    mergeBase = (await execGit(['hash-object', '-t', 'tree', '/dev/null'], { cwd: localPath })).stdout.trim();
  }
  if (!mergeBase) throw invalidRepository('无法计算待迁移分支基线。');
  return (await execGit(
    ['diff', '--binary', '--full-index', `${mergeBase}..${sourceRef}`],
    { cwd: localPath, maxBuffer: GIT_DIFF_MAX_BUFFER },
  )).stdout;
}

async function listBranchChangedFiles(localPath: string, baseRef: string): Promise<string[]> {
  try {
    const output = (await execGit(
      ['diff', '--name-only', '-z', `${baseRef}...HEAD`],
      { cwd: localPath },
    )).stdout;
    return output.split('\0').filter((file) => file.length > 0);
  } catch {
    return [];
  }
}

async function listRejectedPaths(localPath: string): Promise<string[]> {
  const output = (await execGit(['ls-files', '--others', '-z'], { cwd: localPath })).stdout;
  const rejected = output
    .split('\0')
    .filter((file) => file.endsWith('.rej'))
    .map((file) => file.slice(0, -4));
  return [...new Set(rejected)].sort();
}

async function filterAlreadyPresentPaths(
  localPath: string,
  rejectedPaths: string[],
  sourceRef: string,
): Promise<string[]> {
  const remaining: string[] = [];
  for (const rejectedPath of rejectedPaths) {
    try {
      await execGit(['diff', '--quiet', sourceRef, '--', rejectedPath], { cwd: localPath });
    } catch {
      remaining.push(rejectedPath);
    }
  }
  return remaining;
}

async function removeRejectedFiles(localPath: string, rejectedPaths: string[]): Promise<void> {
  const root = path.resolve(localPath) + path.sep;
  for (const relativePath of rejectedPaths) {
    const resolved = path.resolve(localPath, `${relativePath}.rej`);
    if (!resolved.startsWith(root)) continue;
    await fs.rm(resolved, { force: true });
  }
}

function firstLine(value: string): string {
  return value.split('\n').map((line) => line.trim()).find(Boolean) || '';
}


export { reconcileRepository, refreshDefaultBase, listBranchChangedFiles };
