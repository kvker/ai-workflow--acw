import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
const { createSessionStore } = require('../src/services/agent/sessionStore');

test('工作区重绑定整体拒绝运行中会话并跳过 reset 已失效会话', async () => {
  const workspacePath = path.join(os.tmpdir(), 'agent-rebind-lifecycle');
  const sessions = [
    session('idle'),
    session('running', { status: 'running', activeTurnId: 'turn-1' }),
    session('invalidated', { invalidatedAt: '2026-08-26T00:00:00.000Z' }),
  ];
  const store = createSessionStore({
    appendSessionEvents: async () => undefined,
    readPersistedSessions: async () => sessions,
    readSessionEvents: async () => [],
    writeSessionMeta: async () => undefined,
  });
  await store.hydrateSessions({ workspaceRoots: [os.tmpdir()] });
  store.updateSession('running', { status: 'running', activeTurnId: 'turn-1' });

  assert.throws(() => store.rebindWorkspaceSessions({
    fromWorkspaceIds: ['source-workspace'],
    toWorkspaceId: 'target-workspace',
    workspacePath,
  }), { statusCode: 409 });
  assert.equal(store.getSession('idle').workspaceId, 'source-workspace');

  store.updateSession('running', { status: 'idle', activeTurnId: null });
  const result = store.rebindWorkspaceSessions({
    fromWorkspaceIds: ['source-workspace'],
    toWorkspaceId: 'target-workspace',
    workspacePath,
  });
  assert.deepEqual(result.migratedSessionIds.sort(), ['idle', 'running']);
  assert.equal(store.getSession('invalidated').workspaceId, 'source-workspace');
  await store.dispose();
});

function session(id: string, patch: Record<string, unknown> = {}) {
  const workspacePath = path.join(os.tmpdir(), 'agent-rebind-lifecycle');
  return {
    id,
    workspaceId: 'source-workspace',
    workspacePath,
    cwd: workspacePath,
    branch: 'task-101',
    status: 'idle',
    events: [],
    metadata: {},
    ...patch,
  };
}
