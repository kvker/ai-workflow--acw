import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
const { prepareRepositories } = require('../src/services/repositoryService');
const {
  readWorkspaceArtifactFile,
  storeRawInputZip,
} = require('../src/services/workspaceArtifactService');
const {
  createDefaultBranchName,
  createWorkspaceFolder,
  ensureWorkspace,
  inspectWorkspace,
  requireWorkspaceRepositoryUrl,
} = require('../src/services/workspaceService');

const execFileAsync = promisify(execFile);

test('默认工作区目录只由 workspaceId 稳定生成', () => {
  const first = createWorkspaceFolder({ workspaceId: 'workspace:101' });
  const second = createWorkspaceFolder({ workspaceId: 'workspace:102' });
  assert.notEqual(first, second);
  assert.equal(first, '~776f726b73706163653a313031');
  assert.equal(second, '~776f726b73706163653a313032');
  assert.notEqual(createWorkspaceFolder({ workspaceId: 'A+B' }), createWorkspaceFolder({ workspaceId: 'a b' }));
  assert.notEqual(createWorkspaceFolder({ workspaceId: 'Alice' }), createWorkspaceFolder({ workspaceId: 'alice' }));
  assert.notEqual(createWorkspaceFolder({ workspaceId: 'opaque' }), createWorkspaceFolder({ workspaceId: ' opaque' }));
  assert.notEqual(createWorkspaceFolder({ workspaceId: 'opaque' }), createWorkspaceFolder({ workspaceId: 'opaque ' }));
  for (const workspaceId of ['.', '..', 'a..b', 'foo.lock', 'foo.']) {
    assert.match(createWorkspaceFolder({ workspaceId }), /^~[0-9a-f]+$/);
  }
});

test('工作区服务保留 opaque workspaceId 的首尾空白', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-opaque-id-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, '~206f7061717565');
  await initializeGitRepository(workspacePath);

  const result = await ensureWorkspace({ workspaceId: ' opaque', branchName: 'main' });

  assert.equal(result.workspaceId, ' opaque');
  assert.equal(result.workspacePath, workspacePath);
});

test('省略分支时为任意 opaque workspaceId 生成合法且无碰撞的 Git 分支', async () => {
  const workspaceIds = [
    'safe-id', 'A', 'Alice', 'A+B', '!!@', ' opaque', 'opaque ',
    '.', '..', 'a..b', 'foo.lock', 'foo.',
  ];
  const branchNames: string[] = workspaceIds.map((workspaceId) => createDefaultBranchName(workspaceId));

  assert.equal(branchNames[0], 'workspace-safe-id');
  assert.equal(new Set(branchNames.map((branchName) => branchName.toLowerCase())).size, workspaceIds.length);
  for (const branchName of branchNames) {
    await execFileAsync('git', ['check-ref-format', '--branch', branchName]);
  }
});

test('安全旧分支与编码分支可在同一 Git 仓库共存', async (t: TestContext) => {
  const repositoryPath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-branch-coexist-'));
  t.after(() => fs.rm(repositoryPath, { recursive: true, force: true }));
  await initializeGitRepository(repositoryPath);

  await execFileAsync('git', ['branch', createDefaultBranchName('encoded')], { cwd: repositoryPath });
  await execFileAsync('git', ['branch', createDefaultBranchName('A')], { cwd: repositoryPath });
});

test('过长 ID 和未配对代理项使用固定长度且互不碰撞的路径编码', async () => {
  const longId = 'A'.repeat(130);
  const encodedValues = [
    createWorkspaceFolder({ workspaceId: longId }),
    createWorkspaceFolder({ workspaceId: '\uD800' }),
    createWorkspaceFolder({ workspaceId: '\uD801' }),
    createWorkspaceFolder({ workspaceId: '\uFFFD' }),
  ];

  assert.equal(encodedValues[0].startsWith('~h-'), true);
  assert.equal(new Set(encodedValues.map((value) => value.toLowerCase())).size, encodedValues.length);
  for (const encoded of encodedValues) assert.equal(Buffer.byteLength(encoded, 'utf8') <= 200, true);
  for (const workspaceId of [longId, '\uD800', '\uD801', '\uFFFD']) {
    await execFileAsync('git', ['check-ref-format', '--branch', createDefaultBranchName(workspaceId)]);
  }
});

test('工作区服务可用路径特殊段 ID 的合法默认分支完成准备', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-default-branch-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, '~2e');
  const branchName = createDefaultBranchName('.');
  await initializeGitRepository(workspacePath, branchName);

  const result = await ensureWorkspace({ workspaceId: '.' });

  assert.equal(result.branchName, branchName);
  assert.equal(result.workspacePath, workspacePath);
  assert.notEqual(result.workspacePath, root);
});

test('工作区无需业务身份，默认使用 workspaceId 目录', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-generic-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, '~776f726b73706163653a313031');
  await initializeGitRepository(workspacePath);

  const result = await ensureWorkspace({
    workspaceId: 'workspace:101',
    branchName: 'main',
  });

  assert.deepEqual(result, {
    branchName: 'main',
    workspaceFolder: '~776f726b73706163653a313031',
    workspaceId: 'workspace:101',
    workspacePath,
  });
});

test('只读检查工作区返回当前 Git 分支且不准备工作区', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-inspection-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, 'automation-task-191');
  await initializeGitRepository(workspacePath, 'task-191');

  const result = await inspectWorkspace({ workspaceId: 'automation-task-191' });

  assert.deepEqual(result, {
    branchName: 'task-191',
    workspaceFolder: 'automation-task-191',
    workspaceId: 'automation-task-191',
    workspacePath,
  });
  assert.equal(await gitOutput(workspacePath, ['branch', '--show-current']), 'task-191');
});

test('只读检查工作区缺少 remote 时拒绝伪造模板仓库地址', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-remote-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, 'automation-task-196');
  await initializeGitRepository(workspacePath, 'task-196');

  await assert.rejects(requireWorkspaceRepositoryUrl(workspacePath), (error: unknown) => (
    (error as { statusCode?: number }).statusCode === 409
  ));
});

test('调用方可显式指定允许根目录内的旧工作区路径', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-explicit-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, 'Feature', 'X--legacy-user');
  await initializeGitRepository(workspacePath);

  const result = await ensureWorkspace({
    workspaceId: 'workspace:101',
    workspacePath,
    branchName: 'main',
  });

  assert.equal(result.workspacePath, workspacePath);
  assert.equal(result.workspaceFolder, path.join('Feature', 'X--legacy-user'));
});

test('工作区及其 repos 初始化使用完整 Git 克隆', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-full-clone-'));
  const sourcePath = path.join(root, 'source');
  const remotePath = path.join(root, 'remote.git');
  const workspacesRoot = path.join(root, 'workspaces');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  await initializeGitRepository(sourcePath);
  await fs.writeFile(path.join(sourcePath, 'second.txt'), 'second commit');
  await execFileAsync('git', ['add', 'second.txt'], { cwd: sourcePath });
  await execFileAsync('git', [
    '-c', 'user.name=Test User',
    '-c', 'user.email=test@example.com',
    'commit', '-m', 'add second commit',
  ], { cwd: sourcePath });
  await execFileAsync('git', ['clone', '--bare', sourcePath, remotePath], { cwd: root });

  const repositoryUrl = `file://${remotePath}`;
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', workspacesRoot);
  replaceEnvironment(t, 'TEMPLATE_REPO_URL', repositoryUrl);
  replaceEnvironment(t, 'ALL_REPOS_ROOT_DIR', path.join(root, 'all-repos'));

  const workspace = await ensureWorkspace({ workspaceId: 'full-clone', branchName: 'main' });
  const prepared = await prepareRepositories({
    baseDir: path.join(workspace.workspacePath, 'repos'),
    repositories: [{ directoryName: 'source', branchName: 'main', repositoryUrl }],
  });
  const repositoryPath = prepared.repositories[0].localPath as string;

  assert.equal(await gitOutput(workspace.workspacePath, ['rev-parse', '--is-shallow-repository']), 'false');
  assert.equal(await gitOutput(workspace.workspacePath, ['rev-list', '--count', 'HEAD']), '2');
  assert.equal(await gitOutput(repositoryPath, ['rev-parse', '--is-shallow-repository']), 'false');
  assert.equal(await gitOutput(repositoryPath, ['rev-list', '--count', 'HEAD']), '2');
});

test('显式 workspacePath 超出允许根目录时返回 400', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-root-'));
  const outsidePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-outside-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(outsidePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);

  await assert.rejects(
    ensureWorkspace({ workspaceId: 'workspace:101', workspacePath: outsidePath }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('显式 workspacePath 不能通过符号链接越出允许根目录', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-symlink-root-'));
  const outsidePath = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-symlink-outside-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(outsidePath, { recursive: true, force: true }),
  ]));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  await fs.symlink(outsidePath, path.join(root, 'outside-link'), 'dir');

  await assert.rejects(
    ensureWorkspace({
      workspaceId: 'workspace:101',
      workspacePath: path.join(root, 'outside-link', 'workspace-101'),
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('仓库准备只解释通用字段并透传 opaque metadata', async (t: TestContext) => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-spec-'));
  t.after(() => fs.rm(baseDir, { recursive: true, force: true }));

  const result = await prepareRepositories({
    baseDir,
    repositories: [{
      id: 'repo-1',
      directoryName: 'web',
      branchName: '',
      repositoryUrl: 'ssh://git.example/repo.git',
      metadata: { sourceId: 101 },
    }],
  });

  assert.equal(result.status, 'skipped');
  assert.deepEqual(result.repositories[0], {
    id: 'repo-1',
    directoryName: 'web',
    branchName: '',
    repositoryUrl: 'ssh://git.example/repo.git',
    metadata: { sourceId: 101 },
    status: 'skipped',
    reason: 'branchName is missing.',
  });
});

test('仓库复用允许未提交变更但拒绝缺失或错误分支', async (t: TestContext) => {
  const baseDir = await fs.mkdtemp(path.join(os.tmpdir(), 'repository-reuse-'));
  const repositoryPath = path.join(baseDir, 'web');
  const repositoryUrl = 'ssh://git.example/repo.git';
  t.after(() => fs.rm(baseDir, { recursive: true, force: true }));
  await initializeGitRepository(repositoryPath, 'feature/web');
  await execFileAsync('git', ['remote', 'add', 'origin', repositoryUrl], { cwd: repositoryPath });
  await fs.writeFile(path.join(repositoryPath, 'dirty.txt'), '尚未提交的开发变更');

  const reused = await prepareRepositories({
    baseDir,
    mode: 'reuse',
    repositories: [{ directoryName: 'web', branchName: 'feature/web', repositoryUrl }],
  });
  assert.equal(reused.status, 'completed');
  assert.equal(reused.repositories[0].status, 'reused');

  const updated = await prepareRepositories({
    baseDir,
    repositories: [{ directoryName: 'web', branchName: 'feature/web', repositoryUrl }],
  });
  assert.equal(updated.status, 'partial');
  assert.match(updated.repositories[0].reason || '', /未提交变更/);
  assert.equal(await fs.readFile(path.join(repositoryPath, 'dirty.txt'), 'utf8'), '尚未提交的开发变更');

  const wrongBranch = await prepareRepositories({
    baseDir,
    mode: 'reuse',
    repositories: [{ directoryName: 'web', branchName: 'feature/api', repositoryUrl }],
  });
  assert.equal(wrongBranch.status, 'partial');
  assert.match(wrongBranch.repositories[0].reason || '', /目标分支不一致/);

  await assert.rejects(
    prepareRepositories({ baseDir, mode: 'invalid', repositories: [] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('产物读取接受 artifacts 内完整绝对路径且不解释文件内容', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-read-'));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const artifactPath = path.join(workspacePath, 'artifacts', 'custom', 'result.txt');
  await fs.mkdir(path.dirname(artifactPath), { recursive: true });
  await fs.writeFile(artifactPath, '任意产物内容');

  const result = await readWorkspaceArtifactFile(workspacePath, { path: artifactPath });

  assert.equal(result.file.title, 'result.txt');
  assert.equal(result.file.path, await fs.realpath(artifactPath));
  assert.equal(result.file.content, '任意产物内容');
  assert.equal(typeof result.file.size, 'number');
  assert.equal(Number.isNaN(Date.parse(result.file.updatedAt)), false);
});

test('可选产物缺失返回空对象，必需产物缺失返回 404', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-missing-'));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  await fs.mkdir(path.join(workspacePath, 'artifacts'));
  await fs.writeFile(path.join(workspacePath, 'missing.txt'), '工作区根同名文件');

  assert.deepEqual(
    await readWorkspaceArtifactFile(workspacePath, { path: 'missing.txt', optional: true }),
    {},
  );
  await assert.rejects(
    readWorkspaceArtifactFile(workspacePath, { path: 'missing.txt' }),
    (error: unknown) => hasStatusCode(error, 404),
  );
});


test('产物读取规范化 artifacts 前缀并拒绝符号链接根目录', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-root-'));
  const outsidePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-root-outside-'));
  t.after(() => Promise.all([
    fs.rm(workspacePath, { recursive: true, force: true }),
    fs.rm(outsidePath, { recursive: true, force: true }),
  ]));
  await fs.mkdir(path.join(workspacePath, 'artifacts'));
  await fs.writeFile(path.join(workspacePath, 'artifacts', 'result.md'), '# result');
  const result = await readWorkspaceArtifactFile(workspacePath, { path: 'artifacts/result.md' });
  assert.equal(result.file?.content, '# result');
  const repeatedSeparatorResult = await readWorkspaceArtifactFile(workspacePath, { path: 'artifacts//result.md' });
  assert.equal(repeatedSeparatorResult.file?.content, '# result');
  await fs.writeFile(path.join(workspacePath, 'artifacts', '..report.md'), '# dotted');
  const dottedResult = await readWorkspaceArtifactFile(workspacePath, { path: '..report.md' });
  assert.equal(dottedResult.file?.content, '# dotted');

  await fs.writeFile(path.join(outsidePath, 'linked.md'), '# linked outside');
  await fs.symlink(
    path.join(outsidePath, 'linked.md'),
    path.join(workspacePath, 'artifacts', 'linked.md'),
  );
  await assert.rejects(
    readWorkspaceArtifactFile(workspacePath, { path: 'linked.md' }),
    (error: unknown) => hasStatusCode(error, 400),
  );


  await fs.rm(path.join(workspacePath, 'artifacts'), { recursive: true });
  await fs.writeFile(path.join(outsidePath, 'result.md'), '# outside');
  await fs.symlink(outsidePath, path.join(workspacePath, 'artifacts'));
  await assert.rejects(
    readWorkspaceArtifactFile(workspacePath, { path: 'result.md' }),
    /产物根目录无效/,
  );
});
test('产物读取拒绝 artifacts 目录外路径', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'artifact-boundary-'));
  t.after(() => fs.rm(workspacePath, { recursive: true, force: true }));
  const outsidePath = path.join(workspacePath, 'outside.txt');
  await fs.mkdir(path.join(workspacePath, 'artifacts'));
  await fs.writeFile(outsidePath, 'outside');

  await assert.rejects(
    readWorkspaceArtifactFile(workspacePath, { path: outsidePath }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});


test('raw-input 拒绝通过已存在符号链接目录写出 artifacts', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-boundary-'));
  const outsidePath = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-outside-'));
  const zipSourcePath = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-zip-'));
  t.after(() => Promise.all([
    fs.rm(workspacePath, { recursive: true, force: true }),
    fs.rm(outsidePath, { recursive: true, force: true }),
    fs.rm(zipSourcePath, { recursive: true, force: true }),
  ]));

  await fs.mkdir(path.join(workspacePath, 'artifacts'));
  await fs.symlink(outsidePath, path.join(workspacePath, 'artifacts', 'raw-input'));
  await fs.writeFile(path.join(zipSourcePath, 'input.txt'), 'input');
  const zipPath = path.join(zipSourcePath, 'input.zip');
  await execFileAsync('zip', ['-q', zipPath, 'input.txt'], { cwd: zipSourcePath });
  const zipFile = await fs.readFile(zipPath);

  await assert.rejects(
    storeRawInputZip({
      fileName: 'input.zip',
      overwriteFiles: [],
      workspacePath,
      zipFile,
    }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('raw-input 首次上传创建 artifacts，且同目标并发上传不会互相覆盖', async (t: TestContext) => {
  const workspacePath = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-first-'));
  const sourceA = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-source-a-'));
  const sourceB = await fs.mkdtemp(path.join(os.tmpdir(), 'raw-input-source-b-'));
  t.after(() => Promise.all([
    fs.rm(workspacePath, { recursive: true, force: true }),
    fs.rm(sourceA, { recursive: true, force: true }),
    fs.rm(sourceB, { recursive: true, force: true }),
  ]));

  await Promise.all([
    fs.writeFile(path.join(sourceA, 'input.txt'), 'input-a'),
    fs.writeFile(path.join(sourceB, 'input.txt'), 'input-b'),
  ]);
  await Promise.all([
    execFileAsync('zip', ['-q', 'input-a.zip', 'input.txt'], { cwd: sourceA }),
    execFileAsync('zip', ['-q', 'input-b.zip', 'input.txt'], { cwd: sourceB }),
  ]);
  const [zipA, zipB] = await Promise.all([
    fs.readFile(path.join(sourceA, 'input-a.zip')),
    fs.readFile(path.join(sourceB, 'input-b.zip')),
  ]);

  const results = await Promise.all([
    storeRawInputZip({ fileName: 'input.zip', overwriteFiles: [], workspacePath, zipFile: zipA }),
    storeRawInputZip({ fileName: 'input.zip', overwriteFiles: [], workspacePath, zipFile: zipB }),
  ]);
  assert.equal(results.reduce((count, result) => count + result.uploaded.length, 0), 1);
  assert.equal(results.reduce((count, result) => count + result.skipped.length, 0), 1);
  assert.equal(
    ['input-a', 'input-b'].includes(
      await fs.readFile(path.join(workspacePath, 'artifacts', 'raw-input', 'input.txt'), 'utf8'),
    ),
    true,
  );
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

function hasStatusCode(error: unknown, statusCode: number): boolean {
  return Boolean(error)
    && typeof error === 'object'
    && (error as { statusCode?: unknown }).statusCode === statusCode;
}
