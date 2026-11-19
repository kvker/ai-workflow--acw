const assert = require('node:assert/strict');
const test = require('node:test');
import {
  AsyncEventQueue,
  createFakeClient,
  createStorageState,
  waitFor,
} from './helpers/agentRuntimeTestFixtures';
const { createAgentRuntimeGateway } = require('../src/services/runtime/agentRuntimeGateway');

function v2User(text: string) {
  return {
    type: 'session.inbox.enqueued',
    data: { sessionID: 'ses-runtime', inboxID: 'msg-user-v2', item: { type: 'user', payload: { text } } },
  };
}

function v2Step() {
  return {
    type: 'session.step.started',
    data: { sessionID: 'ses-runtime', assistantMessageID: 'msg-assistant-v2', agent: 'build', model: { id: 'm', providerID: 'p' } },
  };
}

function v2TextDelta(delta: string) {
  return { type: 'session.text.delta', data: { sessionID: 'ses-runtime', assistantMessageID: 'msg-assistant-v2', ordinal: 0, delta } };
}

test('V2 文本增量事件映射为小段 message.delta 并完成 turn', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient, managed: true }),
  });

  await gateway.startTurn(state.session, { text: '检查数据库状态' });
  eventQueue.push(v2User('检查数据库状态'));
  eventQueue.push(v2Step());
  eventQueue.push(v2TextDelta('数据'));
  eventQueue.push(v2TextDelta('库正常'));
  await waitFor(() => state.events.filter((event) => event.type === 'message.delta').length === 2);

  eventQueue.push({ type: 'session.text.ended', data: { sessionID: 'ses-runtime', assistantMessageID: 'msg-assistant-v2', ordinal: 0, text: '数据库正常' } });
  eventQueue.push({ type: 'session.execution.succeeded', data: { sessionID: 'ses-runtime' } });
  await waitFor(() => state.events.some((event) => event.type === 'turn.completed'));

  assert.deepEqual(
    state.events.filter((event) => event.type === 'message.delta').map((event) => event.text),
    ['数据', '库正常'],
  );
  assert.equal(state.events.find((event) => event.type === 'message.completed' && event.role === 'assistant')?.text, '数据库正常');
  await gateway.dispose();
});

test('V2 执行失败事件映射为 turn 错误', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient, managed: true }),
  });

  await gateway.startTurn(state.session, { text: '触发失败' });
  eventQueue.push(v2User('触发失败'));
  eventQueue.push(v2Step());
  eventQueue.push({ type: 'session.execution.failed', data: { sessionID: 'ses-runtime', error: { type: 'error', message: '模型不可用' } } });
  await waitFor(() => state.events.some((event) => event.type === 'error'));

  assert.equal(state.events.find((event) => event.type === 'error')?.message, '模型不可用');
  await gateway.dispose();
});
