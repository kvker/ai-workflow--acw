import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createSessionAdmin, createSessionRetention, selectExpiredSessionIds } from '../src/services/agent/sessionRetention';
import { createSessionStore } from '../src/services/agent/sessionStore';
import { getWorkspaceRoot } from '../src/config/workspaceConfig';

const NOW = Date.parse('2026-06-01T00:00:00.000Z');

test('保留每个工作区最新会话，仅回收超过保留期且非最新的会话', () => {
  const expired = selectExpiredSessionIds([
    { id: 'w1-new', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
    { id: 'w1-old', workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' },
    { id: 'w1-recent', workspaceId: 'w1', updatedAt: '2026-05-01T00:00:00.000Z' },
    { id: 'w2-only', workspaceId: 'w2', updatedAt: '2026-01-01T00:00:00.000Z' },
    { id: 'w3-new', workspaceId: 'w3', updatedAt: '2026-01-02T00:00:00.000Z' },
    { id: 'w3-old', workspaceId: 'w3', updatedAt: '2026-01-01T00:00:00.000Z' },
  ], { retentionDays: 60, keepPerWorkspace: 1, nowMs: NOW });

  assert.deepEqual(expired.sort(), ['w1-old', 'w3-old']);
});

test('运行中的超期会话不回收', () => {
  const expired = selectExpiredSessionIds([
    { id: 'w1-new', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
    { id: 'w1-old', workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' },
  ], {
    retentionDays: 60,
    keepPerWorkspace: 1,
    nowMs: NOW,
    isActive: (sessionId) => sessionId === 'w1-old',
  });

  assert.deepEqual(expired, []);
});

test('keepPerWorkspace=0 时连工作区最新会话也按保留期回收', () => {
  const expired = selectExpiredSessionIds([
    { id: 'w1-only', workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' },
    { id: 'w1-recent', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
  ], { retentionDays: 60, keepPerWorkspace: 0, nowMs: NOW });

  assert.deepEqual(expired, ['w1-only']);
});

test('缺少有效更新时间的会话不回收', () => {
  const expired = selectExpiredSessionIds([
    { id: 'w1-new', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
    { id: 'w1-invalid', workspaceId: 'w1', updatedAt: '' },
  ], { retentionDays: 60, keepPerWorkspace: 1, nowMs: NOW });

  assert.deepEqual(expired, []);
});

test('pruneSessions 物理删除超期会话', async () => {
  const deleted: string[] = [];
  const persisted = [
    { id: 'keep-new', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
    { id: 'drop-old', workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' },
    { id: 'only-one', workspaceId: 'w2', updatedAt: '2026-01-01T00:00:00.000Z' },
  ];
  const store = createSessionStore({
    appendSessionEvents: async () => undefined,
    deleteSession: async (sessionId: string) => { deleted.push(sessionId); },
    readPersistedSessions: async () => persisted.filter((session) => !deleted.includes(session.id)),
    readSessionEvents: async () => [],
    writeSessionMeta: async () => undefined,
  });

  assert.ok(store.pruneSessions);
  const result = await store.pruneSessions({ retentionDays: 60, keepPerWorkspace: 1, now: () => NOW });

  assert.deepEqual(result.deleted, ['drop-old']);
  assert.deepEqual(deleted, ['drop-old']);
});

test('会话回收调度器在启用时调用 pruneSessions，关闭时不调用', async () => {
  let enabledCalls = 0;
  const enabled = createSessionRetention({
    store: { pruneSessions: async () => { enabledCalls += 1; return { deleted: [] }; } },
    config: { enabled: true, retentionDays: 60, keepPerWorkspace: 1, intervalMs: 60000 },
    logger: { warn() {} },
  });
  await enabled.runOnce();
  enabled.stop();
  assert.equal(enabledCalls, 1);

  let disabledCalls = 0;
  const disabled = createSessionRetention({
    store: { pruneSessions: async () => { disabledCalls += 1; return { deleted: [] }; } },
    config: { enabled: false, retentionDays: 60, keepPerWorkspace: 1, intervalMs: 60000 },
    logger: { warn() {} },
  });
  await disabled.runOnce();
  disabled.stop();
  assert.equal(disabledCalls, 0);
});

test('pruneSessions dryRun 只返回候选不删除', async () => {
  const deleted: string[] = [];
  const store = createSessionStore({
    appendSessionEvents: async () => undefined,
    deleteSession: async (sessionId: string) => { deleted.push(sessionId); },
    readPersistedSessions: async () => [
      { id: 'old', workspaceId: 'w1', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'new', workspaceId: 'w1', updatedAt: '2026-05-31T00:00:00.000Z' },
    ],
    readSessionEvents: async () => [],
    writeSessionMeta: async () => undefined,
  });

  assert.ok(store.pruneSessions);
  const result = await store.pruneSessions({ retentionDays: 60, keepPerWorkspace: 1, now: () => NOW, dryRun: true });

  assert.deepEqual(result.deleted, ['old']);
  assert.deepEqual(deleted, []);
});

test('purgeSession 拒绝运行中的会话', async () => {
  const store = createSessionStore({
    appendSessionEvents: async () => undefined,
    deleteSession: async () => undefined,
    readPersistedSessions: async () => [],
    readSessionEvents: async () => [],
    writeSessionMeta: async () => undefined,
  });
  const workspacePath = path.join(getWorkspaceRoot(), 'retention-purge-workspace');
  const session = store.createSession({
    workspaceId: 'ws-retention', workspacePath, cwd: workspacePath,
    branch: 'task-1', alias: '运行中', metadata: {},
  });
  session.status = 'running';

  assert.ok(store.purgeSession);
  await assert.rejects(
    () => store.purgeSession!(session.id),
    (error: { statusCode?: number }) => error.statusCode === 409,
  );
});

test('createSessionAdmin 归一化参数并支持定向删除', async () => {
  const calls: unknown[] = [];
  const admin = createSessionAdmin({
    pruneSessions: async (options) => { calls.push(options); return { deleted: ['a'] }; },
    purgeSession: async (sessionId) => { calls.push(sessionId); return true; },
  }, { enabled: true, retentionDays: 60, keepPerWorkspace: 1, intervalMs: 60000 });

  assert.deepEqual(
    await admin.cleanup({ retentionDays: 7, keepPerWorkspace: 0, dryRun: true }),
    { deleted: ['a'], retentionDays: 7, keepPerWorkspace: 0, dryRun: true },
  );
  assert.deepEqual(calls[0], { retentionDays: 7, keepPerWorkspace: 0, dryRun: true });
  assert.deepEqual(await admin.purge('sess-1'), { success: true, sessionId: 'sess-1' });
  assert.deepEqual(calls[1], 'sess-1');
  await assert.rejects(() => admin.purge(''), (error: { statusCode?: number }) => error.statusCode === 400);
});
