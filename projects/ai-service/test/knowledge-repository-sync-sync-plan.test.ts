import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { closeServer, requestJson, requireRecord } from './helpers/httpTestHelpers';
import type { NextFunction, Request, Response } from 'express';
import { withRepositoryFixture } from './helpers/knowledgeTestHelpers';
const { createApp } = require('../src/app/createApp');
const { listDirectoryInventory } = require('../src/services/fileInventoryService');
const { executeFileSyncPlan } = require('../src/services/knowledgeWorkspaceSyncService');

test('必需来源缺失或类型不匹配时返回 partial 且工作区完全不变', async (t: TestContext) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-required-preflight-'));
  const knowledgeRoot = path.join(tempRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');
  const outputPath = path.join(workspacePath, 'output');
  const removePath = path.join(workspacePath, 'remove-me');
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));

  await fs.mkdir(path.join(knowledgeRoot, 'available'), { recursive: true });
  await fs.mkdir(outputPath, { recursive: true });
  await fs.mkdir(removePath, { recursive: true });
  await fs.writeFile(path.join(knowledgeRoot, 'available', 'source.txt'), 'new');
  await fs.writeFile(path.join(knowledgeRoot, 'wrong-type.txt'), 'file');
  await fs.writeFile(path.join(outputPath, 'old.txt'), 'old');
  await fs.writeFile(path.join(removePath, 'old.txt'), 'old');

  const result = await executeFileSyncPlan({
    knowledgeRoot,
    workspacePath,
    cleanups: [
      { targetDirectory: 'output' },
      { targetPaths: ['remove-me'] },
    ],
    copies: [
      {
        label: 'available',
        sourcePaths: ['available'],
        targetPath: 'output',
        type: 'directory',
      },
      {
        label: 'required-missing',
        sourcePaths: ['missing-one', 'missing-two'],
        targetPath: 'required-missing',
        type: 'directory',
      },
      {
        label: 'required-type-mismatch',
        sourcePaths: ['wrong-type.txt'],
        targetPath: 'required-type-mismatch',
        type: 'directory',
      },
    ],
  });

  assert.deepEqual(result, {
    status: 'partial',
    copied: [],
    missing: [
      {
        label: 'required-missing',
        sourcePaths: ['missing-one', 'missing-two'],
        targetPath: 'required-missing',
        type: 'directory',
      },
      {
        label: 'required-type-mismatch',
        sourcePaths: ['wrong-type.txt'],
        targetPath: 'required-type-mismatch',
        type: 'directory',
      },
    ],
  });
  assert.equal(await fs.readFile(path.join(outputPath, 'old.txt'), 'utf8'), 'old');
  assert.equal(await fs.readFile(path.join(removePath, 'old.txt'), 'utf8'), 'old');
  await assert.rejects(fs.access(path.join(outputPath, 'source.txt')), { code: 'ENOENT' });
  await assert.rejects(fs.access(path.join(workspacePath, 'required-missing')), { code: 'ENOENT' });
  await assert.rejects(fs.access(path.join(workspacePath, 'required-type-mismatch')), { code: 'ENOENT' });
});

test('必需目录部分来源缺失时不执行任何 cleanup 或 copy', async (t: TestContext) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-required-directory-preflight-'));
  const knowledgeRoot = path.join(tempRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');
  const outputPath = path.join(workspacePath, 'output');
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));

  await fs.mkdir(path.join(knowledgeRoot, 'available'), { recursive: true });
  await fs.mkdir(outputPath, { recursive: true });
  await fs.writeFile(path.join(knowledgeRoot, 'available', 'new.txt'), 'new');
  await fs.writeFile(path.join(outputPath, 'old.txt'), 'old');
  const requiredCopy = {
    label: 'required-layers',
    sourcePaths: ['available', 'missing'],
    targetPath: 'output',
    type: 'directory',
  };

  const result = await executeFileSyncPlan({
    knowledgeRoot,
    workspacePath,
    cleanups: [{ targetDirectory: 'output' }],
    copies: [requiredCopy],
  });

  assert.deepEqual(result, {
    status: 'partial',
    copied: [],
    missing: [requiredCopy],
  });
  assert.equal(await fs.readFile(path.join(outputPath, 'old.txt'), 'utf8'), 'old');
  await assert.rejects(fs.access(path.join(outputPath, 'new.txt')), { code: 'ENOENT' });
});

test('路径校验拒绝绝对路径、父级路径和符号链接越界', async (t: TestContext) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'local-path-boundary-'));
  const knowledgeRoot = path.join(tempRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');
  const outsidePath = path.join(tempRoot, 'outside');
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));
  await Promise.all([
    fs.mkdir(knowledgeRoot),
    fs.mkdir(workspacePath),
    fs.mkdir(outsidePath),
  ]);
  await fs.symlink(outsidePath, path.join(knowledgeRoot, 'outside-link'), 'dir');
  await fs.symlink(outsidePath, path.join(workspacePath, 'outside-link'), 'dir');

  await assert.rejects(
    listDirectoryInventory(knowledgeRoot, { roots: ['../outside'] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    listDirectoryInventory(knowledgeRoot, { roots: [outsidePath] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    listDirectoryInventory(knowledgeRoot, { roots: ['outside-link'] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    executeFileSyncPlan({
      knowledgeRoot,
      workspacePath,
      copies: [{ sourcePaths: ['outside-link'], targetPath: 'target', type: 'directory' }],
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(
    executeFileSyncPlan({
      knowledgeRoot,
      workspacePath,
      copies: [{ sourcePaths: ['missing'], targetPath: 'outside-link/target', type: 'directory' }],
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('同步计划完整预检失败时不执行已声明清理', async (t: TestContext) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-preflight-'));
  const knowledgeRoot = path.join(tempRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');
  const preservedPath = path.join(workspacePath, 'target', 'preserved.txt');
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));
  await fs.mkdir(knowledgeRoot);
  await fs.mkdir(path.dirname(preservedPath), { recursive: true });
  await fs.writeFile(preservedPath, 'keep');

  await assert.rejects(
    executeFileSyncPlan({
      knowledgeRoot,
      workspacePath,
      cleanups: [{ targetDirectory: 'target' }],
      copies: [{ sourcePaths: ['missing'], targetPath: '/outside', type: 'directory' }],
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  assert.equal(await fs.readFile(preservedPath, 'utf8'), 'keep');
});

test('复制阶段失败时回滚已执行的清理和复制', async (t: TestContext) => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-execution-rollback-'));
  const knowledgeRoot = path.join(tempRoot, 'knowledge');
  const workspacePath = path.join(tempRoot, 'workspace');
  const oldTarget = path.join(workspacePath, 'output', 'old.txt');
  t.after(() => fs.rm(tempRoot, { recursive: true, force: true }));

  await fs.mkdir(path.dirname(oldTarget), { recursive: true });
  await fs.mkdir(path.join(knowledgeRoot, 'available'), { recursive: true });
  await fs.writeFile(oldTarget, 'old');
  await fs.writeFile(path.join(knowledgeRoot, 'available', 'new.txt'), 'new');
  const sourceFile = path.join(knowledgeRoot, 'available.txt');
  await fs.writeFile(sourceFile, 'new file');

  await assert.rejects(executeFileSyncPlan({
    knowledgeRoot,
    workspacePath,
    cleanups: [{ targetDirectory: 'output' }],
    copies: [
      { sourcePaths: ['available.txt'], targetPath: 'generated/first.txt', type: 'file' },
      { sourcePaths: ['available'], targetPath: 'generated/first.txt', type: 'directory' },
    ],
  }));

  assert.equal(await fs.readFile(oldTarget, 'utf8'), 'old');
  await assert.rejects(fs.access(path.join(workspacePath, 'generated')));
});

test('HTTP 接口暴露中性清单、同步计划和任意产物读取', async () => {
  await withRepositoryFixture(async (fixture) => {
    const previousWorkspaceRoot = process.env.WORKSPACE_ROOT_DIR;
    process.env.WORKSPACE_ROOT_DIR = fixture.workspacePath;
    const artifactPath = path.join(fixture.workspacePath, 'artifacts', 'reports', 'result.md');
    await fs.mkdir(path.dirname(artifactPath), { recursive: true });
    await fs.writeFile(artifactPath, 'result');

    const app = createApp({
      config: { AI_EFFICIENCY_ACCESS_LOG: 'false' },
      logger: { log() {}, error() {} },
      requestLogger: (_req: Request, _res: Response, next: NextFunction) => next(),
      errorHooks: { logError() {} },
    });
    const server: Server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const knowledgeInventory = await requestJson(server, {
        method: 'POST',
        path: '/api/knowledge-repository/inventory',
        body: { roots: ['sources/base'] },
      });
      assert.equal(knowledgeInventory.statusCode, 200);
      const knowledgeInventoryBody = requireRecord(knowledgeInventory.body, 'knowledge inventory');
      assert.deepEqual(knowledgeInventoryBody.directories, ['sources/base', 'sources/base/nested']);
      assert.match(String(knowledgeInventoryBody.revision), /^[a-f0-9]{40}$/);
      const staleSync = await requestJson(server, {
        method: 'POST',
        path: '/api/workspaces/workspace-1/files/sync-from-knowledge',
        body: {
          knowledgeRevision: '0'.repeat(40),
          copies: [{ sourcePaths: ['sources/base'], targetPath: 'stale-target', type: 'directory' }],
        },
      });
      assert.equal(staleSync.statusCode, 200);
      assert.deepEqual(requireRecord(staleSync.body, 'stale sync response'), {
        status: 'stale', copied: [], missing: [], revision: knowledgeInventoryBody.revision,
      });
      await assert.rejects(fs.stat(path.join(fixture.workspacePath, 'workspace-1', 'stale-target')));

      const sync = await requestJson(server, {
        method: 'POST',
        path: '/api/workspaces/workspace-1/files/sync-from-knowledge',
        body: {
          knowledgeRevision: knowledgeInventoryBody.revision,
          copies: [{ sourcePaths: ['sources/base'], targetPath: 'synced', type: 'directory' }],
        },
      });
      assert.equal(sync.statusCode, 200);
      assert.deepEqual(requireRecord(sync.body, 'sync response'), {
        status: 'completed',
        copied: [{ sourcePath: 'sources/base', targetPath: 'synced' }],
        missing: [],
        revision: knowledgeInventoryBody.revision,
      });

      const workspaceInventory = await requestJson(server, {
        method: 'POST',
        path: '/api/workspaces/workspace-1/files/inventory',
        body: { roots: ['synced'] },
      });
      assert.equal(workspaceInventory.statusCode, 200);
      assert.deepEqual(
        requireRecord(workspaceInventory.body, 'workspace inventory'),
        { directories: ['synced', 'synced/nested'] },
      );

      const artifact = await requestJson(server, {
        method: 'POST',
        path: '/api/workspaces/workspace-1/artifacts/read',
        body: { path: 'reports/result.md' },
      });
      assert.equal(artifact.statusCode, 200);
      const artifactBody = requireRecord(artifact.body, 'artifact response');
      const artifactFile = requireRecord(artifactBody.file, 'artifact response file');
      assert.equal(artifactFile.path, await fs.realpath(artifactPath));
      assert.equal(artifactFile.content, 'result');
    } finally {
      await closeServer(server);
      if (previousWorkspaceRoot === undefined) delete process.env.WORKSPACE_ROOT_DIR;
      else process.env.WORKSPACE_ROOT_DIR = previousWorkspaceRoot;
    }
  });
});

function hasStatusCode(error: unknown, statusCode: number): boolean {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { statusCode?: unknown }).statusCode === statusCode;
}
