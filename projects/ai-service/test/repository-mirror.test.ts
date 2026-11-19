import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
const {
  cloneFromMirror,
  ensureRepositoryMirror,
  mirrorBranchExists,
} = require('../src/services/repositoryMirrorService');

const execFileAsync = promisify(execFile);
const IDENTITY_ARGS = ['-c', 'user.name=Test User', '-c', 'user.email=test@example.com'];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

async function commitAll(repoPath: string, message: string): Promise<void> {
  await git(repoPath, ['add', '.']);
  await git(repoPath, [...IDENTITY_ARGS, 'commit', '-m', message]);
}

interface MirrorFixture {
  mirrorRoot: string;
  remotePath: string;
  seedPath: string;
}

async function createMirrorFixture(t: TestContext): Promise<MirrorFixture> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-mirror-'));
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));
  const mirrorRoot = path.join(tempRoot, 'all-repos');
  const remotePath = path.join(tempRoot, 'remote.git');
  const seedPath = path.join(tempRoot, 'seed');
  await fs.mkdir(seedPath);
  await git(tempRoot, ['init', '--bare', '--initial-branch=main', remotePath]);
  await git(seedPath, ['init', '--initial-branch=main']);
  await fs.writeFile(path.join(seedPath, 'README.md'), 'seed v1');
  await commitAll(seedPath, 'v1');
  await git(seedPath, ['remote', 'add', 'origin', remotePath]);
  await git(seedPath, ['push', '-u', 'origin', 'main']);
  return { mirrorRoot, remotePath, seedPath };
}

function replaceEnvironment(t: TestContext, name: string, value: string | undefined): void {
  const previous = process.env[name];
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[name];
    else process.env[name] = previous;
  });
}

function hasStatusCode(error: unknown, statusCode: number): boolean {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { statusCode?: unknown }).statusCode === statusCode;
}

test('ALL_REPOS_ROOT_DIR 未配置时明确报配置错误', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', undefined);

  await assert.rejects(
    ensureRepositoryMirror(fixture.remotePath, 'app'),
    (error: unknown) => /ALL_REPOS_ROOT_DIR is not configured/.test(String(error)),
  );
});

test('镜像缺失时克隆创建并保持全量分支引用', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  await git(fixture.seedPath, ['checkout', '-b', 'feature/x']);
  await fs.writeFile(path.join(fixture.seedPath, 'branch-x.txt'), 'feature x');
  await commitAll(fixture.seedPath, 'feature x');
  await git(fixture.seedPath, ['push', '-u', 'origin', 'feature/x']);
  await git(fixture.seedPath, ['checkout', 'main']);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);

  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');

  assert.equal(mirrorDir, path.join(fixture.mirrorRoot, 'app'));
  await fs.access(path.join(mirrorDir, '.git'));
  assert.equal(await git(mirrorDir, ['config', 'gc.auto']), '0');
  assert.equal(await git(mirrorDir, ['rev-parse', 'refs/remotes/origin/main']), await git(fixture.seedPath, ['rev-parse', 'HEAD']));
  assert.equal(await mirrorBranchExists(mirrorDir, 'main'), true);
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/x'), true);
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/missing'), false);
  assert.equal(await git(mirrorDir, ['rev-parse', '--is-shallow-repository']), 'false');
});

test('每次使用时先 fetch：远端新提交与新增分支同步进入镜像', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);
  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');

  await fs.writeFile(path.join(fixture.seedPath, 'README.md'), 'seed v2');
  await commitAll(fixture.seedPath, 'v2');
  await git(fixture.seedPath, ['push', 'origin', 'main']);
  await git(fixture.seedPath, ['checkout', '-b', 'feature/y']);
  await fs.writeFile(path.join(fixture.seedPath, 'branch-y.txt'), 'feature y');
  await commitAll(fixture.seedPath, 'feature y');
  await git(fixture.seedPath, ['push', '-u', 'origin', 'feature/y']);
  await git(fixture.seedPath, ['checkout', 'main']);

  await ensureRepositoryMirror(fixture.remotePath, 'app');
  assert.equal(await git(mirrorDir, ['rev-parse', 'refs/remotes/origin/main']), await git(fixture.seedPath, ['rev-parse', 'HEAD']));
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/y'), true);
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/x'), false);
});

test('远端分支删除后镜像通过 prune 同步移除', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  await git(fixture.seedPath, ['checkout', '-b', 'feature/z']);
  await fs.writeFile(path.join(fixture.seedPath, 'branch-z.txt'), 'feature z');
  await commitAll(fixture.seedPath, 'feature z');
  await git(fixture.seedPath, ['push', '-u', 'origin', 'feature/z']);
  await git(fixture.seedPath, ['checkout', 'main']);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);
  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/z'), true);

  await git(fixture.seedPath, ['push', 'origin', '--delete', 'feature/z']);
  await ensureRepositoryMirror(fixture.remotePath, 'app');
  assert.equal(await mirrorBranchExists(mirrorDir, 'feature/z'), false);
});

test('镜像损坏时报错引导人工检修且不自动删除重建', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);
  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');
  await fs.rm(path.join(mirrorDir, '.git'), { recursive: true, force: true });

  await assert.rejects(
    ensureRepositoryMirror(fixture.remotePath, 'app'),
    (error: unknown) => /镜像目录不可用/.test(String(error)) && /检修/.test(String(error)),
  );
  await fs.access(mirrorDir);
});

test('同一镜像并发初始化只会拉取一次且全部等待完成', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);

  const [first, second] = await Promise.all([
    ensureRepositoryMirror(fixture.remotePath, 'app'),
    ensureRepositoryMirror(fixture.remotePath, 'app'),
  ]);

  assert.equal(first, second);
  await fs.access(path.join(first, '.git'));
  assert.equal(await git(first, ['config', 'gc.auto']), '0');
});

test('镜像更新失败时抛错而不是降级使用旧镜像', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);
  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');
  await fs.rm(path.join(mirrorDir, '.git'), { recursive: true, force: true });
  await fs.mkdir(path.join(mirrorDir, '.git'));

  await assert.rejects(
    ensureRepositoryMirror(fixture.remotePath, 'app'),
    (error: unknown) => hasStatusCode(error, 409),
  );
});


test('从镜像克隆的工作区补齐镜像中的全部远端分支引用', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  await git(fixture.seedPath, ['checkout', '-b', 'feature/x']);
  await fs.writeFile(path.join(fixture.seedPath, 'branch-x.txt'), 'feature x');
  await commitAll(fixture.seedPath, 'feature x');
  await git(fixture.seedPath, ['push', '-u', 'origin', 'feature/x']);
  await git(fixture.seedPath, ['checkout', 'main']);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);

  const mirrorDir = await ensureRepositoryMirror(fixture.remotePath, 'app');
  const workspacePath = path.join(fixture.mirrorRoot, '..', 'work', 'app');
  await fs.mkdir(path.dirname(workspacePath), { recursive: true });

  await cloneFromMirror({
    branchName: 'feature/x',
    fromMain: false,
    mirrorDir,
    repositoryUrl: fixture.remotePath,
    workspacePath,
  });

  assert.equal(await git(workspacePath, ['rev-parse', '--is-shallow-repository']), 'false');
  assert.equal(await git(workspacePath, ['rev-parse', 'refs/remotes/origin/feature/x']), await git(fixture.seedPath, ['rev-parse', 'refs/heads/feature/x']));
  assert.equal(await git(workspacePath, ['rev-parse', 'refs/remotes/origin/main']), await git(fixture.seedPath, ['rev-parse', 'main']));
  await execFileAsync('git', ['checkout', '-b', 'release', 'origin/feature/x'], { cwd: workspacePath });
  assert.equal(await git(workspacePath, ['branch', '--show-current']), 'release');
});
test('镜像远端地址不一致时拒绝复用已有镜像', async (t: TestContext) => {
  const fixture = await createMirrorFixture(t);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', fixture.mirrorRoot);
  await ensureRepositoryMirror(fixture.remotePath, 'app');

  await assert.rejects(
    ensureRepositoryMirror(path.join(fixture.mirrorRoot, '..', 'other.git'), 'app'),
    (error: unknown) => hasStatusCode(error, 409) && /remote does not match/.test(String(error)),
  );
});