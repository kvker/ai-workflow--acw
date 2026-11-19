import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
const { prepareRepositories } = require('../src/services/repositoryService');

const execFileAsync = promisify(execFile);

test('仓库准备克隆后补齐镜像中的全部远端分支引用', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-prepare-branches-'));
  const sourcePath = path.join(root, 'source');
  const remotePath = path.join(root, 'remote.git');
  const baseDir = path.join(root, 'repos');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await initializeGitRepository(sourcePath);
  await execFileAsync('git', ['checkout', '-b', 'feature/x'], { cwd: sourcePath });
  await fs.writeFile(path.join(sourcePath, 'branch-x.txt'), 'feature x');
  await execFileAsync('git', ['add', 'branch-x.txt'], { cwd: sourcePath });
  await execFileAsync('git', ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com', 'commit', '-m', 'add feature x'], { cwd: sourcePath });
  await execFileAsync('git', ['checkout', 'main'], { cwd: sourcePath });
  await execFileAsync('git', ['clone', '--bare', sourcePath, remotePath], { cwd: root });

  const repositoryUrl = `file://${remotePath}`;
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));

  const prepared = await prepareRepositories({
    baseDir,
    repositories: [{ directoryName: 'source', branchName: 'main', repositoryUrl }],
  });
  assert.equal(prepared.status, 'completed');
  const repositoryPath = prepared.repositories[0].localPath as string;

  assert.equal(await gitOutput(repositoryPath, ['rev-parse', 'refs/remotes/origin/main']), await gitOutput(sourcePath, ['rev-parse', 'main']));
  assert.equal(await gitOutput(repositoryPath, ['rev-parse', 'refs/remotes/origin/feature/x']), await gitOutput(sourcePath, ['rev-parse', 'feature/x']));
  await execFileAsync('git', ['checkout', '-b', 'release', 'origin/feature/x'], { cwd: repositoryPath });
  assert.equal(await gitOutput(repositoryPath, ['branch', '--show-current']), 'release');
});

test('仓库默认分支为 master 时按 master 准备成功', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-prepare-master-'));
  const sourcePath = path.join(root, 'source');
  const remotePath = path.join(root, 'remote.git');
  const baseDir = path.join(root, 'repos');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await initializeGitRepository(sourcePath, 'master');
  await execFileAsync('git', ['clone', '--bare', sourcePath, remotePath], { cwd: root });
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));

  const prepared = await prepareRepositories({
    baseDir,
    repositories: [{
      directoryName: 'source-master',
      branchName: 'master',
      repositoryUrl: `file://${remotePath}`,
    }],
  });
  assert.equal(prepared.status, 'completed');
  assert.equal(prepared.repositories[0].status, 'cloned');
  const repositoryPath = prepared.repositories[0].localPath as string;
  assert.equal(await gitOutput(repositoryPath, ['branch', '--show-current']), 'master');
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
    '-c', 'user.name=Test User',
    '-c', 'user.email=test@example.com',
    'commit', '-m', 'initialize workspace',
  ], { cwd: repositoryPath });
}

async function gitOutput(repositoryPath: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd: repositoryPath });
  return stdout.trim();
}

test('仓库更新遇到 pull --rebase 冲突时回滚 rebase 状态', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-prepare-rebase-'));
  const sourcePath = path.join(root, 'source');
  const remotePath = path.join(root, 'remote.git');
  const baseDir = path.join(root, 'repos');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const commit = (cwd: string, message: string) => execFileAsync('git', [
    '-c', 'user.name=Test User',
    '-c', 'user.email=test@example.com',
    'commit', '-m', message,
  ], { cwd });

  await initializeGitRepository(sourcePath);
  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'base');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commit(sourcePath, 'add a');
  await execFileAsync('git', ['clone', '--bare', sourcePath, remotePath], { cwd: root });
  const repositoryUrl = `file://${remotePath}`;
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));

  const first = await prepareRepositories({
    baseDir,
    repositories: [{ directoryName: 'source', branchName: 'main', repositoryUrl }],
  });
  assert.equal(first.status, 'completed');
  const localPath = first.repositories[0].localPath as string;

  await fs.writeFile(path.join(localPath, 'a.txt'), 'local change');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: localPath });
  await commit(localPath, 'local change');

  await fs.writeFile(path.join(sourcePath, 'a.txt'), 'remote change');
  await execFileAsync('git', ['add', 'a.txt'], { cwd: sourcePath });
  await commit(sourcePath, 'remote change');
  await execFileAsync('git', ['push', remotePath, 'main'], { cwd: sourcePath });

  const second = await prepareRepositories({
    baseDir,
    repositories: [{ directoryName: 'source', branchName: 'main', repositoryUrl }],
  });
  assert.equal(second.status, 'partial');
  assert.equal(second.repositories[0].status, 'failed');
  assert.equal(await gitOutput(localPath, ['status', '--porcelain']), '', '失败后工作树应保持干净');
  const inProgress = [
    path.join(localPath, '.git', 'rebase-merge'),
    path.join(localPath, '.git', 'rebase-apply'),
  ];
  for (const directory of inProgress) {
    await assert.rejects(fs.access(directory), '不应残留 rebase 中间态');
  }
});
