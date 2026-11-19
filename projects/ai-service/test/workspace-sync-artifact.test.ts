import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
const { listArtifactInventory } = require('../src/services/workspaceArtifactService');
const { createWorkspaceFolder, resetWorkspace, syncWorkspace } = require('../src/services/workspaceService');

const execFileAsync = promisify(execFile);

test('Workspace 远端分支不存在时同步失败且不切换本地分支', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-sync-missing-'));
  const remotePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-sync-remote-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(remotePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  await execFileAsync('git', ['init', '--bare', remotePath], { cwd: root });
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', `file://${remotePath}`);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));
  const workspacePath = path.join(root, createWorkspaceFolder({ workspaceId: 'sync-missing' }));
  await initializeGitRepository(workspacePath, 'main');

  await assert.rejects(
    syncWorkspace({ workspaceId: 'sync-missing', branchName: 'feature/missing' }),
    (error: unknown) => hasStatusCode(error, 409),
  );
  assert.equal(await gitOutput(workspacePath, ['branch', '--show-current']), 'main');
});

test('首次 AI Loop 重建任务工作区并丢弃旧本地变更', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-'));
  const remotePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-remote-'));
  const sourcePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-source-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(remotePath, { recursive: true, force: true }),
    fs.rm(sourcePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', `file://${remotePath}`);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));
  await execFileAsync('git', ['init', '--bare', remotePath], { cwd: root });
  await initializeGitRepository(sourcePath, 'main');
  await execFileAsync('git', ['remote', 'add', 'origin', `file://${remotePath}`], { cwd: sourcePath });
  await execFileAsync('git', ['push', 'origin', 'main'], { cwd: sourcePath });
  await execFileAsync('git', ['checkout', '-b', 'task-reset'], { cwd: sourcePath });
  await execFileAsync('git', ['push', 'origin', 'task-reset'], { cwd: sourcePath });

  const workspacePath = path.join(root, createWorkspaceFolder({ workspaceId: 'reset-task' }));
  await execFileAsync('git', ['clone', '--branch', 'task-reset', `file://${remotePath}`, workspacePath], { cwd: root });

  await fs.writeFile(path.join(sourcePath, 'remote.txt'), 'latest');
  await execFileAsync('git', ['add', 'remote.txt'], { cwd: sourcePath });
  await execFileAsync('git', [
    '-c', 'user.name=Test User', '-c', 'user.email=test@example.com',
    'commit', '-m', 'prepare reset branch',
  ], { cwd: sourcePath });
  await execFileAsync('git', ['push', 'origin', 'task-reset'], { cwd: sourcePath });
  await fs.writeFile(path.join(workspacePath, 'dirty.txt'), 'discard me');

  let invalidatedSessionCount = 0;
  const resetLocks: string[] = [];
  const lifecycle = {
    async beforeDestructiveReset() { invalidatedSessionCount += 1; },
    async withWorkspaceReset(workspaceKey: string, action: () => Promise<unknown>) {
      resetLocks.push(workspaceKey);
      return action();
    },
  };
  const workspace = await resetWorkspace({
    workspaceId: 'reset-task', branchName: 'task-reset', resetToken: 'reset-token-1',
  }, lifecycle);

  assert.equal(workspace.workspaceId, 'reset-task');
  assert.equal(await gitOutput(workspacePath, ['branch', '--show-current']), 'task-reset');
  assert.equal(await gitOutput(workspacePath, ['status', '--porcelain']), '');
  assert.equal(await fs.readFile(path.join(workspacePath, 'remote.txt'), 'utf8'), 'latest');
  await assert.rejects(fs.access(path.join(workspacePath, 'dirty.txt')));

  await fs.writeFile(path.join(workspacePath, 'after-reset.txt'), 'preserve on retry');
  await execFileAsync('git', ['checkout', '-b', 'task-drifted-local'], { cwd: workspacePath });
  await assert.rejects(
    resetWorkspace({
      workspaceId: 'reset-task', branchName: 'task-reset', resetToken: 'reset-token-1',
    }),
    (error: unknown) => hasErrorContract(
      error, 409, 'WORKSPACE_RESET_IDENTITY_MISMATCH', '工作区重建代次与目标不一致',
    ),
  );
  await execFileAsync('git', ['checkout', 'task-reset'], { cwd: workspacePath });
  await resetWorkspace({
    workspaceId: 'reset-task', branchName: 'task-reset', resetToken: 'reset-token-1',
  }, lifecycle);
  assert.equal(invalidatedSessionCount, 1);
  assert.deepEqual(resetLocks, ['reset-task', workspacePath, 'reset-task', workspacePath]);
  assert.equal(await fs.readFile(path.join(workspacePath, 'after-reset.txt'), 'utf8'), 'preserve on retry');
  assert.deepEqual(
    JSON.parse(await fs.readFile(
      path.join(workspacePath, '.git', 'workspace-reset-receipt.json'),
      'utf8',
    )),
    { branchName: 'task-reset', resetToken: 'reset-token-1' },
  );
  await assert.rejects(fs.access(
    path.join(workspacePath, '.git', 'workspace-reset-receipt.json.tmp'),
  ));

  await assert.rejects(
    resetWorkspace({
      workspaceId: 'reset-task', branchName: 'task-drifted', resetToken: 'reset-token-1',
    }),
    (error: unknown) => hasErrorContract(
      error, 409, 'WORKSPACE_RESET_IDENTITY_MISMATCH', '工作区重建代次与目标不一致',
    ),
  );
  assert.equal(await fs.readFile(path.join(workspacePath, 'after-reset.txt'), 'utf8'), 'preserve on retry');
});

test('损坏的工作区重建回执阻断后续重建并保留现场', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-invalid-receipt-'));
  const remotePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-invalid-receipt-remote-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(remotePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', `file://${remotePath}`);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));
  await execFileAsync('git', ['init', '--bare', remotePath], { cwd: root });

  const workspacePath = path.join(root, createWorkspaceFolder({ workspaceId: 'invalid-receipt' }));
  await initializeGitRepository(workspacePath, 'task-invalid-receipt');
  await fs.writeFile(
    path.join(workspacePath, '.git', 'workspace-reset-receipt.json'),
    '{invalid-json',
  );
  await fs.writeFile(path.join(workspacePath, 'preserve.txt'), 'do not delete');

  await assert.rejects(
    resetWorkspace({
      workspaceId: 'invalid-receipt',
      branchName: 'task-invalid-receipt',
      resetToken: 'reset-token-new',
    }),
    (error: unknown) => hasErrorContract(
      error, 409, 'WORKSPACE_RESET_RECEIPT_INVALID', '工作区重建回执无效',
    ),
  );
  assert.equal(await fs.readFile(path.join(workspacePath, 'preserve.txt'), 'utf8'), 'do not delete');
});

test('绑定工作区不允许执行任务工作区重建', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-bound-'));
  const remotePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-reset-bound-remote-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(remotePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  replaceEnvironment(t, 'WORKSPACE_ROOT_DIR', root);
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', `file://${remotePath}`);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));
  await execFileAsync('git', ['init', '--bare', remotePath], { cwd: root });

  await assert.rejects(
    resetWorkspace({ workspaceId: 'bound-task', branchName: 'task-bound', resetToken: 'reset-token-1' }),
    (error: unknown) => hasErrorContract(error, 409, 'WORKSPACE_RESET_BOUND', '绑定工作区不允许重建'),
  );
});

test('任务工作区重建要求提供幂等代次', async () => {
  await assert.rejects(
    resetWorkspace({ workspaceId: 'reset-task', branchName: 'task-reset' }),
    (error: unknown) => hasErrorContract(error, 400, 'WORKSPACE_RESET_TOKEN_REQUIRED', '工作区重建代次不能为空'),
  );
});

test('产物清单递归包含 QA 反馈目录中的 JSON 和 Markdown 文件', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-inventory-'));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  await fs.mkdir(path.join(workspacePath, 'artifacts', 'qa', 'test-results', '191-20260824', 'artifacts'), { recursive: true });
  await fs.writeFile(path.join(workspacePath, 'artifacts', 'qa', 'test-results', '191-20260824', 'result.json'), '{}');
  await fs.writeFile(path.join(workspacePath, 'artifacts', 'qa', 'test-results', '191-20260824', 'artifacts', 'report.md'), '# report');

  const result = await listArtifactInventory(workspacePath);
  assert.deepEqual(result.files.map((file: { path: string }) => file.path).sort(), [
    'qa/test-results/191-20260824/artifacts/report.md',
    'qa/test-results/191-20260824/result.json',
  ]);
});

function replaceEnvironment(t: TestContext, name: string, value: string): void {
  const previous = process.env[name];
  process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

async function initializeGitRepository(repositoryPath: string, initialBranch = 'main'): Promise<void> {
  await fs.mkdir(repositoryPath, { recursive: true });
  await execFileAsync('git', ['init', `--initial-branch=${initialBranch}`], { cwd: repositoryPath });
  await fs.writeFile(path.join(repositoryPath, 'README.md'), 'workspace fixture');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repositoryPath });
  await execFileAsync('git', [
    '-c', 'user.name=Test User', '-c', 'user.email=test@example.com',
    'commit', '-m', 'initialize workspace',
  ], { cwd: repositoryPath });
}

async function gitOutput(repositoryPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd: repositoryPath });
  return stdout.trim();
}

function hasStatusCode(error: unknown, statusCode: number): boolean {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { statusCode?: unknown }).statusCode === statusCode;
}

function hasErrorContract(
  error: unknown,
  statusCode: number,
  code: string,
  codeZh: string,
): boolean {
  return hasStatusCode(error, statusCode)
    && (error as { code?: unknown }).code === code
    && (error as { codeZh?: unknown }).codeZh === codeZh;
}

test('Workspace 同步遇到 pull --rebase 冲突时回滚 rebase 状态', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-sync-conflict-'));
  const remotePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-sync-conflict-remote-'));
  const sourcePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-sync-conflict-source-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(remotePath, { recursive: true, force: true }),
    fs.rm(sourcePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', `file://${remotePath}`);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));

  const commit = (cwd: string, message: string) => execFileAsync('git', [
    '-c', 'user.name=Test User', '-c', 'user.email=test@example.com', 'commit', '-m', message,
  ], { cwd });

  await execFileAsync('git', ['init', '--bare', remotePath], { cwd: root });
  await initializeGitRepository(sourcePath, 'main');
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commit(sourcePath, 'add a');
  await execFileAsync('git', ['remote', 'add', 'origin', `file://${remotePath}`], { cwd: sourcePath });
  await execFileAsync('git', ['push', 'origin', 'main'], { cwd: sourcePath });

  const workspacePath = path.join(root, createWorkspaceFolder({ workspaceId: 'sync-conflict' }));
  await execFileAsync('git', ['clone', '--branch', 'main', `file://${remotePath}`, workspacePath], { cwd: root });

  await fs.writeFile(path.join(workspacePath, 'a.txt'), 'local change');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: workspacePath });
  await commit(workspacePath, 'local change');

  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'remote change');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commit(sourcePath, 'remote change');
  await execFileAsync('git', ['push', 'origin', 'main'], { cwd: sourcePath });

  await assert.rejects(
    syncWorkspace({ workspaceId: 'sync-conflict', branchName: 'main' }),
    (error: unknown) => Boolean(error),
  );
  assert.equal(await gitOutput(workspacePath, ['status', '--porcelain']), '', '失败后工作树应保持干净');
  for (const directory of ['.git/rebase-merge', '.git/rebase-apply']) {
    await assert.rejects(fs.access(path.join(workspacePath, directory)), '不应残留 rebase 中间态');
  }
});

