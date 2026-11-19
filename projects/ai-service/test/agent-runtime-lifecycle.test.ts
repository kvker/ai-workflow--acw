import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AsyncEventQueue,
  createAssistantMessageEvent,
  createAssistantTextEvent,
  createFakeClient,
  createHostedConfig,
  createStorageState,
  waitFor,
  type HostedStartOptions,
} from './helpers/agentRuntimeTestFixtures';
const {
  mapRuntimePartEvent,
  mapRuntimePermission,
  mapRuntimeSessionDiff,
  resolveTextDelta,
} = require('../src/services/runtime/agentEventMapper');
const { createAgentRuntimeGateway } = require('../src/services/runtime/agentRuntimeGateway');

test('文本增量映射为 canonical message.delta', () => {
  const mapped = mapRuntimePartEvent({
    type: 'message.part.updated',
    properties: {
      delta: '世界',
      part: { id: 'part-1', messageID: 'assistant-1', sessionID: 'ses-1', type: 'text', text: '你好，世界' },
    },
  }, { previousText: '你好，', role: 'assistant', turnId: 'turn-1' });

  assert.equal(mapped.nextText, '你好，世界');
  assert.deepEqual(mapped.events, [{
    type: 'message.delta',
    turnId: 'turn-1',
    itemId: 'part-1',
    role: 'assistant',
    text: '世界',
  }]);
});

test('工具、文件差异和审批映射保留关键字段', () => {
  const tool = mapRuntimePartEvent({
    type: 'message.part.updated',
    properties: {
      part: {
        id: 'tool-1',
        messageID: 'assistant-1',
        sessionID: 'ses-1',
        type: 'tool',
        callID: 'call-1',
        tool: 'read',
        state: { status: 'completed', input: {}, output: '完成', title: '读取文件', metadata: {}, time: { start: 1, end: 2 } },
      },
    },
  }, { role: 'assistant', turnId: 'turn-1' });
  const diff = mapRuntimeSessionDiff({
    type: 'session.diff',
    properties: { sessionID: 'ses-1', diff: [{ file: 'src/app.ts', before: '', after: '', additions: 1, deletions: 0 }] },
  }, 'turn-1');
  const permission = mapRuntimePermission({
    type: 'permission.updated',
    properties: { id: 'permission-1', sessionID: 'ses-1', title: '执行命令', type: 'bash', metadata: {}, time: { created: 1 } },
  }, 'turn-1');
  const permissionReply = mapRuntimePermission({
    type: 'permission.replied',
    properties: { sessionID: 'ses-1', permissionID: 'permission-1', response: 'once' },
  }, 'turn-1');

  assert.equal(tool.events[0].type, 'item.completed');
  assert.equal(tool.events[0].tool, 'read');
  assert.equal(diff[0].rawItem.changes[0].path, 'src/app.ts');
  assert.equal(permission[0].requestId, 'permission-1');
  assert.equal(permissionReply[0].type, 'approval.resolved');
  assert.equal(permissionReply[0].decision, 'once');
  assert.equal(resolveTextDelta('abc', 'abcdef'), 'def');
});

test('Agent runtime gateway 消费 SDK 事件并闭合平台 turn', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  const runningSession = await gateway.startTurn(state.session, { text: '检查数据库状态' });

  assert.equal(runningSession.status, 'running');
  assert.equal(state.session.runtimeSessionId, 'ses-runtime');
  assert.deepEqual(state.events.map((event) => event.type), ['turn.started', 'message.completed']);
  assert.equal(fakeClient.calls.promptAsync[0].body.parts[0].text, '检查数据库状态');

  eventQueue.push({
    type: 'message.updated',
    properties: { info: {
      id: 'assistant-1',
      sessionID: 'ses-runtime',
      role: 'assistant',
      parentID: fakeClient.calls.promptAsync[0].body.messageID,
    } },
  });
  eventQueue.push({
    type: 'message.part.updated',
    properties: {
      delta: '数据库',
      part: { id: 'text-1', messageID: 'assistant-1', sessionID: 'ses-runtime', type: 'text', text: '数据库' },
    },
  });
  eventQueue.push({
    type: 'message.part.updated',
    properties: {
      delta: '正常',
      part: { id: 'text-1', messageID: 'assistant-1', sessionID: 'ses-runtime', type: 'text', text: '数据库正常' },
    },
  });
  eventQueue.push({
    type: 'message.part.updated',
    properties: {
      part: {
        id: 'tool-1',
        messageID: 'assistant-1',
        sessionID: 'ses-runtime',
        type: 'tool',
        callID: 'call-1',
        tool: 'read',
        state: { status: 'completed', input: {}, output: 'ok', title: '读取结构', metadata: {}, time: { start: 1, end: 2 } },
      },
    },
  });
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  assert.equal(state.session.status, 'idle');
  assert.equal(state.events.find((event) => event.type === 'message.completed' && event.role === 'assistant')?.text, '数据库正常');
  assert.equal(state.events.find((event) => event.rawItemType === 'tool')?.title, '读取结构');
  await assert.rejects(
    gateway.forkRuntimeSession(state.session, { targetTurnId: 'unknown-turn' }),
    (error: unknown) => hasErrorFields(error, 'AGENT_FORK_TARGET_UNAVAILABLE', 409),
  );

  await gateway.startTurn(state.session, { text: '执行长任务' });
  await gateway.interrupt(state.session);
  assert.equal(state.session.status, 'idle');
  assert.equal(state.events.at(-1)?.type, 'turn.interrupted');
  assert.equal(fakeClient.calls.abort.length, 1);
  gateway.discardRuntime(state.session.id);
  eventQueue.end();
});

test('assistant text part 结束不会早于 Agent runtime idle 闭合整轮', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient, managed: true }),
  });

  await gateway.startTurn(state.session, { text: '短回复' });
  eventQueue.push({
    type: 'message.updated',
    properties: { info: { id: 'runtime-user-finish', sessionID: 'ses-runtime', role: 'user' } },
  });
  eventQueue.push(createAssistantMessageEvent('assistant-finish', 'runtime-user-finish'));
  eventQueue.push({
    type: 'message.part.updated',
    properties: {
      delta: '完成回复',
      part: { id: 'text-finish', messageID: 'assistant-finish', sessionID: 'ses-runtime', type: 'text', text: '完成回复', time: { start: 1, end: 2 } },
    },
  });
  await waitFor(() => state.events.some((event) => event.type === 'message.delta'));

  assert.equal(state.session.status, 'running');
  assert.equal(state.events.some((event) => event.type === 'turn.completed'), false);

  eventQueue.push({
    type: 'session.status',
    properties: { sessionID: 'ses-runtime', status: { type: 'idle' } },
  });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  assert.equal(state.session.status, 'idle');
  assert.equal(state.events.find((event) => event.type === 'message.completed' && event.role === 'assistant')?.text, '完成回复');
  await gateway.dispose();
});

test('真实 SDK 自生成 user message id 时仍能归属 assistant 流式事件', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient, managed: true }),
  });

  await gateway.startTurn(state.session, { text: '检查数据库状态' });
  assert.equal(fakeClient.calls.promptAsync[0].body.messageID, undefined);
  const turnId = state.events.find((event) => event.type === 'turn.started')?.turnId;
  assert.ok(turnId);

  eventQueue.push({
    type: 'message.updated',
    properties: { info: { id: 'runtime-user-1', sessionID: 'ses-runtime', role: 'user' } },
  });
  eventQueue.push(createAssistantMessageEvent('assistant-runtime-1', 'runtime-user-1'));
  eventQueue.push(createAssistantTextEvent('assistant-runtime-1', 'text-runtime-1', '流式回复'));
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  assert.equal(state.events.find((event) => event.turnId === turnId && event.role === 'assistant')?.text, '流式回复');
  assert.equal(state.session.status, 'idle');
  await gateway.dispose();
});

test('上一轮迟到 part 和重复 idle 不会污染或终止新 turn', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  await gateway.startTurn(state.session, { text: '第一轮' });
  const firstUserMessageId = fakeClient.calls.promptAsync[0].body.messageID;
  eventQueue.push(createAssistantMessageEvent('assistant-first', firstUserMessageId));
  eventQueue.push(createAssistantTextEvent('assistant-first', 'text-first', '第一轮回复'));
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  await gateway.startTurn(state.session, { text: '第二轮' });
  const secondTurnId = state.events.filter((event) => event.type === 'turn.started').at(-1)?.turnId;
  assert.ok(secondTurnId);
  const secondUserMessageId = fakeClient.calls.promptAsync[1].body.messageID;
  const eventCountBeforeLateEvents = state.events.length;
  eventQueue.push(createAssistantTextEvent('assistant-first', 'late-first', '上一轮迟到内容'));
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(state.events.length, eventCountBeforeLateEvents);
  assert.equal(state.session.status, 'running');
  assert.equal(state.events.some((event) => event.turnId === secondTurnId && event.type === 'turn.completed'), false);
  assert.equal(state.events.some((event) => event.text === '上一轮迟到内容'), false);

  eventQueue.push(createAssistantMessageEvent('assistant-second', secondUserMessageId));
  eventQueue.push(createAssistantTextEvent('assistant-second', 'text-second', '第二轮回复'));
  eventQueue.push({
    type: 'session.status',
    properties: { sessionID: 'ses-runtime', status: { type: 'busy' } },
  });
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await new Promise((resolve) => setTimeout(resolve, 20));

  assert.equal(state.session.status, 'running');
  assert.equal(state.events.some((event) => event.turnId === secondTurnId && event.type === 'turn.completed'), false);

  eventQueue.push({
    type: 'session.status',
    properties: { sessionID: 'ses-runtime', status: { type: 'idle' } },
  });
  await waitFor(() => state.events.some((event) => event.turnId === secondTurnId && event.type === 'turn.completed'));

  assert.equal(state.events.find((event) => event.turnId === secondTurnId && event.role === 'assistant')?.text, '第二轮回复');
  await gateway.dispose();
});

test('订阅建立异常后下次请求会重新创建 runtime', async () => {
  const state = createStorageState();
  let subscribeCount = 0;
  const fakeClient = createFakeClient(new AsyncEventQueue());
  fakeClient.event.subscribe = async () => {
    subscribeCount += 1;
    const error = new Error('订阅不可用');
    error.cause = { status: 503 };
    throw error;
  };
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  await assert.rejects(
    gateway.startTurn(state.session, { text: '第一次' }),
    (error: unknown) => hasErrorFields(error, undefined, 503),
  );
  await assert.rejects(
    gateway.startTurn(state.session, { text: '第二次' }),
    (error: unknown) => hasErrorFields(error, undefined, 503),
  );
  assert.equal(subscribeCount, 2);
});

test('事件订阅意外结束后闭合活动 turn 并在下一轮重建 runtime', async () => {
  const state = createStorageState();
  const queues = [new AsyncEventQueue(), new AsyncEventQueue()];
  let runtimeCount = 0;
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: createFakeClient(queues[runtimeCount++]) }),
  });

  await gateway.startTurn(state.session, { text: '第一轮' });
  queues[0].end();
  await waitFor(() => state.events.some((event) => event.type === 'error'));

  assert.equal(state.session.status, 'idle');
  await gateway.startTurn(state.session, { text: '第二轮' });
  assert.equal(runtimeCount, 2);
  await gateway.dispose();
});

test('订阅在首轮建立前结束时请求失败且不会留下 running turn', async () => {
  const state = createStorageState();
  const queue = new AsyncEventQueue();
  queue.end();
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: createFakeClient(queue) }),
  });

  await assert.rejects(
    gateway.startTurn(state.session, { text: '不会提交' }),
    (error: unknown) => hasErrorFields(error, 'AGENT_RUNTIME_ERROR', 503),
  );
  assert.equal(state.session.status, 'idle');
  assert.deepEqual(state.events, []);
  await gateway.dispose();
});

test('事件订阅异常后丢弃 runtime，主动 dispose 不追加错误', async () => {
  const state = createStorageState();
  const queues = [new AsyncEventQueue(), new AsyncEventQueue()];
  let runtimeCount = 0;
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: createFakeClient(queues[runtimeCount++]) }),
  });

  await gateway.startTurn(state.session, { text: '第一轮' });
  queues[0].fail(new Error('订阅流异常'));
  await waitFor(() => state.events.some((event) => event.type === 'error'));
  await gateway.startTurn(state.session, { text: '第二轮' });
  const errorCount = state.events.filter((event) => event.type === 'error').length;
  await gateway.dispose();

  assert.equal(runtimeCount, 2);
  assert.equal(state.events.filter((event) => event.type === 'error').length, errorCount);
});

test('SDK 会话失效时清理持久化 id 并记录通用恢复信息', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  fakeClient.session.promptAsync = async () => {
    throw Object.assign(new Error('运行时会话不存在'), { statusCode: 404 });
  };
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  await assert.rejects(
    gateway.startTurn(state.session, { text: '触发恢复' }),
    (error: unknown) => hasErrorFields(error, 'AGENT_RUNTIME_ERROR', 404),
  );
  assert.equal(state.session.runtimeSessionId, undefined);
  assert.ok(state.session.runtimeRecoveredAt);
  assert.equal(Number.isNaN(Date.parse(state.session.runtimeRecoveredAt)), false);
  await gateway.dispose();
});

test('多个 gateway 的 runtime 与 dispose 彼此隔离', async () => {
  const stateA = createStorageState();
  const stateB = createStorageState();
  const eventQueueA = new AsyncEventQueue();
  const eventQueueB = new AsyncEventQueue();
  const fakeClientA = createFakeClient(eventQueueA);
  const fakeClientB = createFakeClient(eventQueueB);
  let runtimeCountA = 0;
  let runtimeCountB = 0;
  const gatewayA = createAgentRuntimeGateway({
    storage: stateA.storage,
    runtimeFactory: async () => {
      runtimeCountA += 1;
      return { client: fakeClientA };
    },
  });
  const gatewayB = createAgentRuntimeGateway({
    storage: stateB.storage,
    runtimeFactory: async () => {
      runtimeCountB += 1;
      return { client: fakeClientB };
    },
  });

  await gatewayA.startTurn(stateA.session, { text: '实例 A' });
  await gatewayB.startTurn(stateB.session, { text: '实例 B' });
  assert.equal(runtimeCountA, 1);
  assert.equal(runtimeCountB, 1);

  eventQueueA.push(createAssistantMessageEvent('assistant-a', fakeClientA.calls.promptAsync[0].body.messageID));
  eventQueueA.push(createAssistantTextEvent('assistant-a', 'text-a', 'A 的回复'));
  eventQueueB.push(createAssistantMessageEvent('assistant-b', fakeClientB.calls.promptAsync[0].body.messageID));
  eventQueueB.push(createAssistantTextEvent('assistant-b', 'text-b', 'B 的回复'));
  await waitFor(() => stateA.events.some((event) => event.type === 'message.delta'));
  await waitFor(() => stateB.events.some((event) => event.type === 'message.delta'));

  await gatewayA.dispose();
  eventQueueB.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => stateB.events.some((event) => event.type === 'turn.completed'));

  assert.equal(stateA.events.find((event) => event.type === 'message.delta')?.text, 'A 的回复');
  assert.equal(stateB.events.find((event) => event.type === 'message.delta')?.text, 'B 的回复');
  assert.equal(stateA.events.some((event) => event.type === 'turn.completed'), false);
  assert.equal(stateB.events.some((event) => event.type === 'turn.completed'), true);
  assert.equal(runtimeCountB, 1);
  await gatewayB.dispose();
});

test('托管 Agent runtime 启动失败后清空 promise 并允许重试', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const startError = new Error('托管启动失败');
  let attempts = 0;
  let closed = 0;
  const gateway = createAgentRuntimeGateway({
    config: createHostedConfig(4311),
    hostedFactory: async () => {
      attempts += 1;
      if (attempts === 1) {
        throw startError;
      }
      return { client: fakeClient, server: { close: () => { closed += 1; } } };
    },
    storage: state.storage,
  });

  await assert.rejects(
    gateway.startTurn(state.session, { text: '第一次' }),
    (error: unknown) => error === startError,
  );
  await gateway.startTurn(state.session, { text: '第二次' });

  assert.equal(attempts, 2);
  await gateway.dispose();
  assert.equal(closed, 1);
});

test('注入托管 factory 和 config 的多个 gateway 使用独立实例与端口', async () => {
  const stateA = createStorageState();
  const stateB = createStorageState();
  const queueA = new AsyncEventQueue();
  const queueB = new AsyncEventQueue();
  const clientA = createFakeClient(queueA);
  const clientB = createFakeClient(queueB);
  const starts: HostedStartOptions[] = [];
  const closes = { a: 0, b: 0 };
  const gatewayA = createAgentRuntimeGateway({
    config: createHostedConfig(4312),
    hostedFactory: async (options: HostedStartOptions) => {
      starts.push(options);
      return { client: clientA, server: { close: () => { closes.a += 1; } } };
    },
    storage: stateA.storage,
  });
  const gatewayB = createAgentRuntimeGateway({
    config: createHostedConfig(4313),
    hostedFactory: async (options: HostedStartOptions) => {
      starts.push(options);
      return { client: clientB, server: { close: () => { closes.b += 1; } } };
    },
    storage: stateB.storage,
  });

  await gatewayA.startTurn(stateA.session, { text: '实例 A' });
  await gatewayB.startTurn(stateB.session, { text: '实例 B' });
  assert.deepEqual(starts.map(({ port }) => port), [4312, 4313]);

  await gatewayA.dispose();
  assert.deepEqual(closes, { a: 1, b: 0 });
  assert.equal(clientB.calls.promptAsync[0].body.messageID, undefined);
  queueB.push({
    type: 'message.updated',
    properties: { info: { id: 'runtime-user-hosted-b', sessionID: 'ses-runtime', role: 'user' } },
  });
  queueB.push(createAssistantMessageEvent('assistant-hosted-b', 'runtime-user-hosted-b'));
  queueB.push(createAssistantTextEvent('assistant-hosted-b', 'text-hosted-b', '托管 B 回复'));
  queueB.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => stateB.events.some((event) => event.type === 'turn.completed'));

  await gatewayB.dispose();
  assert.deepEqual(closes, { a: 1, b: 1 });
});

function hasErrorFields(error: unknown, code: string | undefined, statusCode: number): boolean {
  if (!error || typeof error !== 'object') return false;
  const details = error as { code?: unknown; statusCode?: unknown };
  return (code === undefined || details.code === code) && details.statusCode === statusCode;
}
