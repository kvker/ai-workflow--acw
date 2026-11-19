import assert from 'node:assert/strict';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
const { createAgentService } = require('../src/services/agent/service');
const { getWorkspaceRoot } = require('../src/config/workspaceConfig');
const { createWorkspaceOperationCoordinator } = require('../src/services/workspaceOperationCoordinator');

test('运行中归档返回 409，空闲归档持久化后丢弃绑定 runtime', async (t: TestContext) => {
  const previousRoot = process.env.WORKSPACES_ROOT_DIR;
  process.env.WORKSPACES_ROOT_DIR = '/tmp/agent-archive-test';
  t.after(() => {
    if (previousRoot === undefined) delete process.env.WORKSPACES_ROOT_DIR;
    else process.env.WORKSPACES_ROOT_DIR = previousRoot;
  });

  const session = createSessionFixture({ status: 'running', activeTurnId: 'turn-1' });
  const discarded: string[] = [];
  let flushCount = 0;
  const sessionStore = createSessionStoreFixture(session, () => { flushCount += 1; });
  const runtimeGateway = {
    discardRuntime: (sessionId: string) => discarded.push(sessionId),
    dispose: async () => undefined,
  };
  const service = createAgentService({ runtimeGateway, sessionStore });

  await assert.rejects(
    service.updateSessionMetadata(session.id, { archived: true }),
    { statusCode: 409 },
  );
  assert.equal(session.archivedAt, undefined);
  assert.deepEqual(discarded, []);

  Object.assign(session, { activeTurnId: null, status: 'idle' });
  const archived = await service.updateSessionMetadata(session.id, { archived: true });
  assert.equal(Number.isNaN(Date.parse(archived.archivedAt)), false);
  assert.deepEqual(discarded, [session.id]);
  assert.equal(flushCount, 1);

  const restored = await service.updateSessionMetadata(session.id, { archived: false });
  assert.equal(restored.archivedAt, undefined);
  assert.deepEqual(discarded, [session.id]);
  assert.equal(flushCount, 2);
});

test('归档会话拒绝提问、派生和中断', async () => {
  const session = createSessionFixture({ archivedAt: new Date().toISOString() });
  const calls: string[] = [];
  const runtimeGateway = {
    discardRuntime() {},
    forkRuntimeSession: async () => { calls.push('fork'); },
    interrupt: async () => { calls.push('interrupt'); },
    startTurn: async () => { calls.push('start'); },
  };
  const service = createAgentService({ runtimeGateway, sessionStore: createSessionStoreFixture(session, () => undefined) });

  await assert.rejects(service.startTurn(session.id, { text: '继续' }), { code: 'AGENT_SESSION_ARCHIVED', statusCode: 409 });
  await assert.rejects(service.forkTurn(session.id, 'turn-1', {}), { code: 'AGENT_SESSION_ARCHIVED', statusCode: 409 });
  await assert.rejects(service.interrupt(session.id), { code: 'AGENT_SESSION_ARCHIVED', statusCode: 409 });
  assert.deepEqual(calls, []);
});

test('归档先进入队列时，后续提问在归档完成后被拒绝', async () => {
  const session = createSessionFixture({ activeTurnId: null, status: 'idle' });
  let releaseFlush: (() => void) | undefined;
  let markFlushStarted: (() => void) | undefined;
  const flushStarted = new Promise<void>((resolve) => { markFlushStarted = resolve; });
  const flushGate = new Promise<void>((resolve) => { releaseFlush = resolve; });
  const runtimeCalls: string[] = [];
  const service = createAgentService({
    runtimeGateway: {
      discardRuntime: () => undefined,
      startTurn: async () => { runtimeCalls.push('start'); },
    },
    sessionStore: createSessionStoreFixture(session, () => {
      markFlushStarted?.();
      return flushGate;
    }),
  });

  const archivePromise = service.updateSessionMetadata(session.id, { archived: true });
  await flushStarted;
  const startPromise = service.startTurn(session.id, { text: '不能执行' });
  const startRejection = assert.rejects(startPromise, { code: 'AGENT_SESSION_ARCHIVED', statusCode: 409 });
  assert.ok(releaseFlush);
  releaseFlush();

  await archivePromise;
  await startRejection;
  assert.deepEqual(runtimeCalls, []);
});

test('Agent Turn 启动按工作区 ID 与物理路径双重进入活动门禁', async () => {
  const session = createSessionFixture({ activeTurnId: null, status: 'idle' });
  const workspaceIds: string[] = [];
  const service = createAgentService({
    runtimeGateway: {
      discardRuntime() {},
      async startTurn() {},
    },
    sessionStore: createSessionStoreFixture(session, () => undefined),
    workspaceOperations: {
      async runActivity(workspaceId: string, operation: () => Promise<unknown>) {
        workspaceIds.push(workspaceId);
        return operation();
      },
      async runActivities(gateKeys: string[], operation: () => Promise<unknown>) {
        workspaceIds.push(...gateKeys);
        return operation();
      },
      async runReset(_workspaceId: string, operation: () => Promise<unknown>) {
        return operation();
      },
    },
  });

  await service.startTurn(session.id, { text: '执行任务' });
  assert.deepEqual(workspaceIds, [session.workspaceId, session.workspacePath]);
});

test('工作区重建失效会话不可恢复、读写文件或继续执行', async () => {
  const session = createSessionFixture({
    archivedAt: '2026-08-26T00:00:00.000Z',
    invalidatedAt: '2026-08-26T00:00:00.000Z',
  });
  const service = createAgentService({
    runtimeGateway: { discardRuntime() {}, interrupt() {}, startTurn() {} },
    sessionStore: createSessionStoreFixture(session, () => undefined),
  });
  const expected = { code: 'AGENT_SESSION_WORKSPACE_INVALIDATED', statusCode: 409 };

  await assert.rejects(service.updateSessionMetadata(session.id, { archived: false }), expected);
  await assert.rejects(service.startTurn(session.id, { text: '继续' }), expected);
  await assert.rejects(service.readSessionFile(session.id, { path: 'tmp/input.txt' }), expected);
  await assert.rejects(service.saveClipboardFile(session.id, { path: 'tmp/input.txt', content: 'x' }), expected);
  await assert.rejects(service.listSuggestions({ sessionId: session.id }), expected);
  assert.equal(session.archivedAt, '2026-08-26T00:00:00.000Z');
});

test('rebind 同时受源、目标工作区与目标物理路径 reset 门禁约束', async () => {
  const session = createSessionFixture({ workspaceId: 'source-workspace' });
  const coordinator = createWorkspaceOperationCoordinator();
  let releaseReset: (() => void) | undefined;
  const reset = coordinator.runReset('target-workspace', () => (
    new Promise<void>((resolve) => { releaseReset = resolve; })
  ));
  const service = createAgentService({
    runtimeGateway: { discardRuntime() {} },
    sessionStore: createSessionStoreFixture(session, () => undefined),
    workspaceOperations: coordinator,
  });

  await assert.rejects(service.rebindAgentSessions({
    fromWorkspaceIds: ['source-workspace'],
    toWorkspaceId: 'target-workspace',
    workspacePath: session.workspacePath,
  }), { code: 'WORKSPACE_RESET_IN_PROGRESS', statusCode: 409 });
  releaseReset?.();
  await reset;

  let releasePathReset: (() => void) | undefined;
  const pathReset = coordinator.runReset(session.workspacePath, () => (
    new Promise<void>((resolve) => { releasePathReset = resolve; })
  ));
  await assert.rejects(service.rebindAgentSessions({
    fromWorkspaceIds: ['source-workspace'],
    toWorkspaceId: 'other-workspace',
    workspacePath: session.workspacePath,
  }), { code: 'WORKSPACE_RESET_IN_PROGRESS', statusCode: 409 });
  releasePathReset?.();
  await pathReset;
});

interface SessionFixture {
  id: string;
  workspaceId: string;
  workspacePath: string;
  cwd: string;
  metadata: Record<string, unknown>;
  activeTurnId?: string | null;
  archivedAt?: string;
  invalidatedAt?: string;
  status?: string;
  [key: string]: unknown;
}

function createSessionFixture(patch: Partial<SessionFixture> = {}): SessionFixture {
  const workspacePath = path.join(getWorkspaceRoot(), 'alice');
  return {
    id: 'session-archive',
    workspaceId: 'workspace:101',
    workspacePath,
    cwd: workspacePath,
    metadata: {},
    ...patch,
  };
}

function createSessionStoreFixture(
  session: SessionFixture,
  onFlush: () => unknown | Promise<unknown>,
) {
  return {
    appendEvents() {},
    createSession() {},
    deleteSession() {},
    flushSessionPersistence: async () => onFlush(),
    getEvents: async () => [],
    getEventsPage: async () => ({ events: [], pagination: {} }),
    getSession: (sessionId: string) => sessionId === session.id ? session : null,
    listSessions: () => [session],
    rebindWorkspaceSessions: () => ({ migratedSessionIds: [], workspaceId: 'target-workspace' }),
    subscribeEvents: () => () => undefined,
    updateSession(_sessionId: string, patch: Partial<SessionFixture>) {
      Object.assign(session, patch);
      return session;
    },
  };
}
