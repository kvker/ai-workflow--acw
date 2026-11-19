import assert from 'node:assert/strict';
import test from 'node:test';
import { createWorkspaceOperationCoordinator } from '../src/services/workspaceOperationCoordinator';
import { createAgentWorkspaceResetLifecycle } from '../src/services/agent/workspaceResetLifecycle';

test('工作区活动操作与重建原子互斥', async () => {
  const coordinator = createWorkspaceOperationCoordinator();
  let releaseActivity: (() => void) | undefined;
  const activity = coordinator.runActivity('workspace-101', () => (
    new Promise<void>((resolve) => { releaseActivity = resolve; })
  ));

  await assert.rejects(
    coordinator.runReset('workspace-101', async () => undefined),
    { code: 'WORKSPACE_RESET_ACTIVE_AGENT', codeZh: '工作区仍有运行中的智能体操作', statusCode: 409 },
  );
  releaseActivity?.();
  await activity;

  let releaseReset: (() => void) | undefined;
  const reset = coordinator.runReset('workspace-101', () => (
    new Promise<void>((resolve) => { releaseReset = resolve; })
  ));
  await assert.rejects(
    coordinator.runActivity('workspace-101', async () => undefined),
    { code: 'WORKSPACE_RESET_IN_PROGRESS', codeZh: '工作区正在重建', statusCode: 409 },
  );
  releaseReset?.();
  await reset;
});

test('活动操作按物理路径登记时与同路径 reset 原子互斥', async () => {
  const coordinator = createWorkspaceOperationCoordinator();
  let releaseActivity: (() => void) | undefined;
  const activity = coordinator.runActivities(['workspace-101', '/tmp/workspace-101'], () => (
    new Promise<void>((resolve) => { releaseActivity = resolve; })
  ));

  await assert.rejects(
    coordinator.runReset('/tmp/workspace-101', async () => undefined),
    { code: 'WORKSPACE_RESET_ACTIVE_AGENT', statusCode: 409 },
  );
  releaseActivity?.();
  await activity;

  let releaseReset: (() => void) | undefined;
  const reset = coordinator.runReset('/tmp/workspace-101', () => (
    new Promise<void>((resolve) => { releaseReset = resolve; })
  ));
  await assert.rejects(
    coordinator.runActivities(['workspace-999', '/tmp/workspace-101'], async () => undefined),
    { code: 'WORKSPACE_RESET_IN_PROGRESS', statusCode: 409 },
  );
  releaseReset?.();
  await reset;
});

test('破坏性重建归档空闲会话并丢弃旧 runtime', async () => {
  const sessions = [
    session('idle-current'),
    session('idle-archived', { archivedAt: '2026-08-01T00:00:00.000Z' }),
  ];
  const flushed: string[] = [];
  const discarded: string[] = [];
  const lifecycle = createAgentWorkspaceResetLifecycle({
    runtimeGateway: { discardRuntime: (id: string) => discarded.push(id) } as never,
    sessionStore: {
      listSessions: () => sessions,
      updateSession(id: string, patch: Record<string, unknown>) {
        const target = sessions.find((candidate) => candidate.id === id);
        assert.ok(target);
        return Object.assign(target, patch);
      },
      async flushSessionPersistence(id: string) { flushed.push(id); },
    } as never,
  });

  await lifecycle.invalidateIdleSessions('workspace-101');

  assert.equal(typeof sessions[0].archivedAt, 'string');
  assert.equal(sessions[1].archivedAt, '2026-08-01T00:00:00.000Z');
  assert.deepEqual(flushed, ['idle-current', 'idle-archived']);
  assert.deepEqual(discarded, ['idle-current', 'idle-archived']);
  assert.equal(typeof sessions[0].invalidatedAt, 'string');
  assert.equal(typeof sessions[1].invalidatedAt, 'string');
});

test('运行中会话阻断破坏性重建且不归档其他会话', async () => {
  const sessions = [session('idle-current'), session('running', { status: 'running' })];
  const lifecycle = createAgentWorkspaceResetLifecycle({
    runtimeGateway: { discardRuntime() {} } as never,
    sessionStore: {
      listSessions: () => sessions,
      updateSession() { throw new Error('存在运行中会话时不应更新会话'); },
    } as never,
  });

  await assert.rejects(
    lifecycle.invalidateIdleSessions('workspace-101'),
    { code: 'WORKSPACE_RESET_ACTIVE_AGENT', statusCode: 409 },
  );
  assert.equal(sessions[0].archivedAt, undefined);
});

test('会话归档写盘中断后重试仍会 flush 已标记归档的会话', async () => {
  const sessions = [session('idle-current')];
  let flushAttempts = 0;
  const discarded: string[] = [];
  const lifecycle = createAgentWorkspaceResetLifecycle({
    runtimeGateway: { discardRuntime: (id: string) => discarded.push(id) } as never,
    sessionStore: {
      listSessions: () => sessions,
      updateSession(_id: string, patch: Record<string, unknown>) {
        return Object.assign(sessions[0], patch);
      },
      async flushSessionPersistence() {
        flushAttempts += 1;
        if (flushAttempts === 1) throw new Error('模拟归档写盘中断');
      },
    } as never,
  });

  await assert.rejects(lifecycle.invalidateIdleSessions('workspace-101'), /模拟归档写盘中断/);
  assert.equal(typeof sessions[0].archivedAt, 'string');
  assert.equal(typeof sessions[0].invalidatedAt, 'string');
  assert.deepEqual(discarded, []);

  await lifecycle.invalidateIdleSessions('workspace-101');
  assert.equal(flushAttempts, 2);
  assert.deepEqual(discarded, ['idle-current']);
});

function session(id: string, patch: Record<string, unknown> = {}): TestSession {
  return {
    id,
    workspaceId: 'workspace-101',
    workspacePath: '/tmp/workspace-101',
    cwd: '/tmp/workspace-101',
    branch: 'task-101',
    status: 'idle',
    events: [],
    metadata: {},
    ...patch,
  };
}

interface TestSession extends Record<string, unknown> {
  archivedAt?: string;
  invalidatedAt?: string;
  id: string;
}

test('工作区删除与活动操作、重建原子互斥', async () => {
  const coordinator = createWorkspaceOperationCoordinator();
  let releaseActivity: (() => void) | undefined;
  const activity = coordinator.runActivity('workspace-101', () => (
    new Promise<void>((resolve) => { releaseActivity = resolve; })
  ));

  await assert.rejects(
    coordinator.runRemoval('workspace-101', async () => undefined),
    { code: 'WORKSPACE_DELETE_ACTIVE_AGENT', codeZh: '工作区仍有运行中的智能体操作', statusCode: 409 },
  );
  releaseActivity?.();
  await activity;

  let releaseRemoval: (() => void) | undefined;
  const removal = coordinator.runRemoval('workspace-101', () => (
    new Promise<void>((resolve) => { releaseRemoval = resolve; })
  ));
  await assert.rejects(
    coordinator.runActivity('workspace-101', async () => undefined),
    { code: 'WORKSPACE_DELETE_IN_PROGRESS', codeZh: '工作区正在删除', statusCode: 409 },
  );
  await assert.rejects(
    coordinator.runReset('workspace-101', async () => undefined),
    { code: 'WORKSPACE_DELETE_IN_PROGRESS', statusCode: 409 },
  );
  releaseRemoval?.();
  await removal;
});

test('重建进行中拒绝删除', async () => {
  const coordinator = createWorkspaceOperationCoordinator();
  let releaseReset: (() => void) | undefined;
  const reset = coordinator.runReset('workspace-101', () => (
    new Promise<void>((resolve) => { releaseReset = resolve; })
  ));
  await assert.rejects(
    coordinator.runRemoval('workspace-101', async () => undefined),
    { code: 'WORKSPACE_RESET_IN_PROGRESS', statusCode: 409 },
  );
  releaseReset?.();
  await reset;
});
