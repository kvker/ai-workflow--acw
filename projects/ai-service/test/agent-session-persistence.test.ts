import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
const { createSessionPersistenceTracker } = require('../src/services/agent/sessionPersistenceTracker');
const { readPersistedSessions } = require('../src/services/agent/sessionFileStorage');
const { createSessionStore } = require('../src/services/agent/sessionStore');
const testPersistence = {
  appendSessionEvents: async () => undefined,
  readSessionEvents: async () => [],
  readPersistedSessions: async () => [],
  writeSessionMeta: async () => undefined,
};
const {
  appendEvent,
  hydrateSessions,
  resetSessionStore,
  setSubscriberErrorReporter,
  subscribeEvents,
} = createSessionStore(testPersistence);

const WORKSPACE_ROOT = path.join(path.parse(__dirname).root, 'tmp', 'hydrate-workspace-root');
const { getWorkspaceRoot } = require('../src/config/workspaceConfig');
const STORE_WORKSPACE_ROOT = getWorkspaceRoot();

test('flush 等待同一会话的持久化任务成功完成', async () => {
  const logs: unknown[][] = [];
  const tracker = createSessionPersistenceTracker({
    logError: (...args: unknown[]) => logs.push(args),
  });
  const completion = Promise.resolve('saved');
  tracker.queue('session-1', completion, '保存失败');
  await tracker.flush('session-1');
  assert.equal(await completion, 'saved');
  assert.deepEqual(logs, []);
});

test('flush 能感知最近失败且失败被消费后可继续成功', async () => {
  const error = new Error('磁盘写入失败');
  const tracker = createSessionPersistenceTracker({
    logError: () => undefined,
  });

  tracker.queue('session-1', Promise.reject(error), '保存失败');
  await assert.rejects(
    () => tracker.flush('session-1'),
    (rejected: unknown) => rejected === error,
  );

  tracker.queue('session-1', Promise.resolve(), '保存失败');
  await tracker.flush('session-1');
});


test('不同会话的 flush 仅等待各自持久化任务', async () => {
  let releaseFirstSession: (() => void) | undefined;
  const tracker = createSessionPersistenceTracker({ logError: () => undefined });
  tracker.queue('session-1', new Promise<void>((resolve) => {
    releaseFirstSession = resolve;
  }), '保存失败');
  tracker.queue('session-2', Promise.resolve(), '保存失败');

  await tracker.flush('session-2');
  assert.ok(releaseFirstSession);
  releaseFirstSession();
  await tracker.flush('session-1');
});

test('reset 清理全部会话的持久化状态', async () => {
  let release: (() => void) | undefined;
  const tracker = createSessionPersistenceTracker({ logError: () => undefined });
  tracker.queue('session-1', new Promise<void>((resolve) => {
    release = resolve;
  }), '保存失败');

  tracker.reset();
  await tracker.flush('session-1');
  assert.ok(release);
  release();
});


test('hydrate 加载不含业务身份和 scope 的当前工作区会话', async () => {
  let writes = 0;
  const cwd = path.join(WORKSPACE_ROOT, 'alice');
  const session = createPersistedWorkspaceSession({ cwd, ownerUserName: undefined });

  const count = await hydrateSessions({
    workspaceRoots: [WORKSPACE_ROOT],
    readPersistedSessions: async () => [session],
    writeSessionMeta: async () => { writes += 1; },
  });

  assert.equal(count, 1);
  assert.equal(writes, 0);
  await clearHydratedSessions();
});

test('hydrate 不重写已持久化的 session 与事件', async () => {
  const cwd = path.join(WORKSPACE_ROOT, 'alice');
  let metaWrites = 0;
  const store = createSessionStore({
    ...testPersistence,
    readPersistedSessions: async () => [createPersistedWorkspaceSession({ cwd, ownerUserName: 'alice' })],
    writeSessionMeta: async () => { metaWrites += 1; },
  });

  assert.equal(await store.hydrateSessions({ workspaceRoots: [WORKSPACE_ROOT ]}), 1);
  assert.equal(metaWrites, 0);
  await store.dispose();
});

interface PersistedWorkspaceSession {
  id: string;
  workspaceId: string;
  workspacePath: string;
  cwd: string;
  events: unknown[];
  ownerUserName?: string;
  scopeId?: string;
  scopeType?: string;
}

function createPersistedWorkspaceSession({
  cwd,
  ownerUserName,
}: {
  cwd: string;
  ownerUserName?: string;
}): PersistedWorkspaceSession {
  return {
    id: 'session-hydrate',
    workspaceId: 'workspace:101',
    workspacePath: cwd,
    cwd,
    events: [],
    ...(ownerUserName ? {
      ownerUserName,
      scopeId: 'workspace:101',
      scopeType: 'workspace',
    } : {}),
  };
}

async function clearHydratedSessions() {
  await hydrateSessions({
    workspaceRoots: [WORKSPACE_ROOT],
    readPersistedSessions: async () => [],
  });
}

test('subscriber 同步异常和异步拒绝彼此隔离且后续订阅者仍收到事件', async (t: TestContext) => {
  resetAgentTestState();
  t.after(resetAgentTestState);
  const session = createPersistedWorkspaceSession({
    cwd: path.join(STORE_WORKSPACE_ROOT, 'alice'),
    ownerUserName: 'alice',
  });
  await hydrateSessions({
    workspaceRoots: [STORE_WORKSPACE_ROOT],
    readPersistedSessions: async () => [session],
  });
  const reported: Array<{
    error: unknown;
    context: { event: unknown; sessionId: string; [key: string]: unknown };
  }> = [];
  setSubscriberErrorReporter((
    error: unknown,
    context: { event: unknown; sessionId: string; [key: string]: unknown },
  ) => reported.push({ error, context }));
  const received: unknown[] = [];
  const syncError = new Error('同步订阅失败');
  const asyncError = new Error('异步订阅失败');

  subscribeEvents(session.id, () => {
    throw syncError;
  });
  subscribeEvents(session.id, async () => {
    throw asyncError;
  });
  subscribeEvents(session.id, (event: unknown) => received.push(event));

  const appended = appendEvent(session.id, { type: 'reasoning.completed', turnId: 'turn-test', text: '完成' });
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(received, [appended]);
  assert.deepEqual(reported.map(({ error }) => error), [syncError, asyncError]);
  assert.ok(reported.every(({ context }) => context.sessionId === session.id && context.event === appended));
});

test('resetSessionStore 清理全部 subscriber', async () => {
  resetAgentTestState();
  const session = createPersistedWorkspaceSession({
    cwd: path.join(STORE_WORKSPACE_ROOT, 'alice'),
    ownerUserName: 'alice',
  });
  await hydrateSessions({ workspaceRoots: [STORE_WORKSPACE_ROOT], readPersistedSessions: async () => [session] });
  let received = 0;
  subscribeEvents(session.id, () => { received += 1; });

  resetAgentTestState();
  await hydrateSessions({ workspaceRoots: [STORE_WORKSPACE_ROOT], readPersistedSessions: async () => [session] });
  appendEvent(session.id, { type: 'reasoning.completed', turnId: 'turn-test', text: '完成' });

  assert.equal(received, 0);
  resetAgentTestState();
});

test('persistDeltas=false 的会话不持久化增量 delta 事件，交互会话完整保留', async () => {
  const written: Array<{ sessionId: string; types: string[] }> = [];
  const store = createSessionStore({
    ...testPersistence,
    appendSessionEvents: async (sessionId: string, events: Array<{ type: string }>) => {
      written.push({ sessionId, types: events.map((event) => event.type) });
    },
  });
  const shared = {
    workspaceId: 'workspace:220', workspacePath: path.join(getWorkspaceRoot(), 'automation-task-220'),
    cwd: path.join(getWorkspaceRoot(), 'automation-task-220'),
    branch: 'task-220', model: 'deepseek',
  };
  const automationSession = store.createSession({
    ...shared, alias: '自动化任务 220', metadata: {}, persistDeltas: false,
  });
  const interactiveSession = store.createSession({
    ...shared, alias: '交互会话', metadata: {},
  });
  const event = (sessionId: string, type: string, text: string) => ({
    type, text, sessionId, turnId: 'turn-1', itemId: 'item-1', role: 'assistant',
  });

  store.appendEvents(automationSession.id, [
    event(automationSession.id, 'message.delta', '增量文本'),
    event(automationSession.id, 'message.completed', '完整消息'),
    event(automationSession.id, 'reasoning.delta', '思考增量'),
  ]);
  store.appendEvents(interactiveSession.id, [
    event(interactiveSession.id, 'message.delta', '增量文本'),
    event(interactiveSession.id, 'message.completed', '完整消息'),
  ]);
  await store.flushSessionPersistence(automationSession.id);
  await store.flushSessionPersistence(interactiveSession.id);

  const types = (sessionId: string) => written
    .filter((item) => item.sessionId === sessionId)
    .flatMap((item) => item.types);
  assert.deepEqual(types(automationSession.id), ['session.started', 'message.completed']);
  assert.deepEqual(types(interactiveSession.id), ['session.started', 'message.delta', 'message.completed']);
});

test('persistDeltas=false 同时作用于单条 appendEvent 路径', async () => {
  const written: Array<{ sessionId: string; types: string[] }> = [];
  const store = createSessionStore({
    ...testPersistence,
    appendSessionEvents: async (sessionId: string, events: Array<{ type: string }>) => {
      written.push({ sessionId, types: events.map((event) => event.type) });
    },
  });
  const shared = {
    workspaceId: 'workspace:221', workspacePath: path.join(getWorkspaceRoot(), 'automation-task-221'),
    cwd: path.join(getWorkspaceRoot(), 'automation-task-221'),
    branch: 'task-221', model: 'deepseek',
  };
  const session = store.createSession({ ...shared, alias: '自动化任务 221', persistDeltas: false });
  const event = (type: string, text: string) => ({
    type, text, sessionId: session.id, turnId: 'turn-1', itemId: 'item-1', role: 'assistant',
  });
  const published: string[] = [];
  store.subscribeEvents(session.id, (event: { type: string }) => { published.push(event.type); });

  store.appendEvent(session.id, event('message.delta', '增量文本'));
  store.appendEvent(session.id, event('message.completed', '完整消息'));
  await store.flushSessionPersistence(session.id);

  const types = written.filter((item) => item.sessionId === session.id).flatMap((item) => item.types);
  assert.deepEqual(types, ['session.started', 'message.completed']);
  assert.deepEqual(published, ['message.completed']);
});

test('persistDeltas 经 hydrate 读回后仍然生效', async () => {
  const store = createSessionStore({ ...testPersistence });
  const workspacePath = path.join(getWorkspaceRoot(), 'automation-task-222');
  await store.hydrateSessions({
    workspaceRoots: [getWorkspaceRoot()],
    readPersistedSessions: async () => [{
      id: 'session-persist-deltas', schemaVersion: 2,
      workspaceId: 'workspace:222', workspacePath, cwd: workspacePath,
      branch: 'task-222', status: 'idle', metadata: {}, persistDeltas: false, events: [],
    }],
  });

  assert.equal(store.getSession('session-persist-deltas')?.persistDeltas, false);
});

test('持久化读取仅返回当前 Agent session schema', async (t: TestContext) => {
  const dataRoot = await createStorageRoot(t);
  await writeSessionMetaFixture(dataRoot, 'agent', { id: 'active-only', marker: 'active' });

  const sessions = await readPersistedSessions({ dataRoot, logWarning: () => undefined });

  assert.deepEqual(sessions.map(({ id }: { id: string }) => ({ id })), [{ id: 'active-only' }]);
});

async function createStorageRoot(t: TestContext): Promise<string> {
  const dataRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'agent-storage-'));
  t.after(() => fs.rm(dataRoot, { force: true, recursive: true }));
  return dataRoot;
}

async function writeSessionMetaFixture(
  dataRoot: string,
  productRoot: string,
  session: { id: string; [key: string]: unknown },
): Promise<void> {
  const sessionRoot = path.join(dataRoot, productRoot, 'sessions', session.id);
  await fs.mkdir(sessionRoot, { recursive: true });
  await fs.writeFile(path.join(sessionRoot, 'meta.json'), JSON.stringify(session));
}

function resetAgentTestState() {
  resetSessionStore();
}
