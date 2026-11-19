import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import { closeServer, requestJson, requireRecord } from './helpers/httpTestHelpers';
const { createApp } = require('../src/app/createApp');
const { publishRepositories, publishWorkspace } = require('../src/services/repositoryPublishService');

const execFileAsync = promisify(execFile);

test('仓库发布会提交变更、推送目标分支并对已同步仓库保持幂等', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  await fs.writeFile(path.join(fixture.repositoryPath, 'menu.txt'), '效能报表\n', 'utf8');

  const first = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [fixture.spec],
  });

  assert.equal(first.status, 'completed');
  assert.equal(first.repositories[0].status, 'published');
  assert.equal(first.repositories[0].changed, true);
  assert.deepEqual(first.repositories[0].changedFiles, ['menu.txt']);
  assert.match(first.repositories[0].commitSha || '', /^[a-f0-9]{40}$/);
  assert.equal(await git(fixture.repositoryPath, ['status', '--porcelain']), '');
  assert.equal(
    await git(fixture.remotePath, ['log', '-1', '--format=%s', fixture.branchName], true),
    'feat: 调整菜单文案',
  );

  const commitCount = await git(fixture.remotePath, ['rev-list', '--count', fixture.branchName], true);
  const second = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [fixture.spec],
  });

  assert.equal(second.status, 'completed');
  assert.equal(second.repositories[0].status, 'synchronized');
  assert.equal(second.repositories[0].changed, false);
  assert.deepEqual(second.repositories[0].changedFiles, []);
  assert.equal(await git(fixture.remotePath, ['rev-list', '--count', fixture.branchName], true), commitCount);
});

test('Push 被拒绝后保留本地提交，重试只补推送而不制造空提交', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  const hookPath = path.join(fixture.remotePath, 'hooks', 'pre-receive');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
  await fs.writeFile(path.join(fixture.repositoryPath, 'menu.txt'), '效能报表\n', 'utf8');

  const failed = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [fixture.spec],
  });

  assert.equal(failed.status, 'partial');
  assert.equal(failed.repositories[0].status, 'failed');
  assert.equal(failed.repositories[0].changed, true);
  assert.match(failed.repositories[0].reason || '', /rejected|pre-receive/i);
  assert.equal(await git(fixture.repositoryPath, ['status', '--porcelain']), '');
  const localCommitCount = await git(fixture.repositoryPath, ['rev-list', '--count', 'HEAD']);

  await fs.unlink(hookPath);
  const retried = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [fixture.spec],
  });

  assert.equal(retried.status, 'completed');
  assert.equal(retried.repositories[0].status, 'synchronized');
  assert.equal(retried.repositories[0].changed, false);
  assert.deepEqual(retried.repositories[0].changedFiles, ['menu.txt']);
  assert.equal(await git(fixture.repositoryPath, ['rev-list', '--count', 'HEAD']), localCommitCount);
  assert.equal(
    await git(fixture.remotePath, ['rev-parse', fixture.branchName], true),
    await git(fixture.repositoryPath, ['rev-parse', 'HEAD']),
  );
});

test('全部仓库发布成功后才返回 completed', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  const second = await addRepositoryFixture(fixture.root, fixture.baseDir, 'service', 'feature/service');
  await fs.writeFile(path.join(fixture.repositoryPath, 'menu.txt'), '效能报表\n', 'utf8');
  await fs.writeFile(path.join(second.repositoryPath, 'menu.txt'), '效能服务\n', 'utf8');

  const published = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整效能菜单',
    repositories: [fixture.spec, second.spec],
  });

  assert.equal(published.status, 'completed');
  assert.deepEqual(published.repositories.map((repository: { status: string }) => repository.status), [
    'published',
    'published',
  ]);
  assert.equal(
    await git(fixture.remotePath, ['rev-parse', fixture.branchName], true),
    await git(fixture.repositoryPath, ['rev-parse', 'HEAD']),
  );
  assert.equal(
    await git(second.remotePath, ['rev-parse', second.branchName], true),
    await git(second.repositoryPath, ['rev-parse', 'HEAD']),
  );
});

test('发布结果保留非 ASCII 文件名', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  await fs.writeFile(path.join(fixture.repositoryPath, '菜单.vue'), '页面\n', 'utf8');
  const published = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 更新菜单页面',
    repositories: [fixture.spec],
  });
  assert.deepEqual(published.repositories[0].changedFiles, ['菜单.vue']);
});

test('重试前新增改动时返回全部未推送提交文件', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  const hookPath = path.join(fixture.remotePath, 'hooks', 'pre-receive');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
  await fs.writeFile(path.join(fixture.repositoryPath, 'first.txt'), 'first\n', 'utf8');
  await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: first',
    repositories: [fixture.spec],
  });
  await fs.unlink(hookPath);
  await fs.writeFile(path.join(fixture.repositoryPath, 'second.txt'), 'second\n', 'utf8');
  const retried = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: second',
    repositories: [fixture.spec],
  });
  assert.deepEqual(retried.repositories[0].changedFiles, ['first.txt', 'second.txt']);
});

test('Commit 失败时返回 partial 并保留未提交改动', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  const hookPath = path.join(fixture.repositoryPath, '.git', 'hooks', 'pre-commit');
  await fs.writeFile(hookPath, '#!/bin/sh\nexit 1\n', { encoding: 'utf8', mode: 0o755 });
  await fs.writeFile(path.join(fixture.repositoryPath, 'menu.txt'), '效能报表\n', 'utf8');

  const failed = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [fixture.spec],
  });

  assert.equal(failed.status, 'partial');
  assert.equal(failed.repositories[0].status, 'failed');
  assert.equal(failed.repositories[0].changed, true);
  assert.notEqual(await git(fixture.repositoryPath, ['status', '--porcelain']), '');
  assert.equal(
    await git(fixture.remotePath, ['rev-parse', fixture.branchName], true),
    await git(fixture.repositoryPath, ['rev-parse', 'HEAD']),
  );
});

test('仓库发布拒绝错误分支并校验单行提交说明', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);

  const wrongBranch = await publishRepositories({
    baseDir: fixture.baseDir,
    commitMessage: 'feat: 调整菜单文案',
    repositories: [{ ...fixture.spec, branchName: 'feature/other' }],
  });
  assert.equal(wrongBranch.status, 'partial');
  assert.match(wrongBranch.repositories[0].reason || '', /目标分支不一致/);

  await assert.rejects(
    publishRepositories({
      baseDir: fixture.baseDir,
      commitMessage: 'feat: 第一行\n第二行',
      repositories: [fixture.spec],
    }),
    (error: unknown) => Number((error as { statusCode?: number }).statusCode) === 400,
  );
});

test('HTTP 发布接口解析 Workspace 并返回远端已同步的仓库结果', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-publish-http-'));
  const workspacePath = path.join(root, 'workspace');
  const baseDir = path.join(workspacePath, 'repos');
  const workspaceBranchName = 'task-http';
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(baseDir, { recursive: true });
  await git(workspacePath, ['init', '-b', workspaceBranchName]);
  const repository = await addRepositoryFixture(root, baseDir, 'web', 'feature/menu');
  await fs.writeFile(path.join(repository.repositoryPath, 'menu.txt'), '效能报表\n', 'utf8');

  const previousWorkspaceRoot = process.env.WORKSPACE_ROOT_DIR;
  process.env.WORKSPACE_ROOT_DIR = workspacePath;
  const app = createApp({
    config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
    logger: { log() {}, error() {} },
    requestLogger: (_req: Request, _res: Response, next: NextFunction) => next(),
    errorHooks: { logError() {} },
  });
  const server: Server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const response = await requestJson(server, {
      method: 'POST',
      path: `/api/workspaces/automation-task-http/repositories/publish?branchName=${workspaceBranchName}`,
      body: {
        commitMessage: 'feat: 调整菜单文案',
        repositories: [repository.spec],
      },
    });

    assert.equal(response.statusCode, 200);
    const body = requireRecord(response.body, 'repository publish response');
    assert.equal(body.status, 'completed');
    const workspace = requireRecord(body.workspace, 'repository publish workspace');
    assert.equal(workspace.id, 'automation-task-http');
    assert.equal(workspace.branchName, workspaceBranchName);
    const repositories = body.repositories as Array<Record<string, unknown>>;
    assert.equal(repositories[0].status, 'published');
    assert.equal(
      repositories[0].commitSha,
      await git(repository.remotePath, ['rev-parse', repository.branchName], true),
    );
  } finally {
    await closeServer(server);
    if (previousWorkspaceRoot === undefined) delete process.env.WORKSPACE_ROOT_DIR;
    else process.env.WORKSPACE_ROOT_DIR = previousWorkspaceRoot;
  }
});

async function createRepositoryFixture(t: TestContext) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-publish-'));
  const baseDir = path.join(root, 'repos');
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(baseDir, { recursive: true });
  return {
    root,
    baseDir,
    ...await addRepositoryFixture(root, baseDir, 'web', 'feature/menu'),
  };
}

async function addRepositoryFixture(root: string, baseDir: string, directoryName: string, branchName: string) {
  const repositoryPath = path.join(baseDir, directoryName);
  const remotePath = path.join(root, `${directoryName}.git`);
  await git(root, ['init', '--bare', '--initial-branch=main', remotePath]);
  await fs.mkdir(repositoryPath, { recursive: true });
  await git(repositoryPath, ['init', '-b', branchName]);
  await git(repositoryPath, ['config', 'user.name', 'AI Efficiency Test']);
  await git(repositoryPath, ['config', 'user.email', 'ai-efficiency-test@example.test']);
  await fs.writeFile(path.join(repositoryPath, 'menu.txt'), '报表\n', 'utf8');
  await git(repositoryPath, ['add', '--all']);
  await git(repositoryPath, ['commit', '-m', 'chore: initialize repository']);
  await git(repositoryPath, ['remote', 'add', 'origin', remotePath]);
  await git(repositoryPath, ['push', '-u', 'origin', branchName]);
  return {
    branchName,
    remotePath,
    repositoryPath,
    spec: {
      id: `repo-${directoryName}`,
      directoryName,
      branchName,
      repositoryUrl: remotePath,
    },
  };
}

async function git(cwd: string, args: string[], bare = false) {
  const commandArgs = bare ? ['--git-dir', cwd, ...args] : args;
  const result = await execFileAsync('git', commandArgs, { cwd });
  return String(result.stdout || '').trim();
}

test('工作区发布会提交变更、修正 origin 并推送到远端分支', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  await fs.writeFile(path.join(fixture.repositoryPath, 'snapshot.json'), '{"taskId":"1"}', 'utf8');
  // 把 origin 故意指错,验证 publish-workspace 会回写正确远端
  await git(fixture.repositoryPath, ['remote', 'set-url', 'origin', '/tmp/wrong-remote']);

  const result = await publishWorkspace({
    workspacePath: fixture.repositoryPath,
    branchName: fixture.branchName,
    commitMessage: 'docs: 工作区产物归档',
    repositoryUrl: fixture.remotePath,
  });

  assert.equal(result.status, 'published');
  assert.equal(result.changed, true);
  assert.deepEqual(result.changedFiles, ['snapshot.json']);
  assert.match(result.commitSha || '', /^[a-f0-9]{40}$/);
  assert.equal(await git(fixture.remotePath, ['log', '-1', '--format=%s', fixture.branchName], true), 'docs: 工作区产物归档');
  assert.equal(await git(fixture.repositoryPath, ['status', '--porcelain']), '');
});

test('工作区无变更时返回 synchronized 且不产生新提交', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  const before = await git(fixture.repositoryPath, ['rev-parse', 'HEAD']);
  const result = await publishWorkspace({
    workspacePath: fixture.repositoryPath,
    branchName: fixture.branchName,
    commitMessage: 'docs: noop',
    repositoryUrl: fixture.remotePath,
  });
  assert.equal(result.status, 'synchronized');
  assert.equal(result.changed, false);
  assert.equal(await git(fixture.repositoryPath, ['rev-parse', 'HEAD']), before);
});

test('工作区发布对 commitMessage 做单行化、截断与默认值', async (t: TestContext) => {
  const fixture = await createRepositoryFixture(t);
  await fs.writeFile(path.join(fixture.repositoryPath, 'snapshot.json'), '{"taskId":"1"}', 'utf8');

  const multiline = await publishWorkspace({
    workspacePath: fixture.repositoryPath,
    branchName: fixture.branchName,
    commitMessage: 'docs: 第一行\n第二行',
    repositoryUrl: fixture.remotePath,
  });
  assert.equal(multiline.status, 'published');
  assert.equal(await git(fixture.remotePath, ['log', '-1', '--format=%s', fixture.branchName], true), 'docs: 第一行 第二行');

  const longMessage = 'a'.repeat(250);
  await fs.writeFile(path.join(fixture.repositoryPath, 'snapshot.json'), '{"taskId":"2"}', 'utf8');
  const truncated = await publishWorkspace({
    workspacePath: fixture.repositoryPath,
    branchName: fixture.branchName,
    commitMessage: longMessage,
    repositoryUrl: fixture.remotePath,
  });
  assert.equal(truncated.status, 'published');
  const lastSubject = await git(fixture.remotePath, ['log', '-1', '--format=%s', fixture.branchName], true);
  assert.equal(lastSubject.length, 200);

  const defaulted = await publishWorkspace({
    workspacePath: fixture.repositoryPath,
    branchName: fixture.branchName,
    commitMessage: undefined,
    repositoryUrl: fixture.remotePath,
  });
  assert.equal(defaulted.status, 'synchronized');
});
