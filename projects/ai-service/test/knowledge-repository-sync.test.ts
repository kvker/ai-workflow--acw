import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { createRepositoryFixture, git, commitAll, writeKnowledgeVersion, pushVersion, withRepositoryFixture } from './helpers/knowledgeTestHelpers';
const { listDirectoryInventory } = require('../src/services/fileInventoryService');
const { prepareKnowledgeRepositoryForRead } = require('../src/services/knowledgeRepositoryService');
const { executeFileSyncPlan } = require('../src/services/knowledgeWorkspaceSyncService');

test('目录清单读取前 fast-forward 到远端 main', async () => {
  await withRepositoryFixture(async (fixture) => {
    await pushVersion(fixture, 'v2');

    const inventory = await prepareKnowledgeRepositoryForRead(({ repositoryRoot }: { repositoryRoot: string }) => (
      listDirectoryInventory(repositoryRoot, { roots: ['releases'] })
    ));

    assert.deepEqual(inventory, { directories: ['releases', 'releases/v1', 'releases/v2'] });
    assert.equal(
      await git(fixture.localPath, ['rev-parse', 'HEAD']),
      await git(fixture.seedPath, ['rev-parse', 'HEAD']),
    );
  });
});

test('配置来源分支在本地不存在时从远端建立跟踪分支', async () => {
  const repositoryBranch = 'feat/knowledge-materials';
  await withRepositoryFixture(async (fixture) => {
    await git(fixture.seedPath, ['checkout', '-b', repositoryBranch]);
    await writeKnowledgeVersion(fixture.seedPath, 'feature-v1');
    await commitAll(fixture.seedPath, 'feature-v1');
    await git(fixture.seedPath, ['push', '-u', 'origin', repositoryBranch]);

    const state = await prepareKnowledgeRepositoryForRead();
    const inventory = await listDirectoryInventory(fixture.localPath, { roots: ['releases'] });

    assert.equal(state.branch, repositoryBranch);
    assert.equal(await git(fixture.localPath, ['branch', '--show-current']), repositoryBranch);
    assert.deepEqual(inventory, {
      directories: [
        'releases',
        'releases/feature-v1',
        'releases/v1',
      ],
    });
  }, repositoryBranch);
});

test('仓库读取回调在同一仓库锁内串行执行', async () => {
  await withRepositoryFixture(async () => {
    const events: string[] = [];
    let releaseFirst: (() => void) | undefined;
    let signalFirstStarted: (() => void) | undefined;
    const firstStarted = new Promise<void>((resolve) => { signalFirstStarted = resolve; });
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const first = prepareKnowledgeRepositoryForRead(async () => {
      events.push('first-start');
      signalFirstStarted?.();
      await firstGate;
      events.push('first-end');
    });
    await firstStarted;
    const second = prepareKnowledgeRepositoryForRead(async () => {
      events.push('second');
    });

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(events, ['first-start']);
    assert.ok(releaseFirst);
    releaseFirst();
    await Promise.all([first, second]);
    assert.deepEqual(events, ['first-start', 'first-end', 'second']);
  });
});

test('脏工作树被明确拒绝且内容不被覆盖', async () => {
  await withRepositoryFixture(async (fixture) => {
    const versionPath = path.join(fixture.localPath, 'sources', 'base', 'version.txt');
    const beforeCommit = await git(fixture.localPath, ['rev-parse', 'HEAD']);
    await fs.writeFile(versionPath, 'local-dirty');

    await assert.rejects(prepareKnowledgeRepositoryForRead(), /dirty worktree/);

    assert.equal(await fs.readFile(versionPath, 'utf8'), 'local-dirty');
    assert.equal(await git(fixture.localPath, ['rev-parse', 'HEAD']), beforeCommit);
    assert.match(await git(fixture.localPath, ['status', '--porcelain']), /^M sources\/base\/version\.txt$/m);
  });
});

test('非快进 main 更新失败且本地提交与工作树保持不变', async () => {
  await withRepositoryFixture(async (fixture) => {
    const versionPath = path.join(fixture.localPath, 'sources', 'base', 'version.txt');
    await fs.writeFile(versionPath, 'local-v2');
    await commitAll(fixture.localPath, 'local-v2');
    const localCommit = await git(fixture.localPath, ['rev-parse', 'HEAD']);
    await pushVersion(fixture, 'remote-v2');

    await assert.rejects(prepareKnowledgeRepositoryForRead(), /cannot be fast-forwarded/);

    assert.equal(await git(fixture.localPath, ['rev-parse', 'HEAD']), localCommit);
    assert.equal(await fs.readFile(versionPath, 'utf8'), 'local-v2');
    assert.equal(await git(fixture.localPath, ['status', '--porcelain']), '');
  });
});

test('目录清单支持全量、指定根目录和缺失根目录', async () => {
  await withRepositoryFixture(async (fixture) => {
    const all = await listDirectoryInventory(fixture.localPath);
    const emptyRoots = await listDirectoryInventory(fixture.localPath, { roots: [] });
    const scoped = await listDirectoryInventory(fixture.localPath, { roots: ['sources/base'] });
    const missing = await listDirectoryInventory(fixture.localPath, { roots: ['not-found'] });

    assert.deepEqual(emptyRoots, all);
    assert.deepEqual(scoped, { directories: ['sources/base', 'sources/base/nested'] });
    assert.deepEqual(missing, { directories: [] });
    assert.ok(all.directories.includes('sources/override/nested'));
  });
});

test('显式同步计划先清理，再合并目录、选择首个存在文件并跳过可选缺失项', async () => {
  await withRepositoryFixture(async (fixture) => {
    const outputPath = path.join(fixture.workspacePath, 'output');
    await fs.mkdir(outputPath, { recursive: true });
    await fs.mkdir(path.join(fixture.workspacePath, 'remove-me'), { recursive: true });
    await fs.writeFile(path.join(outputPath, 'AGENTS.md'), 'preserved');
    await fs.writeFile(path.join(outputPath, 'obsolete.txt'), 'obsolete');
    await fs.writeFile(path.join(fixture.workspacePath, 'remove-me', 'old.txt'), 'old');

    const result = await executeFileSyncPlan({
      knowledgeRoot: fixture.localPath,
      workspacePath: fixture.workspacePath,
      cleanups: [
        { targetDirectory: 'output', preserveFileNames: ['AGENTS.md'] },
        { targetPaths: ['remove-me'] },
      ],
      copies: [
        {
          label: 'layers',
          sourcePaths: ['sources/base', 'sources/override'],
          targetPath: 'output',
          type: 'directory',
        },
        {
          label: 'single-file',
          sourcePaths: ['missing.txt', 'sources/files/primary.txt'],
          targetPath: 'selected/result.txt',
          type: 'file',
        },
        {
          label: 'optional-missing',
          sourcePaths: ['optional-missing'],
          targetPath: 'optional',
          type: 'directory',
          optional: true,
        },
      ],
    });

    assert.deepEqual(result, {
      status: 'completed',
      copied: [
        { label: 'layers', sourcePath: 'sources/base', targetPath: 'output' },
        { label: 'layers', sourcePath: 'sources/override', targetPath: 'output' },
        { label: 'single-file', sourcePath: 'sources/files/primary.txt', targetPath: 'selected/result.txt' },
      ],
      missing: [],
    });
    assert.equal(await fs.readFile(path.join(outputPath, 'AGENTS.md'), 'utf8'), 'preserved');
    await assert.rejects(fs.access(path.join(outputPath, 'obsolete.txt')), { code: 'ENOENT' });
    await assert.rejects(fs.access(path.join(fixture.workspacePath, 'remove-me')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(outputPath, 'shared.txt'), 'utf8'), 'override-v1');
    assert.equal(await fs.readFile(path.join(outputPath, 'nested', 'base.txt'), 'utf8'), 'v1');
    assert.equal(await fs.readFile(path.join(outputPath, 'nested', 'override.txt'), 'utf8'), 'v1');
    assert.equal(
      await fs.readFile(path.join(fixture.workspacePath, 'selected', 'result.txt'), 'utf8'),
      'primary-v1',
    );
  });
});

test('知识仓库镜像缺失时按 KNOWLEDGE_REPOSITORY_URL 自动克隆创建', async (_t: TestContext) => {
  const previousAllRepos = process.env.ALL_REPOS_ROOT_DIR;
  const previousUrl = process.env.KNOWLEDGE_REPOSITORY_URL;
  const previousBranch = process.env.KNOWLEDGE_REPOSITORY_BRANCH;
  const fixture = await createRepositoryFixture();
  try {
    await fs.rm(fixture.localPath, { recursive: true, force: true });
    process.env.ALL_REPOS_ROOT_DIR = fixture.allReposRoot;
    process.env.KNOWLEDGE_REPOSITORY_URL = fixture.remotePath;
    process.env.KNOWLEDGE_REPOSITORY_BRANCH = 'main';

    const state = await prepareKnowledgeRepositoryForRead();
    const inventory = await listDirectoryInventory(fixture.localPath, { roots: ['releases'] });
    assert.deepEqual(inventory, { directories: ['releases', 'releases/v1'] });
    assert.equal(await git(fixture.localPath, ['config', 'gc.auto']), '0');
    assert.equal(state.branch, 'main');
    assert.equal(
      await git(fixture.localPath, ['rev-parse', 'HEAD']),
      await git(fixture.seedPath, ['rev-parse', 'HEAD']),
    );
  } finally {
    if (previousAllRepos === undefined) delete process.env.ALL_REPOS_ROOT_DIR;
    else process.env.ALL_REPOS_ROOT_DIR = previousAllRepos;
    if (previousUrl === undefined) delete process.env.KNOWLEDGE_REPOSITORY_URL;
    else process.env.KNOWLEDGE_REPOSITORY_URL = previousUrl;
    if (previousBranch === undefined) delete process.env.KNOWLEDGE_REPOSITORY_BRANCH;
    else process.env.KNOWLEDGE_REPOSITORY_BRANCH = previousBranch;
    await fs.rm(fixture.tempRoot, { recursive: true, force: true });
  }
});

test('知识仓库镜像与来源配置缺失时分别报明确配置错误', async () => {
  const previousAllRepos = process.env.ALL_REPOS_ROOT_DIR;
  const previousUrl = process.env.KNOWLEDGE_REPOSITORY_URL;
  try {
    delete process.env.ALL_REPOS_ROOT_DIR;
    delete process.env.KNOWLEDGE_REPOSITORY_URL;
    await assert.rejects(
      prepareKnowledgeRepositoryForRead(),
      /ALL_REPOS_ROOT_DIR is not configured/,
    );

    const emptyAllReposRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'knowledge-missing-url-'));
    process.env.ALL_REPOS_ROOT_DIR = emptyAllReposRoot;
    try {
      await assert.rejects(
        prepareKnowledgeRepositoryForRead(),
        /KNOWLEDGE_REPOSITORY_URL is not configured/,
      );
    } finally {
      await fs.rm(emptyAllReposRoot, { recursive: true, force: true });
    }
  } finally {
    if (previousAllRepos === undefined) delete process.env.ALL_REPOS_ROOT_DIR;
    else process.env.ALL_REPOS_ROOT_DIR = previousAllRepos;
    if (previousUrl === undefined) delete process.env.KNOWLEDGE_REPOSITORY_URL;
    else process.env.KNOWLEDGE_REPOSITORY_URL = previousUrl;
  }
});
test('知识仓库远端地址不一致时拒绝复用已有镜像', async () => {
  await withRepositoryFixture(async (fixture) => {
    const previousUrl = process.env.KNOWLEDGE_REPOSITORY_URL;
    try {
      process.env.KNOWLEDGE_REPOSITORY_URL = path.join(fixture.allReposRoot, '..', 'other.git');
      await assert.rejects(
        prepareKnowledgeRepositoryForRead(),
        (error: unknown) => (error as { statusCode?: number }).statusCode === 409
          && /remote does not match/.test(String(error)),
      );
    } finally {
      if (previousUrl === undefined) delete process.env.KNOWLEDGE_REPOSITORY_URL;
      else process.env.KNOWLEDGE_REPOSITORY_URL = previousUrl;
    }
  });
});