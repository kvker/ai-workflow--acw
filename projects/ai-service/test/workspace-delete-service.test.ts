import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { deleteWorkspace } from '../src/services/workspaceDeleteService';

async function withWorkspaceRoot(t: { after(fn: () => unknown): void }, run: (root: string) => Promise<void>) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'workspace-delete-'));
  const previous = process.env.WORKSPACES_ROOT_DIR;
  process.env.WORKSPACES_ROOT_DIR = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.WORKSPACES_ROOT_DIR;
    else process.env.WORKSPACES_ROOT_DIR = previous;
    await fs.rm(root, { recursive: true, force: true });
  });
  await run(root);
}

function dependencies(input: {
  assertGitWorkspace?: (workspacePath: string) => Promise<void>;
  beforeDestructiveDelete?: (workspaceId: string) => Promise<void>;
  isBound?: boolean;
  workspacePath: string;
}) {
  return {
    assertGitWorkspace: input.assertGitWorkspace || (async () => undefined),
    beforeDestructiveDelete: input.beforeDestructiveDelete || (async () => undefined),
    normalizeWorkspaceId: (value: unknown) => String(value ?? ''),
    resolveWorkspaceLocation: async () => ({
      isBound: input.isBound === true,
      workspaceFolder: path.basename(input.workspacePath),
      workspacePath: input.workspacePath,
    }),
    withWorkspaceDelete: async <T>(_workspaceId: string, action: () => Promise<T>) => action(),
    withWorkspaceLock: async <T>(_workspacePath: string, action: () => Promise<T>) => action(),
  };
}

test('工作区目录不存在时幂等返回未删除', async (t) => {
  await withWorkspaceRoot(t, async (root) => {
    const workspacePath = path.join(root, 'automation-task-101');
    const result = await deleteWorkspace({ workspaceId: 'automation-task-101' }, dependencies({ workspacePath }));

    assert.deepEqual(result, {
      deleted: false,
      workspaceId: 'automation-task-101',
      workspacePath,
    });
  });
});

test('删除前失效会话并移除整个工作区目录', async (t) => {
  await withWorkspaceRoot(t, async (root) => {
    const workspacePath = path.join(root, 'automation-task-101');
    await fs.mkdir(path.join(workspacePath, 'repos', 'web'), { recursive: true });
    await fs.mkdir(path.join(workspacePath, 'artifacts'), { recursive: true });
    await fs.writeFile(path.join(workspacePath, 'artifacts', 'prd.md'), '# PRD', 'utf8');
    const invalidated: string[] = [];

    const result = await deleteWorkspace({ workspaceId: 'automation-task-101' }, dependencies({
      beforeDestructiveDelete: async (workspaceId) => { invalidated.push(workspaceId); },
      workspacePath,
    }));

    assert.deepEqual(result, {
      deleted: true,
      workspaceId: 'automation-task-101',
      workspacePath,
    });
    await assert.rejects(fs.access(workspacePath), { code: 'ENOENT' });
    assert.deepEqual(invalidated, ['automation-task-101']);
  });
});

test('绑定工作区拒绝删除', async (t) => {
  await withWorkspaceRoot(t, async (root) => {
    await assert.rejects(
      deleteWorkspace({ workspaceId: 'bound' }, dependencies({
        isBound: true,
        workspacePath: path.join(root, 'bound'),
      })),
      { code: 'WORKSPACE_DELETE_BOUND', statusCode: 409 },
    );
  });
});

test('工作区外路径拒绝删除', async (t) => {
  await withWorkspaceRoot(t, async (root) => {
    await assert.rejects(
      deleteWorkspace({ workspaceId: 'outside' }, dependencies({
        workspacePath: path.join(path.dirname(root), 'outside'),
      })),
      { code: 'WORKSPACE_DELETE_PATH_INVALID', statusCode: 500 },
    );
  });
});

test('目录不是 Git 工作区时拒绝删除', async (t) => {
  await withWorkspaceRoot(t, async (root) => {
    const workspacePath = path.join(root, 'automation-task-101');
    await fs.mkdir(workspacePath, { recursive: true });

    await assert.rejects(
      deleteWorkspace({ workspaceId: 'automation-task-101' }, dependencies({
        assertGitWorkspace: async () => { throw new Error('Workspace folder exists but is not a git repository.'); },
        workspacePath,
      })),
      { code: 'WORKSPACE_DELETE_NOT_GIT', statusCode: 409 },
    );
    await fs.access(workspacePath);
  });
});
