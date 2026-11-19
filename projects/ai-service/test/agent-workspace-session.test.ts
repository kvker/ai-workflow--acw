import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { promisify } from 'node:util';
const {
  PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD,
  projectPublicAgentSession,
} = require('../src/services/agent/agentSessionSchema');
const { normalizePersistedSession } = require('../src/services/agent/legacySessionCompatibility');
const { sanitizeSessionMeta } = require('../src/services/agent/sessionFileStorage');
const { createAgentService } = require('../src/services/agent/service');
const { prepareSessionCreateInput } = require('../src/services/agent/sessionCreation');
const { createSessionStore } = require('../src/services/agent/sessionStore');
const {
  assertWorkspaceSessionCreateInput,
  isWorkspaceSession,
} = require('../src/services/agent/workspaceSessionPolicy');

const execFileAsync = promisify(execFile);

test('工作区会话只归一化通用工作区字段', () => {
  const root = path.join(os.tmpdir(), 'agent-workspace-policy');
  const workspacePath = path.join(root, 'workspace-101--alice');
  const normalized = assertWorkspaceSessionCreateInput({
    alias: '工作区会话',
    branch: 'feature/x',
    workspaceId: 'workspace:101',
    workspacePath,
    metadata: { channel: 'desktop' },
  }, { workspaceRoots: [root] });

  assert.equal(normalized.ownerUserName, undefined);
  assert.equal(normalized.scopeType, undefined);
  assert.equal(normalized.scopeId, undefined);
  assert.equal(normalized.branch, 'feature/x');
  assert.equal(normalized.alias, '工作区会话');
  assert.deepEqual(normalized.metadata, { channel: 'desktop' });
  assert.equal(normalized.cwd, workspacePath);
  assert.equal(normalized.persistDeltas, undefined);
  assert.equal(isWorkspaceSession(normalized, { workspaceRoots: [root] }), true);
  assert.equal(assertWorkspaceSessionCreateInput({
    workspaceId: 'workspace:101', workspacePath, persistDeltas: false,
  }, { workspaceRoots: [root] }).persistDeltas, false);
});

test('新建工作区会话拒绝旧字段、未知字段、路径越界和缺失 workspaceId', () => {
  const root = path.join(os.tmpdir(), 'agent-workspace-policy-invalid');
  const canonical = {
    workspaceId: 'workspace:101',
    workspacePath: path.join(root, 'workspace-101--alice'),
  };
  for (const input of [
    { ...canonical, demandId: '101' },
    { ...canonical, cwd: canonical.workspacePath },
    { ...canonical, model: 'provider/model' },
    { ...canonical, agentId: 'agent-1' },
    { ...canonical, scopeType: 'general' },
    { ...canonical, scopeId: '101' },
    { ...canonical, ownerUserName: 'alice' },
    { ...canonical, unknown: true },
    { ...canonical, persistDeltas: 'false' },
    { ...canonical, workspacePath: path.join(root, '..', 'outside') },
    { workspaceId: canonical.workspaceId },
  ]) {
    assert.throws(
      () => assertWorkspaceSessionCreateInput(input, { workspaceRoots: [root] }),
      { statusCode: 400 },
    );
  }
  assert.throws(
    () => assertWorkspaceSessionCreateInput({ workspacePath: canonical.workspacePath }, { workspaceRoots: [root] }),
    { statusCode: 400 },
  );
});

test('新建工作区会话拒绝经符号链接越出根目录的显式路径', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-symlink-root-'));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-symlink-outside-'));
  t.after(() => Promise.all([
    fs.rm(root, { recursive: true, force: true }),
    fs.rm(outside, { recursive: true, force: true }),
  ]));
  await fs.mkdir(path.join(outside, 'workspace'));
  await fs.symlink(outside, path.join(root, 'linked'), 'dir');

  await assert.rejects(
    prepareSessionCreateInput({
      workspaceId: 'opaque',
      workspacePath: path.join(root, 'linked', 'workspace'),
    }, { workspaceRoots: [root] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
});

test('未准备的正式工作区不会由 Agent 会话隐式创建', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-formal-workspace-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const workspacePath = path.join(root, 'test');

  await assert.rejects(
    prepareSessionCreateInput({ workspaceId: 'test', workspacePath }, { workspaceRoots: [root] }),
    (error: unknown) => hasStatusCode(error, 400),
  );
  await assert.rejects(fs.access(workspacePath), { code: 'ENOENT' });
});

test('新建 Agent 会话拒绝普通目录、文件和 Git 仓库子目录', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-formal-workspace-invalid-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const ordinaryDirectory = path.join(root, 'ordinary-directory');
  const ordinaryFile = path.join(root, 'ordinary-file');
  const gitWorkspace = path.join(root, 'git-workspace');
  const gitSubdirectory = path.join(gitWorkspace, 'nested');
  await fs.mkdir(ordinaryDirectory);
  await fs.writeFile(ordinaryFile, 'not a workspace');
  await initializeGitWorkspace(gitWorkspace);
  await fs.mkdir(gitSubdirectory);

  for (const [workspaceId, workspacePath] of [
    ['ordinary-directory', ordinaryDirectory],
    ['ordinary-file', ordinaryFile],
    ['git-subdirectory', gitSubdirectory],
  ]) {
    await assert.rejects(
      prepareSessionCreateInput({ workspaceId, workspacePath }, { workspaceRoots: [root] }),
      (error: unknown) => hasStatusCode(error, 400),
    );
  }
});

test('新建 Agent 会话同时接受绑定根和多工作区根内的正式 Git 工作区', async (t: TestContext) => {
  const baseDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-roots-'));
  t.after(() => fs.rm(baseDirectory, { recursive: true, force: true }));
  const boundWorkspacePath = path.join(baseDirectory, 'bound');
  const workspacesRoot = path.join(baseDirectory, 'workspaces');
  const managedWorkspacePath = path.join(workspacesRoot, 'managed');
  await initializeGitWorkspace(boundWorkspacePath);
  await initializeGitWorkspace(managedWorkspacePath);
  replaceEnvironment(t, 'WORKSPACE_ROOT_DIR', boundWorkspacePath);
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', workspacesRoot);

  const bound = await prepareSessionCreateInput({
    workspaceId: 'bound',
    workspacePath: boundWorkspacePath,
  });
  const managed = await prepareSessionCreateInput({
    workspaceId: 'managed',
    workspacePath: managedWorkspacePath,
  });

  assert.equal(bound.workspacePath, boundWorkspacePath);
  assert.equal(managed.workspacePath, managedWorkspacePath);
});

test('Agent service 公开会话只返回 workspacePath 并保留通用 metadata', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-service-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const store = createSessionStore(createPersistence());
  const workspaceActivityKeys: string[][] = [];
  const service = createAgentService({
    runtimeGateway: createRuntimeGateway(),
    sessionStore: store,
    workspaceOperations: {
      async runActivity(_workspaceId: string, operation: () => unknown) { return operation(); },
      async runActivities(workspaceIds: readonly string[], operation: () => unknown) {
        workspaceActivityKeys.push([...workspaceIds]);
        return operation();
      },
      async runReset(_workspaceId: string, operation: () => unknown) { return operation(); },
    },
  });
  t.after(() => store.dispose());

  const workspacePath = path.join(root, 'workspace-101--alice');
  await initializeGitWorkspace(workspacePath);
  const session = await service.createAgentSession({
    alias: '工作区会话',
    workspaceId: 'workspace:101',
    workspacePath,
    metadata: {
      archivedAt: 'caller-value',
      channel: 'desktop',
      deletedAt: 'caller-value',
      runtimeSessionId: 'caller-value',
    },
  });

  assert.equal(session.workspacePath, workspacePath);
  assert.equal(session.cwd, undefined);
  assert.equal(session.demandId, undefined);
  assert.equal(session.scopeType, undefined);
  assert.equal(session.scopeId, undefined);
  assert.equal(session.alias, '工作区会话');
  assert.equal(session.archivedAt, undefined);
  assert.deepEqual(session.metadata, {
    archivedAt: 'caller-value',
    channel: 'desktop',
    deletedAt: 'caller-value',
    runtimeSessionId: 'caller-value',
  });
  const storedSession = store.getSession(session.id);
  assert.equal(storedSession.cwd, workspacePath);
  assert.equal(storedSession.ownerUserName, undefined);
  assert.deepEqual(workspaceActivityKeys, [['workspace:101', workspacePath]]);
});

test('公开投影保留 activeTurnId 且隐藏 runtime cwd', () => {
  const projected = projectPublicAgentSession({
    id: 'session-1',
    workspaceId: 'workspace:1',
    workspacePath: '/tmp/workspace-1',
    cwd: '/tmp/workspace-1',
    activeTurnId: 'turn-1',
    metadata: { custom: true },
  });
  assert.equal(projected.activeTurnId, 'turn-1');
  assert.equal(projected.cwd, undefined);
  assert.deepEqual(projected.metadata, { custom: true });
});

test('hydrate 只读归一化旧会话且不重写元数据', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-legacy-session-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  let writes = 0;
  const store = createSessionStore(createPersistence({
    readPersistedSessions: async () => [{
      id: 'legacy-session',
      demandId: '101',
      scopeType: 'demand',
      scopeId: '101',
      cwd: path.join(root, 'task-101--alice'),
      ownerUserName: 'alice',
      metadata: {
        alias: '旧会话',
        archivedAt: '2026-07-20T00:00:00.000Z',
        custom: 'kept',
        runtimeSessionId: 'runtime-old',
      },
      events: [],
    }],
    writeSessionMeta: async () => { writes += 1; },
  }));
  t.after(() => store.dispose());

  assert.equal(await store.hydrateSessions({ workspaceRoots: [root] }), 1);
  const session = store.getSession('legacy-session');
  assert.equal(session.workspaceId, 'demand:101');
  assert.equal(session.workspacePath, path.join(root, 'task-101--alice'));
  assert.equal(session.scopeType, undefined);
  assert.equal(session.scopeId, undefined);
  assert.equal(session.ownerUserName, undefined);
  assert.equal(session.alias, '旧会话');
  assert.equal(session.archivedAt, '2026-07-20T00:00:00.000Z');
  assert.equal(session.runtimeSessionId, 'runtime-old');
  assert.deepEqual(session.metadata, { custom: 'kept' });
  const publicSession = projectPublicAgentSession(session);
  assert.equal(publicSession.scopeType, undefined);
  assert.equal(publicSession.scopeId, undefined);
  assert.equal(publicSession.ownerUserName, undefined);
  assert.equal(session.demandId, undefined);
  assert.equal(writes, 0);
});

test('旧会话更新后原样保留业务与未知兼容字段但公开响应不暴露', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-legacy-roundtrip-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const persistedWrites: Array<Record<string, unknown>> = [];
  const workspacePath = path.join(root, 'task-101--alice');
  const store = createSessionStore(createPersistence({
    readPersistedSessions: async () => [{
      id: 'legacy-roundtrip',
      demandId: '101',
      scopeType: 'demand',
      scopeId: '101',
      ownerUserName: 'alice',
      customLegacyField: { retained: true },
      cwd: workspacePath,
      metadata: {
        customMetadata: 'kept',
        deletedByUserName: 'legacy-deleter',
        ownerUserNameUpdatedAt: '2026-07-19T00:00:00.000Z',
        previousOwnerUserName: 'legacy-previous-owner',
      },
      events: [],
    }],
    writeSessionMeta: async (session: Record<string, unknown>) => {
      persistedWrites.push(sanitizeSessionMeta(session));
    },
  }));
  const service = createAgentService({ runtimeGateway: createRuntimeGateway(), sessionStore: store });
  t.after(() => store.dispose());

  await store.hydrateSessions({ workspaceRoots: [root] });
  const updated = await service.updateSessionMetadata('legacy-roundtrip', { alias: '保留兼容字段' });

  assert.equal(updated.branch, undefined);
  assert.equal(updated.ownerUserName, undefined);
  assert.equal(updated.demandId, undefined);
  assert.equal(updated.customLegacyField, undefined);
  assert.deepEqual(updated.metadata, { customMetadata: 'kept' });
  const listed = service.listAgentSessions({ workspaceId: 'demand:101' });
  assert.equal((listed.sessions as Array<Record<string, unknown>>)[0]?.branch, undefined);
  const persisted = persistedWrites.at(-1);
  assert.deepEqual(persisted, {
    demandId: '101',
    scopeType: 'demand',
    scopeId: '101',
    ownerUserName: 'alice',
    customLegacyField: { retained: true },
    schemaVersion: 2,
    id: 'legacy-roundtrip',
    workspaceId: 'demand:101',
    workspacePath,
    cwd: workspacePath,
    status: 'idle',
    alias: '保留兼容字段',
    updatedAt: store.getSession('legacy-roundtrip').updatedAt,
    [PERSISTED_COMPATIBILITY_METADATA_KEYS_FIELD]: [
      'deletedByUserName',
      'ownerUserNameUpdatedAt',
      'previousOwnerUserName',
    ],
    metadata: {
      customMetadata: 'kept',
      deletedByUserName: 'legacy-deleter',
      ownerUserNameUpdatedAt: '2026-07-19T00:00:00.000Z',
      previousOwnerUserName: 'legacy-previous-owner',
    },
  });
  const reloaded = normalizePersistedSession(persisted);
  assert.deepEqual(projectPublicAgentSession(reloaded).metadata, { customMetadata: 'kept' });
  assert.deepEqual(sanitizeSessionMeta(reloaded).metadata, persisted.metadata);
});

test('v2 opaque metadata 的旧字段同名键保持调用方可见', () => {
  const normalized = normalizePersistedSession({
    schemaVersion: 2,
    id: 'current-opaque-metadata',
    workspaceId: 'workspace:current',
    workspacePath: path.join(os.tmpdir(), 'workspace-current'),
    metadata: { deletedByUserName: 'caller-value' },
  });

  assert.deepEqual(projectPublicAgentSession(normalized).metadata, {
    deletedByUserName: 'caller-value',
  });
});

test('通用旧工作区会话重绑定按路径定向执行且幂等', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-rebind-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const alicePath = path.join(root, 'task-101--alice');
  const bobPath = path.join(root, 'task-101--bob');
  const store = createSessionStore(createPersistence({
    readPersistedSessions: async () => [
      { id: 'alice-session', workspaceId: 'demand:101', workspacePath: alicePath, cwd: alicePath, events: [] },
      { id: 'bob-session', workspaceId: 'demand:101', workspacePath: bobPath, cwd: bobPath, events: [] },
    ],
  }));
  const service = createAgentService({ runtimeGateway: createRuntimeGateway(), sessionStore: store });
  t.after(() => store.dispose());
  await store.hydrateSessions({ workspaceRoots: [root] });

  const first = await service.rebindAgentSessions({
    fromWorkspaceIds: ['demand:101'],
    toWorkspaceId: 'task-101--alice',
    workspacePath: alicePath,
  });
  const second = await service.rebindAgentSessions({
    fromWorkspaceIds: ['demand:101', 'task-101--alice'],
    toWorkspaceId: 'task-101--alice',
    workspacePath: alicePath,
  });

  assert.deepEqual(first, { migratedSessionIds: ['alice-session'], workspaceId: 'task-101--alice' });
  assert.deepEqual(second, { migratedSessionIds: [], workspaceId: 'task-101--alice' });
  assert.deepEqual(
    service.listAgentSessions({ workspaceId: 'task-101--alice' }).sessions.map(({ id }: { id: string }) => id),
    ['alice-session'],
  );
  assert.deepEqual(
    service.listAgentSessions({ workspaceId: 'demand:101' }).sessions.map(({ id }: { id: string }) => id),
    ['bob-session'],
  );
});

test('rebind 会丢弃 idle runtime，写盘失败后同一请求可重试', async (t: TestContext) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-workspace-rebind-retry-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  replaceEnvironment(t, 'WORKSPACES_ROOT_DIR', root);
  const workspacePath = path.join(root, 'task-101--alice');
  const store = createSessionStore(createPersistence({
    readPersistedSessions: async () => [{
      id: 'retry-session',
      workspaceId: 'demand:101',
      workspacePath,
      cwd: workspacePath,
      events: [],
    }],
    writeSessionMeta: async () => {
      if (writeAttempts++ === 0) throw new Error('模拟 rebind 写盘失败');
    },
  }));
  let writeAttempts = 0;
  const discarded: string[] = [];
  const service = createAgentService({
    runtimeGateway: { ...createRuntimeGateway(), discardRuntime: (id: string) => discarded.push(id) },
    sessionStore: store,
  });
  t.after(() => store.dispose());
  await store.hydrateSessions({ workspaceRoots: [root] });

  const request = {
    fromWorkspaceIds: ['demand:101'],
    toWorkspaceId: 'task-101--alice',
    workspacePath,
  };
  await assert.rejects(service.rebindAgentSessions(request), /模拟 rebind 写盘失败/);
  assert.deepEqual(discarded, ['retry-session']);
  const retried = await service.rebindAgentSessions(request);
  assert.deepEqual(retried, {
    migratedSessionIds: ['retry-session'],
    workspaceId: 'task-101--alice',
  });
  assert.equal(store.getSession('retry-session')?.workspaceId, 'task-101--alice');
});
function createRuntimeGateway() {
  return {
    discardRuntime() {},
    async interrupt() {},
    async startTurn() {},
  };
}

async function initializeGitWorkspace(workspacePath: string): Promise<void> {
  await fs.mkdir(workspacePath, { recursive: true });
  await execFileAsync('git', ['init', '--quiet'], { cwd: workspacePath });
}

interface PersistenceOverrides {
  appendSessionEvents?: (...args: unknown[]) => Promise<unknown>;
  readSessionEvents?: (...args: unknown[]) => Promise<unknown[]>;
  readPersistedSessions?: (...args: unknown[]) => Promise<unknown[]>;
  writeSessionMeta?: (session: Record<string, unknown>, ...args: unknown[]) => Promise<unknown>;
}

function createPersistence(overrides: PersistenceOverrides = {}) {
  return {
    appendSessionEvents: async () => undefined,
    readSessionEvents: async () => [],
    readPersistedSessions: async () => [],
    writeSessionMeta: async () => undefined,
    ...overrides,
  };
}

function replaceEnvironment(t: TestContext, name: string, value: string): void {
  const previous = process.env[name];
  process.env[name] = value;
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
