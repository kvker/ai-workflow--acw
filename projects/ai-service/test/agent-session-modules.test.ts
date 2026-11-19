import assert from 'node:assert/strict';
import fs, { type Dirent } from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
const { projectAgentEvent } = require('../src/services/agent/agentEventContract');
const { projectAgentSession } = require('../src/services/agent/agentSessionSchema');
const { normalizePersistedSession } = require('../src/services/agent/legacySessionCompatibility');
const {
  createSafeUploadPath,
  getContentType,
  normalizeRequestedFilePath,
  saveClipboardFile,
} = require('../src/services/agent/sessionFiles');
const {
  cloneEventForFork,
  countUserTurnsFrom,
  findForkHistoryEndIndex,
  findTargetUserMessageIndex,
  isClientVisibleEvent,
  isForkHistoryEvent,
} = require('../src/services/agent/sessionHistory');
const {
  filterHistoryEvents,
  paginateHistoryEvents,
} = require('../src/services/agent/sessionHistoryPagination');
const SERVICE_ROOT = path.resolve(__dirname, '..');

test('分叉历史定位、计数和截断停在目标 turn 完成位置', () => {
  const events = [
    { id: 'started', type: 'session.started' },
    { id: 'user-1', itemId: 'target-item', role: 'user', sessionId: 'source', turnId: 'turn-1', type: 'message.completed' },
    { id: 'empty', item: {}, turnId: 'turn-1', type: 'item.updated' },
    { id: 'assistant-1', role: 'assistant', text: '第一轮回复', turnId: 'turn-1', type: 'message.completed' },
    { id: 'done-1', turnId: 'turn-1', type: 'turn.completed' },
    { id: 'user-2', role: 'user', turnId: 'turn-2', type: 'message.completed' },
    { id: 'done-2', turnId: 'turn-2', type: 'turn.completed' },
  ];
  const targetIndex = findTargetUserMessageIndex(events, 'target-item');

  assert.equal(targetIndex, 1);
  assert.equal(countUserTurnsFrom(events, targetIndex), 2);
  assert.equal(findForkHistoryEndIndex(events, targetIndex, 'target-item'), 5);
  assert.deepEqual(
    events.slice(0, 5).filter(isForkHistoryEvent).map((event) => cloneEventForFork(event)),
    [
      { itemId: 'target-item', role: 'user', turnId: 'turn-1', type: 'message.completed' },
      { role: 'assistant', text: '第一轮回复', turnId: 'turn-1', type: 'message.completed' },
      { turnId: 'turn-1', type: 'turn.completed' },
    ],
  );
});

test('未知事件不能越过客户端或派生历史边界', () => {
  const event = { id: 'unknown', type: 'unknown.event', text: '不应透传' };

  assert.equal(isClientVisibleEvent(event), false);
  assert.equal(isForkHistoryEvent(event), false);
});

test('会话 schema 剔除顶层未知字段并保留通用 metadata', () => {
  const event = projectAgentEvent({
    id: 'event-1',
    createdAt: new Date().toISOString(),
    type: 'turn.started',
    turnId: 'turn-1',
    obsolete: 'drop',
  });
  const session = projectAgentSession({
    schemaVersion: 2,
    id: 'session-1',
    demandId: '101',
    ownerUserName: 'alice',
    scopeId: '101',
    scopeType: 'demand',
    metadata: {
      archivedAt: 'caller-value',
      deletedAt: 'caller-value',
      obsolete: 'drop',
      runtimeSessionId: 'caller-value',
    },
    workspaceId: 'workspace:1',
    workspacePath: '/tmp/workspace-1',
    invalidatedAt: '2026-08-26T00:00:00.000Z',
    obsolete: 'drop',
  });

  assert.equal(session.demandId, undefined);
  assert.equal(session.ownerUserName, undefined);
  assert.equal(session.scopeId, undefined);
  assert.equal(session.scopeType, undefined);
  assert.equal(session.archivedAt, undefined);
  assert.equal(session.deletedAt, undefined);
  assert.equal(session.runtimeSessionId, undefined);
  assert.equal(session.invalidatedAt, '2026-08-26T00:00:00.000Z');
  assert.equal(event.obsolete, undefined);
  assert.equal(session.obsolete, undefined);
  assert.equal(session.metadata.obsolete, 'drop');
  assert.equal(session.metadata.archivedAt, 'caller-value');
  assert.equal(session.metadata.deletedAt, 'caller-value');
  assert.equal(session.metadata.runtimeSessionId, 'caller-value');
  const reloaded = normalizePersistedSession(session);
  assert.equal(reloaded.archivedAt, undefined);
  assert.equal(reloaded.invalidatedAt, '2026-08-26T00:00:00.000Z');
  assert.equal(reloaded.metadata.archivedAt, 'caller-value');
});

test('历史分页按可见消息计数并合并同一 assistant turn', () => {
  const events = [
    { id: 'user-1', role: 'user', text: '问题一', turnId: 'turn-1', type: 'message.completed' },
    { id: 'start-1', turnId: 'turn-1', type: 'turn.started' },
    { id: 'reasoning-1', text: '分析一', turnId: 'turn-1', type: 'reasoning.completed' },
    { id: 'assistant-1a', role: 'assistant', text: '回复一上', turnId: 'turn-1', type: 'message.completed' },
    { id: 'assistant-1b', role: 'assistant', text: '回复一下', turnId: 'turn-1', type: 'message.completed' },
    { id: 'done-1', turnId: 'turn-1', type: 'turn.completed' },
    { id: 'user-2', role: 'user', text: '问题二', turnId: 'turn-2', type: 'message.completed' },
    { id: 'start-2', turnId: 'turn-2', type: 'turn.started' },
    { id: 'item-2', text: '处理中', turnId: 'turn-2', type: 'item.updated' },
    { id: 'assistant-2', role: 'assistant', text: '回复二', turnId: 'turn-2', type: 'message.completed' },
    { id: 'done-2', turnId: 'turn-2', type: 'turn.completed' },
  ];

  const latest = paginateHistoryEvents(events, { limit: 2 });
  assert.deepEqual(latest.events.map((event: { id: string }) => event.id), ['user-2', 'start-2', 'item-2', 'assistant-2', 'done-2']);
  assert.deepEqual(latest.pagination, { before: 'user-2', hasMore: true, limit: 2 });

  const previous = paginateHistoryEvents(events, { before: latest.pagination.before, limit: 2 });
  assert.deepEqual(previous.events.map((event: { id: string }) => event.id), [
    'user-1',
    'start-1',
    'reasoning-1',
    'assistant-1a',
    'assistant-1b',
    'done-1',
  ]);
  assert.deepEqual(previous.pagination, { before: 'user-1', hasMore: false, limit: 2 });
  assert.deepEqual(
    paginateHistoryEvents(events, { before: 'assistant-1b', limit: 1 }).events.map((event: { id: string }) => event.id),
    ['user-1', 'start-1', 'reasoning-1', 'done-1'],
  );
  assert.deepEqual(filterHistoryEvents(events).map((event: { id: string }) => event.id), [
    'user-1',
    'assistant-1a',
    'assistant-1b',
    'user-2',
    'assistant-2',
  ]);
});
test('历史分页 after 按原始事件正向增量读取', () => {
  const events = [
    { id: 'event-1', type: 'turn.started' },
    { id: 'event-2', type: 'item.updated', text: '处理中' },
    { createdAt: '2026-08-12T00:00:03.000Z', type: 'message.completed', role: 'assistant', text: '完成一' },
    { createdAt: '2026-08-12T00:00:03.000Z', type: 'message.completed', role: 'assistant', text: '完成二' },
  ];

  const page = paginateHistoryEvents(events, { after: 'event-1', before: 'ignored', limit: 2 });
  assert.deepEqual(page.events, [events[1], events[2]]);
  assert.deepEqual(page.pagination, {
    after: 'event-1', nextAfter: 'after:2:2026-08-12T00%3A00%3A03.000Z', hasMore: true, limit: 2,
  });
  const secondPage = paginateHistoryEvents(events, { after: String(page.pagination.nextAfter), limit: 1 });
  assert.deepEqual(secondPage.events, [events[3]]);
  assert.equal(secondPage.pagination.nextAfter, 'after:3:2026-08-12T00%3A00%3A03.000Z');
  assert.equal(secondPage.pagination.hasMore, false);
  assert.equal(secondPage.pagination.after, 'after:2:2026-08-12T00%3A00%3A03.000Z');


  const unknownCursor = paginateHistoryEvents(events, { after: 'missing', limit: 2 });
  assert.deepEqual(unknownCursor.events, [events[0], events[1]]);
  assert.deepEqual(unknownCursor.pagination, {
    after: 'missing', nextAfter: 'after:1:event-2', hasMore: true, limit: 2,
  });
});


test('会话文件辅助函数映射 MIME 并拒绝无效路径', () => {
  assert.equal(getContentType('/tmp/report.XLSX'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(getContentType('/tmp/unknown.bin'), 'application/octet-stream');
  assert.equal(createSafeUploadPath('', '../folder/report ?.csv', 'batch-1'), path.join('batch-1', 'folder', 'report-.csv'));
  assert.equal(normalizeRequestedFilePath(' reports/result.csv '), 'reports/result.csv');
  assert.throws(() => normalizeRequestedFilePath('https://example.com/report.csv'), { statusCode: 400 });
  assert.throws(() => normalizeRequestedFilePath('  '), { statusCode: 400 });
});

test('同路径上传默认拒绝覆盖，overwrite=true 时更新内容', async (t: TestContext) => {
  const cwd = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'agent-session-files-'));
  t.after(() => fsPromises.rm(cwd, { force: true, recursive: true }));
  const session = { cwd };
  const input = {
    batchId: 'batch-1',
    buffer: Buffer.from('first'),
    relativePath: 'folder/report.txt',
  };

  await saveClipboardFile(session, input);
  await assert.rejects(saveClipboardFile(session, {
    ...input,
    buffer: Buffer.from('second'),
  }), { code: 'EEXIST' });
  await saveClipboardFile(session, {
    ...input,
    buffer: Buffer.from('second'),
    overwrite: true,
  });

  assert.equal(await fsPromises.readFile(path.join(cwd, 'tmp', 'batch-1', 'folder', 'report.txt'), 'utf8'), 'second');
});

test('Agent 主服务保持公开 API 且不超过 500 行', () => {
  const servicePath = path.join(SERVICE_ROOT, 'src', 'services', 'agent', 'service.ts');
  const source = fs.readFileSync(servicePath, 'utf8');
  const serviceModule = require(servicePath);
  const service = serviceModule.createAgentService({ runtimeGateway: {}, sessionStore: {} });

  assert.ok(source.split('\n').length - 1 <= 500);
  assert.deepEqual(Object.keys(serviceModule).sort(), ['createAgentService', 'isAgentRuntimeLogEnabled']);
  assert.deepEqual(Object.keys(service).sort(), [
    'createAgentSession',
    'deleteAgentSession',
    'forkTurn',
    'interrupt',
    'listAgentSessions',
    'listEvents',
    'listSuggestions',
    'readSessionFile',
    'rebindAgentSessions',
    'resetSessionOperationQueues',
    'saveClipboardFile',
    'searchAgentSessions',
    'startTurn',
    'streamEvents',
    'updateSessionMetadata',
  ]);
});


test('Agent 拆分门面保持公开导出契约', () => {
  const gatewayModule = require('../src/services/runtime/agentRuntimeGateway');
  const gateway = gatewayModule.createAgentRuntimeGateway({
    storage: {
      appendEvent() {},
      async getEvents() { return []; },
      getSession() { return null; },
      updateSession() {},
    },
  });
  const fileStorage = require('../src/services/agent/sessionFileStorage');
  const sessionStore = require('../src/services/agent/sessionStore');

  assert.deepEqual(Object.keys(gatewayModule), ['createAgentRuntimeGateway']);
  assert.deepEqual(Object.keys(gateway).sort(), [
    'discardRuntime',
    'dispose',
    'forkRuntimeSession',
    'interrupt',
    'startTurn',
  ]);
  assert.deepEqual(Object.keys(fileStorage).sort(), [
    'appendSessionEvents',
    'cleanupSessionStorageLeftovers',
    'deleteSessionDirectory',
    'readPersistedSessions',
    'readSessionEvents',
    'sanitizeSessionMeta',
    'writeSessionMeta',
  ]);
  assert.deepEqual(Object.keys(sessionStore).sort(), [
    'createSessionStore',
  ]);
  assert.deepEqual(Object.keys(sessionStore.createSessionStore()).sort(), [
    'appendEvent',
    'appendEvents',
    'createSession',
    'deleteSession',
    'dispose',
    'flushSessionPersistence',
    'getEvents',
    'getEventsPage',
    'getSession',
    'hydrateSessions',
    'listSessions',
    'pruneSessions',
    'purgeSession',
    'rebindWorkspaceSessions',
    'resetSessionStore',
    'setSubscriberErrorReporter',
    'subscribeEvents',
    'updateSession',
  ]);
});

test('全部手写 TypeScript 文件不超过 500 行', () => {
  const oversizedFiles = listTypeScriptFiles(SERVICE_ROOT)
    .map((filePath: string) => ({
      fileName: path.relative(SERVICE_ROOT, filePath),
      lines: fs.readFileSync(filePath, 'utf8').split('\n').length - 1,
    }))
    .filter(({ lines }: { fileName: string; lines: number }) => lines > 500);

  assert.deepEqual(oversizedFiles, []);
});

function listTypeScriptFiles(root: string): string[] {
  return fs.readdirSync(root, { withFileTypes: true }).flatMap((entry: Dirent): string[] => {
    if (['.git', 'data', 'dist', 'node_modules'].includes(entry.name)) return [];
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) return listTypeScriptFiles(entryPath);
    return entry.isFile() && entry.name.endsWith('.ts') ? [entryPath] : [];
  });
}
