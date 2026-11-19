import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
const { prepareRepositories } = require('../src/services/repositoryService');

const execFileAsync = promisify(execFile);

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
    '-c', 'user.name=Test User',
    '-c', 'user.email=test@example.com',
    'commit', '-m', 'initialize workspace',
  ], { cwd: repositoryPath });
}

async function gitOutput(repositoryPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd: repositoryPath });
  return stdout.trim();
}

async function initializeMigrationFixture(t: TestContext, prefix: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), `${prefix}-`));
  const sourcePath = path.join(root, 'source');
  const remotePath = path.join(root, 'remote.git');
  const baseDir = path.join(root, 'repos');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await initializeGitRepository(sourcePath);
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'add base');
  await execFileAsync('git', ['clone', '--bare', sourcePath, remotePath], { cwd: root });

  const repositoryUrl = `file://${remotePath}`;
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));
  return { root, sourcePath, remotePath, baseDir, repositoryUrl };
}

async function commitAll(cwd: string, message: string): Promise<void> {
  await execFileAsync('git', [
    '-c', 'user.name=Test User',
    '-c', 'user.email=test@example.com',
    'commit', '-m', message,
  ], { cwd });
}

async function createRemoteBranch(
  sourcePath: string,
  remotePath: string,
  branchName: string,
  from = 'main',
): Promise<void> {
  await execFileAsync('git', ['checkout', from], { cwd: sourcePath });
  await execFileAsync('git', ['checkout', '-B', branchName], { cwd: sourcePath });
  await execFileAsync('git', ['push', remotePath, `${branchName}:${branchName}`], { cwd: sourcePath });
  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });
}

test('reconcile 模式把旧分支未提交改动迁移到重建后的新分支', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-dirty');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await createRemoteBranch(sourcePath, remotePath, 'feature/new');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  assert.equal(first.status, 'completed');
  const localPath = first.repositories[0].localPath as string;

  await fs.writeFile(path.join(localPath, 'a.txt'), 'base\nours\n');
  await fs.writeFile(path.join(localPath, 'new-file.txt'), 'carry me\n');

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  assert.equal(migrated.status, 'completed');
  const result = migrated.repositories[0];
  assert.equal(result.status, 'migrated');
  assert.equal(result.carriedChanges, true);
  assert.equal(result.abandonedChanges, false);
  assert.equal(result.sourceBranchName, 'feature/old');
  assert.equal(await gitOutput(localPath, ['branch', '--show-current']), 'feature/new');
  assert.equal(await gitOutput(localPath, ['status', '--porcelain']), '');
  assert.equal(await fs.readFile(path.join(localPath, 'new-file.txt'), 'utf8'), 'carry me\n');
  assert.match(await fs.readFile(path.join(localPath, 'a.txt'), 'utf8'), /ours/);
  assert.equal(
    await gitOutput(remotePath, ['rev-parse', 'refs/heads/feature/new']),
    await gitOutput(localPath, ['rev-parse', 'HEAD']),
  );

  const reused = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  assert.equal(reused.repositories[0].status, 'reused');
  assert.ok((reused.repositories[0].branchChangedFiles || []).includes('a.txt'));
  assert.ok((reused.repositories[0].branchChangedFiles || []).includes('new-file.txt'));
});

test('reconcile 模式冲突时保留新分支内容并记录被舍弃的路径', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-conflict');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await execFileAsync('git', ['checkout', 'feature/old'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\nours\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'old branch change');
  await execFileAsync('git', ['push', remotePath, 'feature/old:feature/old'], { cwd: sourcePath });

  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\ntheirs\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'main change');
  await execFileAsync('git', ['push', remotePath, 'main:main'], { cwd: sourcePath });
  await createRemoteBranch(sourcePath, remotePath, 'feature/new', 'main');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  const result = migrated.repositories[0];
  assert.equal(result.status, 'migrated');
  assert.equal(result.carriedChanges, false);
  assert.equal(result.abandonedChanges, true);
  assert.deepEqual(result.discardedPaths, ['a.txt']);
  assert.equal(await fs.readFile(path.join(localPath, 'a.txt'), 'utf8'), 'base\ntheirs\n');
  assert.equal(await gitOutput(localPath, ['status', '--porcelain']), '');
});

test('reconcile 模式部分冲突时迁移可应用改动并只舍弃冲突路径', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-partial');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await execFileAsync('git', ['checkout', 'feature/old'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\nours\n');
  await fs.writeFile(path.join(sourcePath, 'b.txt'), 'only ours\n');
  await execFileAsync('git', ['add', 'a.txt', 'b.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'old branch changes');
  await execFileAsync('git', ['push', remotePath, 'feature/old:feature/old'], { cwd: sourcePath });

  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\ntheirs\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'main change');
  await execFileAsync('git', ['push', remotePath, 'main:main'], { cwd: sourcePath });
  await createRemoteBranch(sourcePath, remotePath, 'feature/new', 'main');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  const result = migrated.repositories[0];
  assert.equal(result.status, 'migrated');
  assert.equal(result.carriedChanges, true);
  assert.equal(result.abandonedChanges, false);
  assert.deepEqual(result.discardedPaths, ['a.txt']);
  assert.equal(await fs.readFile(path.join(localPath, 'a.txt'), 'utf8'), 'base\ntheirs\n');
  assert.equal(await fs.readFile(path.join(localPath, 'b.txt'), 'utf8'), 'only ours\n');
  assert.equal(await gitOutput(localPath, ['status', '--porcelain']), '');
});

test('reconcile 模式在目标分支不存在时基于默认分支创建并推送', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-create');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await execFileAsync('git', ['checkout', 'feature/old'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'b.txt'), 'only ours\n');
  await execFileAsync('git', ['add', 'b.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'old branch change');
  await execFileAsync('git', ['push', remotePath, 'feature/old:feature/old'], { cwd: sourcePath });
  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/recreated',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  const result = migrated.repositories[0];
  assert.equal(result.status, 'migrated');
  assert.equal(result.carriedChanges, true);
  assert.equal(await gitOutput(localPath, ['branch', '--show-current']), 'feature/recreated');
  assert.equal(await fs.readFile(path.join(localPath, 'b.txt'), 'utf8'), 'only ours\n');
  assert.equal(
    await gitOutput(remotePath, ['rev-parse', 'refs/heads/feature/recreated']),
    await gitOutput(localPath, ['rev-parse', 'HEAD']),
  );
});

test('reconcile 模式分支未变化时保留未提交改动并直接复用', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-reuse');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;
  await fs.writeFile(path.join(localPath, 'a.txt'), 'base\ndirty\n');

  const reconciled = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  assert.equal(reconciled.repositories[0].status, 'reused');
  assert.equal(await fs.readFile(path.join(localPath, 'a.txt'), 'utf8'), 'base\ndirty\n');
});

test('reconcile 模式工作区改动与待迁移分支不一致时拒绝迁移并保留现场', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-refuse');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await createRemoteBranch(sourcePath, remotePath, 'feature/other');
  await createRemoteBranch(sourcePath, remotePath, 'feature/new');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;
  await fs.writeFile(path.join(localPath, 'a.txt'), 'base\ndirty\n');

  const reconciled = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/other',
      repositoryUrl,
    }],
  });
  const result = reconciled.repositories[0];
  assert.equal(result.status, 'failed');
  assert.match(result.reason || '', /当前工作区分支与待迁移分支不一致/);
  assert.equal(await gitOutput(localPath, ['branch', '--show-current']), 'feature/old');
  assert.equal(await fs.readFile(path.join(localPath, 'a.txt'), 'utf8'), 'base\ndirty\n');
});

test('reconcile 模式旧改动已存在于新分支时不重复提交也不判定为全部舍弃', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-already-applied');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await execFileAsync('git', ['checkout', 'feature/old'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\nsame\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'old branch change');
  await execFileAsync('git', ['push', remotePath, 'feature/old:feature/old'], { cwd: sourcePath });

  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base\nsame\n');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'main same change');
  await execFileAsync('git', ['push', remotePath, 'main:main'], { cwd: sourcePath });
  await createRemoteBranch(sourcePath, remotePath, 'feature/new', 'main');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;
  const before = await gitOutput(localPath, ['rev-parse', 'HEAD']);

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  const result = migrated.repositories[0];
  assert.equal(result.status, 'migrated');
  assert.equal(result.carriedChanges, false);
  assert.equal(result.abandonedChanges, false);
  assert.deepEqual(result.discardedPaths, []);
  assert.equal(await gitOutput(localPath, ['branch', '--show-current']), 'feature/new');
  assert.notEqual(await gitOutput(localPath, ['rev-parse', 'HEAD']), before);
});

test('reconcile 复用分支时会同步被重建的远端分支，避免已迁移改动只留在本地', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-resync');
  await createRemoteBranch(sourcePath, remotePath, 'feature/old');
  await createRemoteBranch(sourcePath, remotePath, 'feature/new');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/old', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;
  await fs.writeFile(path.join(localPath, 'new-file.txt'), 'carry me\n');

  const migrated = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{
      directoryName: 'source',
      branchName: 'feature/new',
      sourceBranchName: 'feature/old',
      repositoryUrl,
    }],
  });
  assert.equal(migrated.repositories[0].status, 'migrated');
  const localSha = await gitOutput(localPath, ['rev-parse', 'HEAD']);

  // 模拟发布计划被删除后重建：远端分支回到 main，迁移提交只在本地产分支上。
  await execFileAsync('git', ['push', remotePath, ':feature/new'], { cwd: sourcePath });
  await execFileAsync('git', ['push', remotePath, 'main:feature/new'], { cwd: sourcePath });
  assert.notEqual(await gitOutput(remotePath, ['rev-parse', 'refs/heads/feature/new']), localSha);

  const reused = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{ directoryName: 'source', branchName: 'feature/new', repositoryUrl }],
  });
  assert.equal(reused.repositories[0].status, 'reused');
  assert.ok((reused.repositories[0].branchChangedFiles || []).includes('new-file.txt'));
  assert.equal(await gitOutput(remotePath, ['rev-parse', 'refs/heads/feature/new']), localSha);
});

test('reconcile 复用分支会先刷新 origin/main，避免把其他任务的主干提交算成本任务改动', async (t: TestContext) => {
  const { sourcePath, remotePath, baseDir, repositoryUrl } = await initializeMigrationFixture(t, 'repository-reconcile-stale-main');
  await createRemoteBranch(sourcePath, remotePath, 'feature/new');

  const first = await prepareRepositories({
    baseDir,
    mode: 'prepare',
    repositories: [{ directoryName: 'source', branchName: 'feature/new', repositoryUrl }],
  });
  const localPath = first.repositories[0].localPath as string;
  const oldMain = await gitOutput(localPath, ['rev-parse', 'origin/main']);

  // 其他任务先推进 main；本地 origin/main 仍是旧提交。
  await fs.writeFile(path.join(sourcePath, 'main-only.txt'), 'other task\n');
  await execFileAsync('git', ['add', 'main-only.txt'], { cwd: sourcePath });
  await commitAll(sourcePath, 'other task main change');
  await execFileAsync('git', ['push', remotePath, 'main:main'], { cwd: sourcePath });

  // 模拟计划分支已快进到最新 main，但本地 origin/main 尚未刷新。
  await execFileAsync('git', [
    'fetch', 'origin', '+refs/heads/main:refs/remotes/origin/temp-main',
  ], { cwd: localPath });
  await execFileAsync('git', ['reset', '--hard', 'refs/remotes/origin/temp-main'], { cwd: localPath });
  await execFileAsync('git', ['update-ref', 'refs/remotes/origin/main', oldMain], { cwd: localPath });
  const head = await gitOutput(localPath, ['rev-parse', 'HEAD']);
  assert.notEqual(await gitOutput(localPath, ['rev-parse', 'origin/main']), head);

  const reused = await prepareRepositories({
    baseDir,
    mode: 'reconcile',
    repositories: [{ directoryName: 'source', branchName: 'feature/new', repositoryUrl }],
  });
  assert.equal(reused.repositories[0].status, 'reused');
  assert.deepEqual(reused.repositories[0].branchChangedFiles || [], []);
  assert.equal(await gitOutput(localPath, ['rev-parse', 'origin/main']), head);
});
