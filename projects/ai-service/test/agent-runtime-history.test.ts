import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  type AgentEvent,
  AsyncEventQueue,
  createAssistantMessageEvent,
  createFakeClient,
  createStorageState,
  waitFor,
} from './helpers/agentRuntimeTestFixtures';
const { createAgentRuntimeGateway } = require('../src/services/runtime/agentRuntimeGateway');

test('真实 SDK user message 映射在 runtime 重建后仍可用于派生', async () => {
  const state = createStorageState();
  const firstQueue = new AsyncEventQueue();
  const firstClient = createFakeClient(firstQueue);
  const firstGateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: firstClient, managed: true }),
  });

  await firstGateway.startTurn(state.session, { text: '建立派生映射' });
  const turnId = state.events.find((event) => event.type === 'turn.started')?.turnId;
  assert.ok(turnId);
  firstQueue.push({
    type: 'message.updated',
    properties: { info: { id: 'sdk-user-message', sessionID: 'ses-runtime', role: 'user' } },
  });
  await waitFor(() => state.events.some((event) => (
    event.type === 'message.completed'
    && event.turnId === turnId
    && event.itemId === 'sdk-user-message'
    && event.isModelVisibleTurn === false
  )));
  await firstGateway.dispose();

  const secondQueue = new AsyncEventQueue();
  const secondClient = createFakeClient(secondQueue);
  const secondGateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: secondClient, managed: true }),
  });
  await secondGateway.forkRuntimeSession(state.session, { targetTurnId: turnId });

  assert.equal(secondClient.calls.fork[0].body.messageID, 'sdk-user-message');
  await secondGateway.dispose();
});

test('首个 assistant 消息前的 scoped runtime 错误会闭合 turn', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: createFakeClient(eventQueue), managed: true }),
  });

  await gateway.startTurn(state.session, { text: '触发失败' });
  eventQueue.push({
    type: 'session.error',
    properties: {
      sessionID: 'ses-runtime',
      error: { data: { message: 'provider unavailable' } },
    },
  });
  await waitFor(() => state.events.some((event) => event.type === 'error'));

  assert.equal(state.session.status, 'idle');
  assert.equal(state.session.activeTurnId, null);
  assert.equal(state.events.at(-1)?.message, 'provider unavailable');
  await gateway.dispose();
});

test('实时文本事件缺失时从 Agent runtime 消息历史补回最终回复', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  fakeClient.session.messages = async () => ({
    data: [
      {
        info: { id: 'assistant-old', sessionID: 'ses-runtime', role: 'assistant' },
        parts: [{ id: 'text-old', messageID: 'assistant-old', sessionID: 'ses-runtime', type: 'text', text: '上一轮回复' }],
      },
      {
        info: { id: fakeClient.calls.promptAsync[0].body.messageID, sessionID: 'ses-runtime', role: 'user' },
        parts: [],
      },
      {
        info: {
          id: 'assistant-final',
          sessionID: 'ses-runtime',
          role: 'assistant',
          parentID: fakeClient.calls.promptAsync[0].body.messageID,
        },
        parts: [{ id: 'text-final', messageID: 'assistant-final', sessionID: 'ses-runtime', type: 'text', text: '这是最终回复' }],
      },
    ],
  });
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  await gateway.startTurn(state.session, { text: '测试最终回复兜底' });
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  assert.equal(state.events.find((event) => event.role === 'assistant')?.text, '这是最终回复');
  assert.equal(state.session.status, 'idle');
  gateway.discardRuntime(state.session.id);
  eventQueue.end();
});

test('当前轮没有回复时不会误用上一轮 assistant 消息', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  fakeClient.session.messages = async () => ({
    data: [
      {
        info: { id: 'assistant-old', sessionID: 'ses-runtime', role: 'assistant' },
        parts: [{ id: 'text-old', messageID: 'assistant-old', sessionID: 'ses-runtime', type: 'text', text: '上一轮回复' }],
      },
      {
        info: { id: fakeClient.calls.promptAsync[0].body.messageID, sessionID: 'ses-runtime', role: 'user' },
        parts: [],
      },
    ],
  });
  const gateway = createAgentRuntimeGateway({ storage: state.storage, runtimeFactory: async () => ({ client: fakeClient }) });

  await gateway.startTurn(state.session, { text: '当前问题' });
  eventQueue.push(createAssistantMessageEvent('assistant-empty', fakeClient.calls.promptAsync[0].body.messageID));
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'error'));

  assert.equal(state.events.some((event) => event.role === 'assistant'), false);
  assert.match(state.events.find((event) => event.type === 'error')?.message ?? '', /没有返回可显示的 AI 回复/);
  gateway.discardRuntime(state.session.id);
  eventQueue.end();
});

test('读取最终回复期间中断不会产生冲突的完成终态', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  let resolveMessages: ((value: { data: unknown[] }) => void) | undefined;
  let messagesStarted = false;
  fakeClient.session.messages = async () => {
    messagesStarted = true;
    return new Promise<{ data: unknown[] }>((resolve) => {
      resolveMessages = resolve;
    });
  };
  const gateway = createAgentRuntimeGateway({ storage: state.storage, runtimeFactory: async () => ({ client: fakeClient }) });

  await gateway.startTurn(state.session, { text: '执行长任务' });
  eventQueue.push({ type: 'session.idle', properties: { sessionID: 'ses-runtime' } });
  await waitFor(() => messagesStarted);
  await gateway.interrupt(state.session);
  const userMessageId = fakeClient.calls.promptAsync[0].body.messageID;
  assert.ok(resolveMessages);
  resolveMessages({
    data: [
      { info: { id: userMessageId, sessionID: 'ses-runtime', role: 'user' }, parts: [] },
      {
        info: {
          id: 'assistant-after-interrupt',
          sessionID: 'ses-runtime',
          role: 'assistant',
          parentID: userMessageId,
        },
        parts: [{ id: 'text-after-interrupt', messageID: 'assistant-after-interrupt', sessionID: 'ses-runtime', type: 'text', text: '不应显示的回复' }],
      },
    ],
  });
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(state.events.filter((event) => event.type === 'turn.interrupted').length, 1);
  assert.equal(state.events.some((event) => event.type === 'turn.completed'), false);
  assert.equal(state.events.some((event) => event.role === 'assistant'), false);
  gateway.discardRuntime(state.session.id);
  eventQueue.end();
});

test('service fork 将 SDK 派生 id 串联为 gateway 下一轮 runtime id', async (t: TestContext) => {
  const previousRoot = process.env.WORKSPACES_ROOT_DIR;
  process.env.WORKSPACES_ROOT_DIR = '/tmp/agent-fork-runtime-test';
  t.after(() => {
    if (previousRoot === undefined) delete process.env.WORKSPACES_ROOT_DIR;
    else process.env.WORKSPACES_ROOT_DIR = previousRoot;
  });
  const cwd = '/tmp/agent-fork-runtime-test/alice';
  interface ServiceSession {
    id: string;
    workspaceId: string;
    workspacePath: string;
    cwd: string;
    model: string;
    status: string;
    alias?: string;
    activeTurnId?: string;
    createdAt?: string;
    metadata: Record<string, unknown>;
    ownerUserName?: string;
    runtimeSessionId?: string;
    scopeId?: string;
    scopeType?: string;
    updatedAt?: string;
    [key: string]: unknown;
  }
  const source: ServiceSession = {
    id: 'platform-source', workspaceId: 'demand:101', workspacePath: cwd, cwd, model: '', status: 'idle',
    alias: '源会话', runtimeSessionId: 'ses-source', metadata: { caller: 'opaque' },
  };
  const sessions = new Map<string, ServiceSession>([[source.id, source]]);
  const events = new Map<string, AgentEvent[]>([[source.id, [{
    type: 'message.completed', role: 'user', text: '源问题', turnId: 'turn-source', itemId: 'msg-source', sessionId: source.id,
  }]]]);
  const fakeStore = {
    appendEvent(id: string, value: AgentEvent) { events.set(id, [...(events.get(id) || []), value]); return value; },
    appendEvents(id: string, values: AgentEvent[]) { events.set(id, [...(events.get(id) || []), ...values]); return values; },
    createSession(input: ServiceSession) {
      const session: ServiceSession = {
        ...input,
        id: 'platform-forked',
        status: 'idle',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      sessions.set(session.id, session);
      events.set(session.id, []);
      return session;
    },
    deleteSession() {},
    async flushSessionPersistence() {},
    async getEvents(id: string) { return events.get(id) || []; },
    async getEventsPage(id: string) { return { events: events.get(id) || [], pagination: {} }; },
    getSession(id: string) { return sessions.get(id); },
    listSessions() { return [...sessions.values()]; },
    subscribeEvents() { return () => {}; },
    updateSession(id: string, patch: Partial<ServiceSession>) {
      const session = sessions.get(id);
      if (!session) return undefined;
      Object.assign(session, patch);
      return session;
    },
  };
  const servicePath = require.resolve('../src/services/agent/service');
  delete require.cache[servicePath];
  t.after(() => {
    delete require.cache[servicePath];
  });
  const { createAgentService } = require(servicePath);
  const queue = new AsyncEventQueue();
  const client = createFakeClient(queue);
  const gateway = createAgentRuntimeGateway({ storage: fakeStore, runtimeFactory: async () => ({ client }) });
  const agentService = createAgentService({ runtimeGateway: gateway, sessionStore: fakeStore });

  await gateway.startTurn(source, { text: '建立源轮次映射' });
  source.status = 'idle';
  source.activeTurnId = undefined;
  const targetTurnId = events.get(source.id)?.find((event) => event.type === 'turn.started')?.turnId;
  assert.ok(targetTurnId);
  const forkResult = await agentService.forkTurn(source.id, targetTurnId, {});
  const forked = sessions.get('platform-forked');
  assert.ok(forked);
  await agentService.startTurn(forked.id, { text: '派生问题' });
  assert.equal(client.calls.fork[0].path.id, 'ses-source');
  assert.equal(forked.runtimeSessionId, 'ses-forked');
  assert.deepEqual(forked.metadata, { caller: 'opaque' });
  assert.equal(client.calls.promptAsync[1].path.id, 'ses-forked');
  assert.equal(forkResult.session.id, 'platform-forked');
  assert.equal(forked.scopeType, undefined);
  assert.equal(forked.scopeId, undefined);
  assert.equal(forked.ownerUserName, undefined);
  await gateway.dispose();
});
