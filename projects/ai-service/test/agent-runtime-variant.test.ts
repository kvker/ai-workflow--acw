import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AsyncEventQueue,
  createFakeClient,
  createHostedConfig,
  createStorageState,
} from './helpers/agentRuntimeTestFixtures';
const { createAgentRuntimeGateway } = require('../src/services/runtime/agentRuntimeGateway');
const { getAgentConfig } = require('../src/config/agentConfig');

test('未配置模型变体时默认使用 medium', () => {
  const previousVariant = process.env.CHAT_MODEL_VARIANT;
  delete process.env.CHAT_MODEL_VARIANT;

  try {
    assert.equal(getAgentConfig().defaultVariant, 'medium');
  } finally {
    if (previousVariant === undefined) delete process.env.CHAT_MODEL_VARIANT;
    else process.env.CHAT_MODEL_VARIANT = previousVariant;
  }
});

test('Agent runtime gateway 将默认模型变体传给 Agent runtime', async () => {
  const state = createStorageState();
  const eventQueue = new AsyncEventQueue();
  const fakeClient = createFakeClient(eventQueue);
  const gateway = createAgentRuntimeGateway({
    config: { ...createHostedConfig(4310), defaultVariant: 'medium' },
    storage: state.storage,
    runtimeFactory: async () => ({ client: fakeClient }),
  });

  await gateway.startTurn(state.session, { text: '检查模型变体' });

  assert.equal(fakeClient.calls.promptAsync[0].body.variant, 'medium');
  await gateway.dispose();
});
